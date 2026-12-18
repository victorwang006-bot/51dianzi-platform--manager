import { LazyOrganization } from "./lib/adminRouteChunks";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Route, Router as WouterRouter, Switch, useLocation, useSearch } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { DashboardLayoutSkeleton } from "./components/DashboardLayoutSkeleton";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { getClosedAdminEntryNavigationTarget, getAdminWorkspacePathname, hasAdminChannelInventoryRead, hasNativeFinanceAccount } from "./components/admin/adminWorkspaceNavigationModel";
import {
  LazyAdmins,
  LazyAnalytics,
  LazyBusinessWorkbench,
  LazyExceptionLogs,
  LazyForbidden,
  LazyLogin,
  LazyMaterials,
  LazyMerchantDetail,
  LazyMerchants,
  LazyMessages,
  LazyNotFound,
  LazyOfficialChannelInventory,
  LazyOfficialMall,
  LazyOrders,
  LazyPortalUsers,
  LazyProfile,
  LazyOperationsFinance,
  LazyReviews,
  LazyStaff,
} from "./lib/adminRouteChunks";
import {
  hasAdminPermission,
  type AdminPermission,
  type AdminRole,
} from "@shared/adminPermissions";
import { Suspense, lazy, useEffect } from "react";
import {
  DEFAULT_ADMIN_PATH,
  createAdminLoginPath,
  readAdminLoginReturnPath,
} from "./lib/adminRoutes";

function RouteFallback() {
  return <DashboardLayoutSkeleton />;
}

function DefaultAdminRoute({ target = DEFAULT_ADMIN_PATH }: { target?: string }) {
  const [, setLocation] = useLocation();
  useEffect(() => {
    setLocation(target, { replace: true });
  }, [setLocation, target]);
  return <RouteFallback />;
}

function LazyScreen({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>;
}

/**
 * 认证门卫：未登录访问受保护页面时重定向到独立 /login 路由，
 * 同时保留原目标地址；业务页面不会在未认证状态下挂载或预加载。
 */
function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const [location, setLocation] = useLocation();

  useEffect(() => {
    if (loading || user) return;
    const search = typeof window === "undefined" ? "" : window.location.search;
    setLocation(createAdminLoginPath(location, search), { replace: true });
  }, [loading, location, setLocation, user]);

  if (loading) return <RouteFallback />;
  if (!user) return <RouteFallback />;
  return <>{children}</>;
}

function LoginRoute() {
  const { user, loading } = useAuth();
  const [, setLocation] = useLocation();
  const returnPath = readAdminLoginReturnPath(
    typeof window === "undefined" ? "" : window.location.search
  );

  useEffect(() => {
    if (!loading && user) {
      setLocation(returnPath, { replace: true });
    }
  }, [loading, returnPath, setLocation, user]);

  if (loading || user) return <RouteFallback />;
  return (
    <LazyScreen>
      <LazyLogin />
    </LazyScreen>
  );
}

function PermissionGate({
  permission,
  children,
}: {
  permission: AdminPermission;
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const role = user?.adminRole as AdminRole | undefined;
  const permissions = (user as { permissions?: string[] } | null)?.permissions;
  const hasRequiredNativeAccount =
    !permission.startsWith("official") || user?.hasNativeAdminAccount === true;
  if (
    hasRequiredNativeAccount &&
    hasAdminPermission(role, permission, permissions)
  )
    return <>{children}</>;

  return (
    <LazyScreen>
      <LazyForbidden />
    </LazyScreen>
  );
}

const MaterialsRoute = () => (
  <PermissionGate permission="materials.read">
    <LazyScreen>
      <LazyMaterials />
    </LazyScreen>
  </PermissionGate>
);
const MerchantsRoute = () => (
  <PermissionGate permission="merchants.read">
    <LazyScreen>
      <LazyMerchants />
    </LazyScreen>
  </PermissionGate>
);
const MerchantDetailRoute = () => (
  <PermissionGate permission="merchants.read">
    <LazyScreen>
      <LazyMerchantDetail />
    </LazyScreen>
  </PermissionGate>
);
const MessagesRoute = () => (
  <PermissionGate permission="messages.read">
    <LazyScreen>
      <LazyMessages />
    </LazyScreen>
  </PermissionGate>
);
const PortalUsersRoute = () => (
  <PermissionGate permission="portalUsers.read">
    <LazyScreen>
      <LazyPortalUsers />
    </LazyScreen>
  </PermissionGate>
);
const AdminsRoute = () => (
  <PermissionGate permission="admins.manage">
    <LazyScreen>
      <LazyAdmins />
    </LazyScreen>
  </PermissionGate>
);
/**
 * Staff resolves the native-admin OR BFF-enterprise path inside the lazy page.
 * A native PermissionGate here would incorrectly block a valid ERP member
 * manager before that page can verify the selected merchant/context.
 */
const StaffRoute = () => (
  <LazyScreen>
    <LazyStaff />
  </LazyScreen>
);
const OrganizationRoute = () => (
  <PermissionGate permission="admins.manage">
    <LazyScreen><LazyOrganization /></LazyScreen>
  </PermissionGate>
);
function OrdersRoute() {
  const [location, setLocation] = useLocation();
  const search = useSearch();
  return (
    <PermissionGate permission="orders.read">
      <ErrorBoundary compact resetKeys={[location, search]} onBack={() => setLocation(DEFAULT_ADMIN_PATH, { replace: true })}>
        <LazyScreen>
          <LazyOrders />
        </LazyScreen>
      </ErrorBoundary>
    </PermissionGate>
  );
}
const ProfileRoute = () => (
  <LazyScreen>
    <LazyProfile />
  </LazyScreen>
);
function OperationsFinanceRoute() {
  const { user } = useAuth();
  return <LazyScreen>{hasNativeFinanceAccount(user) ? <LazyOperationsFinance /> : <LazyForbidden />}</LazyScreen>;
}
const ExceptionLogsRoute = () => (
  <PermissionGate permission="logs.read">
    <LazyScreen>
      <LazyExceptionLogs />
    </LazyScreen>
  </PermissionGate>
);
const ReviewsRoute = () => (
  <PermissionGate permission="logs.read">
    <LazyScreen>
      <LazyReviews />
    </LazyScreen>
  </PermissionGate>
);
const AnalyticsRoute = () => (
  <PermissionGate permission="analytics.read">
    <LazyScreen>
      <LazyAnalytics />
    </LazyScreen>
  </PermissionGate>
);
const OfficialChannelInventoryRoute = () => (
  <PermissionGate permission="officialInventory.read">
    <LazyScreen>
      <LazyOfficialChannelInventory />
    </LazyScreen>
  </PermissionGate>
);

const OfficialMallRoute = () => (
  <PermissionGate permission="officialInventory.read">
    <LazyScreen><LazyOfficialMall /></LazyScreen>
  </PermissionGate>
);

const LazyInquiryReceptionWorkspace = lazy(
  () => import("./business/InquiryReceptionWorkspace")
);

const InquiryReceptionRoute = () => (
  <LazyScreen>
    <LazyInquiryReceptionWorkspace />
  </LazyScreen>
);

/**
 * Workbench availability is deliberately resolved only after the lazy page
 * asks the business BFF for the selected merchant's scope/binding/context.
 * Do not put this route behind native adminPermissions: an independently
 * scoped merchant_mgr may correctly have no `business.*` native key.
 * Channel inventory alone additionally requires the real native read grant.
 */
function BusinessWorkbenchRoute() {
  const { user } = useAuth();
  const [location] = useLocation();
  if (getAdminWorkspacePathname(location) === "/workbench/channel-inventory" && !hasAdminChannelInventoryRead(user)) {
    return <LazyScreen><LazyForbidden /></LazyScreen>;
  }
  return (
    <LazyScreen>
      {/**
       * merchantId is intentionally not inferred from local storage or a
       * front-site session. The URL only restores a candidate selection; the
       * BFF revalidates it and the page renders its explicit no-selection or
       * unavailable state without fabricating access.
       */}
      <LazyBusinessWorkbench routeBase="/workbench" />
    </LazyScreen>
  );
}

const NotFoundRoute = () => (
  <LazyScreen>
    <LazyNotFound />
  </LazyScreen>
);

/** 部署 base 路径（如 /admin），本地开发为空字符串 */
const ROUTER_BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

function AppRoutes() {
  const [location] = useLocation();
  const search = useSearch();
  if (location.split("?")[0] === "/login") return <LoginRoute />;

  const closedEntryTarget = getClosedAdminEntryNavigationTarget(
    location.includes("?") ? location : `${location}${search ? `?${search}` : ""}`
  );
  if (closedEntryTarget) {
    const redirect = <DefaultAdminRoute target={closedEntryTarget} />;
    const pathname = getAdminWorkspacePathname(location);
    // Do not mount the former Organization/Workbench screen even for one render:
    // its query hooks/effects would otherwise issue retired-page requests.
    return (
      <AuthGate>
        {pathname === "/role-templates" || pathname === "/permission-audit"
          ? <PermissionGate permission="admins.manage">{redirect}</PermissionGate>
          : redirect}
      </AuthGate>
    );
  }

  return (
    <AuthGate>
      <Switch>
        <Route path={"/"}><DefaultAdminRoute /></Route>
        <Route path={"/materials"} component={MaterialsRoute} />
        <Route path={"/merchants"} component={MerchantsRoute} />
        <Route path={"/merchants/:id"} component={MerchantDetailRoute} />
        <Route path={"/messages"} component={MessagesRoute} />
        <Route path={"/portal-users"} component={PortalUsersRoute} />
        <Route path={"/orders"} component={OrdersRoute} />
        <Route path={"/orders/:id"} component={OrdersRoute} />
        <Route path={"/admins"} component={AdminsRoute} />
        <Route path={"/staff"} component={StaffRoute} />
        <Route path={"/teams"} component={OrganizationRoute} />
        <Route path={"/reviews"} component={ReviewsRoute} />
        <Route path={"/exception-logs"} component={ExceptionLogsRoute} />
        <Route path={"/analytics"} component={AnalyticsRoute} />
        <Route path={"/profile"} component={ProfileRoute} />
        <Route path={"/operations/finance"} component={OperationsFinanceRoute} />
        <Route path={"/workbench/inbound"} component={BusinessWorkbenchRoute} />
        <Route path={"/workbench/mall-materials"} component={OfficialMallRoute} />
        <Route
          path={"/workbench/channel-inventory"}
          component={BusinessWorkbenchRoute}
        />
        <Route
          path={"/workbench/customers/:id"}
          component={BusinessWorkbenchRoute}
        />
        <Route
          path={"/workbench/customers"}
          component={BusinessWorkbenchRoute}
        />
        <Route
          path={"/workbench/customer-demands"}
          component={BusinessWorkbenchRoute}
        />
        <Route path={"/workbench/orders"} component={BusinessWorkbenchRoute} />
        <Route path={"/workbench/outbound"} component={BusinessWorkbenchRoute} />
        <Route
          path={"/workbench/inquiries"}
          component={InquiryReceptionRoute}
        />
        <Route path={"/workbench/chat"} component={BusinessWorkbenchRoute} />
        <Route
          path={"/workbench/procurement-demands"}
          component={BusinessWorkbenchRoute}
        />
        <Route path={"/workbench/add-user"} component={BusinessWorkbenchRoute} />
        <Route
          path={"/workbench/user-records"}
          component={BusinessWorkbenchRoute}
        />
        <Route
          path={"/workbench/company-info"}
          component={BusinessWorkbenchRoute}
        />
        <Route path={"/workbench/customers/new/:id"} component={BusinessWorkbenchRoute} />
        <Route path={"/workbench/sales-orders"} component={BusinessWorkbenchRoute} />
        <Route path={"/workbench/procurement/demands"} component={BusinessWorkbenchRoute} />
        <Route path={"/workbench/demand-quotes"} component={BusinessWorkbenchRoute} />
        <Route path={"/workbench/company"} component={BusinessWorkbenchRoute} />
        <Route path={"/404"} component={NotFoundRoute} />
        <Route component={NotFoundRoute} />
      </Switch>
    </AuthGate>
  );
}

function RouteErrorBoundary({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useLocation();
  const search = useSearch();
  const { user, loading, error } = useAuth();
  // Re-mount only on confirmed account/access facts, not ordinary route changes:
  // stable workbench mounts must keep their existing query/context identity.
  const accountKey = JSON.stringify([
    loading ? "loading" : error ? "unavailable" : user ? "authenticated" : "anonymous",
    user?.id ?? null,
    user?.adminRole ?? null,
    user?.hasNativeAdminAccount ?? false,
    (user as { permissions?: string[] } | null)?.permissions ?? [],
  ]);
  return (
    <ErrorBoundary key={accountKey} resetKeys={[location, search]} onBack={() => setLocation(DEFAULT_ADMIN_PATH, { replace: true })}>
      {children}
    </ErrorBoundary>
  );
}

function Router() {
  return (
    <WouterRouter base={ROUTER_BASE}>
      <RouteErrorBoundary><AppRoutes /></RouteErrorBoundary>
    </WouterRouter>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
