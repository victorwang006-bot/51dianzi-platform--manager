import { useAuth } from "@/_core/hooks/useAuth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Archive,
  Database,
  BarChart3,
  Boxes,
  ClipboardList,
  Contact,
  LogOut,
  PackagePlus,
  ReceiptText,
  MessagesSquare,
  ShieldAlert,
  Store,
  ShoppingCart,
  Truck,
  User,
  UserCog,
  Users,
  Settings2,
  Warehouse,
} from "lucide-react";
import { MessageSquare } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { buildBusinessNavigationTarget } from "@/lib/businessNavigation";
import { DEFAULT_ADMIN_PATH } from "@/lib/adminRoutes";
import { salesOrderSourceTarget, type SalesOrderSource } from "@/lib/salesOrderWorkspace";
import {
  getAdminMessageUnreadQueryOptions,
  getAdminMessageUnreadTotal,
} from "@/lib/adminMessageRefresh";
import { useEffect, useMemo, useRef } from "react";
import { useLocation, useSearch } from "wouter";
import {
  channelInventoryTabLocation,
  type ChannelInventoryNavigationTab,
  type ChannelInventoryNavigationView,
} from "@/lib/channelInventoryNavigation";
import { DashboardLayoutSkeleton } from "./DashboardLayoutSkeleton";
import { Logo } from "./Logo";
import {
  AdminWorkspaceTabs,
  AdminWorkspaceLocation,
} from "./admin/AdminWorkspaceNavigation";
import {
  preloadAdminRoute,
  type AdminNavigationChunk,
} from "@/lib/adminRouteChunks";
import {
  hasAdminPermission,
  type AdminPermission,
  type AdminRole,
} from "@shared/adminPermissions";
import {
  hasBusinessWorkbenchCapability,
  type BusinessWorkbenchCapability,
} from "@/lib/businessWorkbenchCapabilities";
import {
  getBusinessNavigationDisplayState,
  getBusinessNavigationQueryKey,
  shouldRetryBusinessNavigation,
  type BusinessNavigationDisplayState,
} from "@/lib/businessNavigationQuery";
import {
  ADMIN_NOTIFICATION_MODULE_BY_PATH,
  type AdminNotificationModule,
} from "@shared/adminModuleNotifications";
import { useQuery } from "@tanstack/react-query";
import {
  hasAdminChannelInventoryRead,
  hasAdminOfficialMallInquiryAccess,
  hasNativeFinanceAccount,
} from "./admin/adminWorkspaceNavigationModel";
import {
  AdminNewInformationProvider,
  type AdminNewInformationClient,
  type AdminNewInformationRequestOptions,
} from "@/lib/adminNewInformation";
import { AdminNewInformationMenuBadge, adminNewInformationModuleForPath } from "./admin/AdminNewInformationMenuBadge";
import { ADMIN_NEW_INFORMATION_MODULES, type AdminNewInformationModule, type AdminNewInformationSummary, type AdminNewInformationInspection } from "@shared/adminNewInformation";
import "./DashboardLayout.css";

type AdminNewInformationRPC = {
  newInformation: {
    summary: { query(input: undefined, options?: AdminNewInformationRequestOptions): Promise<AdminNewInformationSummary> };
    inspect: { query(input: {module: AdminNewInformationModule; refs: string[]; scope?: string}, options?: AdminNewInformationRequestOptions): Promise<AdminNewInformationInspection> };
    markDisplayed: { mutate(input: {receipts: string[]}, options?: AdminNewInformationRequestOptions): Promise<unknown> };
    unreadRefs: { query(input: {module: "customers"; scope?: string}, options?: AdminNewInformationRequestOptions): Promise<{refs: string[]; available: true}> };
  };
};

type MenuItem = {
  icon: typeof Database;
  label: string;
  path: string;
  /** Native admin page authorization only. */
  permission?: AdminPermission;
  /** Bound portal-staff projection only; never copied into adminPermissions. */
  workbenchCapability?: BusinessWorkbenchCapability;
  /** Self-account access only; this is never a grant for business modules. */
  selfAccount?: boolean;
  /** Display-only staff fallback; it is OR-ed with native admin permission. */
  fallbackWorkbenchCapability?: BusinessWorkbenchCapability;
  chunk?: AdminNavigationChunk;
  nested: boolean;
  notificationModule?: AdminNotificationModule;
};

const menuGroups: Array<{ label: string; items: MenuItem[] }> = [
  {
    label: "库存管理",
    items: [
      {
        icon: Boxes,
        label: "我的库存",
        path: "/workbench/inventory",
        workbenchCapability: "inventory.read",
        nested: false,
      },
      {
        icon: Boxes,
        label: "商城物料",
        path: "/workbench/mall-materials",
        permission: "officialInventory.read",
        chunk: "officialMall",
        nested: false,
      },
      {
        icon: PackagePlus,
        label: "发布库存",
        path: "/workbench/publish",
        workbenchCapability: "inventory.publish",
        nested: false,
      },
      {
        icon: Warehouse,
        label: "采购入库",
        path: "/workbench/inbound",
        workbenchCapability: "inventory.inbound",
        nested: false,
      },
      {
        icon: Archive,
        label: "渠道库存",
        path: "/workbench/channel-inventory",
        workbenchCapability: "inventory.channel",
        chunk: "officialChannelInventory",
        nested: false,
      },
    ],
  },
  {
    label: "客户管理",
    items: [
      {
        icon: Contact,
        label: "客户列表",
        path: "/workbench/customers",
        workbenchCapability: "customers.manage",
        nested: false,
      },
      {
        icon: ReceiptText,
        label: "销售订单",
        path: "/workbench/orders",
        workbenchCapability: "crm.sales_orders",
        nested: false,
      },
      {
        icon: Truck,
        label: "出库管理",
        path: "/workbench/outbound",
        workbenchCapability: "marketplace.seller",
        nested: false,
      },
      {
        icon: MessageSquare,
        label: "询价接待",
        path: "/workbench/inquiries",
        workbenchCapability: "inquiry.receive",
        nested: false,
      },
    ],
  },
  {
    label: "采购需求",
    items: [
      {
        icon: ClipboardList,
        label: "采购需求",
        path: "/workbench/procurement-demands",
        workbenchCapability: "procurement.demands",
        nested: false,
      },
    ],
  },
  {
    label: "运营管理",
    items: [
      {
        icon: Store,
        label: "商户管理",
        path: "/merchants",
        permission: "merchants.read",
        chunk: "merchants",
        nested: false,
        notificationModule: "merchants",
      },
      {
        icon: Database,
        label: "物料数据库",
        path: "/materials",
        permission: "materials.read",
        chunk: "materials",
        nested: false,
      },
      {
        icon: ShoppingCart,
        label: "平台订单",
        path: "/orders",
        permission: "orders.read",
        chunk: "orders",
        nested: false,
        notificationModule: "orders",
      },
      {
        icon: MessageSquare,
        label: "消息中心",
        path: "/messages",
        permission: "messages.read",
        chunk: "messages",
        nested: false,
      },
      {
        icon: MessagesSquare,
        label: "评价管理",
        path: "/reviews",
        permission: "logs.read",
        chunk: "reviews",
        nested: false,
        notificationModule: "reviews",
      },
      {
        icon: Users,
        label: "平台用户",
        path: "/portal-users",
        permission: "portalUsers.read",
        chunk: "portalUsers",
        nested: false,
        notificationModule: "portalUsers",
      },
      {
        icon: BarChart3,
        label: "运营数据",
        path: "/analytics",
        permission: "analytics.read",
        chunk: "analytics",
        nested: false,
      },
      {
        icon: ReceiptText,
        label: "财务中心",
        path: "/operations/finance",
        selfAccount: true,
        chunk: "operationsFinance",
        nested: false,
      },
    ],
  },
  {
    label: "系统设置",
    items: [
      {
        icon: UserCog,
        label: "员工与权限",
        path: "/staff",
        permission: "admins.manage",
        fallbackWorkbenchCapability: "enterprise.members.manage",
        chunk: "staff",
        nested: false,
      },
      {
        icon: Store,
        label: "公司信息",
        path: "/workbench/company-info",
        workbenchCapability: "company.read",
        nested: false,
      },
      {
        icon: ClipboardList,
        label: "员工操作记录",
        path: "/workbench/user-records",
        workbenchCapability: "enterprise.members.manage",
        nested: false,
      },
      {
        icon: ShieldAlert,
        label: "异常日志",
        path: "/exception-logs",
        permission: "logs.read",
        chunk: "exceptionLogs",
        nested: false,
      },
    ],
  },
];

menuGroups[menuGroups.length - 1].items.push(
  { icon: User, label: "个人中心", path: "/profile", selfAccount: true, chunk: "profile", nested: false },
  { icon: Users, label: "团队管理", path: "/teams", permission: "admins.manage", chunk: "organization", nested: false },
  { icon: Settings2, label: "角色模板", path: "/role-templates", permission: "admins.manage", chunk: "organization", nested: false },
  { icon: ClipboardList, label: "授权审计", path: "/permission-audit", permission: "admins.manage", chunk: "organization", nested: false },
);

const isMenuPathActive = (location: string, path: string) =>
  location === path || (path !== "/" && location.startsWith(`${path}/`));

const adminRoleLabels: Record<string, string> = {
  super_admin: "超级管理员",
  operation: "平台运营",
  merchant_mgr: "商户管理",
  customer_svc: "客服/售后",
  risk_control: "风控审核",
  finance: "财务结算",
  auditor: "审计人员",
};

// Visual scope only: body-mounted portals from both component libraries must
// share the shell typography. Reference counting also tolerates nested layouts
// and React StrictMode without leaking the marker onto the login/public route.
let adminReadabilityMounts = 0;
let previousAdminReadability: string | undefined;

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { loading, user } = useAuth();

  useEffect(() => {
    if (adminReadabilityMounts++ === 0) {
      previousAdminReadability = document.body.dataset.adminReadability;
      document.body.dataset.adminReadability = "true";
    }
    return () => {
      if (--adminReadabilityMounts !== 0) return;
      if (previousAdminReadability === undefined) {
        delete document.body.dataset.adminReadability;
      } else {
        document.body.dataset.adminReadability = previousAdminReadability;
      }
    };
  }, []);

  if (loading) {
    return <DashboardLayoutSkeleton />;
  }

  if (!user) {
    return <DashboardLayoutSkeleton />;
  }

  if (user.role !== "admin") {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <div className="flex flex-col items-center gap-6 p-8 max-w-md w-full text-center">
          <Logo className="h-12 w-auto object-contain" />
          <ShieldAlert className="h-12 w-12 text-amber-500" />
          <h1 className="text-xl font-semibold">暂无访问权限</h1>
          <p className="text-sm text-muted-foreground">
            您的账号（{user.name || user.email || "未知"}
            ）尚未被授予后台管理权限。 请联系平台超级管理员为您分配角色后再试。
          </p>
        </div>
      </div>
    );
  }

  return <DashboardLayoutContent>{children}</DashboardLayoutContent>;
}

type DashboardLayoutContentProps = { children: React.ReactNode };

function BusinessNavigationStatus({
  state,
  isRetrying,
  onRetry,
}: {
  state: BusinessNavigationDisplayState;
  isRetrying: boolean;
  onRetry: () => void;
}) {
  if (state.status === "ready") return null;

  if (state.status === "loading") {
    return (
      <div
        aria-live="polite"
        aria-busy="true"
        className="mx-2 mb-2 flex items-center gap-2 rounded-md border border-sidebar-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
        data-business-navigation-state="loading"
      >
        <span
          aria-hidden="true"
          className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-muted-foreground/40"
        />
        <span>正在核验业务入口…</span>
      </div>
    );
  }

  if (state.status === "empty") {
    return (
      <div
        aria-live="polite"
        aria-disabled="true"
        className="mx-2 mb-2 rounded-md border border-sidebar-border px-3 py-2 text-xs text-muted-foreground"
        data-business-navigation-state="empty"
      >
        当前账号暂无业务工作台入口
      </div>
    );
  }

  return (
    <div
      aria-live="assertive"
      className="mx-2 mb-2 rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs text-muted-foreground"
      data-business-navigation-state="error"
    >
      <p>业务工作台暂时不可用，未显示业务入口。</p>
      <button
        type="button"
        aria-label="只读重新获取业务导航"
        className="mt-1 text-xs font-medium text-primary underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isRetrying}
        onClick={onRetry}
      >
        {isRetrying ? "重试中…" : "重试"}
      </button>
    </div>
  );
}

function DashboardLayoutContent({ children }: DashboardLayoutContentProps) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const search = useSearch();
  const navigationLocation = location.includes("?")
    ? location : `${location}${search ? `?${search.replace(/^\?/, "")}` : ""}`;
  const adminRole = (user as { adminRole?: AdminRole } | null)?.adminRole ?? "";
  const adminPermissions = (user as { permissions?: string[] } | null)
    ?.permissions;
  const trpcUtils = trpc.useUtils();
  const newInformationRPC = trpcUtils.client as unknown as AdminNewInformationRPC;
  const newInformationClient = useMemo<AdminNewInformationClient>(() => ({
    summary: options => newInformationRPC.newInformation.summary.query(undefined, options),
    inspect: (input, options) => newInformationRPC.newInformation.inspect.query(input, options),
    markDisplayed: (input, options) => newInformationRPC.newInformation.markDisplayed.mutate(input, options),
    unreadRefs: (input, options) => newInformationRPC.newInformation.unreadRefs.query(input, options),
  }), [newInformationRPC]);
  const accountId = user?.id;
  const hasCurrentAccount = accountId !== undefined && accountId !== null;
  const businessNavigationQuery = useQuery({
    queryKey: getBusinessNavigationQueryKey(accountId),
    // Use the tRPC proxy client so this request goes through the dedicated
    // business.navigation httpLink configured in main.tsx, not the batch.
    queryFn: ({ signal }) =>
      trpcUtils.client.business.navigation.query(undefined, { signal }),
    enabled: hasCurrentAccount,
    retry: shouldRetryBusinessNavigation,
    refetchOnWindowFocus: true,
  });
  const businessNavigationState = getBusinessNavigationDisplayState({
    enabled: hasCurrentAccount,
    isPending: businessNavigationQuery.isPending,
    isSuccess: businessNavigationQuery.isSuccess,
    isError: businessNavigationQuery.isError,
    data: businessNavigationQuery.data,
  });
  const workbenchCapabilities = businessNavigationState.workbenchCapabilities;
  const canManageProfile = user?.role === "admin";
  const canAccessOfficialMallInquiry = hasAdminOfficialMallInquiryAccess(user);
  const accountRoleLabel =
    adminRoleLabels[(user as { adminRole?: string })?.adminRole ?? ""] ??
    "管理员";
  const visibleMenuItems = menuGroups.flatMap(group =>
    group.items.filter(item => {
      if (
        item.path === "/workbench/channel-inventory" &&
        (user?.hasNativeAdminAccount !== true ||
          !hasAdminChannelInventoryRead(user))
      )
        return false;
      if (item.path === "/workbench/mall-materials" && user?.hasNativeAdminAccount !== true) return false;
      const hasNativeAdminPermission =
        item.permission !== undefined &&
        hasAdminPermission(adminRole, item.permission, adminPermissions);
      const hasWorkbenchPermission =
        item.workbenchCapability !== undefined &&
        hasBusinessWorkbenchCapability(
          workbenchCapabilities,
          item.workbenchCapability
        );
      const hasFallbackWorkbenchPermission =
        item.fallbackWorkbenchCapability !== undefined &&
        hasBusinessWorkbenchCapability(
          workbenchCapabilities,
          item.fallbackWorkbenchCapability
        );

      return (
        (item.selfAccount === true && item.path === "/profile" && user?.role === "admin") ||
        (item.selfAccount === true && item.path === "/operations/finance" && hasNativeFinanceAccount(user)) ||
        (item.path === "/workbench/inquiries" && canAccessOfficialMallInquiry) ||
        hasNativeAdminPermission ||
        hasWorkbenchPermission ||
        hasFallbackWorkbenchPermission
      );
    })
  );
  const canReadMessages = hasAdminPermission(
    adminRole,
    "messages.read",
    adminPermissions
  );
  // 消息未读总数（侧边栏角标，30 秒轮询）
  const unreadQuery = trpc.message.unreadCount.useQuery(
    undefined,
    getAdminMessageUnreadQueryOptions(canReadMessages),
  );
  const unreadTotal = getAdminMessageUnreadTotal({
    canReadMessages,
    isError: unreadQuery.isError,
    data: unreadQuery.data,
  });
  const officialMallUnreadQuery = trpc.officialMallInquiry.unreadCount.useQuery(undefined, {
    enabled: canAccessOfficialMallInquiry,
    refetchInterval: canAccessOfficialMallInquiry ? 15_000 : false,
  });
  const officialMallUnreadTotal = canAccessOfficialMallInquiry && !officialMallUnreadQuery.isError
    ? Math.max(0, Number(officialMallUnreadQuery.data?.total ?? 0))
    : 0;
  const canReadAnyNotifiedModule = [
    "merchants.read",
    "orders.read",
    "logs.read",
    "portalUsers.read",
  ].some(permission =>
    hasAdminPermission(
      adminRole,
      permission as AdminPermission,
      adminPermissions
    )
  );
  const { data: moduleNotificationData } =
    trpc.moduleNotification.summary.useQuery(undefined, {
      enabled: canReadAnyNotifiedModule,
      refetchInterval: canReadAnyNotifiedModule ? 30000 : false,
    });
  const moduleNotificationCounts = moduleNotificationData?.counts ?? {
    merchants: 0,
    orders: 0,
    reviews: 0,
    portalUsers: 0,
  };
  const activeNotificationModule = Object.entries(
    ADMIN_NOTIFICATION_MODULE_BY_PATH
  ).find(([path]) => isMenuPathActive(location, path))?.[1];
  const lastMarkedModuleRef = useRef<AdminNotificationModule | null>(null);
  const markModuleSeen = trpc.moduleNotification.markSeen.useMutation({
    onMutate: async ({ module }) => {
      await trpcUtils.moduleNotification.summary.cancel();
      const previous = trpcUtils.moduleNotification.summary.getData();
      trpcUtils.moduleNotification.summary.setData(undefined, current =>
        current
          ? {
              ...current,
              counts: { ...current.counts, [module]: 0 },
            }
          : current
      );
      return { previous };
    },
    onError: (_error, variables, context) => {
      if (context?.previous) {
        trpcUtils.moduleNotification.summary.setData(
          undefined,
          context.previous
        );
      }
      if (lastMarkedModuleRef.current === variables.module) {
        lastMarkedModuleRef.current = null;
      }
    },
    onSettled: () => trpcUtils.moduleNotification.summary.invalidate(),
  });

  useEffect(() => {
    if (!activeNotificationModule || activeNotificationModule === "orders") {
      lastMarkedModuleRef.current = null;
      return;
    }
    if (lastMarkedModuleRef.current === activeNotificationModule) return;
    lastMarkedModuleRef.current = activeNotificationModule;
    markModuleSeen.mutate({ module: activeNotificationModule });
  }, [activeNotificationModule]);

  const navigateToItem = (
    item: MenuItem,
    channelTab?: ChannelInventoryNavigationTab,
    channelView?: ChannelInventoryNavigationView,
    orderSource?: SalesOrderSource,
  ) => {
    // Display intents never replace the original parent-authorized menu object.
    if (!visibleMenuItems.includes(item)) return;
    if (item.notificationModule && item.notificationModule !== "orders") {
      lastMarkedModuleRef.current = item.notificationModule;
      markModuleSeen.mutate({ module: item.notificationModule });
    }
    const navigationTarget =
      item.path === "/workbench/channel-inventory"
        ? channelInventoryTabLocation(channelTab, false, channelView) ?? item.path
        : buildBusinessNavigationTarget(
            `${window.location.pathname}${window.location.search}`,
            item.path
          );
    if (navigationTarget !== null) {
      setLocation(orderSource === undefined
        ? navigationTarget
        : salesOrderSourceTarget(navigationTarget, orderSource, "/workbench/orders"));
    }
  };
  const preloadItem = (item: MenuItem) => {
    if (item.chunk) preloadAdminRoute(item.chunk);
  };
  const newInformationModuleCanRead = Object.fromEntries(ADMIN_NEW_INFORMATION_MODULES.map(module => [module,
    user?.hasNativeAdminAccount === true && visibleMenuItems.some(item => adminNewInformationModuleForPath(item.path) === module),
  ])) as Record<AdminNewInformationModule, boolean>;
  const newInformationCanRead = Object.values(newInformationModuleCanRead).some(Boolean);
  const renderBadge = (item: MenuItem, source?: SalesOrderSource) => {
    const module = adminNewInformationModuleForPath(item.path);
    if (item.path === "/workbench/inquiries" && officialMallUnreadTotal > 0) {
      return (
        <span className="inline-flex items-center gap-1">
          {module ? <AdminNewInformationMenuBadge module={module} source={source} /> : null}
          <span
            className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-medium text-white"
            aria-label={`51自营询价 ${officialMallUnreadTotal} 条未读`}
            title={`51自营询价 ${officialMallUnreadTotal} 条未读`}
          >
            {officialMallUnreadTotal > 99 ? "99+" : officialMallUnreadTotal}
          </span>
        </span>
      );
    }
    if (module) return <AdminNewInformationMenuBadge module={module} source={source ?? (item.path === "/orders" ? "platform" : undefined)} />;
    const count =
      item.path === "/messages"
        ? unreadTotal
        : item.notificationModule
          ? moduleNotificationCounts[item.notificationModule]
          : 0;
    return count > 0 ? (
      <span
        className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-medium text-white"
        aria-label={`${count} 条未读`}
      >
        {count > 99 ? "99+" : count}
      </span>
    ) : null;
  };

  return (
    <AdminNewInformationProvider client={newInformationClient}
      accountKey={user?.hasNativeAdminAccount === true ? accountId : null}
      canRead={newInformationCanRead} moduleCanRead={newInformationModuleCanRead}>
    <div className="admin-workspace-shell" data-admin-layout="top-two-level-v1">
      <div className="admin-workspace-shell__navigation">
        <header className="admin-workspace-shell__header">
          <a
            className="admin-workspace-shell__brand"
            href={DEFAULT_ADMIN_PATH}
            aria-label="51电子网后台首页：客户列表"
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              setLocation(DEFAULT_ADMIN_PATH);
            }}
          >
            <Logo className="h-9 w-auto shrink-0 object-contain" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-base font-bold leading-none tracking-tight text-primary">
                51电子网
              </span>
              <span className="truncate text-[11px] leading-none text-muted-foreground">
                后台管理系统
              </span>
            </div>
          </a>
          <AdminWorkspaceTabs
            items={visibleMenuItems}
            location={navigationLocation}
            onNavigate={navigateToItem}
            onPreload={preloadItem}
            renderBadge={renderBadge}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                onPointerEnter={() => {
                  if (canManageProfile) preloadAdminRoute("profile");
                }}
                onFocus={() => {
                  if (canManageProfile) preloadAdminRoute("profile");
                }}
                className="admin-workspace-shell__account flex shrink-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Avatar className="h-8 w-8 border shrink-0">
                  <AvatarFallback className="bg-primary text-xs font-medium text-primary-foreground">
                    {user?.name?.charAt(0).toUpperCase() || "管"}
                  </AvatarFallback>
                </Avatar>
                <div className="hidden min-w-0 text-left sm:block">
                  <p className="max-w-28 truncate text-sm font-medium leading-none">
                    {user?.name || "-"}
                  </p>
                  <p className="mt-1 max-w-28 truncate text-xs text-muted-foreground">
                    {accountRoleLabel}
                  </p>
                </div>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {canManageProfile ? (
                <DropdownMenuItem
                  onClick={() => setLocation("/profile")}
                  className="cursor-pointer"
                >
                  <User className="mr-2 h-4 w-4" />
                  <span>个人中心</span>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                onClick={logout}
                className="cursor-pointer text-destructive focus:text-destructive"
              >
                <LogOut className="mr-2 h-4 w-4" />
                <span>退出登录</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
      </div>
      <main className="admin-workspace-shell__main admin-unified-content" data-admin-ui-system="channel-inventory">
        {businessNavigationState.status === "error" ? (
          <BusinessNavigationStatus
            state={businessNavigationState}
            isRetrying={businessNavigationQuery.isFetching}
            onRetry={() => {
              void businessNavigationQuery.refetch();
            }}
          />
        ) : null}
        <AdminWorkspaceLocation items={visibleMenuItems} location={navigationLocation} />
        {children}
      </main>
    </div>
    </AdminNewInformationProvider>
  );
}
