export interface InboundProfitMemberInput {
  id: number;
  status?: string | null;
  qty?: number | string | null;
  actualQty?: number | string | null;
  plannedSalePrice?: number | string | null;
  shippedQty?: number | string | null;
  shippedRevenue?: number | string | null;
  reservedQty?: number | string | null;
}

export interface InboundProfitDocumentInput {
  packagePoolId?: number | null;
  documentCostTotal?: string | number | null;
  costTotal?: string | number | null;
  documentStatus?: string | null;
  status?: string | null;
  items?: InboundProfitMemberInput[] | null;
}

export interface InboundMemberProfitMetrics {
  id: number;
  status: string;
  effectiveQty: number;
  shippedQty: number;
  reservedQty: number;
  remainingQty: number;
  shippedRevenueCents: bigint;
  shippedRevenue: string;
  shippedAvgPrice: number | null;
  plannedSalePrice: number | null;
  hasPlannedPrice: boolean;
  remainingExpectedValueCents: bigint;
  remainingExpectedValue: string;
  needsPricing: boolean;
}

export interface InboundDocumentProfitSummary {
  isPackage: boolean;
  costTotalCents: bigint | null;
  costTotal: string | null;
  totalEffectiveQty: number;
  totalShippedQty: number;
  totalReservedQty: number;
  totalRemainingQty: number;
  realizedSalesCents: bigint;
  realizedSales: string;
  realizedCostCents: bigint | null;
  realizedCost: string | null;
  realizedProfitCents: bigint | null;
  realizedProfit: string | null;
  realizedMarginPct: number | null;
  paybackRatePct: number | null;
  paybackGapCents: bigint | null;
  paybackGap: string | null;
  isPaidBack: boolean;
  remainingExpectedValueCents: bigint;
  remainingExpectedValue: string;
  totalExpectedSalesCents: bigint;
  totalExpectedSales: string;
  expectedProfitCents: bigint | null;
  expectedProfit: string | null;
  expectedMarginPct: number | null;
  expectedPaybackRatePct: number | null;
  activeItemCount: number;
  pricedItemCount: number;
  unpricedItemCount: number;
  unpricedRemainingItemCount: number;
  hasUnpriced: boolean;
  hasRealizedSales: boolean;
  itemsById: Record<number, InboundMemberProfitMetrics>;
}

/**
 * Parse a decimal money string or number into exact integer cents (BigInt) with half-up rounding.
 * Supports negative values as well. Returns null for empty/invalid inputs.
 */
export function parseMoneyToCents(value: string | number | null | undefined): bigint | null {
  if (value == null) return null;
  const raw = String(value).trim().replace(/,/g, "");
  if (!raw) return null;
  const match = raw.match(/^(-)?(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  const negative = Boolean(match[1]);
  const whole = BigInt(match[2]);
  const frac = match[3] ?? "";
  const twoDigits = BigInt(frac.slice(0, 2).padEnd(2, "0"));
  const roundUp = Number(frac[2] ?? "0") >= 5 ? 1n : 0n;
  const abs = whole * 100n + twoDigits + roundUp;
  return negative ? -abs : abs;
}

/**
 * Format signed integer cents into plain fixed 2-decimal string (e.g. "-1250.50", "0.00").
 */
export function formatCentsPlain(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

/**
 * Format signed integer cents into grouped CNY display string (e.g. "¥12,345.67").
 */
export function formatYuanFromCents(cents: bigint | null | undefined): string {
  if (cents == null) return "—";
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}¥${whole}.${frac}`;
}

/**
 * Format signed integer cents with explicit +/- prefix for profit display (e.g. "+¥28,500.00").
 */
export function formatSignedYuanFromCents(cents: bigint | null | undefined): string {
  if (cents == null) return "—";
  if (cents === 0n) return "¥0.00";
  const prefix = cents > 0n ? "+" : "-";
  const abs = cents < 0n ? -cents : cents;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${prefix}¥${whole}.${frac}`;
}

/**
 * Compute exact cents for qty * unitPrice where unitPrice can have up to 6 decimal places.
 */
function qtyTimesPriceToCents(qty: number, unitPrice: number): bigint {
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) return 0n;
  // Normalize unitPrice to 6 decimal places integer (micro-yuan) to avoid float drift
  const scaledPrice = BigInt(Math.round(unitPrice * 1_000_000));
  const totalMicro = BigInt(Math.round(qty)) * scaledPrice;
  // Convert micro-yuan (1e-6) to cents (1e-2) by dividing by 10_000 with half-up rounding
  return (totalMicro + 5_000n) / 10_000n;
}

function ratioPct1(numerator: bigint, denominator: bigint): number | null {
  if (denominator <= 0n) return null;
  const negative = numerator < 0n;
  const absNum = negative ? -numerator : numerator;
  // One decimal place percentage: (numerator / denominator) * 1000 / 10
  const scaled = (absNum * 1000n + denominator / 2n) / denominator;
  const value = Number(scaled) / 10;
  return negative ? -value : value;
}

export function computeInboundDocumentProfit(
  doc: InboundProfitDocumentInput | null | undefined,
  priceOverrides?: Record<number, number | null>,
): InboundDocumentProfitSummary {
  const isPackage = doc?.packagePoolId != null;
  const rawItems: InboundProfitMemberInput[] =
    Array.isArray(doc?.items) && doc!.items!.length > 0
      ? doc!.items!
      : doc && typeof (doc as any).id === "number"
        ? [doc as unknown as InboundProfitMemberInput]
        : [];

  const costTotalCents = parseMoneyToCents(doc?.documentCostTotal ?? doc?.costTotal ?? null);

  let totalEffectiveQty = 0;
  let totalShippedQty = 0;
  let totalReservedQty = 0;
  let totalRemainingQty = 0;
  let realizedSalesCents = 0n;
  let remainingExpectedValueCents = 0n;
  let activeItemCount = 0;
  let pricedItemCount = 0;
  let unpricedItemCount = 0;
  let unpricedRemainingItemCount = 0;

  const itemsById: Record<number, InboundMemberProfitMetrics> = {};

  for (const item of rawItems) {
    const id = Number(item.id);
    const status = String(item.status ?? "in_transit");
    const isCancelled = status === "cancelled";
    const effectiveQty = Math.max(0, Math.round(Number(item.actualQty ?? item.qty ?? 0) || 0));
    const shippedQty = Math.max(0, Math.round(Number(item.shippedQty ?? 0) || 0));
    const reservedQty = Math.max(0, Math.round(Number(item.reservedQty ?? 0) || 0));
    const shippedRevenueCents = parseMoneyToCents(item.shippedRevenue ?? "0.00") ?? 0n;
    const shippedAvgPrice =
      shippedQty > 0 ? Number(shippedRevenueCents) / 100 / shippedQty : null;

    // Historical real shipments always stay in realized totals even if a row was later cancelled/bundled
    totalShippedQty += shippedQty;
    realizedSalesCents += shippedRevenueCents;

    let remainingQty = 0;
    let plannedSalePrice: number | null = null;
    let hasPlannedPrice = false;
    let itemRemainingExpectedCents = 0n;
    let needsPricing = false;

    if (!isCancelled) {
      activeItemCount += 1;
      totalEffectiveQty += effectiveQty;
      totalReservedQty += reservedQty;
      remainingQty = Math.max(0, effectiveQty - shippedQty);
      totalRemainingQty += remainingQty;

      if (priceOverrides && Object.prototype.hasOwnProperty.call(priceOverrides, id)) {
        const overrideVal = priceOverrides[id];
        if (overrideVal != null && Number.isFinite(overrideVal) && overrideVal >= 0) {
          plannedSalePrice = overrideVal;
          hasPlannedPrice = true;
        }
      } else if (item.plannedSalePrice != null && String(item.plannedSalePrice).trim() !== "") {
        const num = Number(item.plannedSalePrice);
        if (Number.isFinite(num) && num >= 0) {
          plannedSalePrice = num;
          hasPlannedPrice = true;
        }
      }

      if (hasPlannedPrice) {
        pricedItemCount += 1;
        if (remainingQty > 0 && plannedSalePrice != null) {
          itemRemainingExpectedCents = qtyTimesPriceToCents(remainingQty, plannedSalePrice);
          remainingExpectedValueCents += itemRemainingExpectedCents;
        }
      } else {
        unpricedItemCount += 1;
        if (remainingQty > 0) {
          unpricedRemainingItemCount += 1;
          needsPricing = true;
        }
      }
    }

    itemsById[id] = {
      id,
      status,
      effectiveQty,
      shippedQty,
      reservedQty,
      remainingQty,
      shippedRevenueCents,
      shippedRevenue: formatCentsPlain(shippedRevenueCents),
      shippedAvgPrice,
      plannedSalePrice,
      hasPlannedPrice,
      remainingExpectedValueCents: itemRemainingExpectedCents,
      remainingExpectedValue: formatCentsPlain(itemRemainingExpectedCents),
      needsPricing,
    };
  }

  const hasRealizedSales = totalShippedQty > 0 || realizedSalesCents > 0n;
  const totalExpectedSalesCents = realizedSalesCents + remainingExpectedValueCents;

  let realizedCostCents: bigint | null = null;
  let realizedProfitCents: bigint | null = null;
  let realizedMarginPct: number | null = null;
  let paybackRatePct: number | null = null;
  let paybackGapCents: bigint | null = null;
  let isPaidBack = false;

  if (costTotalCents != null) {
    paybackRatePct = ratioPct1(realizedSalesCents, costTotalCents);
    isPaidBack = realizedSalesCents >= costTotalCents;
    paybackGapCents = isPaidBack ? 0n : costTotalCents - realizedSalesCents;

    if (isPackage) {
      // Package inbound orders use whole-package payback model:
      // Realized profit = cumulative real shipped sales - whole-package total cost
      realizedCostCents = costTotalCents;
      realizedProfitCents = realizedSalesCents - costTotalCents;
      realizedMarginPct =
        realizedSalesCents > 0n ? ratioPct1(realizedProfitCents, realizedSalesCents) : null;
    } else if (hasRealizedSales && totalEffectiveQty > 0) {
      // Unit inbound orders compute realized gross profit against proportional shipped cost
      const cappedShipped = Math.min(totalShippedQty, totalEffectiveQty);
      realizedCostCents =
        cappedShipped >= totalEffectiveQty
          ? costTotalCents
          : (costTotalCents * BigInt(cappedShipped) + BigInt(Math.floor(totalEffectiveQty / 2))) /
            BigInt(totalEffectiveQty);
      realizedProfitCents = realizedSalesCents - realizedCostCents;
      realizedMarginPct =
        realizedSalesCents > 0n ? ratioPct1(realizedProfitCents, realizedSalesCents) : null;
    }
  }

  const hasAnyExpectedBasis = pricedItemCount > 0 || hasRealizedSales;
  const expectedProfitCents =
    costTotalCents != null && hasAnyExpectedBasis
      ? totalExpectedSalesCents - costTotalCents
      : null;
  const expectedMarginPct =
    expectedProfitCents != null && totalExpectedSalesCents > 0n
      ? ratioPct1(expectedProfitCents, totalExpectedSalesCents)
      : null;
  const expectedPaybackRatePct =
    costTotalCents != null && costTotalCents > 0n && hasAnyExpectedBasis
      ? ratioPct1(totalExpectedSalesCents, costTotalCents)
      : null;

  const isDocCancelled = (doc?.documentStatus || doc?.status) === "cancelled";

  return {
    isPackage,
    costTotalCents,
    costTotal: costTotalCents != null ? formatCentsPlain(costTotalCents) : null,
    totalEffectiveQty,
    totalShippedQty,
    totalReservedQty,
    totalRemainingQty,
    realizedSalesCents,
    realizedSales: formatCentsPlain(realizedSalesCents),
    realizedCostCents,
    realizedCost: realizedCostCents != null ? formatCentsPlain(realizedCostCents) : null,
    realizedProfitCents,
    realizedProfit: realizedProfitCents != null ? formatCentsPlain(realizedProfitCents) : null,
    realizedMarginPct,
    paybackRatePct,
    paybackGapCents,
    paybackGap: paybackGapCents != null ? formatCentsPlain(paybackGapCents) : null,
    isPaidBack,
    remainingExpectedValueCents,
    remainingExpectedValue: formatCentsPlain(remainingExpectedValueCents),
    totalExpectedSalesCents,
    totalExpectedSales: formatCentsPlain(totalExpectedSalesCents),
    expectedProfitCents,
    expectedProfit: expectedProfitCents != null ? formatCentsPlain(expectedProfitCents) : null,
    expectedMarginPct,
    expectedPaybackRatePct,
    activeItemCount,
    pricedItemCount,
    unpricedItemCount,
    unpricedRemainingItemCount,
    hasUnpriced: !isDocCancelled && unpricedRemainingItemCount > 0,
    hasRealizedSales,
    itemsById,
  };
}
