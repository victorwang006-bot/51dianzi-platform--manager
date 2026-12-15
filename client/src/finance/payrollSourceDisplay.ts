import type {
  FinancePayrollProcurementDocument,
  FinancePayrollSourceItem,
} from "@shared/financeEquity";

export interface PayrollSourceDisplayGroup {
  key: string;
  items: FinancePayrollSourceItem[];
  document?: FinancePayrollProcurementDocument;
}

const isPositiveId = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= 2147483647;

const isNullablePositiveId = (value: unknown): value is number | null =>
  value === null || isPositiveId(value);

function procurementDocumentGroupKey(item: FinancePayrollSourceItem): string | null {
  const doc = item.procurementDocument;
  if (
    item.kind !== "procurement" ||
    !doc ||
    !isPositiveId(item.enterpriseId) ||
    !isPositiveId(item.orderId) ||
    !isPositiveId(doc.ownerUserId) ||
    !isNullablePositiveId(doc.packagePoolId) ||
    !isNullablePositiveId(doc.bulkBatchId) ||
    (doc.packagePoolId === null && doc.bulkBatchId === null) ||
    !isPositiveId(doc.primaryInboundOrderId) ||
    typeof doc.primarySlipNo !== "string" ||
    !doc.primarySlipNo.trim() ||
    !isPositiveId(doc.memberCount) ||
    doc.memberCount < 2 ||
    !item.party.trim()
  )
    return null;
  return JSON.stringify([
    item.enterpriseId,
    doc.ownerUserId,
    doc.packagePoolId,
    doc.bulkBatchId,
    item.party,
  ]);
}

function sameProcurementDocument(
  a: FinancePayrollProcurementDocument,
  b: FinancePayrollProcurementDocument
): boolean {
  return (
    a.ownerUserId === b.ownerUserId &&
    a.packagePoolId === b.packagePoolId &&
    a.bulkBatchId === b.bulkBatchId &&
    a.primaryInboundOrderId === b.primaryInboundOrderId &&
    a.primarySlipNo === b.primarySlipNo &&
    a.memberCount === b.memberCount
  );
}

export function groupPayrollSourceItems(
  items: readonly FinancePayrollSourceItem[]
): PayrollSourceDisplayGroup[] {
  const byDocument = new Map<string, FinancePayrollSourceItem[]>();
  for (const item of items) {
    const groupKey = procurementDocumentGroupKey(item);
    if (groupKey !== null)
      byDocument.set(groupKey, [...(byDocument.get(groupKey) ?? []), item]);
  }
  const validGroups = new Map<string, PayrollSourceDisplayGroup>();
  const keyCounts = new Map<string, number>();
  for (const item of items)
    keyCounts.set(item.key, (keyCounts.get(item.key) ?? 0) + 1);
  for (const [groupKey, groupItems] of byDocument) {
    const doc = groupItems[0].procurementDocument!;
    if (
      groupItems.length !== doc.memberCount ||
      new Set(groupItems.map(item => item.orderId)).size !== groupItems.length ||
      groupItems.some(
        item =>
          keyCounts.get(item.key) !== 1 ||
          !sameProcurementDocument(doc, item.procurementDocument!)
      ) ||
      !groupItems.some(
        item =>
          item.orderId === doc.primaryInboundOrderId &&
          item.orderNo === doc.primarySlipNo
      )
    )
      continue;
    validGroups.set(groupKey, {
      key: `document:${groupKey}`,
      items: groupItems,
      document: doc,
    });
  }
  const emitted = new Set<string>();
  const result: PayrollSourceDisplayGroup[] = [];
  for (const item of items) {
    const groupKey = procurementDocumentGroupKey(item);
    const group = groupKey === null ? undefined : validGroups.get(groupKey);
    if (group && groupKey !== null) {
      if (!emitted.has(groupKey)) {
        emitted.add(groupKey);
        result.push(group);
      }
    } else {
      result.push({ key: item.key, items: [item] });
    }
  }
  return result;
}

export function sumPayrollSourceAmounts(
  items: readonly FinancePayrollSourceItem[]
): number | null {
  let total = 0n;
  for (const item of items) {
    if (
      item.amountCents === null ||
      !Number.isSafeInteger(item.amountCents) ||
      item.amountCents < 0
    )
      return null;
    total += BigInt(item.amountCents);
  }
  return total > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(total);
}
