import { documentMembers } from "./inboundLogicalDocument";

const confirmedCategoryNames = new Set(["芯片", "线材", "天线", "模组"]);
export type SupplierCorrectionPayload = {
  id: number;
  expectedRevision: string;
  requestId: string;
  reason: string;
  rows: Array<{ id: number; revision: number; supplierName?: string; note?: string }>;
};

/** Suggestions only: a matching word becomes a category only after explicit user confirmation. */
export function supplierCategoryOptions(document: any): string[] {
  return paymentSupplierNames(document).filter(name => confirmedCategoryNames.has(name));
}
/** Match the payment service's normalized names; cancelled members are not payable. */
export function paymentSupplierNames(document: any): string[] {
  return [...new Set<string>(documentMembers(document)
    .filter((member: any) => member.status !== "cancelled")
    .map((member: any) => String(member.supplierName ?? "").normalize("NFKC").trim()))];
}
export function hasSinglePaymentSupplier(document: any): boolean {
  const names = paymentSupplierNames(document);
  return names.length === 1 && Boolean(names[0]);
}
export function supplierPaymentAcknowledgementRequired(document: any, entries: any[]): boolean {
  return entries.length > 0 || [document?.documentPaidAmount, document?.paidAmount,
    ...documentMembers(document).map((member: any) => member.paidAmount)]
    .some(amount => amount != null && Number(amount) !== 0);
}

/** No price/payment/quantity/fee/attachment fields may enter this metadata-only transaction. */
export function buildSupplierCorrection(input: {
  document: any;
  entries: unknown;
  loaded: boolean;
  supplierName: string;
  sameSupplierConfirmed: boolean;
  paymentHistoryConfirmed: boolean;
  categoryNames?: string[];
  requestId: string;
}): { payload: SupplierCorrectionPayload; affectedCount: number; preserved: Array<{ id: number; slipNo: string; oldName: string; note: string }> } {
  const { document, entries } = input;
  if (!input.loaded || !Array.isArray(entries)) throw new Error("完整单据及付款记录尚未核验，请重新加载后修改");
  if (!document || !/^[a-f0-9]{64}$/.test(document.documentRevision ?? "")) throw new Error("单据版本不可用，请关闭后重新打开");
  const members: any[] = documentMembers(document);
  if (!document.documentKey || !Number.isInteger(document.id) || !members.some(member => member.id === document.id) || !Array.isArray(document.items) || members.length !== document.documentItemCount || !members.length || members.length > 200 || new Set(members.map(member => member.id)).size !== members.length)
    throw new Error("完整物料成员未返回，请关闭后重新打开");
  if (members.some(member => !Number.isInteger(member.id) || member.id <= 0 || !Number.isInteger(member.revision) || member.revision < 0))
    throw new Error("物料版本不可用，请关闭后重新打开");
  const supplierName = input.supplierName.trim();
  if (!supplierName) throw new Error("请输入真实供应商名称");
  if (supplierName.length > 128) throw new Error("供应商名称不能超过128字");
  if (!input.sameSupplierConfirmed) throw new Error("请确认本单有效物料实际为同一供应商；真实多供应商不能统一");
  if (supplierPaymentAcknowledgementRequired(document, entries) && !input.paymentHistoryConfirmed) throw new Error("请确认已有付款记录金额、ID及原RK归属不变");
  if (!/^[A-Za-z0-9-]{16,64}$/.test(input.requestId)) throw new Error("请求标识无效，请重新打开");
  const preserved: Array<{ id: number; slipNo: string; oldName: string; note: string }> = [];
  const rows = members.map(member => {
    const identity = { id: member.id, revision: member.revision };
    if (member.status === "cancelled" || member.supplierName === supplierName) return identity;
    const oldName = String(member.supplierName ?? "");
    const marker = oldName.trim()
      ? `${confirmedCategoryNames.has(oldName.trim()) && input.categoryNames?.includes(oldName.trim()) ? "物料类别" : "原供应商字段"}：${oldName}`
      : "原供应商字段：（空）";
    const oldNote = String(member.note ?? "");
    const note = `${oldNote}${oldNote ? "\n" : ""}${marker}`;
    if (note.length > 500) throw new Error(`${member.slipNo || member.id} 保留旧供应商字段后备注超过500字；请先整理该行备注，不会截断原备注`);
    preserved.push({ id: member.id, slipNo: member.slipNo || String(member.id), oldName, note });
    return { ...identity, supplierName, note };
  });
  if (!preserved.length) throw new Error("供应商名称未变化，或本单没有可修改的有效物料");
  return {
    payload: { id: document.id, expectedRevision: document.documentRevision, requestId: input.requestId,
      reason: "用户核对实际同一供应商后修改供应商资料；保留旧字段及原付款归属", rows },
    affectedCount: preserved.length,
    preserved,
  };
}
