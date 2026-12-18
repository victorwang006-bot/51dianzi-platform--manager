import { useMemo } from "react";
import { useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import DashboardLayout from "@/components/DashboardLayout";
import { hasAdminOfficialMallInquiryAccess } from "@/components/admin/adminWorkspaceNavigationModel";
import {
  getBusinessNavigationDisplayState,
  getBusinessNavigationQueryKey,
  shouldRetryBusinessNavigation,
} from "@/lib/businessNavigationQuery";
import { hasBusinessWorkbenchCapability } from "@/lib/businessWorkbenchCapabilities";
import BusinessWorkbenchPage from "./BusinessWorkbenchPage";
import OfficialMallInquiryReception from "./OfficialMallInquiryReception";

type ReceptionTab = "official" | "enterprise";

export default function InquiryReceptionWorkspace() {
  const { user } = useAuth();
  const [location, navigate] = useLocation();
  const search = useSearch();
  const trpcUtils = trpc.useUtils();

  const canAccessOfficial = hasAdminOfficialMallInquiryAccess(user);

  const accountId = user?.id;
  const businessNavigationQuery = useQuery({
    queryKey: getBusinessNavigationQueryKey(accountId),
    queryFn: ({ signal }) => trpcUtils.client.business.navigation.query(undefined, { signal }),
    enabled: Boolean(accountId) && canAccessOfficial,
    retry: shouldRetryBusinessNavigation,
    refetchOnWindowFocus: true,
  });

  const businessNavState = getBusinessNavigationDisplayState({
    enabled: Boolean(accountId) && canAccessOfficial,
    isPending: businessNavigationQuery.isPending,
    isSuccess: businessNavigationQuery.isSuccess,
    isError: businessNavigationQuery.isError,
    data: businessNavigationQuery.data,
  });

  const hasEnterpriseInquiry = hasBusinessWorkbenchCapability(
    businessNavState.workbenchCapabilities,
    "inquiry.receive",
  );

  const officialUnreadQuery = trpc.officialMallInquiry.unreadCount.useQuery(undefined, {
    enabled: canAccessOfficial,
    refetchInterval: 15_000,
  });
  const officialUnread = Math.max(0, Number(officialUnreadQuery.data?.total ?? 0));

  const activeTab = useMemo<ReceptionTab>(() => {
    if (!canAccessOfficial) return "enterprise";
    const requested = new URLSearchParams(search).get("tab");
    if (requested === "enterprise" && hasEnterpriseInquiry) return "enterprise";
    return "official";
  }, [canAccessOfficial, hasEnterpriseInquiry, search]);

  const switchTab = (next: ReceptionTab) => {
    const params = new URLSearchParams(search);
    params.set("tab", next);
    params.delete("conversationId");
    params.delete("inquiryId");
    navigate(`${location.split("?")[0]}?${params.toString()}`);
  };

  // Unauthorized admins keep the exact existing enterprise reception experience with zero changes.
  if (!canAccessOfficial) {
    return <BusinessWorkbenchPage routeBase="/workbench" />;
  }

  const tabHeader = hasEnterpriseInquiry ? (
    <div
      className="flex items-center gap-2 px-4 py-2 bg-white border-b border-slate-200"
      data-testid="inquiry-reception-tabs"
    >
      <button
        type="button"
        onClick={() => switchTab("official")}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
          activeTab === "official"
            ? "bg-blue-600 text-white shadow-xs"
            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
        }`}
      >
        <span>51自营询价</span>
        {officialUnread > 0 && (
          <span
            className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${
              activeTab === "official" ? "bg-white text-blue-700" : "bg-red-500 text-white"
            }`}
          >
            {officialUnread > 99 ? "99+" : officialUnread}
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={() => switchTab("enterprise")}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
          activeTab === "enterprise"
            ? "bg-blue-600 text-white shadow-xs"
            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
        }`}
      >
        <span>企业询价接待</span>
      </button>
    </div>
  ) : null;

  if (activeTab === "enterprise") {
    return <BusinessWorkbenchPage routeBase="/workbench" headerSlot={tabHeader} />;
  }

  return (
    <DashboardLayout>
      {tabHeader}
      <OfficialMallInquiryReception />
    </DashboardLayout>
  );
}
