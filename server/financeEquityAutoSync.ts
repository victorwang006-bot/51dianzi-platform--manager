import { sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import {
  MONEY_LIMIT,
  type FinanceAutoEntry,
  type FinanceAutoSyncSummary,
  type FinanceEquityWorkspace,
  type FinanceProfit,
} from "../shared/financeEquity";

const SAFE_DB_IDENT = /^[A-Za-z0-9_]+$/;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface RawBusinessOrderRow {
  id: number;
  orderNumber: string;
  customerName: string | null;
  status: string;
  totalAmount: string | number | null;
  period: string;
}

export interface RawBusinessPaymentRow {
  orderId: number;
  amount: string | number | null;
  paidDate: string | null;
  paidPeriod: string | null;
  orderStatus?: string | null;
}

export interface RawMallOrderRow {
  id: number;
  orderNo: string;
  sellerName: string | null;
  receiver: string | null;
  status: string;
  totalAmount: string | number | null;
  refundedAmount: string | number | null;
  period: string;
  paidDate: string | null;
  paidPeriod: string | null;
}

export interface RawInboundOrderRow {
  id: number;
  slipNo: string;
  status: string;
  partNumber: string | null;
  supplierName: string | null;
  qty: number | string | null;
  actualQty: number | string | null;
  unitCost: string | number | null;
  unitCostTaxIncluded: string | number | null;
  costTotal: string | number | null;
  supplierFeeTotal: string | number | null;
  extraCost: string | number | null;
  packagePoolId: number | null;
  poolCode: string | null;
  packageTotalTaxIncluded: string | number | null;
  primaryInboundOrderId: number | null;
  poolSupplierName: string | null;
  period: string;
}

export interface RawInboundPaymentRow {
  inboundOrderId: number;
  packagePoolId: number | null;
  amount: string | number | null;
  paidDate: string | null;
  paidPeriod: string | null;
  orderStatus?: string | null;
}

export interface FinanceAutoLedger {
  year: number;
  summary: FinanceAutoSyncSummary;
  entries: FinanceAutoEntry[];
  incomeByPeriod: Record<string, number>;
  procurementByPeriod: Record<string, number>;
  cashInByPeriod: Record<string, number>;
  cashOutByPeriod: Record<string, number>;
  totalIncomeCents: number;
  totalProcurementCents: number;
  totalCashInCents: number;
  totalCashOutCents: number;
}

function clampMoney(value: bigint): number {
  if (value > BigInt(MONEY_LIMIT)) return MONEY_LIMIT;
  if (value < -BigInt(MONEY_LIMIT)) return -MONEY_LIMIT;
  return Number(value);
}

/** Exact decimal-to-cents parser using BigInt with half-up rounding; never uses floating-point multiplication. */
export function decimalToCents(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  const text = String(raw).trim();
  if (!text) return 0;
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return 0;
  const negative = match[1] === "-";
  const whole = BigInt(match[2]);
  const frac = match[3] ?? "";
  const padded = frac.padEnd(3, "0");
  let cents = whole * 100n + BigInt(padded.slice(0, 2));
  if (Number(padded[2]) >= 5) cents += 1n;
  if (negative) cents = -cents;
  return clampMoney(cents < 0n ? 0n : cents);
}

/** Exact qty * unitCost to integer cents using scaled BigInt half-up rounding. */
export function decimalProductToCents(
  rawQty: unknown,
  rawUnitCost: unknown
): number {
  if (rawQty === null || rawQty === undefined) return 0;
  if (rawUnitCost === null || rawUnitCost === undefined) return 0;
  const qtyText = String(rawQty).trim();
  const unitText = String(rawUnitCost).trim();
  const qm = /^(\d+)(?:\.(\d+))?$/.exec(qtyText);
  const um = /^(\d+)(?:\.(\d+))?$/.exec(unitText);
  if (!qm || !um) return 0;
  const qScale = (qm[2] ?? "").length;
  const uScale = (um[2] ?? "").length;
  const qInt = BigInt(`${qm[1]}${qm[2] ?? ""}`);
  const uInt = BigInt(`${um[1]}${um[2] ?? ""}`);
  const totalScale = qScale + uScale;
  const numerator = qInt * uInt * 100n;
  if (totalScale === 0) return clampMoney(numerator);
  const divisor = 10n ** BigInt(totalScale);
  const rounded = (numerator + divisor / 2n) / divisor;
  return clampMoney(rounded);
}

function addBucket(
  target: Record<string, number>,
  period: string,
  cents: number
): void {
  if (!PERIOD_RE.test(period) || cents <= 0) return;
  target[period] = clampMoney(BigInt(target[period] ?? 0) + BigInt(cents));
}

function validPeriod(raw: unknown, year: number): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!PERIOD_RE.test(s) || Number(s.slice(0, 4)) !== year) return null;
  return s;
}

function validDate(raw: unknown): string | undefined {
  const s = typeof raw === "string" ? raw.trim() : "";
  return DATE_RE.test(s) ? s : undefined;
}

function statusLabel(
  source: FinanceAutoEntry["source"],
  status: string
): string {
  if (source === "business_order") {
    return status === "confirmed" ? "已确认" : status;
  }
  if (source === "mall_order") {
    if (status === "paid") return "已支付";
    if (status === "shipped") return "已发货";
    if (status === "done") return "已完成";
    return status;
  }
  if (status === "received") return "已入库";
  if (status === "in_transit") return "在途";
  return status;
}

/** Pure aggregator for Business Sales Orders + Mall Orders + Procurement Inbound Orders. */
export function buildFinanceAutoLedger(params: {
  year: number;
  businessOrders: RawBusinessOrderRow[];
  businessPayments: RawBusinessPaymentRow[];
  mallOrders: RawMallOrderRow[];
  inboundOrders: RawInboundOrderRow[];
  inboundPayments: RawInboundPaymentRow[];
  syncedAt?: string;
}): FinanceAutoLedger {
  const { year } = params;
  const incomeByPeriod: Record<string, number> = {};
  const procurementByPeriod: Record<string, number> = {};
  const cashInByPeriod: Record<string, number> = {};
  const cashOutByPeriod: Record<string, number> = {};
  const entries: FinanceAutoEntry[] = [];

  // 1. Business Sales Orders (exclude cancelled)
  const validBusinessIds = new Set<number>();
  const businessPaidByOrder = new Map<
    number,
    { paidCents: number; lastDate?: string }
  >();
  for (const row of params.businessOrders) {
    if (row.status === "cancelled") continue;
    validBusinessIds.add(row.id);
  }
  let businessCashInCents = 0n;
  for (const pay of params.businessPayments) {
    const statusOk =
      pay.orderStatus != null
        ? pay.orderStatus !== "cancelled"
        : validBusinessIds.has(pay.orderId);
    if (!statusOk) continue;
    const cents = decimalToCents(pay.amount);
    if (cents <= 0) continue;
    const paidDate = validDate(pay.paidDate);
    const prev = businessPaidByOrder.get(pay.orderId) ?? { paidCents: 0 };
    prev.paidCents = clampMoney(BigInt(prev.paidCents) + BigInt(cents));
    if (paidDate && (!prev.lastDate || paidDate > prev.lastDate)) {
      prev.lastDate = paidDate;
    }
    businessPaidByOrder.set(pay.orderId, prev);
    const paidPeriod = validPeriod(pay.paidPeriod ?? paidDate?.slice(0, 7), year);
    if (paidPeriod) {
      addBucket(cashInByPeriod, paidPeriod, cents);
      businessCashInCents += BigInt(cents);
    }
  }

  let businessOrderCents = 0n;
  let businessOrderCount = 0;
  for (const row of params.businessOrders) {
    if (row.status === "cancelled") continue;
    const period = validPeriod(row.period, year);
    if (!period) continue;
    const amountCents = decimalToCents(row.totalAmount);
    businessOrderCents += BigInt(amountCents);
    businessOrderCount += 1;
    addBucket(incomeByPeriod, period, amountCents);
    const payment = businessPaidByOrder.get(row.id);
    entries.push({
      id: `auto:biz:${row.id}`,
      source: "business_order",
      kind: "income",
      period,
      orderNo: row.orderNumber || `CRM-${row.id}`,
      counterparty: (row.customerName ?? "").trim() || "业务客户",
      description: `业务订单 · ${(row.customerName ?? "").trim() || "客户"}`,
      status: statusLabel("business_order", row.status),
      amountCents,
      paidCents: payment?.paidCents ?? 0,
      ...(payment?.lastDate ? { paidDate: payment.lastDate } : {}),
    });
  }

  // 2. Mall Orders (only paid / shipped / done, deducting any succeeded refunds)
  let mallOrderCents = 0n;
  let mallOrderCount = 0;
  let mallCashInCents = 0n;
  for (const row of params.mallOrders) {
    if (
      row.status !== "paid" &&
      row.status !== "shipped" &&
      row.status !== "done"
    ) {
      continue;
    }
    const grossCents = decimalToCents(row.totalAmount);
    const refundCents = decimalToCents(row.refundedAmount);
    const netCents = grossCents > refundCents ? grossCents - refundCents : 0;
    if (netCents <= 0) continue;

    const paidDate = validDate(row.paidDate);
    const paidPeriod = validPeriod(
      row.paidPeriod ?? paidDate?.slice(0, 7) ?? row.period,
      year
    );
    if (paidPeriod) {
      addBucket(cashInByPeriod, paidPeriod, netCents);
      mallCashInCents += BigInt(netCents);
    }

    const period = validPeriod(row.period, year);
    if (!period) continue;
    mallOrderCents += BigInt(netCents);
    mallOrderCount += 1;
    addBucket(incomeByPeriod, period, netCents);
    const counterparty =
      (row.receiver ?? "").trim() || (row.sellerName ?? "").trim() || "商城买家";
    entries.push({
      id: `auto:mall:${row.id}`,
      source: "mall_order",
      kind: "income",
      period,
      orderNo: row.orderNo || `MALL-${row.id}`,
      counterparty,
      description:
        refundCents > 0
          ? `商城订单（已扣退款）· ${counterparty}`
          : `商城订单 · ${counterparty}`,
      status: statusLabel("mall_order", row.status),
      amountCents: netCents,
      paidCents: netCents,
      ...(paidDate ? { paidDate } : {}),
    });
  }

  // 3. Procurement Inbound Orders (received + in_transit, excluding cancelled; deduplicate package pools)
  const validInboundIds = new Set<number>();
  const inboundPoolById = new Map<number, number | null>();
  for (const row of params.inboundOrders) {
    if (row.status !== "received" && row.status !== "in_transit") continue;
    validInboundIds.add(row.id);
    inboundPoolById.set(row.id, row.packagePoolId);
  }

  const inboundPaidByKey = new Map<
    string,
    { paidCents: number; lastDate?: string }
  >();
  let procurementCashOutCents = 0n;
  for (const pay of params.inboundPayments) {
    const statusOk =
      pay.orderStatus != null
        ? pay.orderStatus === "received" || pay.orderStatus === "in_transit"
        : validInboundIds.has(pay.inboundOrderId);
    if (!statusOk) continue;
    const cents = decimalToCents(pay.amount);
    if (cents <= 0) continue;
    const poolId = pay.packagePoolId ?? inboundPoolById.get(pay.inboundOrderId) ?? null;
    const key = poolId !== null ? `pool:${poolId}` : `order:${pay.inboundOrderId}`;
    const paidDate = validDate(pay.paidDate);
    const prev = inboundPaidByKey.get(key) ?? { paidCents: 0 };
    prev.paidCents = clampMoney(BigInt(prev.paidCents) + BigInt(cents));
    if (paidDate && (!prev.lastDate || paidDate > prev.lastDate)) {
      prev.lastDate = paidDate;
    }
    inboundPaidByKey.set(key, prev);

    const paidPeriod = validPeriod(pay.paidPeriod ?? paidDate?.slice(0, 7), year);
    if (paidPeriod) {
      addBucket(cashOutByPeriod, paidPeriod, cents);
      procurementCashOutCents += BigInt(cents);
    }
  }

  // Group valid inbound rows into logical standalone orders and package pools
  const poolGroups = new Map<number, RawInboundOrderRow[]>();
  const standaloneRows: RawInboundOrderRow[] = [];
  for (const row of params.inboundOrders) {
    if (row.status !== "received" && row.status !== "in_transit") continue;
    if (row.packagePoolId !== null && row.packagePoolId !== undefined) {
      const list = poolGroups.get(row.packagePoolId) ?? [];
      list.push(row);
      poolGroups.set(row.packagePoolId, list);
    } else {
      standaloneRows.push(row);
    }
  }

  let procurementCents = 0n;
  let procurementCount = 0;

  for (const row of standaloneRows) {
    const period = validPeriod(row.period, year);
    if (!period) continue;
    const explicitCostTotal = decimalToCents(row.costTotal);
    let amountCents: number;
    if (explicitCostTotal > 0) {
      amountCents = explicitCostTotal;
    } else {
      const effectiveQty = row.actualQty ?? row.qty ?? 0;
      const effectiveUnit =
        decimalToCents(row.unitCostTaxIncluded) > 0
          ? row.unitCostTaxIncluded
          : row.unitCost;
      const baseCents = decimalProductToCents(effectiveQty, effectiveUnit);
      const feeCents = decimalToCents(row.supplierFeeTotal);
      const extraCents = decimalToCents(row.extraCost);
      amountCents = clampMoney(
        BigInt(baseCents) + BigInt(feeCents) + BigInt(extraCents)
      );
    }
    procurementCents += BigInt(amountCents);
    procurementCount += 1;
    addBucket(procurementByPeriod, period, amountCents);
    const payment = inboundPaidByKey.get(`order:${row.id}`);
    const supplier = (row.supplierName ?? "").trim() || "采购供应商";
    const part = (row.partNumber ?? "").trim();
    entries.push({
      id: `auto:inb:${row.id}`,
      source: "procurement_inbound",
      kind: "salesCost",
      period,
      orderNo: row.slipNo || `RK-${row.id}`,
      counterparty: supplier,
      description: part ? `${supplier} · ${part}` : `采购入库 · ${supplier}`,
      status: statusLabel("procurement_inbound", row.status),
      amountCents,
      paidCents: payment?.paidCents ?? 0,
      ...(payment?.lastDate ? { paidDate: payment.lastDate } : {}),
    });
  }

  for (const [poolId, rows] of poolGroups.entries()) {
    const primary =
      rows.find(r => r.id === r.primaryInboundOrderId) ?? rows[0];
    const period = validPeriod(primary.period, year);
    if (!period) continue;
    const poolTotal = decimalToCents(primary.packageTotalTaxIncluded);
    const primaryCostTotal = decimalToCents(primary.costTotal);
    const extraSum = rows.reduce(
      (sum, r) => sum + BigInt(decimalToCents(r.extraCost)),
      0n
    );
    const basePoolCents =
      primaryCostTotal > poolTotal ? primaryCostTotal : poolTotal;
    const amountCents = clampMoney(
      BigInt(basePoolCents) +
        (primaryCostTotal > poolTotal ? 0n : extraSum)
    );
    procurementCents += BigInt(amountCents);
    procurementCount += 1;
    addBucket(procurementByPeriod, period, amountCents);
    const payment = inboundPaidByKey.get(`pool:${poolId}`);
    const supplier =
      (primary.poolSupplierName ?? primary.supplierName ?? "").trim() ||
      "打包采购供应商";
    const allReceived = rows.every(r => r.status === "received");
    entries.push({
      id: `auto:pool:${poolId}`,
      source: "procurement_inbound",
      kind: "salesCost",
      period,
      orderNo: primary.poolCode || primary.slipNo || `PK-${poolId}`,
      counterparty: supplier,
      description: `${supplier} · 打包入库（${rows.length}项物料）`,
      status: allReceived ? "已入库" : "在途",
      amountCents,
      paidCents: payment?.paidCents ?? 0,
      ...(payment?.lastDate ? { paidDate: payment.lastDate } : {}),
    });
  }

  // Sort entries newest period first, then orderNo descending
  entries.sort((a, b) =>
    a.period === b.period
      ? b.orderNo.localeCompare(a.orderNo)
      : b.period.localeCompare(a.period)
  );

  const totalIncomeCents = clampMoney(businessOrderCents + mallOrderCents);
  const totalProcurementCents = clampMoney(procurementCents);
  const totalCashInCents = clampMoney(businessCashInCents + mallCashInCents);
  const totalCashOutCents = clampMoney(procurementCashOutCents);

  return {
    year,
    summary: {
      businessOrderCents: clampMoney(businessOrderCents),
      businessOrderCount,
      mallOrderCents: clampMoney(mallOrderCents),
      mallOrderCount,
      procurementCents: totalProcurementCents,
      procurementCount,
      businessCashInCents: clampMoney(businessCashInCents),
      mallCashInCents: clampMoney(mallCashInCents),
      procurementCashOutCents: totalCashOutCents,
      syncedAt: params.syncedAt ?? new Date().toISOString(),
    },
    entries,
    incomeByPeriod,
    procurementByPeriod,
    cashInByPeriod,
    cashOutByPeriod,
    totalIncomeCents,
    totalProcurementCents,
    totalCashInCents,
    totalCashOutCents,
  };
}

function addProfitWithAuto(
  base: FinanceProfit,
  extraIncomeCents: number,
  extraProcurementCents: number
): FinanceProfit {
  const income = BigInt(base.income) + BigInt(extraIncomeCents);
  const salesCost = BigInt(base.salesCost) + BigInt(extraProcurementCents);
  const payroll = BigInt(base.payroll);
  const expense = BigInt(base.expense);
  const incomeTax = BigInt(base.incomeTax);
  const otherIncome = BigInt(base.otherIncome);
  const otherExpense = BigInt(base.otherExpense);
  const profitShare = BigInt(base.profitShare);
  const netProfit =
    income -
    salesCost -
    payroll -
    expense -
    incomeTax +
    otherIncome -
    otherExpense -
    profitShare;
  const distributionBase = netProfit + profitShare;
  const pool =
    distributionBase > 0n ? (distributionBase * 20n) / 100n : 0n;
  return {
    income: clampMoney(income),
    salesCost: clampMoney(salesCost),
    payroll: base.payroll,
    expense: base.expense,
    incomeTax: base.incomeTax,
    otherIncome: base.otherIncome,
    otherExpense: base.otherExpense,
    profitShare: base.profitShare,
    netProfitCents: clampMoney(netProfit),
    distributionBaseCents: clampMoney(distributionBase),
    poolCents: clampMoney(pool),
  };
}

/** Merge live auto-synced business/mall/procurement totals into a base FinanceEquityWorkspace. */
export function mergeFinanceAutoLedger(
  base: FinanceEquityWorkspace,
  auto: FinanceAutoLedger | null
): FinanceEquityWorkspace {
  if (!auto) return base;
  const profit = addProfitWithAuto(
    base.profit,
    auto.totalIncomeCents,
    auto.totalProcurementCents
  );
  const monthly = base.monthly.map(row => ({
    ...row,
    profit: addProfitWithAuto(
      row.profit,
      auto.incomeByPeriod[row.period] ?? 0,
      auto.procurementByPeriod[row.period] ?? 0
    ),
    cashInCents: clampMoney(
      BigInt(row.cashInCents) + BigInt(auto.cashInByPeriod[row.period] ?? 0)
    ),
    cashOutCents: clampMoney(
      BigInt(row.cashOutCents) + BigInt(auto.cashOutByPeriod[row.period] ?? 0)
    ),
  }));
  return {
    ...base,
    profit,
    totals: { ...profit },
    cashInCents: clampMoney(
      BigInt(base.cashInCents) + BigInt(auto.totalCashInCents)
    ),
    cashOutCents: clampMoney(
      BigInt(base.cashOutCents) + BigInt(auto.totalCashOutCents)
    ),
    monthly,
    autoSync: auto.summary,
    autoEntries: auto.entries,
  };
}

function unwrapRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return (Array.isArray(result[0]) ? result[0] : result) as T[];
  }
  return [];
}

function resolvePlatformDbName(): string {
  const raw = (process.env.PLATFORM_DB_NAME ?? "dianzi51").trim();
  return SAFE_DB_IDENT.test(raw) ? raw : "dianzi51";
}

function resolveOfficialEnterpriseId(): number {
  const raw = Number(process.env.FINANCE_AUTO_SYNC_ENTERPRISE_ID ?? "1");
  return Number.isInteger(raw) && raw > 0 ? raw : 1;
}

/**
 * Non-locking cross-database read against platform tables (`dianzi51.*`).
 * MUST be invoked outside SERIALIZABLE transactions so it never places shared locks on live orders/inbound tables.
 * Returns null safely if platform tables are absent (e.g. isolated unit test DBs).
 */
export async function loadLiveFinanceAutoLedger(
  db: MySql2Database<Record<string, unknown>> | null,
  year: number
): Promise<FinanceAutoLedger | null> {
  if (!db || typeof db.execute !== "function") return null;
  const platformDb = resolvePlatformDbName();
  const enterpriseId = resolveOfficialEnterpriseId();
  const yearStart = `${year}-01-01 00:00:00`;
  const yearEnd = `${year + 1}-01-01 00:00:00`;
  const dateStart = `${year}-01-01`;
  const dateEnd = `${year + 1}-01-01`;

  try {
    const [
      bizOrderRes,
      bizPayRes,
      mallOrderRes,
      inboundOrderRes,
      inboundPayRes,
    ] = await Promise.all([
      db.execute(
        sql.raw(`
          SELECT
            o.id,
            o.orderNumber,
            o.customerName,
            o.status,
            o.totalAmount,
            DATE_FORMAT(o.createdAt, '%Y-%m') AS period
          FROM \`${platformDb}\`.crm_sales_orders o
          WHERE o.enterpriseId = ${enterpriseId}
            AND o.status <> 'cancelled'
            AND o.createdAt >= '${yearStart}'
            AND o.createdAt < '${yearEnd}'
          ORDER BY o.id DESC
        `)
      ),
      db.execute(
        sql.raw(`
          SELECT
            p.orderId,
            p.amount,
            o.status AS orderStatus,
            DATE_FORMAT(p.paymentDate, '%Y-%m-%d') AS paidDate,
            DATE_FORMAT(p.paymentDate, '%Y-%m') AS paidPeriod
          FROM \`${platformDb}\`.crm_sales_order_payments p
          INNER JOIN \`${platformDb}\`.crm_sales_orders o ON o.id = p.orderId
          WHERE o.enterpriseId = ${enterpriseId}
            AND o.status <> 'cancelled'
            AND (
              (o.createdAt >= '${yearStart}' AND o.createdAt < '${yearEnd}')
              OR (p.paymentDate >= '${dateStart}' AND p.paymentDate < '${dateEnd}')
            )
        `)
      ),
      db.execute(
        sql.raw(`
          SELECT
            o.id,
            o.orderNo,
            o.sellerName,
            o.receiver,
            o.status,
            o.totalAmount,
            COALESCE(rf.refundedAmount, 0) AS refundedAmount,
            DATE_FORMAT(o.createdAt, '%Y-%m') AS period,
            DATE_FORMAT(COALESCE(o.paidAt, o.createdAt), '%Y-%m-%d') AS paidDate,
            DATE_FORMAT(COALESCE(o.paidAt, o.createdAt), '%Y-%m') AS paidPeriod
          FROM \`${platformDb}\`.orders o
          LEFT JOIN (
            SELECT orderId, SUM(refundAmount) AS refundedAmount
            FROM \`${platformDb}\`.order_refunds
            WHERE status = 'succeeded'
            GROUP BY orderId
          ) rf ON rf.orderId = o.id
          LEFT JOIN business_test_order_archives a
            ON a.orderId = o.id AND a.state = 'archived'
          WHERE o.status IN ('paid', 'shipped', 'done')
            AND a.id IS NULL
            AND (
              (o.createdAt >= '${yearStart}' AND o.createdAt < '${yearEnd}')
              OR (o.paidAt >= '${yearStart}' AND o.paidAt < '${yearEnd}')
            )
          ORDER BY o.id DESC
        `)
      ),
      db.execute(
        sql.raw(`
          SELECT
            io.id,
            io.slipNo,
            io.status,
            io.partNumber,
            io.supplierName,
            io.qty,
            io.actualQty,
            io.unitCost,
            io.unitCostTaxIncluded,
            io.costTotal,
            io.supplierFeeTotal,
            COALESCE(ec.extraCost, 0) AS extraCost,
            io.packagePoolId,
            p.poolCode,
            p.packageTotalTaxIncluded,
            p.primaryInboundOrderId,
            p.supplierName AS poolSupplierName,
            DATE_FORMAT(COALESCE(io.actualInboundDate, io.inboundDate, io.createdAt), '%Y-%m') AS period
          FROM \`${platformDb}\`.inbound_orders io
          LEFT JOIN \`${platformDb}\`.inbound_package_pools p
            ON p.id = io.packagePoolId
          LEFT JOIN (
            SELECT inboundOrderId, SUM(amount) AS extraCost
            FROM \`${platformDb}\`.inbound_order_costs
            WHERE deletedAt IS NULL
            GROUP BY inboundOrderId
          ) ec ON ec.inboundOrderId = io.id
          WHERE io.status IN ('received', 'in_transit')
            AND (
              io.enterpriseId = ${enterpriseId}
              OR (
                io.enterpriseId IS NULL
                AND io.userId IN (
                  SELECT em.userId
                  FROM \`${platformDb}\`.enterprise_members em
                  WHERE em.enterpriseId = ${enterpriseId} AND em.status = 'active'
                )
              )
            )
            AND COALESCE(io.actualInboundDate, io.inboundDate, io.createdAt) >= '${yearStart}'
            AND COALESCE(io.actualInboundDate, io.inboundDate, io.createdAt) < '${yearEnd}'
          ORDER BY io.id DESC
        `)
      ),
      db.execute(
        sql.raw(`
          SELECT
            pe.inboundOrderId,
            io.packagePoolId,
            pe.amount,
            io.status AS orderStatus,
            DATE_FORMAT(pe.paymentDate, '%Y-%m-%d') AS paidDate,
            DATE_FORMAT(pe.paymentDate, '%Y-%m') AS paidPeriod
          FROM \`${platformDb}\`.inbound_payment_entries pe
          INNER JOIN \`${platformDb}\`.inbound_orders io ON io.id = pe.inboundOrderId
          WHERE pe.voidedAt IS NULL
            AND io.status IN ('received', 'in_transit')
            AND (
              io.enterpriseId = ${enterpriseId}
              OR (
                io.enterpriseId IS NULL
                AND io.userId IN (
                  SELECT em.userId
                  FROM \`${platformDb}\`.enterprise_members em
                  WHERE em.enterpriseId = ${enterpriseId} AND em.status = 'active'
                )
              )
            )
            AND (
              (pe.paymentDate >= '${dateStart}' AND pe.paymentDate < '${dateEnd}')
              OR (
                COALESCE(io.actualInboundDate, io.inboundDate, io.createdAt) >= '${yearStart}'
                AND COALESCE(io.actualInboundDate, io.inboundDate, io.createdAt) < '${yearEnd}'
              )
            )
        `)
      ),
    ]);

    return buildFinanceAutoLedger({
      year,
      businessOrders: unwrapRows<RawBusinessOrderRow>(bizOrderRes),
      businessPayments: unwrapRows<RawBusinessPaymentRow>(bizPayRes),
      mallOrders: unwrapRows<RawMallOrderRow>(mallOrderRes),
      inboundOrders: unwrapRows<RawInboundOrderRow>(inboundOrderRes),
      inboundPayments: unwrapRows<RawInboundPaymentRow>(inboundPayRes),
    });
  } catch (error) {
    const code =
      (error as { code?: string; cause?: { code?: string } })?.code ??
      (error as { cause?: { code?: string } })?.cause?.code;
    if (
      code === "ER_NO_SUCH_TABLE" ||
      code === "ER_BAD_DB_ERROR" ||
      code === "ER_TABLEACCESS_DENIED_ERROR" ||
      code === "ER_DBACCESS_DENIED_ERROR"
    ) {
      return null;
    }
    // Fail open to manual ledger if optional archive/platform schema is absent in test environments
    console.warn("[financeEquityAutoSync] skipped live auto-sync:", error);
    return null;
  }
}
