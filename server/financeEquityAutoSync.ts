import { sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import {
  MONEY_LIMIT,
  type FinanceAutoEntry,
  type FinanceAutoSyncSummary,
  type FinanceEquityWorkspace,
  type FinanceMonthlyAdjustmentField,
  type FinancePackageResidualDetail,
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

export interface RawStockLotRow {
  id: number;
  inboundOrderId: number;
  receivedQty: number | string | null;
  remainingQty: number | string | null;
  unitCostTaxIncluded: string | number | null;
  ioStatus: string | null;
  packagePoolId: number | null;
  costTotal: string | number | null;
  unitCostWithFees: string | number | null;
  ioUnitCostTaxIncluded: string | number | null;
  ioUnitCost: string | number | null;
}

export interface RawInventoryInboundRow {
  id: number;
  slipNo: string;
  status: string;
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
}

export interface RawPackageSalesItemRow {
  orderItemId: number;
  orderId: number;
  orderStatus: string | null;
  orderedQty: number | string | null;
  unitPrice: string | number | null;
  lineAmount: string | number | null;
  inboundOrderId: number | null;
  directPackagePoolId: number | null;
}

export interface RawPackageSalesAllocationRow {
  allocType: "reservation" | "consumption";
  orderItemId: number;
  qty: number | string | null;
  consumedQty: number | string | null;
  releasedQty: number | string | null;
  packagePoolId: number | null;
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

function clampNonNegMoney(value: bigint): number {
  if (value <= 0n) return 0;
  if (value > BigInt(MONEY_LIMIT)) return MONEY_LIMIT;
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

function toSafeNonNegNumber(raw: unknown): number {
  const n = Number(raw ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function computeStandaloneInboundCostCents(row: {
  costTotal: string | number | null;
  actualQty: number | string | null;
  qty: number | string | null;
  unitCostTaxIncluded: string | number | null;
  unitCost: string | number | null;
  supplierFeeTotal: string | number | null;
  extraCost: string | number | null;
}): number {
  const explicitCostTotal = decimalToCents(row.costTotal);
  if (explicitCostTotal > 0) return explicitCostTotal;
  const effectiveQty = row.actualQty ?? row.qty ?? 0;
  const effectiveUnit =
    decimalToCents(row.unitCostTaxIncluded) > 0
      ? row.unitCostTaxIncluded
      : row.unitCost;
  const baseCents = decimalProductToCents(effectiveQty, effectiveUnit);
  const feeCents = decimalToCents(row.supplierFeeTotal);
  const extraCents = decimalToCents(row.extraCost);
  return clampMoney(BigInt(baseCents) + BigInt(feeCents) + BigInt(extraCents));
}

function computePackagePoolCostCents(
  rows: Array<{
    id: number;
    primaryInboundOrderId: number | null;
    packageTotalTaxIncluded: string | number | null;
    costTotal: string | number | null;
    extraCost: string | number | null;
  }>
): number {
  const primary =
    rows.find(r => r.id === r.primaryInboundOrderId) ?? rows[0];
  if (!primary) return 0;
  const poolTotal = decimalToCents(primary.packageTotalTaxIncluded);
  const primaryCostTotal = decimalToCents(primary.costTotal);
  const extraSum = rows.reduce(
    (sum, r) => sum + BigInt(decimalToCents(r.extraCost)),
    0n
  );
  const basePoolCents =
    primaryCostTotal > poolTotal ? primaryCostTotal : poolTotal;
  return clampMoney(
    BigInt(basePoolCents) + (primaryCostTotal > poolTotal ? 0n : extraSum)
  );
}

function pickPositiveDecimal(...candidates: Array<unknown>): unknown {
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined) continue;
    const text = String(candidate).trim();
    if (/^\d+(?:\.\d+)?$/.test(text) && /[1-9]/.test(text)) {
      return text;
    }
  }
  return 0;
}

/**
 * Compute current company inventory value:
 * - Regular on-hand lots (`company_stock_lots`, non-package, received, remainingQty > 0)
 * - In-transit non-package procurement orders (`inbound_orders.status = 'in_transit'`)
 * - Package procurement pools residual value: `max(0, poolCostCents - cumulativeSalesFromPoolCents)`
 *   (and `0` once all lots of a received pool have zero remaining physical quantity).
 */
export function computeInventoryValuation(params: {
  stockLots?: RawStockLotRow[];
  inventoryInbounds?: RawInventoryInboundRow[];
  packageSalesItems?: RawPackageSalesItemRow[];
  packageSalesAllocations?: RawPackageSalesAllocationRow[];
}): {
  inventoryValueCents: number;
  regularInventoryCents: number;
  inTransitInventoryCents: number;
  packageResidualCents: number;
  packagePoolCount: number;
  packagePools: FinancePackageResidualDetail[];
} {
  const stockLots = params.stockLots ?? [];
  const inventoryInbounds = params.inventoryInbounds ?? [];
  const packageSalesItems = params.packageSalesItems ?? [];
  const packageSalesAllocations = params.packageSalesAllocations ?? [];

  // 1. Regular on-hand stock lots + track physical stock stats for package pools
  let regularInventoryCents = 0n;
  const poolLotStats = new Map<
    number,
    { lotCount: number; totalRemainingQty: number }
  >();

  for (const lot of stockLots) {
    if (lot.ioStatus !== "received" && lot.ioStatus !== "in_transit") continue;
    const remaining = toSafeNonNegNumber(lot.remainingQty);
    if (lot.packagePoolId !== null && lot.packagePoolId !== undefined) {
      const prev = poolLotStats.get(lot.packagePoolId) ?? {
        lotCount: 0,
        totalRemainingQty: 0,
      };
      prev.lotCount += 1;
      prev.totalRemainingQty += remaining;
      poolLotStats.set(lot.packagePoolId, prev);
      continue;
    }
    if (lot.ioStatus !== "received" || remaining <= 0) continue;
    const received = toSafeNonNegNumber(lot.receivedQty);
    const explicitTotal = decimalToCents(lot.costTotal);
    let lotCents: number;
    if (received > 0 && remaining === received && explicitTotal > 0) {
      lotCents = explicitTotal;
    } else {
      const unit = pickPositiveDecimal(
        lot.unitCostTaxIncluded,
        lot.unitCostWithFees,
        lot.ioUnitCostTaxIncluded,
        lot.ioUnitCost
      );
      lotCents = decimalProductToCents(lot.remainingQty, unit);
    }
    regularInventoryCents += BigInt(lotCents);
  }

  // 2. Non-package in-transit orders + group package pool member rows
  let inTransitInventoryCents = 0n;
  const poolGroups = new Map<number, RawInventoryInboundRow[]>();
  for (const row of inventoryInbounds) {
    if (row.status !== "received" && row.status !== "in_transit") continue;
    if (row.packagePoolId !== null && row.packagePoolId !== undefined) {
      const list = poolGroups.get(row.packagePoolId) ?? [];
      list.push(row);
      poolGroups.set(row.packagePoolId, list);
    } else if (row.status === "in_transit") {
      inTransitInventoryCents += BigInt(computeStandaloneInboundCostCents(row));
    }
  }

  // 3. Attribute non-cancelled sales order item amounts to package pools without double-counting
  const reservationsByItem = new Map<
    number,
    Array<{ qty: number; packagePoolId: number | null }>
  >();
  const consumptionsByItem = new Map<
    number,
    Array<{ qty: number; packagePoolId: number | null }>
  >();
  for (const alloc of packageSalesAllocations) {
    if (alloc.allocType === "reservation") {
      const qty = toSafeNonNegNumber(alloc.qty);
      const consumed = toSafeNonNegNumber(alloc.consumedQty);
      const released = toSafeNonNegNumber(alloc.releasedQty);
      const activeQty = Math.max(consumed, Math.max(0, qty - released));
      if (activeQty <= 0) continue;
      const list = reservationsByItem.get(alloc.orderItemId) ?? [];
      list.push({ qty: activeQty, packagePoolId: alloc.packagePoolId });
      reservationsByItem.set(alloc.orderItemId, list);
    } else {
      const consumedQty = toSafeNonNegNumber(alloc.qty);
      if (consumedQty <= 0) continue;
      const list = consumptionsByItem.get(alloc.orderItemId) ?? [];
      list.push({ qty: consumedQty, packagePoolId: alloc.packagePoolId });
      consumptionsByItem.set(alloc.orderItemId, list);
    }
  }

  const salesByPool = new Map<number, bigint>();
  for (const item of packageSalesItems) {
    if (item.orderStatus === "cancelled") continue;
    const explicitLine = decimalToCents(item.lineAmount);
    const itemAmountCents =
      explicitLine > 0
        ? explicitLine
        : decimalProductToCents(item.orderedQty, item.unitPrice);
    if (itemAmountCents <= 0) continue;

    const resAllocs = reservationsByItem.get(item.orderItemId);
    const allocs =
      resAllocs && resAllocs.length > 0
        ? resAllocs
        : (consumptionsByItem.get(item.orderItemId) ?? []);

    if (allocs.length > 0) {
      const poolQtyMap = new Map<number, number>();
      let totalAllocQty = 0;
      let allFromDirectPool =
        item.directPackagePoolId !== null &&
        item.directPackagePoolId !== undefined;
      for (const a of allocs) {
        totalAllocQty += a.qty;
        if (a.packagePoolId !== null && a.packagePoolId !== undefined) {
          poolQtyMap.set(
            a.packagePoolId,
            (poolQtyMap.get(a.packagePoolId) ?? 0) + a.qty
          );
        }
        if (a.packagePoolId !== item.directPackagePoolId) {
          allFromDirectPool = false;
        }
      }
      if (allFromDirectPool && item.directPackagePoolId !== null) {
        salesByPool.set(
          item.directPackagePoolId,
          (salesByPool.get(item.directPackagePoolId) ?? 0n) +
            BigInt(itemAmountCents)
        );
      } else {
        const ordered = toSafeNonNegNumber(item.orderedQty);
        const denomQty = Math.max(ordered, totalAllocQty);
        if (denomQty > 0) {
          const denomInt = BigInt(Math.round(denomQty * 1000));
          for (const [poolId, pQty] of poolQtyMap.entries()) {
            const pInt = BigInt(Math.round(pQty * 1000));
            const shareCents =
              (BigInt(itemAmountCents) * pInt + denomInt / 2n) / denomInt;
            salesByPool.set(
              poolId,
              (salesByPool.get(poolId) ?? 0n) + shareCents
            );
          }
        }
      }
    } else if (
      item.directPackagePoolId !== null &&
      item.directPackagePoolId !== undefined
    ) {
      salesByPool.set(
        item.directPackagePoolId,
        (salesByPool.get(item.directPackagePoolId) ?? 0n) +
          BigInt(itemAmountCents)
      );
    }
  }

  // 4. Residual value per package pool: max(0, cost - cumulative sales), or 0 if physically depleted
  let packageResidualCents = 0n;
  const packagePools: FinancePackageResidualDetail[] = [];
  for (const [poolId, rows] of poolGroups.entries()) {
    const primary =
      rows.find(r => r.id === r.primaryInboundOrderId) ?? rows[0];
    const costCents = computePackagePoolCostCents(rows);
    const salesCents = clampMoney(salesByPool.get(poolId) ?? 0n);
    const allReceived = rows.every(r => r.status === "received");
    const lotStats = poolLotStats.get(poolId);
    const physicallyDepleted =
      allReceived &&
      lotStats !== undefined &&
      lotStats.lotCount > 0 &&
      lotStats.totalRemainingQty <= 0;
    const residualCents = physicallyDepleted
      ? 0
      : costCents > salesCents
        ? costCents - salesCents
        : 0;
    packageResidualCents += BigInt(residualCents);
    packagePools.push({
      poolId,
      poolCode: primary.poolCode || primary.slipNo || `PK-${poolId}`,
      costCents,
      salesCents,
      residualCents,
    });
  }
  packagePools.sort((a, b) => a.poolId - b.poolId);

  const totalInventoryCents = clampMoney(
    regularInventoryCents + inTransitInventoryCents + packageResidualCents
  );
  return {
    inventoryValueCents: totalInventoryCents,
    regularInventoryCents: clampMoney(regularInventoryCents),
    inTransitInventoryCents: clampMoney(inTransitInventoryCents),
    packageResidualCents: clampMoney(packageResidualCents),
    packagePoolCount: packagePools.length,
    packagePools,
  };
}

/** Pure aggregator for Business Sales Orders + Mall Orders + Procurement Inbound Orders. */
export function buildFinanceAutoLedger(params: {
  year: number;
  businessOrders: RawBusinessOrderRow[];
  businessPayments: RawBusinessPaymentRow[];
  mallOrders: RawMallOrderRow[];
  inboundOrders: RawInboundOrderRow[];
  inboundPayments: RawInboundPaymentRow[];
  stockLots?: RawStockLotRow[];
  inventoryInbounds?: RawInventoryInboundRow[];
  packageSalesItems?: RawPackageSalesItemRow[];
  packageSalesAllocations?: RawPackageSalesAllocationRow[];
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
    const amountCents = computeStandaloneInboundCostCents(row);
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
    const amountCents = computePackagePoolCostCents(rows);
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
  const inventory = computeInventoryValuation({
    stockLots: params.stockLots,
    inventoryInbounds: params.inventoryInbounds,
    packageSalesItems: params.packageSalesItems,
    packageSalesAllocations: params.packageSalesAllocations,
  });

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
      inventoryValueCents: inventory.inventoryValueCents,
      regularInventoryCents: inventory.regularInventoryCents,
      inTransitInventoryCents: inventory.inTransitInventoryCents,
      packageResidualCents: inventory.packageResidualCents,
      packagePoolCount: inventory.packagePoolCount,
      packagePools: inventory.packagePools,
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
  extraProcurementCents: number,
  deltas?: Partial<Record<"income" | "salesCost" | "payroll" | "expense", number>>
): FinanceProfit {
  const income = BigInt(
    clampNonNegMoney(
      BigInt(base.income) +
        BigInt(extraIncomeCents) +
        BigInt(deltas?.income ?? 0)
    )
  );
  const salesCost = BigInt(
    clampNonNegMoney(
      BigInt(base.salesCost) +
        BigInt(extraProcurementCents) +
        BigInt(deltas?.salesCost ?? 0)
    )
  );
  const payroll = BigInt(
    clampNonNegMoney(BigInt(base.payroll) + BigInt(deltas?.payroll ?? 0))
  );
  const expense = BigInt(
    clampNonNegMoney(BigInt(base.expense) + BigInt(deltas?.expense ?? 0))
  );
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
    payroll: clampMoney(payroll),
    expense: clampMoney(expense),
    incomeTax: base.incomeTax,
    otherIncome: base.otherIncome,
    otherExpense: base.otherExpense,
    profitShare: base.profitShare,
    netProfitCents: clampMoney(netProfit),
    distributionBaseCents: clampMoney(distributionBase),
    poolCents: clampMoney(pool),
  };
}

/**
 * Merge live auto-synced business/mall/procurement totals AND signed monthly manual adjustments
 * into a base FinanceEquityWorkspace.
 * Signed deltas apply AFTER combining manual entries and live auto-sync totals, so negative
 * downward adjustments work accurately against auto-synced values while current-month new orders
 * continue to accumulate automatically.
 */
export function mergeFinanceAutoLedger(
  base: FinanceEquityWorkspace,
  auto: FinanceAutoLedger | null
): FinanceEquityWorkspace {
  const adjustments = base.store.monthlyAdjustments ?? [];
  const activeAdjustments = adjustments.filter(a => a.deltaCents !== 0);
  if (!auto && activeAdjustments.length === 0) return base;

  const deltaByPeriod = new Map<
    string,
    Partial<Record<FinanceMonthlyAdjustmentField, number>>
  >();
  for (const adj of activeAdjustments) {
    const bucket = deltaByPeriod.get(adj.period) ?? {};
    bucket[adj.field] = adj.deltaCents;
    deltaByPeriod.set(adj.period, bucket);
  }

  let effectiveIncomeDelta = 0n;
  let effectiveSalesCostDelta = 0n;
  let effectivePayrollDelta = 0n;
  let effectiveExpenseDelta = 0n;
  let effectiveCashInDelta = 0n;
  let effectiveCashOutDelta = 0n;

  const monthly = base.monthly.map(row => {
    const autoIncome = auto?.incomeByPeriod[row.period] ?? 0;
    const autoCost = auto?.procurementByPeriod[row.period] ?? 0;
    const autoCashIn = auto?.cashInByPeriod[row.period] ?? 0;
    const autoCashOut = auto?.cashOutByPeriod[row.period] ?? 0;

    const baseIncome = clampNonNegMoney(
      BigInt(row.profit.income) + BigInt(autoIncome)
    );
    const baseSalesCost = clampNonNegMoney(
      BigInt(row.profit.salesCost) + BigInt(autoCost)
    );
    const basePayroll = row.profit.payroll;
    const baseExpense = row.profit.expense;
    const baseCashIn = clampNonNegMoney(
      BigInt(row.cashInCents) + BigInt(autoCashIn)
    );
    const baseCashOut = clampNonNegMoney(
      BigInt(row.cashOutCents) + BigInt(autoCashOut)
    );

    const deltas = deltaByPeriod.get(row.period);
    const nextProfit = addProfitWithAuto(row.profit, autoIncome, autoCost, deltas);
    const nextCashIn = clampNonNegMoney(
      BigInt(baseCashIn) + BigInt(deltas?.cashInCents ?? 0)
    );
    const nextCashOut = clampNonNegMoney(
      BigInt(baseCashOut) + BigInt(deltas?.cashOutCents ?? 0)
    );

    effectiveIncomeDelta += BigInt(nextProfit.income) - BigInt(baseIncome);
    effectiveSalesCostDelta +=
      BigInt(nextProfit.salesCost) - BigInt(baseSalesCost);
    effectivePayrollDelta += BigInt(nextProfit.payroll) - BigInt(basePayroll);
    effectiveExpenseDelta += BigInt(nextProfit.expense) - BigInt(baseExpense);
    effectiveCashInDelta += BigInt(nextCashIn) - BigInt(baseCashIn);
    effectiveCashOutDelta += BigInt(nextCashOut) - BigInt(baseCashOut);

    return {
      ...row,
      profit: nextProfit,
      cashInCents: nextCashIn,
      cashOutCents: nextCashOut,
      base: {
        income: baseIncome,
        salesCost: baseSalesCost,
        payroll: basePayroll,
        expense: baseExpense,
        cashInCents: baseCashIn,
        cashOutCents: baseCashOut,
      },
    };
  });

  const profit = addProfitWithAuto(
    base.profit,
    auto?.totalIncomeCents ?? 0,
    auto?.totalProcurementCents ?? 0,
    {
      income: clampMoney(effectiveIncomeDelta),
      salesCost: clampMoney(effectiveSalesCostDelta),
      payroll: clampMoney(effectivePayrollDelta),
      expense: clampMoney(effectiveExpenseDelta),
    }
  );

  return {
    ...base,
    profit,
    totals: { ...profit },
    cashInCents: clampNonNegMoney(
      BigInt(base.cashInCents) +
        BigInt(auto?.totalCashInCents ?? 0) +
        effectiveCashInDelta
    ),
    cashOutCents: clampNonNegMoney(
      BigInt(base.cashOutCents) +
        BigInt(auto?.totalCashOutCents ?? 0) +
        effectiveCashOutDelta
    ),
    monthly,
    ...(auto ? { autoSync: auto.summary, autoEntries: auto.entries } : {}),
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
      stockLotsRes,
      inventoryInboundRes,
      packageSalesItemsRes,
      packageSalesAllocRes,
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
      db.execute(
        sql.raw(`
          SELECT
            l.id,
            l.inboundOrderId,
            l.receivedQty,
            l.remainingQty,
            l.unitCostTaxIncluded,
            io.status AS ioStatus,
            io.packagePoolId,
            io.costTotal,
            io.unitCostWithFees,
            io.unitCostTaxIncluded AS ioUnitCostTaxIncluded,
            io.unitCost AS ioUnitCost
          FROM \`${platformDb}\`.company_stock_lots l
          INNER JOIN \`${platformDb}\`.inbound_orders io ON io.id = l.inboundOrderId
          WHERE l.enterpriseId = ${enterpriseId}
            AND l.reversedAt IS NULL
            AND io.status IN ('received', 'in_transit')
        `)
      ),
      db.execute(
        sql.raw(`
          SELECT
            io.id,
            io.slipNo,
            io.status,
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
            p.primaryInboundOrderId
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
            AND (io.status = 'in_transit' OR io.packagePoolId IS NOT NULL)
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
        `)
      ),
      db.execute(
        sql.raw(`
          SELECT
            i.id AS orderItemId,
            i.orderId,
            o.status AS orderStatus,
            i.orderedQty,
            i.unitPrice,
            i.lineAmount,
            i.inboundOrderId,
            io.packagePoolId AS directPackagePoolId
          FROM \`${platformDb}\`.crm_sales_order_items i
          INNER JOIN \`${platformDb}\`.crm_sales_orders o ON o.id = i.orderId
          LEFT JOIN \`${platformDb}\`.inbound_orders io ON io.id = i.inboundOrderId
          WHERE o.enterpriseId = ${enterpriseId}
            AND o.status <> 'cancelled'
        `)
      ),
      db.execute(
        sql.raw(`
          SELECT
            'reservation' AS allocType,
            r.orderItemId,
            r.qty,
            r.consumedQty,
            r.releasedQty,
            io.packagePoolId
          FROM \`${platformDb}\`.company_stock_reservations r
          INNER JOIN \`${platformDb}\`.crm_sales_orders o ON o.id = r.orderId
          INNER JOIN \`${platformDb}\`.company_stock_lots l ON l.id = r.lotId
          INNER JOIN \`${platformDb}\`.inbound_orders io ON io.id = l.inboundOrderId
          WHERE o.enterpriseId = ${enterpriseId}
            AND o.status <> 'cancelled'
          UNION ALL
          SELECT
            'consumption' AS allocType,
            c.orderItemId,
            c.qty,
            c.qty AS consumedQty,
            0 AS releasedQty,
            io.packagePoolId
          FROM \`${platformDb}\`.company_stock_consumptions c
          INNER JOIN \`${platformDb}\`.crm_sales_orders o ON o.id = c.orderId
          INNER JOIN \`${platformDb}\`.company_stock_lots l ON l.id = c.lotId
          INNER JOIN \`${platformDb}\`.inbound_orders io ON io.id = l.inboundOrderId
          WHERE o.enterpriseId = ${enterpriseId}
            AND o.status <> 'cancelled'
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
      stockLots: unwrapRows<RawStockLotRow>(stockLotsRes),
      inventoryInbounds: unwrapRows<RawInventoryInboundRow>(inventoryInboundRes),
      packageSalesItems: unwrapRows<RawPackageSalesItemRow>(packageSalesItemsRes),
      packageSalesAllocations: unwrapRows<RawPackageSalesAllocationRow>(
        packageSalesAllocRes
      ),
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
