import { sql, type SQL } from "drizzle-orm";
import {
  MONEY_LIMIT,
  financePayrollSourcesInputSchema,
  type FinancePayrollProcurementDocument,
  type FinancePayrollSourceItem,
  type FinancePayrollSourceScope,
  type FinancePayrollSources,
} from "../shared/financeEquity";
import {
  assertCommissionSourcePeriod,
  previousCommissionPeriod,
} from "../shared/payrollCommissionPeriod";
import {
  PAYROLL_FINANCIAL_AUDIT_ACTIONS,
  calculatePayrollProcurementSalesEvidence,
  calculatePayrollSalesEvidence,
  type PayrollProcurementSalesCalculation,
  type PayrollProcurementSalesEvidence,
  type PayrollSalesEvidence,
} from "./financePayrollCalculation";

/** Inject the existing FinanceDatabase/transaction. Never import db/businessAccess/auth services. */
export interface FinancePayrollExecutor {
  execute(query: SQL): Promise<unknown>;
}
export interface FinancePayrollSourceInput {
  period: string;
  employeeId: number;
  scope?: FinancePayrollSourceScope;
}
const MAX_SOURCES = 2000;
const MAX_EVIDENCE_BYTES = 8 * 1024 * 1024;
function rows<T>(result: unknown): T[] {
  if (!Array.isArray(result)) throw new Error("Invalid payroll source response");
  const value = Array.isArray(result[0]) ? result[0] : result;
  if (
    !value.every(
      (row: unknown) =>
        row !== null && typeof row === "object" && !Array.isArray(row)
    )
  )
    throw new Error("Invalid payroll source rows");
  if (Buffer.byteLength(JSON.stringify(value)) > MAX_EVIDENCE_BYTES)
    throw new Error("Payroll source evidence exceeds limit");
  return value as T[];
}
function jsonArray(value: unknown): any[] {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  if (!Array.isArray(parsed)) throw new Error("Invalid source evidence array");
  return parsed;
}
function validId(value: unknown): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647)
    throw new Error("Invalid source id");
  return id;
}
function config() {
  const platformDb = (process.env.PLATFORM_DB_NAME ?? "dianzi51").trim();
  if (!/^[A-Za-z0-9_]+$/.test(platformDb))
    throw new Error("Invalid platform database identifier");
  const enterpriseId = validId(process.env.FINANCE_AUTO_SYNC_ENTERPRISE_ID ?? "1");
  return { platformDb, enterpriseId };
}
export function payrollSourceKey(
  kind: "sales" | "procurement",
  enterpriseId: number,
  orderId: number
): string {
  return `${kind}:${validId(enterpriseId)}:${validId(orderId)}`;
}
export function unavailablePayrollSources(
  input: FinancePayrollSourceInput,
  reason = "提成来源暂不可用，请稍后重试；现有工资未更改"
): FinancePayrollSources {
  return {
    status: "unavailable",
    ...input,
    sourcePeriod: previousCommissionPeriod(input.period),
    scope: input.scope ?? "current",
    items: [],
    totalCents: 0,
    reason,
  };
}
interface SalesRow extends PayrollSalesEvidence {
  id: number;
  orderNumber: string;
  customerName: string | null;
  sourcePeriod: string;
}
interface ProcurementRow {
  id: number;
  slipNo: string;
  supplierName: string | null;
  qty: number | string | null;
  sourcePeriod: string;
  enterpriseId?: number | string | null;
  buyerUserId?: number | string | null;
  documentOwnerUserId?: number | string | null;
  documentPackagePoolId?: number | string | null;
  documentBulkBatchId?: number | string | null;
  partNumber?: string | null;
  documentPrimaryId?: number | string | null;
  documentPrimarySlipNo?: string | null;
  documentMemberCount?: number | string | null;
  linkedSales: unknown;
}
function procurementDocument(
  row: ProcurementRow
): FinancePayrollProcurementDocument | undefined {
  try {
    const packagePoolId =
      row.documentPackagePoolId == null
        ? null
        : validId(row.documentPackagePoolId);
    const bulkBatchId =
      row.documentBulkBatchId == null ? null : validId(row.documentBulkBatchId);
    if (packagePoolId === null && bulkBatchId === null) return undefined;
    const memberCount = Number(row.documentMemberCount);
    if (
      !Number.isSafeInteger(memberCount) ||
      memberCount < 2 ||
      memberCount > MAX_SOURCES ||
      typeof row.documentPrimarySlipNo !== "string" ||
      !row.documentPrimarySlipNo.trim()
    )
      return undefined;
    return {
      ownerUserId: validId(row.documentOwnerUserId),
      packagePoolId,
      bulkBatchId,
      primaryInboundOrderId: validId(row.documentPrimaryId),
      primarySlipNo: row.documentPrimarySlipNo,
      memberCount,
      ...(typeof row.partNumber === "string"
        ? { partNumber: row.partNumber }
        : {}),
    };
  } catch {
    return undefined;
  }
}
/** Current monthly snapshot. All candidates must fit the cap; never silently return a partial page. */
export async function loadFinancePayrollSources(
  db: FinancePayrollExecutor,
  rawInput: FinancePayrollSourceInput,
  claimed: ReadonlySet<string> = new Set()
): Promise<FinancePayrollSources> {
  const input = financePayrollSourcesInputSchema.parse(rawInput);
  const sourcePeriod = previousCommissionPeriod(input.period);
  const scope: FinancePayrollSourceScope = input.scope ?? "current";
  try {
    const { platformDb, enterpriseId } = config();
    const p = `\`${platformDb}\``;
    const start = `${sourcePeriod}-01 00:00:00`;
    const end = `${input.period}-01 00:00:00`;
    const createdRange = (alias: string) =>
      scope === "current"
        ? `${alias}.createdAt>='${start}' AND ${alias}.createdAt<'${end}'`
        : `${alias}.createdAt<'${start}'`;
    const checkedSourcePeriod = (value: string) => {
      assertCommissionSourcePeriod(input.period, value);
      if (scope === "current" ? value !== sourcePeriod : value >= sourcePeriod)
        throw new Error(
          "Source evidence is outside the requested business month range"
        );
      return value;
    };
    // One-to-one active identity ONLY. Neither names nor admin_users.userId is a fallback.
    const bindingQuery = sql.raw(`
      SELECT b.frontUserId,b.bindingVersion FROM admin_business_staff_bindings b
      INNER JOIN admin_users a ON a.id=b.adminUserId AND a.status='active'
      INNER JOIN ${p}.users u ON u.id=b.frontUserId AND u.loginDisabled=0
      INNER JOIN ${p}.enterprise_members em ON em.userId=b.frontUserId
        AND em.enterpriseId=${enterpriseId} AND em.status='active'
      WHERE b.adminUserId=${input.employeeId} AND b.status='active' AND b.frontUserId IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM admin_staff_archives ar WHERE ar.adminUserId=b.adminUserId)
        AND NOT EXISTS (SELECT 1 FROM admin_business_staff_bindings duplicate_b
          WHERE duplicate_b.frontUserId=b.frontUserId AND duplicate_b.status='active' AND duplicate_b.adminUserId<>b.adminUserId)
      LIMIT 2
    `);
    const bindings = rows<{ frontUserId: number; bindingVersion: number }>(
      await db.execute(bindingQuery)
    );
    if (bindings.length !== 1)
      return unavailablePayrollSources(
        input,
        "该员工缺少唯一有效的前台业务员工绑定，不能按姓名或后台账号推测提成"
      );
    const frontUserId = validId(bindings[0].frontUserId);
    const bindingVersion = Number(bindings[0].bindingVersion);
    if (
      !Number.isSafeInteger(bindingVersion) ||
      bindingVersion < 1 ||
      bindingVersion > 4294967295
    )
      throw new Error("Invalid binding version");
    // Each item has its own actual shipment sum joined to a real header. Reservation != shipment.
    const orderItems = (orderAlias: string) => `COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT(
      'id',i.id,'lineAmount',CAST(i.lineAmount AS CHAR),'orderedQty',i.orderedQty,'shippedQty',
      (SELECT COALESCE(SUM(si.qty),0) FROM ${p}.crm_sales_order_shipment_items si
       INNER JOIN ${p}.crm_sales_order_shipments sh ON sh.id=si.shipmentId AND sh.enterpriseId=si.enterpriseId AND sh.orderId=si.orderId
       WHERE si.enterpriseId=i.enterpriseId AND si.orderId=i.orderId AND si.orderItemId=i.id)))
      FROM ${p}.crm_sales_order_items i WHERE i.enterpriseId=${orderAlias}.enterpriseId AND i.orderId=${orderAlias}.id),JSON_ARRAY())`;
    const paidAmount = (orderAlias: string) => `(SELECT CAST(COALESCE(SUM(pay.amount),0) AS CHAR)
      FROM ${p}.crm_sales_order_payments pay WHERE pay.enterpriseId=${orderAlias}.enterpriseId
      AND pay.orderId=${orderAlias}.id AND pay.method IN ('bank','cash'))`;
    const salesEvidence = (procurement = false) => `
      o.id,o.orderNumber,o.customerName,CAST(o.totalAmount AS CHAR) AS totalAmount,
      DATE_FORMAT(o.createdAt,'%Y-%m') AS sourcePeriod,
      o.salesTaxMode,CAST(o.salesExpenses AS CHAR) AS salesExpenses,o.profitPolicyVersion,
      ${paidAmount("o")} AS bankCashPaidAmount,${orderItems("o")} AS orderItems,
      COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('id',a.id,'action',a.action,'policyVersion',a.policyVersion,
        'financialSnapshot',a.financialSnapshot)) FROM ${p}.crm_sales_order_audits a
        WHERE a.enterpriseId=o.enterpriseId AND a.orderId=o.id
        AND a.action IN (${PAYROLL_FINANCIAL_AUDIT_ACTIONS.map(action => `'${action}'`).join(",")})
        AND a.policyVersion=o.profitPolicyVersion),JSON_ARRAY()) AS audits,
      COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('orderItemId',r.orderItemId,'lotId',r.lotId,
        'enterpriseId',r.enterpriseId,'ownerUserId',r.ownerUserId,
        'qty',r.qty,'releasedQty',r.releasedQty,'consumedQty',r.consumedQty))
        FROM ${p}.company_stock_reservations r WHERE r.enterpriseId=o.enterpriseId
        ${procurement ? "" : "AND r.ownerUserId=e.crmDataOwnerUserId"} AND r.orderId=o.id),JSON_ARRAY()) AS currentAllocations,
      COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('lotId',l.id,'unitCostTaxIncluded',CAST(l.unitCostTaxIncluded AS CHAR),
        'unitCostTaxExcluded',CAST(l.unitCostTaxExcluded AS CHAR),'verified',l.verified,'reversedAt',l.reversedAt,
        'enterpriseId',l.enterpriseId,'ownerUserId',l.ownerUserId,'inboundOrderId',l.inboundOrderId,
        'inboundEnterpriseId',io.enterpriseId,'inboundOwnerMember',EXISTS
          (SELECT 1 FROM ${p}.enterprise_members owner_em WHERE owner_em.enterpriseId=o.enterpriseId
            AND owner_em.userId=io.userId AND owner_em.status='active'),
        'packagePoolId',io.packagePoolId,'inboundStatus',io.status))
        FROM ${p}.company_stock_lots l INNER JOIN ${p}.inbound_orders io ON io.id=l.inboundOrderId AND io.userId=l.ownerUserId
        WHERE l.enterpriseId=o.enterpriseId ${procurement ? "" : "AND l.ownerUserId=e.crmDataOwnerUserId"}
        AND EXISTS (SELECT 1 FROM ${p}.company_stock_reservations r WHERE r.enterpriseId=o.enterpriseId
          ${procurement ? "" : "AND r.ownerUserId=l.ownerUserId"} AND r.orderId=o.id AND r.lotId=l.id)),JSON_ARRAY()) AS currentLotCosts,
      EXISTS (SELECT 1 FROM ${p}.crm_sales_order_items pi WHERE pi.enterpriseId=o.enterpriseId AND pi.orderId=o.id AND (
        EXISTS (SELECT 1 FROM ${p}.inbound_orders io WHERE io.userId=e.crmDataOwnerUserId AND io.packagePoolId IS NOT NULL
          AND (pi.inboundOrderId=io.id OR (pi.inboundOrderId IS NULL AND pi.inboundSlipNo=io.slipNo)))
        OR EXISTS (SELECT 1 FROM ${p}.company_stock_reservations r INNER JOIN ${p}.company_stock_lots l
          ON l.id=r.lotId AND l.enterpriseId=r.enterpriseId AND l.ownerUserId=r.ownerUserId
          INNER JOIN ${p}.inbound_orders io ON io.id=l.inboundOrderId AND io.userId=l.ownerUserId
          WHERE r.enterpriseId=o.enterpriseId AND r.ownerUserId=e.crmDataOwnerUserId AND r.orderId=o.id
            AND r.orderItemId=pi.id AND r.qty>r.releasedQty AND io.packagePoolId IS NOT NULL))) AS packageRelated`;
    const salesRows = rows<SalesRow>(
      await db.execute(
        sql.raw(`
      SELECT ${salesEvidence()}
      FROM ${p}.crm_sales_orders o INNER JOIN ${p}.enterprises e ON e.id=o.enterpriseId
      WHERE o.enterpriseId=${enterpriseId} AND o.createdByUserId=${frontUserId}
        AND o.status='confirmed' AND o.currency='CNY' AND ${createdRange("o")}
      ORDER BY o.id LIMIT ${MAX_SOURCES + 1}
    `)
      )
    );
    if (salesRows.length > MAX_SOURCES)
      return unavailablePayrollSources(
        input,
        "所选业务月份范围来源超过安全上限，未返回截断结果，请缩小业务范围后重试"
      );
    // Procurement has real buyer ownership and the same creation-month boundary.
    const procurementRows = rows<ProcurementRow>(
      await db.execute(
        sql.raw(`
      SELECT io.id,io.slipNo,io.supplierName,COALESCE(io.actualQty,io.qty) AS qty,
        DATE_FORMAT(io.createdAt,'%Y-%m') AS sourcePeriod,
        ipo.enterpriseId,ipo.buyerUserId,
        io.userId AS documentOwnerUserId,io.packagePoolId AS documentPackagePoolId,
        io.bulkBatchId AS documentBulkBatchId,io.partNumber,
        document_head.id AS documentPrimaryId,document_head.slipNo AS documentPrimarySlipNo,
        (SELECT COUNT(*) FROM ${p}.inbound_orders document_member
          WHERE document_member.userId=io.userId AND document_member.enterpriseId <=> io.enterpriseId
            AND document_member.status IN ('received','in_transit')
            AND ((io.packagePoolId IS NOT NULL AND document_member.packagePoolId=io.packagePoolId)
              OR (io.packagePoolId IS NULL AND io.bulkBatchId IS NOT NULL
                AND document_member.packagePoolId IS NULL AND document_member.bulkBatchId=io.bulkBatchId))) AS documentMemberCount,
        COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('id',so.id))
          FROM ${p}.crm_sales_orders so WHERE so.enterpriseId=${enterpriseId} AND so.status='confirmed' AND so.currency='CNY'
          AND (EXISTS (SELECT 1 FROM ${p}.company_stock_reservations r INNER JOIN ${p}.company_stock_lots l
            ON l.id=r.lotId AND l.enterpriseId=r.enterpriseId AND l.ownerUserId=r.ownerUserId
            WHERE r.enterpriseId=so.enterpriseId AND r.ownerUserId=ipo.ownerUserId AND r.orderId=so.id
              AND r.qty>r.releasedQty AND l.inboundOrderId=io.id)
          OR EXISTS (SELECT 1 FROM ${p}.crm_sales_order_items i WHERE i.enterpriseId=so.enterpriseId AND i.orderId=so.id
            AND (i.inboundOrderId=io.id OR (i.inboundOrderId IS NULL AND i.inboundSlipNo=io.slipNo))))),JSON_ARRAY()) AS linkedSales
      FROM ${p}.inbound_orders io INNER JOIN ${p}.inbound_procurement_owners ipo
        ON ipo.inboundOrderId=io.id AND ipo.enterpriseId=${enterpriseId} AND ipo.ownerUserId=io.userId
      LEFT JOIN ${p}.inbound_package_pools document_pool ON document_pool.id=io.packagePoolId
        AND document_pool.enterpriseId=${enterpriseId} AND document_pool.ownerUserId=io.userId
      LEFT JOIN ${p}.inbound_orders document_head ON document_head.id=CASE
        WHEN io.packagePoolId IS NOT NULL THEN document_pool.primaryInboundOrderId
        WHEN io.bulkBatchId IS NOT NULL THEN (SELECT bulk_main.id FROM ${p}.inbound_orders bulk_main
          WHERE bulk_main.userId=io.userId AND bulk_main.enterpriseId <=> io.enterpriseId
            AND bulk_main.bulkBatchId=io.bulkBatchId AND bulk_main.packagePoolId IS NULL
            AND bulk_main.status IN ('received','in_transit')
          ORDER BY bulk_main.bulkSourceRow IS NULL,bulk_main.bulkSourceRow,bulk_main.id LIMIT 1)
        ELSE NULL END
        AND document_head.userId=io.userId AND document_head.enterpriseId <=> io.enterpriseId
        AND document_head.packagePoolId <=> io.packagePoolId AND document_head.bulkBatchId <=> io.bulkBatchId
        AND document_head.status IN ('received','in_transit')
      WHERE ipo.buyerUserId=${frontUserId} AND io.status IN ('received','in_transit')
        AND (io.enterpriseId=${enterpriseId} OR (io.enterpriseId IS NULL AND EXISTS
          (SELECT 1 FROM ${p}.enterprise_members owner_em WHERE owner_em.enterpriseId=${enterpriseId}
            AND owner_em.userId=io.userId AND owner_em.status='active')))
        AND ${createdRange("io")}
      ORDER BY io.id LIMIT ${MAX_SOURCES + 1}
    `)
      )
    );
    if (procurementRows.length + salesRows.length > MAX_SOURCES)
      return unavailablePayrollSources(
        input,
        "所选业务月份范围来源超过安全上限，未返回截断结果"
      );
    const linkedIds = new Set<number>(),
      links = new Map<ProcurementRow, number[]>();
    for (const row of procurementRows) {
      try {
        const ids = jsonArray(row.linkedSales).map(link => validId(link.id));
        if (new Set(ids).size !== ids.length) continue;
        links.set(row, ids);
        ids.forEach(id => linkedIds.add(id));
      } catch {
        /* Invalid linkage is reported per procurement item below. */
      }
    }
    if (linkedIds.size > MAX_SOURCES)
      throw new Error("Linked sales exceed evidence limit");
    const associatedSales = new Map<number, PayrollProcurementSalesCalculation>();
    if (linkedIds.size) {
      const proof = rows<PayrollProcurementSalesEvidence>(
        await db.execute(
          sql.raw(`
        SELECT /* payroll_procurement_linked_sales */ ${salesEvidence(true)},
          o.enterpriseId,e.crmDataOwnerUserId AS ownerUserId,
          COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('id',si.id,'orderItemId',si.orderItemId,
            'shipmentId',si.shipmentId,'headerId',sh.id,'lotId',si.lotId,'qty',si.qty))
            FROM ${p}.crm_sales_order_shipment_items si LEFT JOIN ${p}.crm_sales_order_shipments sh
              ON sh.id=si.shipmentId AND sh.enterpriseId=si.enterpriseId AND sh.orderId=si.orderId
            WHERE si.enterpriseId=o.enterpriseId AND si.orderId=o.id),JSON_ARRAY()) AS procurementShipments
        FROM ${p}.crm_sales_orders o INNER JOIN ${p}.enterprises e ON e.id=o.enterpriseId
        WHERE o.enterpriseId=${enterpriseId} AND o.id IN (${[...linkedIds].sort((a, b) => a - b).join(",")})
          AND o.status='confirmed' AND o.currency='CNY'
        ORDER BY o.id LIMIT ${MAX_SOURCES + 1}
      `)
        )
      );
      if (proof.length > MAX_SOURCES)
        throw new Error("Linked sales exceed evidence limit");
      for (const sale of proof) {
        const id = validId(sale.id);
        if (
          !linkedIds.has(id) ||
          associatedSales.has(id) ||
          validId(sale.enterpriseId) !== enterpriseId
        )
          throw new Error("Invalid linked sale identity");
        associatedSales.set(id, calculatePayrollProcurementSalesEvidence(sale));
      }
    }
    const items: FinancePayrollSourceItem[] = salesRows.map(row => {
      const orderId = validId(row.id),
        key = payrollSourceKey("sales", enterpriseId, orderId);
      if (typeof row.orderNumber !== "string" || !row.orderNumber.trim())
        throw new Error("Missing sales number");
      return {
        key,
        kind: "sales",
        enterpriseId,
        orderId,
        orderNo: row.orderNumber,
        sourcePeriod: checkedSourcePeriod(row.sourcePeriod),
        party: row.customerName ?? "",
        ...calculatePayrollSalesEvidence(row),
        ...(claimed.has(key) ? { claimed: true } : {}),
      };
    });
    for (const row of procurementRows) {
      const orderId = validId(row.id),
        key = payrollSourceKey("procurement", enterpriseId, orderId);
      if (typeof row.slipNo !== "string" || !row.slipNo.trim())
        throw new Error("Missing procurement number");
      const ids = links.get(row),
        evidence = ids?.map(id => associatedSales.get(id));
      let paid = false,
        shipped = false,
        amountCents: number | null = null,
        policyVersion: string | null = null;
      let reason = !ids
        ? "invalid_procurement_linkage"
        : !ids.length
          ? "missing_procurement_sales"
          : "missing_linked_sales_evidence";
      let financialAuditId: number | undefined;
      if (evidence?.length && evidence.every(sale => sale !== undefined)) {
        const sales = evidence as PayrollProcurementSalesCalculation[];
        paid = sales.every(sale => sale.paid);
        const shares = sales.map(sale => sale.shares.get(orderId));
        const qty = Number(row.qty),
          shippedQty = shares.reduce((n, share) => n + (share?.quantity ?? 0), 0);
        shipped =
          sales.every(sale => sale.shipped) &&
          shares.every(share => share !== undefined) &&
          Number.isSafeInteger(qty) &&
          qty > 0 &&
          Number.isSafeInteger(shippedQty) &&
          shippedQty === qty;
        const failed = sales.find(
          sale => sale.amountCents === null || !sale.ruleReady
        );
        reason = failed?.reason ?? "incomplete_procurement_mapping";
        if (!failed) {
          const owner = Number(row.documentOwnerUserId);
          if (
            Number(row.enterpriseId) !== enterpriseId ||
            Number(row.buyerUserId) !== frontUserId ||
            !Number.isSafeInteger(owner) ||
            owner <= 0 ||
            shares.some(share => share?.ownerUserId !== owner)
          )
            reason = "procurement_owner_mismatch";
          else if (!shipped) reason = "procurement_actual_shipment_pending";
          else {
            const total = shares.reduce(
              (n, share) => n + BigInt(share!.amountCents),
              0n
            );
            if (total > BigInt(MONEY_LIMIT))
              throw new Error("Procurement commission exceeds money limit");
            amountCents = Number(total);
            policyVersion = sales[0].policyVersion;
            const audits = new Set(sales.map(sale => sale.financialAuditId));
            if (audits.size === 1) financialAuditId = sales[0].financialAuditId;
            reason = "ready";
          }
        }
      }
      const document = procurementDocument(row);
      items.push({
        key,
        kind: "procurement",
        enterpriseId,
        orderId,
        orderNo: row.slipNo,
        sourcePeriod: checkedSourcePeriod(row.sourcePeriod),
        party: row.supplierName ?? "",
        amountCents,
        policyVersion,
        paid,
        shipped,
        ruleReady: amountCents !== null,
        reason,
        ...(financialAuditId !== undefined ? { financialAuditId } : {}),
        ...(claimed.has(key) ? { claimed: true } : {}),
        ...(document ? { procurementDocument: document } : {}),
      });
    }
    if (new Set(items.map(i => i.key)).size !== items.length)
      throw new Error("Duplicate source evidence");
    const total = items.reduce(
      (sum, i) => sum + BigInt(i.claimed ? 0 : (i.amountCents ?? 0)),
      0n
    );
    if (total > BigInt(MONEY_LIMIT))
      throw new Error("Payroll sources exceed safe money limit");
    const latestBinding = rows<{ frontUserId: number; bindingVersion: number }>(
      await db.execute(bindingQuery)
    );
    if (
      latestBinding.length !== 1 ||
      Number(latestBinding[0].frontUserId) !== frontUserId ||
      Number(latestBinding[0].bindingVersion) !== bindingVersion
    )
      return unavailablePayrollSources(
        input,
        "员工业务绑定在读取期间已变化，请刷新重试"
      );
    return {
      status: "available",
      ...input,
      sourcePeriod,
      scope,
      items,
      totalCents: Number(total),
    };
  } catch {
    // No SQL error/schema detail or other employees' payroll leaks to RPC clients.
    return unavailablePayrollSources(input);
  }
}
