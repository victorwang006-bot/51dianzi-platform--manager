import { sql, type SQL } from "drizzle-orm";
import {
  MONEY_LIMIT,
  financePayrollSourcesInputSchema,
  type FinancePayrollSources,
  type FinancePayrollSourceItem,
} from "../shared/financeEquity";
import { calculatePayrollSalesEvidence, payrollMicro, type PayrollSalesEvidence } from "./financePayrollCalculation";

/** Inject the existing FinanceDatabase/transaction. Never import db/businessAccess/auth services. */
export interface FinancePayrollExecutor { execute(query: SQL): Promise<unknown> }
export interface FinancePayrollSourceInput { period: string; employeeId: number }
const MAX_SOURCES = 2000;
const MAX_EVIDENCE_BYTES = 8 * 1024 * 1024;
function rows<T>(result: unknown): T[] {
  if (!Array.isArray(result)) throw new Error("Invalid payroll source response");
  const value = Array.isArray(result[0]) ? result[0] : result;
  if (!value.every((row: unknown) => row !== null && typeof row === "object" && !Array.isArray(row)))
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
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw new Error("Invalid source id");
  return id;
}
function config() {
  const platformDb = (process.env.PLATFORM_DB_NAME ?? "dianzi51").trim();
  if (!/^[A-Za-z0-9_]+$/.test(platformDb)) throw new Error("Invalid platform database identifier");
  const enterpriseId = validId(process.env.FINANCE_AUTO_SYNC_ENTERPRISE_ID ?? "1");
  return { platformDb, enterpriseId };
}
export function payrollSourceKey(kind: "sales" | "procurement", enterpriseId: number, orderId: number): string {
  return `${kind}:${validId(enterpriseId)}:${validId(orderId)}`;
}
export function unavailablePayrollSources(input: FinancePayrollSourceInput, reason = "提成来源暂不可用，请稍后重试；现有工资未更改"): FinancePayrollSources {
  return { status: "unavailable", ...input, items: [], totalCents: 0, reason };
}
interface SalesRow extends PayrollSalesEvidence {
  id: number; orderNumber: string; customerName: string | null;
}
interface ProcurementRow {
  id: number; slipNo: string; supplierName: string | null;
  qty: number | string | null; linkedSales: unknown;
}
/** Current monthly snapshot. All candidates must fit the cap; never silently return a partial page. */
export async function loadFinancePayrollSources(
  db: FinancePayrollExecutor,
  rawInput: FinancePayrollSourceInput,
  claimed: ReadonlySet<string> = new Set()
): Promise<FinancePayrollSources> {
  const input = financePayrollSourcesInputSchema.parse(rawInput);
  try {
    const { platformDb, enterpriseId } = config();
    const p = `\`${platformDb}\``;
    const [year, month] = input.period.split("-").map(Number);
    const start = `${input.period}-01 00:00:00`;
    const end = `${month === 12 ? year + 1 : year}-${String(month === 12 ? 1 : month + 1).padStart(2, "0")}-01 00:00:00`;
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
    const bindings = rows<{ frontUserId: number; bindingVersion: number }>(await db.execute(bindingQuery));
    if (bindings.length !== 1)
      return unavailablePayrollSources(input, "该员工缺少唯一有效的前台业务员工绑定，不能按姓名或后台账号推测提成");
    const frontUserId = validId(bindings[0].frontUserId);
    const bindingVersion = Number(bindings[0].bindingVersion);
    if (!Number.isSafeInteger(bindingVersion) || bindingVersion < 1 || bindingVersion > 4294967295)
      throw new Error("Invalid binding version");
    // Each item has its own actual shipment sum joined to a real header. Reservation != shipment.
    const orderItems = (orderAlias: string) => `COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT(
      'id', i.id, 'orderedQty', i.orderedQty, 'shippedQty',
      (SELECT COALESCE(SUM(si.qty),0) FROM ${p}.crm_sales_order_shipment_items si
       INNER JOIN ${p}.crm_sales_order_shipments sh ON sh.id=si.shipmentId AND sh.enterpriseId=si.enterpriseId AND sh.orderId=si.orderId
       WHERE si.enterpriseId=i.enterpriseId AND si.orderId=i.orderId AND si.orderItemId=i.id)))
      FROM ${p}.crm_sales_order_items i WHERE i.enterpriseId=${orderAlias}.enterpriseId AND i.orderId=${orderAlias}.id),JSON_ARRAY())`;
    const paidAmount = (orderAlias: string) => `(SELECT CAST(COALESCE(SUM(pay.amount),0) AS CHAR)
      FROM ${p}.crm_sales_order_payments pay WHERE pay.enterpriseId=${orderAlias}.enterpriseId
      AND pay.orderId=${orderAlias}.id AND pay.method IN ('bank','cash'))`;
    const salesRows = rows<SalesRow>(await db.execute(sql.raw(`
      SELECT o.id,o.orderNumber,o.customerName,CAST(o.totalAmount AS CHAR) AS totalAmount,
        o.salesTaxMode,CAST(o.salesExpenses AS CHAR) AS salesExpenses,o.profitPolicyVersion,
        ${paidAmount("o")} AS bankCashPaidAmount,${orderItems("o")} AS orderItems,
        COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('id',a.id,'action',a.action,'policyVersion',a.policyVersion,
          'financialSnapshot',a.financialSnapshot)) FROM ${p}.crm_sales_order_audits a
          WHERE a.enterpriseId=o.enterpriseId AND a.orderId=o.id
          AND a.action IN ('created','stock_allocated','payment','expenses')
          AND a.policyVersion=o.profitPolicyVersion),JSON_ARRAY()) AS audits,
        COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('orderItemId',r.orderItemId,'lotId',r.lotId,
          'qty',r.qty,'releasedQty',r.releasedQty,'consumedQty',r.consumedQty))
          FROM ${p}.company_stock_reservations r WHERE r.enterpriseId=o.enterpriseId
          AND r.ownerUserId=e.crmDataOwnerUserId AND r.orderId=o.id),JSON_ARRAY()) AS currentAllocations,
        COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('lotId',l.id,'unitCostTaxIncluded',CAST(l.unitCostTaxIncluded AS CHAR),
          'unitCostTaxExcluded',CAST(l.unitCostTaxExcluded AS CHAR),'verified',l.verified,'reversedAt',l.reversedAt,
          'packagePoolId',io.packagePoolId,'inboundStatus',io.status))
          FROM ${p}.company_stock_lots l INNER JOIN ${p}.inbound_orders io ON io.id=l.inboundOrderId AND io.userId=l.ownerUserId
          WHERE l.enterpriseId=o.enterpriseId AND l.ownerUserId=e.crmDataOwnerUserId
          AND EXISTS (SELECT 1 FROM ${p}.company_stock_reservations r WHERE r.enterpriseId=o.enterpriseId
            AND r.ownerUserId=l.ownerUserId AND r.orderId=o.id AND r.lotId=l.id)),JSON_ARRAY()) AS currentLotCosts,
        EXISTS (SELECT 1 FROM ${p}.crm_sales_order_items pi WHERE pi.enterpriseId=o.enterpriseId AND pi.orderId=o.id AND (
          EXISTS (SELECT 1 FROM ${p}.inbound_orders io WHERE io.userId=e.crmDataOwnerUserId AND io.packagePoolId IS NOT NULL
            AND (pi.inboundOrderId=io.id OR (pi.inboundOrderId IS NULL AND pi.inboundSlipNo=io.slipNo)))
          OR EXISTS (SELECT 1 FROM ${p}.company_stock_reservations r INNER JOIN ${p}.company_stock_lots l
            ON l.id=r.lotId AND l.enterpriseId=r.enterpriseId AND l.ownerUserId=r.ownerUserId
            INNER JOIN ${p}.inbound_orders io ON io.id=l.inboundOrderId AND io.userId=l.ownerUserId
            WHERE r.enterpriseId=o.enterpriseId AND r.ownerUserId=e.crmDataOwnerUserId AND r.orderId=o.id
              AND r.orderItemId=pi.id AND r.qty>r.releasedQty AND io.packagePoolId IS NOT NULL))) AS packageRelated
      FROM ${p}.crm_sales_orders o INNER JOIN ${p}.enterprises e ON e.id=o.enterpriseId
      WHERE o.enterpriseId=${enterpriseId} AND o.createdByUserId=${frontUserId}
        AND o.status='confirmed' AND o.currency='CNY' AND o.createdAt>='${start}' AND o.createdAt<'${end}'
      ORDER BY o.id LIMIT ${MAX_SOURCES + 1}
    `)));
    if (salesRows.length > MAX_SOURCES) return unavailablePayrollSources(input, "当月来源超过安全上限，未返回截断结果，请缩小业务范围后重试");
    // Procurement has real buyer ownership and the same creation-month boundary.
    // Unknown procurement rates are intentionally never mapped to a sales rate.
    const procurementRows = rows<ProcurementRow>(await db.execute(sql.raw(`
      SELECT io.id,io.slipNo,io.supplierName,COALESCE(io.actualQty,io.qty) AS qty,
        COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('id',so.id,'totalAmount',CAST(so.totalAmount AS CHAR),
          'bankCashPaidAmount',${paidAmount("so")},'orderItems',${orderItems("so")},
          'shippedInboundQty',(SELECT COALESCE(SUM(si.qty),0) FROM ${p}.crm_sales_order_shipment_items si
            INNER JOIN ${p}.crm_sales_order_shipments sh ON sh.id=si.shipmentId AND sh.enterpriseId=si.enterpriseId AND sh.orderId=si.orderId
            INNER JOIN ${p}.company_stock_lots l ON l.id=si.lotId AND l.enterpriseId=si.enterpriseId AND l.ownerUserId=ipo.ownerUserId
            WHERE si.enterpriseId=so.enterpriseId AND si.orderId=so.id AND l.inboundOrderId=io.id)))
          FROM ${p}.crm_sales_orders so WHERE so.enterpriseId=${enterpriseId} AND so.status='confirmed' AND so.currency='CNY'
          AND (EXISTS (SELECT 1 FROM ${p}.company_stock_reservations r INNER JOIN ${p}.company_stock_lots l
            ON l.id=r.lotId AND l.enterpriseId=r.enterpriseId AND l.ownerUserId=r.ownerUserId
            WHERE r.enterpriseId=so.enterpriseId AND r.ownerUserId=ipo.ownerUserId AND r.orderId=so.id
              AND r.qty>r.releasedQty AND l.inboundOrderId=io.id)
          OR EXISTS (SELECT 1 FROM ${p}.crm_sales_order_items i WHERE i.enterpriseId=so.enterpriseId AND i.orderId=so.id
            AND (i.inboundOrderId=io.id OR (i.inboundOrderId IS NULL AND i.inboundSlipNo=io.slipNo))))),JSON_ARRAY()) AS linkedSales
      FROM ${p}.inbound_orders io INNER JOIN ${p}.inbound_procurement_owners ipo
        ON ipo.inboundOrderId=io.id AND ipo.enterpriseId=${enterpriseId} AND ipo.ownerUserId=io.userId
      WHERE ipo.buyerUserId=${frontUserId} AND io.status IN ('received','in_transit')
        AND (io.enterpriseId=${enterpriseId} OR (io.enterpriseId IS NULL AND EXISTS
          (SELECT 1 FROM ${p}.enterprise_members owner_em WHERE owner_em.enterpriseId=${enterpriseId}
            AND owner_em.userId=io.userId AND owner_em.status='active')))
        AND io.createdAt>='${start}' AND io.createdAt<'${end}'
      ORDER BY io.id LIMIT ${MAX_SOURCES + 1}
    `)));
    if (procurementRows.length + salesRows.length > MAX_SOURCES)
      return unavailablePayrollSources(input, "当月来源超过安全上限，未返回截断结果");
    const items: FinancePayrollSourceItem[] = salesRows.map(row => {
      const orderId = validId(row.id), key = payrollSourceKey("sales", enterpriseId, orderId);
      if (typeof row.orderNumber !== "string" || !row.orderNumber.trim()) throw new Error("Missing sales number");
      return { key, kind: "sales", enterpriseId, orderId, orderNo: row.orderNumber,
        party: row.customerName ?? "", ...calculatePayrollSalesEvidence(row), ...(claimed.has(key) ? { claimed: true } : {}) };
    });
    for (const row of procurementRows) {
      const orderId = validId(row.id), key = payrollSourceKey("procurement", enterpriseId, orderId);
      if (typeof row.slipNo !== "string" || !row.slipNo.trim()) throw new Error("Missing procurement number");
      let paid = false, shipped = false;
      try {
        const linked = jsonArray(row.linkedSales);
        paid = linked.length > 0 && linked.every(s => payrollMicro(s.totalAmount) > 0n &&
          payrollMicro(s.bankCashPaidAmount) >= payrollMicro(s.totalAmount));
        const qty = Number(row.qty);
        const shippedQty = linked.reduce((n, s) => {
          const q = Number(s.shippedInboundQty);
          if (!Number.isSafeInteger(q) || q < 0) throw new Error("Invalid shipment evidence");
          return n + q;
        }, 0);
        shipped = linked.length > 0 && Number.isSafeInteger(qty) && qty > 0 && shippedQty === qty &&
          linked.every(s => { const lines = jsonArray(s.orderItems); return lines.length > 0 && lines.every(i =>
            Number.isSafeInteger(Number(i.orderedQty)) && Number(i.orderedQty) > 0 && Number(i.shippedQty) === Number(i.orderedQty)); });
      } catch { /* Missing linkage is pending, never an invented ready state. */ }
      items.push({ key, kind: "procurement", enterpriseId, orderId, orderNo: row.slipNo,
        party: row.supplierName ?? "", amountCents: null, policyVersion: null, paid, shipped,
        ruleReady: false, reason: "procurement_policy_pending", ...(claimed.has(key) ? { claimed: true } : {}) });
    }
    if (new Set(items.map(i => i.key)).size !== items.length) throw new Error("Duplicate source evidence");
    const total = items.reduce((sum, i) => sum + BigInt(i.claimed ? 0 : i.amountCents ?? 0), 0n);
    if (total > BigInt(MONEY_LIMIT)) throw new Error("Payroll sources exceed safe money limit");
    const latestBinding = rows<{ frontUserId: number; bindingVersion: number }>(await db.execute(bindingQuery));
    if (latestBinding.length !== 1 || Number(latestBinding[0].frontUserId) !== frontUserId ||
        Number(latestBinding[0].bindingVersion) !== bindingVersion)
      return unavailablePayrollSources(input, "员工业务绑定在读取期间已变化，请刷新重试");
    return { status: "available", ...input, items, totalCents: Number(total) };
  } catch {
    // No SQL error/schema detail or other employees' payroll leaks to RPC clients.
    return unavailablePayrollSources(input);
  }
}
