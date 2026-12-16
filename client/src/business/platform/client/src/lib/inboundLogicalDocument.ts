import { emptyForm, formatInboundPricePlain, parsePlannedSalePriceInput, uppercasePartNumber } from "./inboundOrderEditorModel";
import { inboundPackageFormValues } from "./inboundPackagePricing";

/** Server-owned membership: never reconstruct a package from filtered list rows. */
export function documentMembers<T extends { id: number }>(
  document: T & { items?: T[] }
): T[] {
  const members = document.items?.length ? document.items : [document];
  const primaryIndex = members.findIndex(member => member.id === document.id);
  // The editor's first form belongs to the document's primary RK. Keep all
  // other server-owned members in their original order without mutating items.
  return primaryIndex > 0
    ? [members[primaryIndex], ...members.slice(0, primaryIndex), ...members.slice(primaryIndex + 1)]
    : members;
}
export function documentMemberIds(document: any): number[] {
  return documentMembers(document).map((item: any) => item.id);
}
export function documentActiveMembers<T extends { id: number; status?: string }>(
  document: T & { items?: T[]; documentStatus?: string }
): T[] {
  const members = documentMembers(document);
  if ((document.documentStatus || document.status) === "cancelled") return members;
  const live = members.filter(member => member.status !== "cancelled");
  return live.length ? live : members;
}
/** A sale flag, not a sum of possibly overlapping sales-order counts. */
export function documentHasSales(document: any): boolean {
  return documentMembers(document).some(
    (member: any) => member.status !== "cancelled" && Number(member.linkedSalesOrderCount || 0) > 0
  );
}
export function documentHasNew(
  document: any,
  getRow: (ref: string) => { isNew: boolean }
): boolean {
  return documentMembers(document).some(
    (item: any) => getRow(`inbound:${item.id}`).isNew
  );
}
export function documentStatusLabel(document: any): string {
  return (
    (
      {
        in_transit: "在途",
        partial: "部分入库",
        received: "已入库",
        cancelled: "已作废",
      } as Record<string, string>
    )[document.documentStatus || document.status] || "—"
  );
}
/** Alias authoritative aggregates for existing amount/status renderers, retaining raw members. */
export function presentInboundDocument(document: any): any {
  if (!document) throw new Error("入库单详情未返回，请重试");
  if (!document.documentKey) return document;
  return {
    ...document,
    status:
      document.documentStatus === "partial"
        ? "in_transit"
        : document.documentStatus || document.status,
    costTotal: document.documentCostTotal,
    payableAmount: document.documentPayableAmount,
    paidAmount: document.documentPaidAmount,
    outstandingAmount: document.documentOutstandingAmount,
    paymentCategory: document.documentPaymentCategory,
    paymentPercentage:
      document.documentPayableAmount != null &&
      Number(document.documentPayableAmount) > 0
        ? Math.round(
            (Number(document.documentPaidAmount) /
              Number(document.documentPayableAmount)) *
              100
          )
        : null,
  };
}
export function documentItemForm(row: any): any {
  return {
    ...emptyForm(),
    ...row,
    ...inboundPackageFormValues(row),
    status: row.status === "received" ? "received" : "in_transit",
    partNumber: uppercasePartNumber(row.partNumber || ""),
    qty: String(
      row.status === "received" ? (row.actualQty ?? row.qty) : row.qty
    ),
    unitCost: row.unitCost == null ? "" : String(Number(row.unitCost)),
    plannedSalePrice: formatInboundPricePlain(row.plannedSalePrice),
    prodYear: row.prodYear || "",
    brand: row.brand || "",
    supplierName: row.supplierName || "",
    supplierContact: row.supplierContact || "",
    supplierPhone: row.supplierPhone || "",
    packageType: row.packageType || "",
    lotNumber: row.lotNumber || "",
    location: row.location || "",
    note: row.note || "",
    supplierOrderNo: row.supplierOrderNo || "",
    inboundDate: String(row.inboundDate || "").slice(0, 10),
    photos: Array.isArray(row.photos) ? row.photos : [],
  };
}
export function documentSuppliers(document: any): string[] {
  return [
    ...new Set<string>(
      documentMembers(document).map((item: any) =>
        String(item.supplierName || "").trim()
      )
    ),
  ];
}
export function documentBrands(document: any): string[] {
  return [
    ...new Set<string>(
      documentMembers(document)
        .map((item: any) => String(item.brand || "").trim())
        .filter(Boolean)
    ),
  ];
}
export function documentBrandSummary(document: any): string {
  const brands = documentBrands(document);
  if (brands.length === 0) return "—";
  if (brands.length === 1) return brands[0];
  return `${brands[0]} 等 ${brands.length} 品牌`;
}
export function documentPartPreviewTitle(document: any): string {
  const members = documentMembers(document);
  if (members.length <= 1) return String(document.partNumber || "");
  const preview = members
    .slice(0, 5)
    .map((member: any) => String(member.partNumber || "").trim())
    .filter(Boolean)
    .join("、");
  return members.length > 5
    ? `${preview} 等共 ${members.length} 种物料`
    : preview;
}
export function documentEditRows(
  document: any,
  items: any[],
  shared: any,
  costs: any[],
  feesChanged: boolean
) {
  const members: any[] = documentMembers(document);
  if (
    members.length !== items.length ||
    members.some(
      (member, index) => member.id !== (index ? items[index].id : document.id)
    )
  )
    throw new Error("成员发生变化，请重新打开完整入库单");
  const multipleSuppliers = documentSuppliers(document).length > 1;
  return members.map((member, index) => {
    const item = items[index];
    const plannedParsed = parsePlannedSalePriceInput(item.plannedSalePrice);
    return {
      id: member.id,
      revision: Number(member.revision ?? 0),
      // Attribution remains per RK, never rewrite a historical owner to the current actor.
      supplierName: multipleSuppliers
        ? member.supplierName
        : shared.supplierName.trim(),
      supplierContact: multipleSuppliers
        ? member.supplierContact || ""
        : shared.supplierContact.trim(),
      supplierPhone: multipleSuppliers
        ? member.supplierPhone || ""
        : shared.supplierPhone.trim(),
      supplierOrderNo:
        shared.supplierOrderNo === (document.supplierOrderNo || "")
          ? member.supplierOrderNo || ""
          : shared.supplierOrderNo.trim(),
      note:
        shared.note === (document.note || "")
          ? item.note.trim()
          : shared.note.trim(),
      packageType: item.packageType.trim(),
      lotNumber: item.lotNumber.trim(),
      location: item.location.trim(),
      ...(plannedParsed.ok ? { plannedSalePrice: plannedParsed.value } : {}),
      ...(member.status === "received" || member.status === "cancelled"
        ? {}
        : {
            partNumber: uppercasePartNumber(item.partNumber).trim(),
            brand: item.brand.trim(),
            prodYear: item.prodYear.trim(),
            qty: Number(item.qty),
            inboundDate:
              shared.inboundDate ===
              String(document.inboundDate || "").slice(0, 10)
                ? String(member.inboundDate || "").slice(0, 10)
                : shared.inboundDate,
          }),
      ...(member.packagePoolId != null || member.status === "received"
        ? {}
        : {
            unitCost: item.unitCost.trim() ? Number(item.unitCost) : undefined,
            unitCostBasis: shared.unitCostBasis,
            taxRate: Number(shared.taxRate),
          }),
      ...(index === 0
        ? {
            photos: shared.photos.map(({ key, name, mimeType, size }: any) => ({
              key,
              name,
              mimeType,
              size,
            })),
          }
        : {}),
      ...(feesChanged && member.status === "in_transit"
        ? {
            costs: costs
              .filter(
                (cost: any) =>
                  Number(cost.inboundOrderId ?? document.id) === member.id
              )
              .map(({ inboundOrderId, ...cost }: any) => cost),
          }
        : {}),
    };
  });
}
