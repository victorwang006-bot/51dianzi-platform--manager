/** Pure, immutable payroll calculation. Equivalent to platform personalCommission.ts
 * 20–149 and shared/salesProfit.ts for the explicitly recognised historical rule.
 * No current-policy fallback and no database/auth/runtime-service imports. */
export const PAYROLL_HISTORICAL_POLICY =
  "20261117-per-order-whole-margin87-after-expenses";
export const PAYROLL_FINANCIAL_AUDIT_ACTIONS = [
  "created",
  "stock_allocated",
  "payment",
  "expenses",
  "revised",
] as const;
const MICRO = 1_000_000n;
const LIMIT = 9_000_000_000_000n;
export function payrollMicro(value: unknown): bigint {
  if (typeof value !== "string" || !/^\d+(?:\.\d{1,6})?$/.test(value))
    throw new Error("Invalid decimal evidence");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * MICRO + BigInt(fraction.padEnd(6, "0"));
}
function json(value: unknown): any {
  return typeof value === "string" ? JSON.parse(value) : value;
}
function positiveId(value: unknown): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result <= 0)
    throw new Error("Invalid evidence id");
  return result;
}
export interface PayrollSalesEvidence {
  totalAmount: string;
  bankCashPaidAmount: string;
  salesTaxMode: "tax_included" | "tax_excluded" | null;
  salesExpenses: string | null;
  profitPolicyVersion: string | null;
  audits: unknown;
  orderItems: unknown;
  packageRelated?: number | boolean;
  /** Optional current proof: payroll loader always supplies these. */
  currentAllocations?: unknown;
  currentLotCosts?: unknown;
}
export interface PayrollSalesCalculation {
  paid: boolean;
  shipped: boolean;
  ruleReady: boolean;
  amountCents: number | null;
  policyVersion: string | null;
  financialAuditId?: number;
  reason: string;
}
/** Whole-order bands compare exact unrounded profit; round commission once to cents. */
export function calculateHistoricalPayrollCommission(input: {
  salesAmount: string;
  costAmount: string;
  expenseAmount: string;
  salesTaxMode: "tax_included" | "tax_excluded";
}, savedVersion: string | null): number | null {
  if (savedVersion !== PAYROLL_HISTORICAL_POLICY) return null;
  if (!["tax_included", "tax_excluded"].includes(input.salesTaxMode))
    throw new Error("Unknown tax basis");
  const margin = payrollMicro(input.salesAmount) - payrollMicro(input.costAmount);
  const denominator = input.salesTaxMode === "tax_included" ? 100n : 1n;
  const net = margin * (denominator === 100n ? 87n : 1n) -
    payrollMicro(input.expenseAmount) * denominator;
  const positive = net > 0n ? net : 0n;
  const rate = positive <= 50_000n * MICRO * denominator ? 15n
    : positive <= 100_000n * MICRO * denominator ? 18n : 20n;
  // rate / 100 RMB -> cents cancels the two factors of 100.
  const divisor = denominator * MICRO;
  const cents = (positive * rate * 2n + divisor) / (divisor * 2n);
  if (cents > LIMIT) throw new Error("Commission exceeds safe money limit");
  return Number(cents);
}
/** Unknown/malformed evidence is pending, never a zero-cost ready calculation. */
export function calculatePayrollSalesEvidence(source: PayrollSalesEvidence): PayrollSalesCalculation {
  const result: PayrollSalesCalculation = {
    paid: false, shipped: false, ruleReady: false, amountCents: null,
    policyVersion: source.profitPolicyVersion, reason: "invalid_financial_evidence",
  };
  const pending = (reason: string) => ({ ...result, reason });
  try {
    const sales = payrollMicro(source.totalAmount);
    const paid = payrollMicro(source.bankCashPaidAmount);
    result.paid = sales > 0n && paid >= sales;
    const items = json(source.orderItems);
    if (!Array.isArray(items) || !items.length) return pending("incomplete_order_items");
    const ids = new Set<number>();
    for (const item of items) {
      const id = positiveId(item.id);
      if (ids.has(id) || !Number.isSafeInteger(Number(item.orderedQty)) || Number(item.orderedQty) <= 0)
        return pending("incomplete_order_items");
      ids.add(id);
    }
    // Only actual shipment-item evidence counts. Allocation/consumption is not shipment.
    result.shipped = items.every(item => Number.isSafeInteger(Number(item.shippedQty)) &&
      Number(item.shippedQty) === Number(item.orderedQty));
    if (source.packageRelated) return pending("package_dynamic_evidence_pending");
    if (source.profitPolicyVersion !== PAYROLL_HISTORICAL_POLICY) return pending("unknown_policy");
    if (source.salesTaxMode !== "tax_included" && source.salesTaxMode !== "tax_excluded")
      return pending("unknown_tax_basis");
    const audits = json(source.audits);
    if (!Array.isArray(audits)) return pending("invalid_financial_evidence");
    const matching = audits.filter(a => a && a.policyVersion === source.profitPolicyVersion &&
      (PAYROLL_FINANCIAL_AUDIT_ACTIONS as readonly string[]).includes(a.action));
    matching.forEach(a => positiveId(a.id));
    matching.sort((a, b) => Number(b.id) - Number(a.id));
    const audit = matching[0]; // Never skip the newest corrupt audit for an older ready one.
    if (!audit) return pending("missing_financial_audit");
    result.financialAuditId = positiveId(audit.id);
    const raw = json(audit.financialSnapshot);
    const evidence = ["payment", "expenses", "revised"].includes(audit.action)
      ? raw?.after?.financials ?? raw?.after : raw?.financials ?? raw;
    const cost = evidence?.costSnapshot, profit = evidence?.profitBreakdown;
    if (!cost || !profit) return pending("missing_cost");
    if (cost.schemaVersion !== 1 || cost.packageRecovery || profit.packageRecovery)
      return pending("package_dynamic_evidence_pending");
    if (evidence.policyVersion !== source.profitPolicyVersion || profit.policyVersion !== source.profitPolicyVersion ||
        cost.salesTaxMode !== source.salesTaxMode || profit.salesTaxMode !== source.salesTaxMode ||
        payrollMicro(profit.salesAmount) !== sales || source.salesExpenses == null ||
        payrollMicro(profit.expenseAmount) !== payrollMicro(source.salesExpenses)) return pending("audit_mismatch");
    if (cost.allocationsComplete !== true) return pending("incomplete_allocations");
    if (cost.costsComplete !== true || cost.costAmount == null || profit.costAmount == null ||
        !Array.isArray(cost.allocations) || !cost.allocations.length || !Array.isArray(cost.lotCosts) ||
        !Array.isArray(cost.missingLotIds) || cost.missingLotIds.length) return pending("missing_cost");
    const unitKey = source.salesTaxMode === "tax_included" ? "unitCostTaxIncluded" : "unitCostTaxExcluded";
    const lotCosts = new Map<number, any>();
    for (const lot of cost.lotCosts) {
      const id = positiveId(lot.lotId);
      if (lotCosts.has(id)) return pending("invalid_financial_evidence");
      lotCosts.set(id, lot);
    }
    const quantities = new Map<number, number>();
    const active = new Map<string, number>();
    let calculatedCost = 0n;
    for (const allocation of cost.allocations) {
      const qty = Number(allocation.qty), released = Number(allocation.releasedQty), consumed = Number(allocation.consumedQty);
      if (![qty, released, consumed].every(Number.isSafeInteger) || qty <= 0 || released < 0 || consumed < 0 || released + consumed > qty)
        return pending("incomplete_allocations");
      const id = positiveId(allocation.orderItemId), lotId = positiveId(allocation.lotId);
      if (!ids.has(id)) return pending("incomplete_allocations");
      const key = `${id}:${lotId}`;
      if (active.has(key)) return pending("invalid_financial_evidence");
      active.set(key, qty - released);
      quantities.set(id, (quantities.get(id) ?? 0) + qty - released);
      const lot = lotCosts.get(lotId);
      if (lot?.[unitKey] == null) return pending("missing_cost");
      calculatedCost += payrollMicro(lot[unitKey]) * BigInt(qty - released);
    }
    if (items.some(i => quantities.get(Number(i.id)) !== Number(i.orderedQty))) return pending("incomplete_allocations");
    if (payrollMicro(cost.costAmount) !== calculatedCost || payrollMicro(profit.costAmount) !== calculatedCost || profit.status !== "ready")
      return pending("audit_mismatch");
    if (source.currentAllocations !== undefined || source.currentLotCosts !== undefined) {
      const allocations = json(source.currentAllocations), lots = json(source.currentLotCosts);
      if (!Array.isArray(allocations) || !Array.isArray(lots)) return pending("current_cost_evidence_pending");
      const current = new Map<string, number>();
      for (const a of allocations) {
        const qty = Number(a.qty), released = Number(a.releasedQty), consumed = Number(a.consumedQty);
        if (![qty, released, consumed].every(Number.isSafeInteger) || qty <= 0 || released < 0 || consumed < 0 || released + consumed > qty)
          return pending("current_cost_evidence_pending");
        const key = `${positiveId(a.orderItemId)}:${positiveId(a.lotId)}`;
        if (current.has(key)) return pending("current_cost_evidence_pending");
        current.set(key, qty - released);
      }
      if (current.size !== active.size || [...active].some(([k, qty]) => current.get(k) !== qty))
        return pending("current_allocations_changed");
      const currentLots = new Map<number, any>();
      for (const lot of lots) {
        const id = positiveId(lot.lotId);
        if (currentLots.has(id)) return pending("current_cost_evidence_pending");
        currentLots.set(id, lot);
      }
      for (const [key, qty] of active) {
        if (!qty) continue;
        const id = Number(key.split(":")[1]), lot = currentLots.get(id), old = lotCosts.get(id);
        if (!lot || lot.reversedAt != null || ![true, 1].includes(lot.verified) || lot.packagePoolId != null ||
            lot.inboundStatus !== "received" || lot[unitKey] == null || payrollMicro(lot[unitKey]) !== payrollMicro(old[unitKey]))
          return pending("current_cost_evidence_pending");
      }
    }
    const amount = calculateHistoricalPayrollCommission({ salesAmount: source.totalAmount,
      costAmount: `${calculatedCost / MICRO}.${String(calculatedCost % MICRO).padStart(6, "0")}`,
      expenseAmount: source.salesExpenses, salesTaxMode: source.salesTaxMode }, source.profitPolicyVersion);
    if (amount === null) return pending("unknown_policy");
    result.ruleReady = true;
    if (!result.paid) return pending("bank_cash_collection_pending");
    if (!result.shipped) return pending("actual_shipment_pending");
    return { ...result, amountCents: amount, reason: "ready" };
  } catch {
    return pending("invalid_financial_evidence");
  }
}
export interface PayrollProcurementSalesEvidence extends PayrollSalesEvidence {
  id: number;
  enterpriseId: number;
  ownerUserId: number;
  procurementShipments: unknown;
}
export interface PayrollProcurementShare {
  ownerUserId: number;
  quantity: number;
  amountCents: number;
}
export interface PayrollProcurementSalesCalculation extends PayrollSalesCalculation {
  shares: Map<number, PayrollProcurementShare>;
}
export function apportionPayrollCents(
  total: number,
  weights: ReadonlyArray<{ id: number; weight: bigint }>
): Map<number, number> {
  const denominator = weights.reduce((n, row) => n + row.weight, 0n);
  if (
    denominator <= 0n ||
    new Set(weights.map(row => row.id)).size !== weights.length ||
    weights.some(row => row.weight < 0n)
  )
    throw new Error("Invalid apportionment weights");
  const portions = weights.map(row => ({
    id: row.id,
    cents: (BigInt(total) * row.weight) / denominator,
    remainder: (BigInt(total) * row.weight) % denominator,
  }));
  let remaining = BigInt(total) - portions.reduce((n, row) => n + row.cents, 0n);
  portions.sort((a, b) =>
    a.remainder === b.remainder
      ? a.id - b.id
      : a.remainder > b.remainder
        ? -1
        : 1
  );
  for (const row of portions)
    if (remaining > 0n) {
      row.cents++;
      remaining--;
    }
  if (remaining !== 0n) throw new Error("Apportionment did not conserve cents");
  return new Map(portions.map(row => [row.id, Number(row.cents)]));
}
export function calculatePayrollProcurementSalesEvidence(
  source: PayrollProcurementSalesEvidence
): PayrollProcurementSalesCalculation {
  const authority = calculatePayrollSalesEvidence(source);
  const pending = (reason: string): PayrollProcurementSalesCalculation => ({
    ...authority,
    amountCents: null,
    ruleReady: false,
    reason,
    shares: new Map(),
  });
  if (authority.amountCents === null || !authority.ruleReady)
    return pending(authority.reason);
  try {
    const enterpriseId = positiveId(source.enterpriseId),
      ownerUserId = positiveId(source.ownerUserId);
    positiveId(source.id);
    const items = json(source.orderItems),
      allocations = json(source.currentAllocations),
      lots = json(source.currentLotCosts),
      shipments = json(source.procurementShipments);
    if (![items, allocations, lots, shipments].every(Array.isArray))
      return pending("missing_procurement_mapping");
    const weights = items.map((item: any) => ({
      id: positiveId(item.id),
      weight: payrollMicro(item.lineAmount),
    }));
    if (
      weights.reduce((n: bigint, item: { id: number; weight: bigint }) => n + item.weight, 0n) !==
      payrollMicro(source.totalAmount)
    )
      return pending("procurement_line_amount_mismatch");
    const lotById = new Map<number, any>();
    for (const lot of lots) {
      const lotId = positiveId(lot.lotId);
      if (lotById.has(lotId)) return pending("invalid_procurement_mapping");
      lotById.set(lotId, lot);
    }
    const pairQuantities = new Map<string, number>();
    const pairConsumed = new Map<string, number>();
    const byLine = new Map<number, Map<number, number>>();
    for (const allocation of allocations) {
      if (
        positiveId(allocation.enterpriseId) !== enterpriseId ||
        positiveId(allocation.ownerUserId) !== ownerUserId
      )
        return pending("procurement_owner_mismatch");
      const itemId = positiveId(allocation.orderItemId),
        lotId = positiveId(allocation.lotId);
      const qty = Number(allocation.qty) - Number(allocation.releasedQty);
      if (!qty) continue;
      const lot = lotById.get(lotId);
      if (
        !lot ||
        positiveId(lot.enterpriseId) !== enterpriseId ||
        positiveId(lot.ownerUserId) !== ownerUserId ||
        (lot.inboundEnterpriseId == null
          ? ![true, 1].includes(lot.inboundOwnerMember)
          : positiveId(lot.inboundEnterpriseId) !== enterpriseId)
      )
        return pending("procurement_owner_mismatch");
      const inboundId = positiveId(lot.inboundOrderId),
        pair = `${itemId}:${lotId}`;
      if (pairQuantities.has(pair))
        return pending("invalid_procurement_mapping");
      pairQuantities.set(pair, qty);
      pairConsumed.set(pair, Number(allocation.consumedQty));
      const inbounds = byLine.get(itemId) ?? new Map<number, number>();
      const sum = (inbounds.get(inboundId) ?? 0) + qty;
      if (!Number.isSafeInteger(sum))
        return pending("invalid_procurement_mapping");
      inbounds.set(inboundId, sum);
      byLine.set(itemId, inbounds);
    }
    const actual = new Map<string, number>(),
      shipmentIds = new Set<number>();
    for (const shipment of shipments) {
      const id = positiveId(shipment.id);
      if (
        shipmentIds.has(id) ||
        positiveId(shipment.shipmentId) !== positiveId(shipment.headerId)
      )
        return pending("invalid_procurement_shipment");
      shipmentIds.add(id);
      const pair = `${positiveId(shipment.orderItemId)}:${positiveId(shipment.lotId)}`,
        qty = Number(shipment.qty);
      if (!Number.isSafeInteger(qty) || qty <= 0 || !pairQuantities.has(pair))
        return pending("invalid_procurement_shipment");
      const sum = (actual.get(pair) ?? 0) + qty;
      if (!Number.isSafeInteger(sum))
        return pending("invalid_procurement_shipment");
      actual.set(pair, sum);
    }
    if (
      actual.size !== pairQuantities.size ||
      [...pairQuantities].some(
        ([pair, qty]) =>
          actual.get(pair) !== qty || pairConsumed.get(pair) !== qty
      )
    )
      return pending("procurement_shipment_mapping_pending");
    const lineCents = apportionPayrollCents(authority.amountCents, weights);
    const shares = new Map<number, PayrollProcurementShare>();
    for (const item of items) {
      const inbounds = byLine.get(Number(item.id));
      if (
        !inbounds ||
        [...inbounds.values()].reduce((n, qty) => n + qty, 0) !==
          Number(item.orderedQty)
      )
        return pending("incomplete_procurement_mapping");
      const portions = apportionPayrollCents(
        lineCents.get(Number(item.id))!,
        [...inbounds].map(([id, qty]) => ({ id, weight: BigInt(qty) }))
      );
      for (const [id, qty] of inbounds) {
        const previous = shares.get(id);
        shares.set(id, {
          ownerUserId,
          quantity: (previous?.quantity ?? 0) + qty,
          amountCents: (previous?.amountCents ?? 0) + portions.get(id)!,
        });
      }
    }
    if (
      [...shares.values()].reduce((n, share) => n + share.amountCents, 0) !==
      authority.amountCents
    )
      return pending("invalid_procurement_mapping");
    return { ...authority, shares };
  } catch {
    return pending("invalid_procurement_mapping");
  }
}
