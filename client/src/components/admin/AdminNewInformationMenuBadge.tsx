import type { AdminNewInformationModule, AdminNewInformationModuleSummary } from "@shared/adminNewInformation";
import type { SalesOrderSource } from "@/lib/salesOrderWorkspace";
import { useAdminNewInformationContext } from "@/lib/adminNewInformation";
import { AdminNewInformationBadge } from "./AdminNewInformationBadge";

export function adminNewInformationModuleForPath(path: string): AdminNewInformationModule | undefined {
  if (path === "/workbench/customers") return "customers";
  if (path === "/workbench/channel-inventory") return "inventory";
  if (path === "/workbench/mall-materials") return "mall";
  if (path === "/workbench/inquiries") return "reception";
  if (["/workbench/procurement-demands", "/workbench/procurement/demands"].includes(path)) return "procurement";
  if (path === "/workbench/inbound") return "inbound";
  if (["/workbench/orders", "/workbench/sales-orders", "/workbench/outbound", "/orders"].includes(path)) return "sales";
  return undefined;
}
export const adminNewInformationModuleLabels: Record<AdminNewInformationModule, string> = {
  customers: "客户列表", inventory: "库存列表", mall: "商城物料", reception: "询价接待",
  procurement: "采购需求", inbound: "采购入库", sales: "销售订单",
};
export type AdminSalesNotificationEntry = SalesOrderSource | "platform";
/** The sales menu contains seller/CRM lists, not the separate native platform list. */
export function getAdminSalesEntryCount(
  data: AdminNewInformationModuleSummary | undefined,
  total: number | undefined,
  source?: AdminSalesNotificationEntry,
): number | undefined {
  if (total === undefined || !data) return undefined;
  const child = (key: AdminSalesNotificationEntry) => data.children?.[key] ?? (data.available ? 0 : undefined);
  if (source) return child(source);
  const mall = child("mall"), business = child("business");
  return mall === undefined || business === undefined ? undefined : mall + business;
}
export function AdminNewInformationMenuBadge({ module, source }: {
  module: AdminNewInformationModule;
  source?: AdminSalesNotificationEntry;
}) {
  const { summary } = useAdminNewInformationContext();
  const total = summary.count(module);
  const data = summary.moduleSummary(module);
  const lastKnown = summary.isModuleLastKnown(module);
  const count = module === "sales" ? getAdminSalesEntryCount(data, total, source) : total;
  if (summary.syncState(module) === "disabled") return null;
  return <span className="admin-new-information-nav-slot" data-admin-new-information-slot={module}>
    <AdminNewInformationBadge count={count} placement="nav" lastKnown={lastKnown}
      updateState={summary.presentationState(module)} lastSuccessfulAt={summary.moduleLastSuccessfulAt(module)}
      ariaLabel={count === undefined ? undefined : `${source === "platform" ? "平台订单" : adminNewInformationModuleLabels[module]}${source === "business" ? "·业务订单" : source === "mall" ? "·商城订单" : ""}：${count}条未查看新信息`} />
  </span>;
}
