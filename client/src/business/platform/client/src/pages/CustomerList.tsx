import { usePageMemory, useRememberedState, freshListOptions, useListPositionRestore, returnToPageSource } from "../hooks/usePageMemory";
import { customerFiltersRequireConfirmation, confirmCustomerFilters, pageMemoryContext } from "../lib/pageMemory";
import { useCustomerCreateDraft, useCustomerCreateDraftIdentity } from "../hooks/useCustomerCreateDraft";
import { useCustomerStars } from "../hooks/useCustomerStars";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, ChevronDown, ChevronUp, ListChecks, Loader2, Plus, Search, Star, X } from "lucide-react";
import { useLocation, useSearch } from "wouter";
import {
  CUSTOMER_GRADES,
  CUSTOMER_STAGE_LABELS,
  CUSTOMER_STAGES,
  type CustomerData,
  customerNeedsCompletion,
  customerContactSummaryQueryVerified,
} from "../../../shared/crmCustomers";
import PlatformLayout from "../../../../BusinessContentFrame";
import { CustomerCreateForm, type CustomerCreateSaveMode, type CustomerCreateState } from "../components/customers/CustomerCreateForm";
import { CustomerContactsSummary } from "../components/customers/CustomerContactsSummary";
import { formatContactMethod, useCustomerContactScope, withCustomerContactScope, type ContactSummary } from "../components/customers/customerContacts";
import { CustomerSupplyUploadDialog } from "../components/customers/CustomerSupplyUploadDialog";
import { CustomerSupplyCell } from "../components/customers/CustomerSupplyCell";
import { CustomerSupplyAction } from "../components/customers/CustomerSupplyAction";
import { CustomerTransferModal, type TransferableCustomer } from "../components/customers/CustomerTransferModal";
import { useCustomerSupplyAuthority, supplyLocation, type SupplySummary } from "../components/customers/customerSupply";
import { CustomerDemandDialog } from "../components/customerDemands/CustomerDemandDialog";
import { EMPTY_CUSTOMER_FORM, errorMessage } from "../components/customers/customerUtils";
import { trpc } from "../../../../api/business-trpc";
import { customerWorkbenchLocation } from "../components/customers/customerWorkbench";
import { AdminPage, AdminDataPanel } from "@/components/admin/UnifiedAdminPage";
import { CompactListToolbar } from "@/business/platform/client/src/components/ui/CompactListToolbar";
import { useAdminNewInformationContextRows, useAdminNewInformationContextUnreadRefs } from "../../../../../lib/adminNewInformation";
import { AdminNewInformationRowBadge } from "../../../../../components/admin/AdminNewInformationBadge";
import { useBusinessScope } from "../../../../BusinessScope";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";

import { businessIndustryCodeSchema, getBusinessIndustryLabel } from "../../../shared/businessIndustry";
import "./CustomerList.css";
import "../components/customers/CustomerWorkbench.css";

const PAGE_SIZE = 20;
type GradeFilter = "" | CustomerData["grade"];
type StageFilter = "" | CustomerData["stage"];
type ScopeFilter = "mine" | "team" | "all";
type DueFilter = "all" | "today" | "overdue";

type FilterState = {
  keyword: string;
  grade: GradeFilter;
  stage: StageFilter;
  scope: ScopeFilter;
  teamId?: string;
  assignedUserId: string;
  due: DueFilter;
  archived: boolean;
  starredOnly: boolean;
  updatedFrom?: string;
  updatedTo?: string;
};

const DEFAULT_FILTERS: FilterState = {
  keyword: "",
  grade: "",
  stage: "",
  scope: "mine",
  assignedUserId: "",
  due: "all",
  archived: false,
  starredOnly: false,
  updatedFrom: "",
  updatedTo: "",
};

// Keep calendar dates as YYYY-MM-DD; the service owns Beijing-day boundaries.
function updatedDateError({ updatedFrom, updatedTo }: Pick<FilterState, "updatedFrom" | "updatedTo">): string | null {
  for (const value of [updatedFrom, updatedTo]) {
    if (value === undefined || value === "") continue;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "1000-01-01") {
      return "请输入有效的更新时间日期（YYYY-MM-DD）。";
    }
    const date = new Date(`${value}T00:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      return "请输入有效的更新时间日期（YYYY-MM-DD）。";
    }
  }
  if (updatedTo && updatedTo > "9999-12-30") {
    return "更新时间结束日期不能晚于9999-12-30。";
  }
  return updatedFrom && updatedTo && updatedFrom > updatedTo
    ? "更新时间开始日期不能晚于结束日期，请调整后再查询。"
    : null;
}

const toolbarActionClass =
  "customer-list-control min-w-[64px] border-slate-300 bg-white px-3 text-slate-700 shadow-none hover:bg-slate-50 hover:text-slate-900";

export default function CustomerList() {
  const d51Ready = usePageMemory();

  const [, navigate] = useLocation();
  const search = useSearch();
  const utils = trpc.useUtils();
  const contextQuery = trpc.customer.context.useQuery(undefined, { staleTime: 0, refetchOnMount: "always" });
  const businessScope = useBusinessScope();
  const contactScope = useCustomerContactScope(contextQuery.data);
  const supplyAuthority = useCustomerSupplyAuthority(contactScope.scope, contactScope.ready);
  const [supplyCustomer, setSupplyCustomer] = useState<{ id: number; version: number; authorityKey: string } | null>(null);
  const [supplyRevision, setSupplyRevision] = useState(0);
  const [supplyState, setSupplyState] = useState<{ key: string; items: SupplySummary[]; canWrite: boolean; loading: boolean; failed: boolean }>({ key: "", items: [], canWrite: false, loading: false, failed: false });
  const createDraftIdentity = useCustomerCreateDraftIdentity(contactScope.scope, contactScope.ready, contextQuery.isPending && !contextQuery.isError);
  const emptyCreateDraft = useMemo(() => ({
    form: EMPTY_CUSTOMER_FORM,
    contacts: [],
    request: null,
    pendingSave: null,
  }), []);
  const createDraft = useCustomerCreateDraft(createDraftIdentity, emptyCreateDraft);
  const [createOpen, setCreateOpen] = useRememberedState(
    "createOpen",
    () => new URLSearchParams(search).get("create") === "1",
  );
  const [createState, setCreateState] = useState<CustomerCreateState>({ dirty: false, busy: false });
  const [demandCustomer, setDemandCustomer] = useState<{ id: number; name: string; archivedAt: string | null } | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<number[]>([]);
  const [transferCustomers, setTransferCustomers] = useState<TransferableCustomer[] | null>(null);
  const lastSelectedIdRef = useRef<number | null>(null);
  const shiftKeyRef = useRef(false);
  const mountedRef = useRef(true);
  const [saveRefreshError, setSaveRefreshError] = useState("");
  const createButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get("create") !== "1") return;
    setCreateOpen(true);
    params.delete("create");
    navigate(`/customers${params.size ? `?${params}` : ""}`, { replace: true });
  }, [search, navigate]);
  const [draftFilters, setDraftFilters] =
    useRememberedState<FilterState>("draftFilters", DEFAULT_FILTERS);
  const [appliedFilters, setAppliedFilters] =
    useRememberedState<FilterState>("appliedFilters", DEFAULT_FILTERS);
  const [moreFiltersOpen, setMoreFiltersOpen] = useRememberedState("moreFiltersOpen", false);
  // Archive filter was retired; normalize any remembered archived flag back to active list.
  useEffect(() => {
    if (draftFilters.archived) setDraftFilters(current => ({ ...current, archived: false }));
    if (appliedFilters.archived) setAppliedFilters(current => ({ ...current, archived: false }));
  }, [draftFilters.archived, appliedFilters.archived]);
  const filterConfirmationRequired = customerFiltersRequireConfirmation();
  const [filterDateError, setFilterDateError] = useState<string | null>(null);
  const [page, setPage] = useRememberedState("page", 1);
  // Existing UI-only memory slot: remember the filter, NEVER persist read facts/IDs.
  const [unreadOnly, setUnreadOnly] = useRememberedState("view", false);
  // The old canReadAll includes delegated reachability, not enterprise authority.
  // Never promote it (or write/manage authority) into an enterprise read range.
  const [verifiedRangeIdentity, setVerifiedRangeIdentity] = useState<string | null>(null);
  const firstRangeIdentity = useRef<string | null>(null);
  const rangeVerificationRequest = useRef<string | null>(null);
  const rangeVerificationIdentity = useRef(contactScope.identityKey);
  rangeVerificationIdentity.current = contactScope.identityKey;
  const rangeIdentityReady = verifiedRangeIdentity === contactScope.identityKey;
  useEffect(() => {
    if (!contactScope.ready || contextQuery.isPending || contextQuery.isFetching || contextQuery.isError || contextQuery.isFetchedAfterMount === false || contextQuery.isPlaceholderData || !contextQuery.data) return;
    const identityKey = contactScope.identityKey;
    if (verifiedRangeIdentity === identityKey || rangeVerificationRequest.current === identityKey) return;
    if (firstRangeIdentity.current === null) {
      firstRangeIdentity.current = identityKey;
      setVerifiedRangeIdentity(identityKey);
      return;
    }
    // A same-actor enterprise switch cannot reuse the prior tenant's team roster.
    // Wait for a fresh authoritative context rather than trusting the cached flags.
    // Do not cancel this verification merely because refetch toggles isFetching.
    rangeVerificationRequest.current = identityKey;
    void contextQuery.refetch().then(fresh => {
      if (mountedRef.current && rangeVerificationIdentity.current === identityKey && !fresh.isError
        && fresh.data?.actorUserId === contactScope.scope?.actorUserId) setVerifiedRangeIdentity(identityKey);
    }).catch(() => { /* Context error/retry stays authoritative; no fallback query. */ })
      .finally(() => { if (rangeVerificationRequest.current === identityKey) rangeVerificationRequest.current = null; });
  }, [contactScope.identityKey, contactScope.ready, contextQuery.isPending, contextQuery.isFetching, contextQuery.isError, contextQuery.isFetchedAfterMount, contextQuery.isPlaceholderData, verifiedRangeIdentity]);
  const canReadEnterprise = contextQuery.data?.canReadEnterprise === true;
  const canReadTeam = contextQuery.data?.canReadTeam === true;
  const readableTeams = useMemo(() => canReadTeam
    ? (contextQuery.data?.teams ?? []).filter(team => Number.isSafeInteger(team.teamId) && team.teamId > 0
      && typeof team.name === "string" && team.name.trim() && Array.isArray(team.members))
    : [], [contextQuery.data, canReadTeam]);
  const defaultTeam = readableTeams.find(team => team.teamId === contextQuery.data?.defaultTeamId);
  const transferTargets = useMemo(
    () => contextQuery.data?.transferTargets ?? contextQuery.data?.members ?? [],
    [contextQuery.data],
  );
  const scopeMembers = (filters: FilterState) => filters.scope === "all" && canReadEnterprise
    ? contextQuery.data?.members ?? []
    : filters.scope === "team" && canReadTeam
      ? readableTeams.find(team => String(team.teamId) === filters.teamId)?.members ?? [] : [];
  const rangeError = (filters: FilterState): string | null => {
    if (filters.scope === "all") {
      if (!canReadEnterprise) return "当前身份没有全企业客户查看权，请重新选择客户范围。";
    } else if (filters.scope === "team") {
      if (!canReadTeam || !readableTeams.some(team => String(team.teamId) === filters.teamId)) {
        return "所选团队已失效或无查看权，请重新选择客户范围。";
      }
    } else if (filters.scope === "mine") {
      // An old mine default must not issue even an interim request before migration.
      if (canReadTeam) return "当前团队尚未核验，请选择可读团队后查询。";
      return filters.assignedUserId ? "个人客户范围仅可查看我负责的客户。" : null;
    } else return "客户范围无效，请重新选择客户范围。";
    const owner = filters.assignedUserId;
    if (owner === "" || owner === undefined) return null;
    // 我 is always an intersection with the selected range, even outside its roster.
    if (owner === "me" || owner === String(contactScope.scope?.actorUserId)) return null;
    return typeof owner === "string" && /^[1-9]\d*$/.test(owner) && Number.isSafeInteger(Number(owner))
      && scopeMembers(filters).some(member => String(member.userId) === owner)
      ? null : "所选负责人不在当前可读范围，请重新选择负责人。";
  };
  const [filterScopeError, setFilterScopeError] = useState<string | null>(null);
  // Revalidate restored choices on every identity, enterprise and permission change.
  const readableRangesKey = JSON.stringify([contactScope.identityKey, canReadEnterprise, canReadTeam,
    readableTeams, contextQuery.data?.defaultTeamId]);
  const starFocusId = useRef<number | null>(null);
  const tableRegionRef = useRef<HTMLDivElement>(null);
  const stars = useCustomerStars(contactScope.scope, contactScope.ready && !contextQuery.isPending && !contextQuery.isError, async customerId => {
    // Do not steal focus if the user has moved into a filter or another action.
    starFocusId.current = document.activeElement?.getAttribute("data-star-customer") === String(customerId) ? customerId : null;
    setPage(1);
    // The service sorts the entire authorized filtered set before pagination.
    // Do not locally reorder the currently loaded twenty records.
    await utils.customer.list.invalidate();
  }, JSON.stringify([appliedFilters, page]));

  // Keep the old remember keys and all conditions. Only the legacy scope/assignee
  // migrate; expired team/all memories remain paused until an explicit correction.
  useEffect(() => {
    if (!rangeIdentityReady || !contactScope.ready || !d51Ready || contextQuery.isLoading || contextQuery.isPending || contextQuery.isError || !contextQuery.data) return;
    const migrateMine = (current: FilterState): FilterState => {
      // A restored invalid owner is not a legacy default and must stay paused.
      if (current.scope !== "mine" || current.assignedUserId) return current;
      if (canReadTeam && defaultTeam) return { ...current, scope: "team", teamId: String(defaultTeam.teamId), assignedUserId: "" };
      return current;
    };
    if (appliedFilters.scope === "mine" && !appliedFilters.assignedUserId && canReadTeam && defaultTeam) setPage(1);
    setDraftFilters(migrateMine);
    setAppliedFilters(migrateMine);
    setFilterScopeError(null);
  }, [readableRangesKey, rangeIdentityReady, d51Ready, contextQuery.isLoading, contextQuery.isPending, contextQuery.isError]);

  const appliedRangeError = rangeError(appliedFilters);
  const scopeFilterNotice = appliedRangeError
    ? `${appliedRangeError}查询已暂停，请重新选择范围或负责人后查询。` : filterScopeError;
  const appliedDateError = updatedDateError(appliedFilters);
  const dateFilterNotice = appliedDateError
    ? `${filterDateError ?? appliedDateError}查询已暂停，请重置筛选或调整日期后重新查询。`
    : filterDateError;
  const unreadAuthorityReady = d51Ready && rangeIdentityReady && contactScope.ready
    && contextQuery.isSuccess && !contextQuery.isError && !contextQuery.isFetching && !contextQuery.isPlaceholderData
    && businessScope.contextVerification.state === "verified"
    && businessScope.contextVerification.identity === businessScope.storageScope
    && businessScope.staffPrincipal.enterpriseId === contactScope.scope?.enterpriseId
    && businessScope.frontUser.id === contactScope.scope?.actorUserId;
  const unreadCustomers = useAdminNewInformationContextUnreadRefs({ module: "customers",
    scope: String(businessScope.merchantId), enabled: unreadOnly, listReady: unreadAuthorityReady,
    expectedAccountKey: businessScope.staffPrincipal?.adminAccountId });
  const unreadEmpty = unreadOnly && unreadCustomers.available && unreadCustomers.customerIds?.length === 0;
  const unreadCanQuery = !unreadOnly || (unreadCustomers.available && Boolean(unreadCustomers.customerIds?.length));
  const listInput = useMemo(() => {
    const scope = appliedFilters.scope;
    const assignedUserId = appliedFilters.assignedUserId === "me"
      ? contactScope.scope?.actorUserId : Number(appliedFilters.assignedUserId);
    const validUpdatedDates = !updatedDateError(appliedFilters);
    return {
      keyword: appliedFilters.keyword.trim(),
      ...(appliedFilters.grade ? { grade: appliedFilters.grade } : {}),
      ...(appliedFilters.stage ? { stage: appliedFilters.stage } : {}),
      ...(validUpdatedDates && appliedFilters.updatedFrom ? { updatedFrom: appliedFilters.updatedFrom } : {}),
      ...(validUpdatedDates && appliedFilters.updatedTo ? { updatedTo: appliedFilters.updatedTo } : {}),
      scope,
      ...(scope === "team" ? { teamId: Number(appliedFilters.teamId) } : {}),
      ...((scope === "all" || scope === "team") &&
      Number.isSafeInteger(assignedUserId) &&
      assignedUserId !== undefined && assignedUserId > 0
        ? { assignedUserId }
        : {}),
      starMode: "assignee" as const,
      ...(contactScope.scope ? { expectedEnterpriseId: contactScope.scope.enterpriseId, expectedActorUserId: contactScope.scope.actorUserId } : {}),
      archived: false,
      due: appliedFilters.due,
      starredOnly: appliedFilters.starredOnly === true,
      ...(unreadOnly ? { customerIds: unreadCustomers.customerIds ?? [] } : {}),
      page,
      pageSize: PAGE_SIZE,
    };
  }, [appliedFilters, page, contactScope.identityKey, unreadOnly, unreadCustomers.customerIds]);
  const canQueryList = unreadCanQuery && !filterConfirmationRequired && rangeIdentityReady && !appliedRangeError && !appliedDateError && contactScope.ready && !contextQuery.isPending && !contextQuery.isError && Boolean(contextQuery.data) && (appliedFilters.starredOnly !== true || stars.ready) && d51Ready;
  const listQuery = trpc.customer.list.useQuery(listInput, freshListOptions({
    enabled: canQueryList,
    placeholderData: undefined,
  }, d51Ready));
  // Never render a previous identity/enterprise page, including its old total.
  const unreadNarrowingFailed = unreadOnly && unreadCanQuery && listQuery.isSuccess && !listQuery.isFetching
    && listQuery.data?.items.some(customer => !unreadCustomers.customerIds?.includes(customer.id));
  const confirmedResult = unreadCanQuery && !unreadNarrowingFailed && !filterConfirmationRequired && rangeIdentityReady && !appliedRangeError && !appliedDateError && d51Ready && contactScope.ready && !contextQuery.isPending && !contextQuery.isError
    && !listQuery.isError && listQuery.isFetchedAfterMount !== false && !listQuery.isPlaceholderData && (appliedFilters.starredOnly !== true || stars.ready)
    && listQuery.data?.items.every(customer => customer.enterpriseId === contactScope.scope?.enterpriseId
      && (customer.starUserId === undefined || customer.starUserId === null || customer.starUserId === customer.assignedUserId))
    ? listQuery.data : undefined;
  useListPositionRestore(listQuery, Boolean(confirmedResult) && d51Ready && contactScope.ready && !contextQuery.isPending && !contextQuery.isError);
  // Unread-only: when the unread id set changes, keep the last confirmed page of
  // the SAME identity/filters (minus rows no longer unread) instead of a spinner.
  const unreadStickyRef = useRef<{ base: string; data: NonNullable<typeof confirmedResult> } | null>(null);
  const unreadStickyBase = JSON.stringify([contactScope.identityKey, unreadOnly, { ...listInput, customerIds: undefined }]);
  let result = confirmedResult;
  if (confirmedResult) unreadStickyRef.current = { base: unreadStickyBase, data: confirmedResult };
  else if (unreadOnly && unreadCanQuery && !unreadNarrowingFailed && !listQuery.isError && listQuery.isFetching
    && unreadStickyRef.current?.base === unreadStickyBase) {
    const ids = unreadCustomers.customerIds ?? [];
    result = { ...unreadStickyRef.current.data,
      items: unreadStickyRef.current.data.items.filter(customer => ids.includes(customer.id)) };
  }
  // Original successful CURRENT page only. Never inspect prefetches/all pages or clear on menu entry.
  const pageRows = result?.items ?? [];
  const newInformationListReady = Boolean(result) && canQueryList && listQuery.isSuccess
    && !listQuery.isError && !listQuery.isFetching && !listQuery.isPlaceholderData
    && contextQuery.isSuccess && !contextQuery.isError && !contextQuery.isFetching && !contextQuery.isPlaceholderData
    && businessScope.contextVerification.state === "verified"
    && businessScope.contextVerification.identity === businessScope.storageScope
    && businessScope.staffPrincipal.enterpriseId === contactScope.scope?.enterpriseId
    && businessScope.frontUser.id === contactScope.scope?.actorUserId;
  const newInformationRows = useAdminNewInformationContextRows({ module: "customers",
    refs: pageRows.map(customer => `customer:${customer.id}`),
    scope: String(businessScope.merchantId), listReady: newInformationListReady,
    acknowledgeOnVisible: false, retainUnreadWhileVisible: false,
    expectedAccountKey: businessScope.staffPrincipal?.adminAccountId });
  // Keep the server's star order and authoritative pagination untouched.
  const displayedCustomerRows = pageRows;
  const canTransferRow = (customer: { archivedAt: string | null; canTransfer?: boolean; assignedUserId: number }) =>
    !customer.archivedAt && (
      customer.canTransfer !== undefined
        ? customer.canTransfer === true
        : Boolean(contextQuery.data?.canManageAll || customer.assignedUserId === contactScope.scope?.actorUserId)
    );
  const transferableRows = useMemo(
    () => displayedCustomerRows.filter(customer => canTransferRow(customer)),
    [displayedCustomerRows, contextQuery.data?.canManageAll, contactScope.scope?.actorUserId],
  );
  const selectedCustomers = useMemo(() => {
    const selectedSet = new Set(selectedCustomerIds);
    return transferableRows.filter(customer => selectedSet.has(customer.id));
  }, [selectedCustomerIds, transferableRows]);
  const allTransferableSelected = transferableRows.length > 0 && selectedCustomers.length === transferableRows.length;
  const someTransferableSelected = selectedCustomers.length > 0 && selectedCustomers.length < transferableRows.length;
  const hasBatchTransferable = transferableRows.length > 0;
  const selectAllRef = useRef<HTMLInputElement>(null);
  const exitBatchMode = () => {
    setBatchMode(false);
    setSelectedCustomerIds([]);
    lastSelectedIdRef.current = null;
  };
  const enterBatchMode = () => {
    if (transferableRows.length === 0) return;
    setBatchMode(true);
    setSelectedCustomerIds([]);
    lastSelectedIdRef.current = null;
  };
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someTransferableSelected;
  }, [someTransferableSelected, batchMode]);
  useEffect(() => {
    exitBatchMode();
  }, [contactScope.identityKey]);
  useEffect(() => {
    setSelectedCustomerIds([]);
    lastSelectedIdRef.current = null;
  }, [page, appliedFilters, unreadOnly]);
  useEffect(() => {
    if (batchMode && result && !listQuery.isFetching && transferableRows.length === 0) {
      exitBatchMode();
    }
  }, [batchMode, result, listQuery.isFetching, transferableRows.length]);
  useEffect(() => {
    if (!batchMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (transferCustomers || demandCustomer || supplyCustomer) return;
      event.preventDefault();
      exitBatchMode();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [batchMode, transferCustomers, demandCustomer, supplyCustomer]);
  const toggleCustomerSelection = (customerId: number, useShiftRange = false) => {
    if (!transferableRows.some(row => row.id === customerId)) return;
    setSelectedCustomerIds(current => {
      const currentlySelected = current.includes(customerId);
      const nextSelected = !currentlySelected;
      const anchorId = lastSelectedIdRef.current;
      if (useShiftRange && anchorId !== null && anchorId !== customerId) {
        const startIdx = displayedCustomerRows.findIndex(row => row.id === anchorId);
        const endIdx = displayedCustomerRows.findIndex(row => row.id === customerId);
        if (startIdx !== -1 && endIdx !== -1) {
          const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          const rangeIds = displayedCustomerRows
            .slice(from, to + 1)
            .filter(row => canTransferRow(row))
            .map(row => row.id);
          const nextSet = new Set(current);
          for (const id of rangeIds) {
            if (nextSelected) nextSet.add(id);
            else nextSet.delete(id);
          }
          return Array.from(nextSet);
        }
      }
      return nextSelected ? [...current, customerId] : current.filter(id => id !== customerId);
    });
    lastSelectedIdRef.current = customerId;
  };
  const toggleSelectAllTransferable = () => {
    if (allTransferableSelected) setSelectedCustomerIds([]);
    else setSelectedCustomerIds(transferableRows.map(customer => customer.id));
    lastSelectedIdRef.current = null;
  };
  stars.observeRows(result?.items ?? []);
  const pageCustomerIds = useMemo(() => result?.items.map(customer => customer.id) ?? [], [result?.items]);
  const supplyRequestKey = JSON.stringify([supplyAuthority.identity?.key, listInput, pageCustomerIds]);
  const supplyRequestRef = useRef(supplyRequestKey); supplyRequestRef.current = supplyRequestKey;
  useEffect(() => {
    const identity = supplyAuthority.identity;
    if (!identity || !pageCustomerIds.length) { setSupplyState({ key: supplyRequestKey, items: [], canWrite: false, loading: false, failed: false }); return; }
    let alive = true;
    let abort: AbortController | null = null;
    const refresh = async () => {
      abort?.abort(); const request = new AbortController(); abort = request;
      const current = () => alive && !request.signal.aborted && supplyRequestRef.current === supplyRequestKey;
      try {
        const data = await utils.client.channelInventory.customerSupplySummary.query({ customerIds: pageCustomerIds,
          expectedEnterpriseId: identity.enterpriseId, expectedActorUserId: identity.actorUserId }, { signal: request.signal });
        if (!current()) return;
        setSupplyState({ key: supplyRequestKey, items: data.items.filter(item => pageCustomerIds.includes(item.customerId)),
          canWrite: data.canWrite, loading: false, failed: false });
      } catch (error) {
        if (!current()) return;
        supplyAuthority.onAuthorizationError(error);
        setSupplyState({ key: supplyRequestKey, items: [], canWrite: false, loading: false, failed: true });
      }
    };
    setSupplyState(previous => previous.key === supplyRequestKey ? { ...previous, loading: true } : { key: supplyRequestKey, items: [], canWrite: false, loading: true, failed: false });
    // One bounded read per identity/page, completed upload or explicit retry.
    // Each upload command still rechecks the authoritative server context.
    void refresh();
    return () => { alive = false; abort?.abort(); };
  }, [supplyRequestKey, supplyRevision, utils]);
  const supplyResult = supplyState.key === supplyRequestKey ? supplyState : { items: [], canWrite: false, loading: true, failed: false };
  const supplySummaries = new Map(supplyResult.items.map(item => [item.customerId, item]));
  const supplyRow = result?.items.find(customer => customer.id === supplyCustomer?.id);
  const supplyCurrent = Boolean(supplyCustomer && supplyAuthority.identity
    && supplyCustomer.authorityKey === supplyAuthority.identity.key && supplyAuthority.canWrite
    && !contextQuery.isError && !listQuery.isError && !supplyResult.failed
    && supplyResult.canWrite && supplySummaries.get(supplyCustomer.id)?.canUpload
    && supplyRow && !supplyRow.archivedAt && supplyRow.version === supplyCustomer.version);
  const supplyCurrentRef = useRef(supplyCurrent); supplyCurrentRef.current = supplyCurrent;
  useEffect(() => { if (supplyCustomer && !supplyCurrent) setSupplyCustomer(null); }, [supplyCustomer, supplyCurrent]);
  const contactIdentityRef = useRef(contactScope.identityKey);
  useEffect(() => {
    if (contactIdentityRef.current === contactScope.identityKey) return;
    contactIdentityRef.current = contactScope.identityKey;
    // A scope is part of every contacts request. Reset both restored caches when
    // account or enterprise changes instead of allowing an old page result to linger.
    void Promise.all([
      utils.customer.contactsSummary.reset(),
      utils.customer.contactsList.reset(),
    ]);
  }, [contactScope.identityKey, utils]);
  const summaryInput = contactScope.scope
    ? withCustomerContactScope(contactScope.scope, { customerIds: pageCustomerIds })
    : { customerIds: pageCustomerIds, expectedActorUserId: 0, expectedEnterpriseId: 0 };
  // One bounded query for the already-authorized current page; never fetch a full
  // contacts list per table row.
  const contactsSummaryQuery = trpc.customer.contactsSummary.useQuery(summaryInput, freshListOptions({
    enabled: contactScope.ready && Boolean(contactScope.scope) && pageCustomerIds.length > 0 && canQueryList && Boolean(result),
    retry: false,
    placeholderData: undefined,
  }, d51Ready));
  // Retained cache, placeholder/error data and an old identity/page cannot prove
  // completeness. Missing summary rows remain unknown, never legacy fallbacks.
  const contactSummariesReady = customerContactSummaryQueryVerified(contactsSummaryQuery,
    canQueryList && Boolean(result) && contactIdentityRef.current === contactScope.identityKey && !contextQuery.isPlaceholderData)
    && contactsSummaryQuery.data?.items.every(summary => pageCustomerIds.includes(summary.customerId))
    && new Set(contactsSummaryQuery.data.items.map(summary => summary.customerId)).size === contactsSummaryQuery.data.items.length;
  const contactSummaries = useMemo(() => new Map(
    (contactSummariesReady ? contactsSummaryQuery.data?.items ?? [] : []).map(summary => [summary.customerId, summary]),
  ), [contactsSummaryQuery.data, contactSummariesReady]);
  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / PAGE_SIZE));
  const safePage = result ? Math.min(page, totalPages) : page;
  const currentListInputRef = useRef(listInput);
  currentListInputRef.current = listInput;
  const currentListEligibilityRef = useRef(canQueryList);
  currentListEligibilityRef.current = canQueryList;
  useEffect(() => {
    if (stars.busy || listQuery.isFetching || !result || starFocusId.current === null) return;
    const id = starFocusId.current; starFocusId.current = null;
    const star = tableRegionRef.current?.querySelector<HTMLButtonElement>(`button[data-star-customer="${id}"]`);
    (star ?? tableRegionRef.current ?? createButtonRef.current)?.focus({ preventScroll: true });
  }, [result, listQuery.isFetching, stars.busy]);
  useEffect(() => { starFocusId.current = null; }, [contactScope.identityKey]);

  const collapseCreate = (force = false) => {
    if (!force && createState.busy) return;
    setCreateOpen(false);
    setCreateState({ dirty: false, busy: false });
    createButtonRef.current?.focus({ preventScroll: true });
  };
  const renderedMemoryContext = pageMemoryContext();
  const handleCustomerSaved = ({ id, mode }: { id: number; mode: CustomerCreateSaveMode }) => {
    // A deferred form callback belongs to the history entry that rendered it.
    if (!mountedRef.current || pageMemoryContext() !== renderedMemoryContext) return;
    if (mode === "close") collapseCreate(true);
    setSaveRefreshError("");
    // Read live navigation and query eligibility after every asynchronous boundary.
    // Equal query values do not prove that this is still the same history entry.
    const savedListInput = listInput;
    const savedMemoryContext = renderedMemoryContext;
    const isCurrentSavedList = () => mountedRef.current && currentListEligibilityRef.current
      && pageMemoryContext() === savedMemoryContext
      && !customerFiltersRequireConfirmation()
      && JSON.stringify(currentListInputRef.current) === JSON.stringify(savedListInput);
    if (!isCurrentSavedList()) return;
    // Keep the current scope, filters and page. Never inject a record that does
    // not match the server's authoritative filtered result into this table.
    void utils.customer.list.invalidate()
      .then(() => {
        if (!isCurrentSavedList()) return;
        return utils.customer.list.fetch(savedListInput, { staleTime: 0 });
      })
      .catch(() => {
        if (isCurrentSavedList()) setSaveRefreshError("列表刷新失败，请重试刷新；客户无需重复录入。");
      });
  };

  // A request can settle after this list has unmounted. The completion is scoped
  // by the exact draft identity, so a later identity cannot consume it.
  useEffect(() => {
    if (!contactScope.ready || contextQuery.isPending || contextQuery.isError) return;
    const completion = createDraft.completion;
    if (!completion) return;
    createDraft.consumeCompletion();
    if (completion.mode === "continue") setCreateOpen(true);
    handleCustomerSaved(completion);
  }, [contactScope.ready, contextQuery.isError, contextQuery.isPending, createDraft, createDraft.completion]);

  useEffect(() => {
    if (result && !listQuery.isFetching && !listQuery.isPending && !listQuery.isLoading && listQuery.isFetchedAfterMount !== false && safePage !== page) setPage(safePage);
  }, [page, safePage, result, listQuery.isFetching, listQuery.isPending, listQuery.isLoading, listQuery.isFetchedAfterMount]);

  const updateDraft = <K extends keyof FilterState>(
    key: K,
    value: FilterState[K]
  ) => {
    if (key === "updatedFrom" || key === "updatedTo") setFilterDateError(null);
    if (key === "assignedUserId") setFilterScopeError(null);
    setDraftFilters(current => ({ ...current, [key]: value }));
  };

  const applyFilters = () => {
    const dateError = updatedDateError(draftFilters);
    setFilterDateError(dateError);
    const scopeError = rangeError(draftFilters);
    setFilterScopeError(scopeError);
    if (dateError || scopeError || !d51Ready || !rangeIdentityReady || !contactScope.ready || contextQuery.isPending || contextQuery.isError) return;
    const next = {
      ...draftFilters,
      keyword: draftFilters.keyword.trim(),
      starredOnly: appliedFilters.starredOnly === true,
      assignedUserId:
        draftFilters.scope !== "mine" ? draftFilters.assignedUserId : "",
    };
    setDraftFilters(next);
    setAppliedFilters(next);
    confirmCustomerFilters();
    setPage(1);
  };

  const resetFilters = () => {
    // Scope is a header-level view choice, like inventory status, rather than
    // a transient form condition. Resetting filters must not expose another
    // assignee when moving between scope views.
    // Reset also clears starredOnly, without changing the assignee-star semantics.
    // An invalid range is not repaired by silently widening it to a valid one.
    const next = { ...DEFAULT_FILTERS, scope: appliedFilters.scope, teamId: appliedFilters.teamId ?? "" };
    if (!d51Ready || !rangeIdentityReady || !contactScope.ready || contextQuery.isPending || contextQuery.isError || rangeError(next)) return;
    setFilterDateError(null);
    setFilterScopeError(null);
    setDraftFilters(next);
    setAppliedFilters(next);
    setUnreadOnly(false);
    confirmCustomerFilters();
    setPage(1);
  };

  const changeScope = (scope: ScopeFilter, teamId = "") => {
    if (!rangeIdentityReady || !contactScope.ready || contextQuery.isPending || contextQuery.isError
      || rangeError({ ...DEFAULT_FILTERS, scope, teamId })) return;
    // Clear both draft and applied assignment when scope changes so switching
    // back to all-company cannot silently revive a previous owner filter.
    setFilterScopeError(null);
    setDraftFilters(current => ({
      ...current,
      scope,
      teamId: scope === "team" ? teamId : "",
      assignedUserId: "",
    }));
    setAppliedFilters(current => ({
      ...current,
      scope,
      teamId: scope === "team" ? teamId : "",
      assignedUserId: "",
    }));
    setPage(1);
  };

  const toggleStarredOnly = () => {
    // Apply this one condition immediately to the existing server query, not
    // unapplied drafts. Keep both copies in sync so later Enter/确定 preserves it.
    const starredOnly = appliedFilters.starredOnly !== true;
    setDraftFilters(current => ({ ...current, starredOnly }));
    setAppliedFilters(current => ({ ...current, starredOnly }));
    setPage(1);
  };

  const canResetFilters = Boolean(
    unreadOnly || filterConfirmationRequired || updatedDateError(draftFilters) || appliedDateError || draftFilters.keyword ||
      draftFilters.grade ||
      draftFilters.stage ||
      draftFilters.assignedUserId ||
      draftFilters.due !== "all" ||
      draftFilters.starredOnly === true ||
      draftFilters.updatedFrom ||
      draftFilters.updatedTo ||
      appliedFilters.keyword ||
      appliedFilters.grade ||
      appliedFilters.stage ||
      appliedFilters.assignedUserId ||
      appliedFilters.due !== "all" ||
      appliedFilters.starredOnly === true ||
      appliedFilters.updatedFrom ||
      appliedFilters.updatedTo
  );

  const emptyMessage = unreadEmpty ? "没有未读客户" : unreadOnly ? "没有符合当前筛选的未读客户" : "暂无匹配客户";

  return (
    <PlatformLayout>
      <AdminPage
        className={`customer-list-page${batchMode ? " customer-list-page--batch" : ""}`}
        data-batch-mode={batchMode ? "true" : undefined}
      >

      {saveRefreshError ? <div role="alert" className="customer-list-error mb-2">
        {saveRefreshError}
        <Button type="button" variant="outline" size="sm" onClick={() => {
          void listQuery.refetch().then(result => { if (!result.isError) setSaveRefreshError(""); }).catch(() => undefined);
        }}>刷新列表</Button>
      </div> : null}
      {appliedFilters.starredOnly === true && !stars.ready && !stars.failed && !stars.invalidTarget ?
        <p role="status" className="customer-list-caption mb-2">正在核验重点客户权限；仅看重点客户筛选已保留，暂不读取客户结果。</p> : null}
      {stars.failed || stars.invalidTarget ? <div role="alert" className="customer-list-caption mb-2">
        重点客户权限读取失败，其他客户操作仍可使用。
        <CustomerSupplyAction onClick={stars.refresh}>重新读取重点客户权限</CustomerSupplyAction>
      </div> : null}
      {stars.notice ? <div role={stars.unknown ? "alert" : "status"} aria-live="polite" className="customer-list-caption mb-2">
        {stars.notice}
        {stars.unknown ? <CustomerSupplyAction onClick={stars.retry}>重试原重点客户请求</CustomerSupplyAction> : null}
      </div> : null}

      <CompactListToolbar title="客户列表" actions={
        <div className="customer-list-toolbar-actions">
          {hasBatchTransferable || batchMode ? (
            <Button
              type="button"
              variant="outline"
              data-testid="customer-batch-toggle-button"
              aria-pressed={batchMode}
              className={`customer-list-control customer-list-batch-btn ${batchMode ? "customer-list-batch-btn--active" : ""}`}
              disabled={!d51Ready || contextQuery.isPending || contextQuery.isError}
              onClick={() => batchMode ? exitBatchMode() : enterBatchMode()}
            >
              {batchMode ? <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> : <ListChecks className="mr-1 h-3.5 w-3.5" aria-hidden="true" />}
              {batchMode ? "退出批量" : "批量操作"}
            </Button>
          ) : null}
          <Button
            ref={createButtonRef}
            type="button"
            className="customer-list-control bg-[#185FA5] hover:bg-[#0C447C]"
            aria-expanded={createOpen}
            aria-controls="customer-entry-panel"
            disabled={!d51Ready || createState.busy || contextQuery.isPending || contextQuery.isError}
            onClick={() => createOpen ? collapseCreate() : setCreateOpen(true)}
          >
            {createOpen ? <ChevronUp className="mr-1 h-3.5 w-3.5" /> : <Plus className="mr-1 h-3.5 w-3.5" />}
            {createOpen ? "收起录入" : "录入客户"}
          </Button>
        </div>
      } extra={
        moreFiltersOpen ? (
          <div id="customer-list-more-filters" className="customer-list-filter-row customer-list-more-filters" role="group" aria-label="更多筛选条件">
            <Select
              value={draftFilters.stage || "all"}
              onValueChange={value =>
                updateDraft(
                  "stage",
                  value === "all" ? "" : (value as StageFilter)
                )
              }
            >
              <SelectTrigger
                aria-label="按客户阶段筛选"
                className="customer-list-control w-[140px] bg-white"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部阶段</SelectItem>
                {CUSTOMER_STAGES.map(stage => (
                  <SelectItem key={stage} value={stage}>
                    {CUSTOMER_STAGE_LABELS[stage]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(canReadEnterprise && draftFilters.scope === "all") || (canReadTeam && draftFilters.scope === "team") ? (
              <Select
                value={draftFilters.assignedUserId === String(contactScope.scope?.actorUserId) ? "me" : draftFilters.assignedUserId || "all"}
                onValueChange={value =>
                  updateDraft("assignedUserId", value === "all" ? "" : value)
                }
              >
                <SelectTrigger
                  aria-label="按负责人筛选"
                  className="customer-list-control w-[156px] bg-white"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部负责人</SelectItem>
                  <SelectItem value="me">我</SelectItem>
                  {scopeMembers(draftFilters).map(member => (
                    <SelectItem
                      key={member.userId}
                      value={String(member.userId)}
                    >
                      {member.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            <div className="customer-list-updated-dates" role="group" aria-label="更新时间"
              onKeyDown={event => {
                if (event.key === "Enter") { event.preventDefault(); applyFilters(); }
              }}>
              <span className="customer-list-caption">更新时间</span>
              <Input type="date" min="1000-01-01" max="9999-12-31"
                aria-label="更新时间开始日期"
                aria-invalid={dateFilterNotice ? true : undefined}
                aria-describedby={dateFilterNotice ? "customer-list-date-error" : undefined}
                value={draftFilters.updatedFrom ?? ""}
                onChange={event => updateDraft("updatedFrom", event.target.value)}
                className="customer-list-control customer-list-date-input bg-white" />
              <span className="customer-list-caption" aria-hidden="true">至</span>
              <Input type="date" min="1000-01-01" max="9999-12-30"
                aria-label="更新时间结束日期"
                aria-invalid={dateFilterNotice ? true : undefined}
                aria-describedby={dateFilterNotice ? "customer-list-date-error" : undefined}
                value={draftFilters.updatedTo ?? ""}
                onChange={event => updateDraft("updatedTo", event.target.value)}
                className="customer-list-control customer-list-date-input bg-white" />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={toolbarActionClass}
              onClick={applyFilters}
            >
              确定
            </Button>
          </div>
        ) : null
      }>
          {canReadTeam || canReadEnterprise ? (
            <Select
              value={appliedFilters.scope === "team" ? `team:${appliedFilters.teamId ?? ""}`
                : appliedFilters.scope === "all" ? "all" : defaultTeam ? `team:${defaultTeam.teamId}` : ""}
              onValueChange={value => value.startsWith("team:")
                ? changeScope("team", value.slice(5)) : value === "all" ? changeScope("all") : undefined}
            >
              <SelectTrigger
                aria-label="客户范围"
                className="customer-list-control customer-list-scope-select bg-white"
              >
                <SelectValue placeholder={canReadTeam ? "请选择客户范围" : "我负责的客户"} />
              </SelectTrigger>
              <SelectContent>
                {readableTeams.map(team => <SelectItem key={team.teamId} value={`team:${team.teamId}`}>{team.name}</SelectItem>)}
                {canReadEnterprise ? <SelectItem value="all">全企业</SelectItem> : null}
              </SelectContent>
            </Select>
          ) : null}
          <div className="d51-compact-list-search-group customer-list-search-group">
            <div className="customer-list-search-composite">
              <Search className="customer-list-search-icon" size={14} aria-hidden="true" />
              <Input
                placeholder="搜索客户名称、联系人或电话"
                aria-label="搜索客户名称、联系人或电话"
                value={draftFilters.keyword}
                onChange={event => updateDraft("keyword", event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Enter") applyFilters();
                }}
                className="customer-list-control customer-list-search bg-transparent"
              />
              {draftFilters.keyword ? (
                <button
                  type="button"
                  className="customer-list-search-clear"
                  aria-label="清空搜索关键词"
                  title="清空关键词"
                  onClick={() => updateDraft("keyword", "")}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="customer-list-control customer-list-search-submit"
                onClick={applyFilters}
              >
                搜索
              </Button>
            </div>
          </div>
          <button type="button" className="customer-list-star customer-list-star-filter"
            aria-label="仅看重点客户" aria-pressed={appliedFilters.starredOnly === true}
            title={appliedFilters.starredOnly === true ? "取消仅看重点客户筛选（保留其他条件）" : "仅看重点客户（叠加已应用条件，不提交筛选草稿）"}
            onClick={toggleStarredOnly}>
            <Star size={16} aria-hidden="true" />
          </button>
          <Select
            value={draftFilters.grade || "all"}
            onValueChange={value =>
              updateDraft(
                "grade",
                value === "all" ? "" : (value as GradeFilter)
              )
            }
          >
            <SelectTrigger
              aria-label="按客户等级筛选"
              className="customer-list-control w-[102px] bg-white"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部等级</SelectItem>
              {CUSTOMER_GRADES.map(grade => (
                <SelectItem key={grade} value={grade}>
                  {grade}级客户
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={draftFilters.due}
            onValueChange={value => updateDraft("due", value as DueFilter)}
          >
            <SelectTrigger
              aria-label="按跟进状态筛选"
              className="customer-list-control w-[108px] bg-white"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部跟进</SelectItem>
              <SelectItem value="today">今日待跟进</SelectItem>
              <SelectItem value="overdue">已逾期</SelectItem>
            </SelectContent>
          </Select>
          <label className="customer-list-unread-filter" title="打开客户详情后确认已读，列表浏览不会清除">
            <input type="checkbox" aria-label="只看未读" aria-description="打开客户详情后确认已读，列表浏览不会清除"
              checked={unreadOnly} onChange={event => { setUnreadOnly(event.target.checked); setPage(1); }} />
            <span>只看未读</span>
          </label>
          <Button
            type="button"
            variant="outline"
            aria-expanded={moreFiltersOpen}
            aria-controls="customer-list-more-filters"
            data-active-filters={
              appliedFilters.stage || appliedFilters.assignedUserId || appliedFilters.updatedFrom || appliedFilters.updatedTo
                ? "true"
                : undefined
            }
            title={(() => {
              const n = Number(Boolean(appliedFilters.stage)) + Number(Boolean(appliedFilters.assignedUserId)) + Number(Boolean(appliedFilters.updatedFrom || appliedFilters.updatedTo));
              return n > 0 ? `更多筛选（已启用 ${n} 项筛选）` : undefined;
            })()}
            className="customer-list-control customer-list-more-btn justify-between border-slate-300 bg-white px-2.5 text-slate-700 shadow-none hover:bg-slate-50 hover:text-slate-900"
            onClick={() => setMoreFiltersOpen(open => !open)}
          >
            更多筛选
            <ChevronDown
              className={`ml-1 h-3.5 w-3.5 transition-transform ${moreFiltersOpen ? "rotate-180" : ""}`}
            />
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="customer-list-control customer-list-reset-btn px-2 text-slate-600 shadow-none hover:bg-slate-100 hover:text-slate-900"
            title="重置筛选（含仅看重点客户），保留客户范围"
            disabled={!canResetFilters}
            onClick={resetFilters}
          >
            重置
          </Button>
          {!(canReadTeam || canReadEnterprise) ? (
            <span className="customer-list-caption">我负责的客户</span>
          ) : null}
      </CompactListToolbar>

      {newInformationRows.query.isError && newInformationListReady ? <div role="alert" className="customer-list-error mb-2">
        未读标识核验失败，未读提醒不会被清除。
        <CustomerSupplyAction onClick={() => void newInformationRows.query.refetch()}>重试未读核验</CustomerSupplyAction>
      </div> : null}

      {dateFilterNotice ? (
        <p id="customer-list-date-error" role="alert" className="customer-list-error customer-list-date-error">
          {dateFilterNotice}
        </p>
      ) : null}

      {filterConfirmationRequired ? <p role="alert" className="customer-list-error mb-2">
        旧版本丢失的日期无法恢复，或筛选记忆不完整。查询已暂停；请检查日期及其他条件，重新点击搜索／确定，或重置筛选确认一次。
      </p> : null}

      {scopeFilterNotice && contactScope.ready && !contextQuery.isPending && !contextQuery.isError ? (
        <div role="alert" className="customer-list-error mb-2">
          {scopeFilterNotice}
          {!canReadTeam && appliedFilters.scope !== "mine" ? <CustomerSupplyAction onClick={() => changeScope("mine")}>查看我负责的客户</CustomerSupplyAction> : null}
        </div>
      ) : null}

      {createOpen && (
        <section id="customer-entry-panel" aria-labelledby="customer-entry-heading" className="mb-3">
          <CustomerCreateForm
            onCollapse={collapseCreate}
            onDiscarded={collapseCreate}
            onSaved={handleCustomerSaved}
            onStateChange={setCreateState}
            onIdentityInvalidated={() => collapseCreate(true)}
            draftIdentity={createDraftIdentity}
          />
        </section>
      )}

      {contextQuery.isError ? (
        <ErrorPanel
          message={`无法读取客户权限：${errorMessage(contextQuery.error)}`}
          onRetry={() => contextQuery.refetch()}
        />
      ) : unreadOnly && (unreadCustomers.error || unreadNarrowingFailed) ? (
        <ErrorPanel message={unreadNarrowingFailed ? "后台未正确限定未读客户，筛选暂不可用，请更新服务后重试" : errorMessage(unreadCustomers.error)}
          onRetry={() => { void unreadCustomers.retry(); if (unreadNarrowingFailed && canQueryList) void listQuery.refetch(); }} />
      ) : listQuery.isError && canQueryList ? (
        <ErrorPanel
          message={errorMessage(listQuery.error)}
          onRetry={() => {
            if (currentListEligibilityRef.current && pageMemoryContext() === renderedMemoryContext && !customerFiltersRequireConfirmation()) void listQuery.refetch();
          }}
        />
      ) : (
        <AdminDataPanel className="overflow-hidden p-0">
          {supplyAuthority.failed ? <div role="alert" className="customer-list-error border-b px-3 py-2">
            供应库存权限读取失败。
            <CustomerSupplyAction onClick={() => void supplyAuthority.retry()}>重试供应权限</CustomerSupplyAction>
          </div> : null}
          {filterConfirmationRequired || appliedDateError || appliedRangeError ? (
            <div className="customer-list-empty"><p className="customer-list-caption">请调整筛选后查询。</p></div>
          ) : unreadOnly && !unreadCustomers.available ? (
            <div className="customer-list-empty" role="status"><p className="customer-list-caption">正在核验未读客户…</p></div>
          ) : unreadEmpty ? (
            <div className="customer-list-empty"><p className="admin-cell-primary font-medium">没有未读客户</p></div>
          ) : listQuery.isPending && !result ? (
            <div className="flex justify-center p-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (result?.items.length ?? 0) === 0 ? (
            <div className="customer-list-empty">
              <p className="admin-cell-primary font-medium">
                {emptyMessage}
              </p>
              <p className="customer-list-caption">
                可录入客户或调整筛选。
              </p>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="admin-row-action px-0 text-[#185FA5]"
                disabled={!d51Ready || createState.busy || contextQuery.isPending || contextQuery.isError}
                onClick={() => {
                  setCreateOpen(true);
                  document.getElementById("customer-entry-panel")?.scrollIntoView({ block: "nearest" });
                }}
              >
                录入第一位客户
              </Button>
            </div>
          ) : (
            <>
            <div ref={tableRegionRef} className="customer-list-table-scroll" data-page-memory-scroll="customer-list-table" role="region" tabIndex={0} aria-label="客户列表，可横向滚动查看全部列">
            <Table className="admin-table-readable customer-list-table" containerClassName="customer-list-table-inner" aria-label="客户列表"
              data-batch-mode={batchMode ? "true" : undefined}
              style={{ minWidth: batchMode ? "var(--customer-list-table-min-width-batch, 1370px)" : "var(--customer-list-table-min-width, 1332px)" }}>
              <colgroup>
                {batchMode ? <col className="customer-list-col-select" /> : null}
                <col className="customer-list-col-name" />
                <col className="customer-list-col-industry" />
                <col className="customer-list-col-contacts" />
                <col className="customer-list-col-stage" />
                <col className="customer-list-col-owner" />
                <col className="customer-list-col-supply" />
                <col className="customer-list-col-demand" />
                <col className="customer-list-col-actions" />
              </colgroup>
              <TableHeader>
                <TableRow className="bg-slate-50 hover:bg-slate-50">
                  {batchMode ? (
                    <TableHead className="customer-list-select-column text-center">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        className="customer-list-checkbox"
                        aria-label="全选本页可转移客户"
                        disabled={transferableRows.length === 0}
                        checked={allTransferableSelected}
                        onChange={toggleSelectAllTransferable}
                      />
                    </TableHead>
                  ) : null}
                  <TableHead>
                    客户名称
                  </TableHead>
                  <TableHead>
                    所属行业
                  </TableHead>
                  <TableHead>
                    联系人 / 电话
                  </TableHead>
                  <TableHead>
                    等级 / 阶段
                  </TableHead>
                  <TableHead>
                    负责人
                  </TableHead>
                  <TableHead className="customer-list-supply-column text-center" data-testid="supply-header">供应库存</TableHead>
                  <TableHead className="customer-list-demand-column text-center" data-testid="demand-header">
                    需求录入
                  </TableHead>
                  <TableHead className="customer-list-actions-column text-right" data-testid="actions-header">
                    操作
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayedCustomerRows.map(customer => {
                  const incomplete = customerNeedsCompletion(customer, contactSummaries.get(customer.id)) === true;
                  const rowStarred = customer.starUserId === customer.assignedUserId && customer.isStarred === true;
                  const newInformationRow = newInformationRows.getRow(`customer:${customer.id}`);
                  const transferable = canTransferRow(customer);
                  const rowSelected = transferable && selectedCustomerIds.includes(customer.id);
                  return (
                    <TableRow key={customer.id} ref={newInformationRow.ref} data-page-memory-row={String(customer.id)}
                      data-customer-unread={newInformationRow.isNew ? "true" : undefined}
                      data-batch-selectable={batchMode && transferable ? "true" : undefined}
                      data-customer-selected={batchMode && rowSelected ? "true" : undefined}
                      onClick={batchMode && transferable ? event => {
                        const target = event.target as HTMLElement | null;
                        if (target?.closest("button, a, input, select, textarea, label, [role='button']")) return;
                        toggleCustomerSelection(customer.id, event.shiftKey);
                      } : undefined}>
                      {batchMode ? (
                        <TableCell className="customer-list-select-column text-center">
                          <input
                            type="checkbox"
                            className="customer-list-checkbox"
                            aria-label={`选择客户：${customer.name?.trim() || "未命名客户"}`}
                            disabled={!transferable}
                            checked={rowSelected}
                            title={transferable ? "勾选以批量转移负责人（按住 Shift 可连选）" : "仅原负责人、本组组长或超级管理员可转移"}
                            onClick={event => {
                              event.stopPropagation();
                              shiftKeyRef.current = event.shiftKey;
                            }}
                            onChange={() => {
                              const useShift = shiftKeyRef.current;
                              shiftKeyRef.current = false;
                              toggleCustomerSelection(customer.id, useShift);
                            }}
                          />
                        </TableCell>
                      ) : null}
                      <TableCell>
                        <div className="customer-list-name-line">
                        <button
                          type="button"
                          className="customer-list-name min-w-0 truncate text-left font-medium hover:underline"
                          title={batchMode
                            ? (transferable ? "点击勾选/取消勾选（按住 Shift 可连选）" : "该客户当前不可批量转移")
                            : `打开客户工作台：${customer.name || "未命名客户"}`}
                          aria-label={batchMode
                            ? `勾选客户：${customer.name || "未命名客户"}`
                            : `打开客户工作台：${customer.name || "未命名客户"}`}
                          onClick={event => {
                            if (batchMode) {
                              event.stopPropagation();
                              if (transferable) toggleCustomerSelection(customer.id, event.shiftKey);
                              return;
                            }
                            navigate(customerWorkbenchLocation(customer.id, "overview"));
                          }}
                        >
                          {customer.name?.trim() || "未命名客户"}
                        </button>
                        <button type="button" className="customer-list-star" data-star-customer={customer.id}
                          data-star-state={stars.pendingCustomerId === customer.id && stars.busy ? "pending" : rowStarred ? "starred" : "unstarred"}
                          aria-label={`${rowStarred ? "取消重点客户标记" : "标记为重点客户"}：${customer.name?.trim() || "未命名客户"}`}
                          aria-pressed={rowStarred}
                          aria-busy={stars.pendingCustomerId === customer.id && stars.busy}
                          aria-disabled={!stars.canSet(customer) || stars.blocked || listQuery.isFetching}
                          disabled={!stars.canSet(customer) || stars.blocked || listQuery.isFetching}
                          title={!stars.ready ? "重点客户权限尚未核验" : !Number.isSafeInteger(customer.assignedUserId) || customer.assignedUserId < 1 ? "当前客户没有有效负责人，不能设置重点标记" : !stars.canSet(customer) ? "当前负责人不在合法重点标记范围，不能设置" : rowStarred ? "取消重点客户标记" : "标记为重点客户"}
                          onClick={event => { event.stopPropagation(); if (!listQuery.isFetching) stars.toggle(customer); }}>
                          {stars.pendingCustomerId === customer.id && stars.busy ? <Loader2 size={16} aria-hidden="true" className="animate-spin" />
                            : <Star size={16} aria-hidden="true" />}
                        </button>
                        <AdminNewInformationRowBadge isNew={newInformationRow.isNew} label="未读" className="customer-list-unread-label"
                          ariaLabel="未读客户，打开详情成功后确认已读；列表浏览不会清除" />
                        </div>
                        {incomplete || customer.archivedAt ? <div className="customer-list-name-statuses mt-0.5 flex items-center gap-1.5">
                          {incomplete ? (
                            <span className="customer-list-status rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-700">
                              待补全
                            </span>
                          ) : null}
                          {customer.archivedAt ? (
                            <span className="customer-list-status rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                              已归档
                            </span>
                          ) : null}
                        </div> : null}
                      </TableCell>
                      <TableCell className="customer-list-secondary-data truncate" title={getBusinessIndustryLabel(customer.industryCode)} data-testid="industry-cell">{getBusinessIndustryLabel(customer.industryCode)}</TableCell>
                      <TableCell className="customer-list-contacts-cell">
                        <CustomerContactsSummary
                          customerId={customer.id}
                          contactName={contactSummaries.get(customer.id)?.primaryContact?.name ?? customer.contactName}
                          primaryMethod={contactSummaries.get(customer.id)?.primaryContact?.methods[0] ? formatContactMethod(contactSummaries.get(customer.id)!.primaryContact!.methods[0]) : customer.phone}
                          contactCount={contactSummaries.get(customer.id)?.contactCount ?? 1}
                          scope={contactScope.scope}
                          scopeReady={contactScope.ready}
                          identityKey={contactScope.identityKey}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <span
                            className={`customer-list-status rounded px-1.5 py-0.5 font-medium ${gradeClass(customer.grade)}`}
                          >
                            {customer.grade}
                          </span>
                          <span
                            className="admin-cell-secondary truncate"
                            title={CUSTOMER_STAGE_LABELS[customer.stage]}
                          >
                            {CUSTOMER_STAGE_LABELS[customer.stage]}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell
                        className="customer-list-secondary-data truncate"
                        title={customer.assignedName}
                      >
                        {customer.assignedName || "—"}
                      </TableCell>
                      <TableCell className="customer-list-supply-column text-center" data-testid="supply-cell">
                        <CustomerSupplyCell summary={supplyAuthority.canRead ? supplySummaries.get(customer.id) : (() => {
                          const summary = supplySummaries.get(customer.id);
                          return summary ? { ...summary, canViewStock: false, channelId: null, materialCount: null } : undefined;
                        })()} canWrite={supplyAuthority.canWrite && supplyResult.canWrite} archived={Boolean(customer.archivedAt)}
                          loading={supplyResult.loading} failed={supplyResult.failed}
                          onRetry={() => setSupplyRevision(value => value + 1)}
                          needsIndustry={!businessIndustryCodeSchema.safeParse(customer.industryCode).success} onCompleteProfile={() => navigate(customerWorkbenchLocation(customer.id, "company"))}
                          onUpload={() => { if (supplyAuthority.identity) setSupplyCustomer({ id: customer.id, version: customer.version, authorityKey: supplyAuthority.identity.key }); }}
                          onViewStock={channelId => navigate(supplyLocation(channelId, "materials"))} />
                      </TableCell>
                      <TableCell className="customer-list-demand-column text-center" data-testid="demand-cell">
                        <CustomerSupplyAction
                          disabledReason={customer.archivedAt ? "该客户已归档，不能录入需求" : undefined}
                          onClick={() => setDemandCustomer({ id: customer.id, name: customer.name, archivedAt: customer.archivedAt })}
                        >
                          需求录入
                        </CustomerSupplyAction>
                      </TableCell>
                      <TableCell className="customer-list-actions-column text-right" data-testid="actions-cell">
                        <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                          <CustomerSupplyAction
                            disabledReason={customer.archivedAt ? "该客户已归档，不能新增跟进" : undefined}
                            onClick={() =>
                              navigate(customerWorkbenchLocation(customer.id, "followups", "follow=1"))
                            }
                          >
                            跟进
                          </CustomerSupplyAction>
                          {transferable ? (
                            <CustomerSupplyAction
                              onClick={() => setTransferCustomers([customer])}
                            >
                              转移
                            </CustomerSupplyAction>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            </div>
            </>
          )}

          {result ? <div className="customer-list-caption flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-3 py-3">
            <span className="whitespace-nowrap">
              共 {result?.total ?? 0} 条 · 第 {safePage} / {totalPages} 页
            </span>
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="admin-row-action customer-list-pagination bg-white px-3"
                disabled={safePage <= 1 || listQuery.isFetching}
                onClick={() => setPage(value => Math.max(1, value - 1))}
              >
                上一页
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="admin-row-action customer-list-pagination bg-white px-3"
                disabled={safePage >= totalPages || listQuery.isFetching}
                onClick={() =>
                  setPage(value => Math.min(totalPages, value + 1))
                }
              >
                下一页
              </Button>
            </div>
          </div> : null}
        </AdminDataPanel>
      )}
      {supplyCustomer && supplyCurrent && supplyAuthority.identity ? <CustomerSupplyUploadDialog
        key={`${supplyAuthority.identity.key}:${supplyCustomer.id}`} customerId={supplyCustomer.id} identity={supplyAuthority.identity}
        isCurrent={() => supplyCurrentRef.current} onClose={() => setSupplyCustomer(null)}
        onComplete={() => setSupplyRevision(value => value + 1)} onAuthorizationError={supplyAuthority.onAuthorizationError} /> : null}
      {demandCustomer && <CustomerDemandDialog
        customer={demandCustomer}
        onClose={() => setDemandCustomer(null)}
      />}
      {batchMode ? (
        <div
          className="customer-list-batch-dock"
          data-testid="customer-batch-dock"
          role="region"
          aria-label="批量操作栏"
        >
          <span className="customer-list-batch-dock__summary" aria-live="polite">
            已选 <b>{selectedCustomers.length}</b> 项
          </span>
          <span className="customer-list-batch-dock__divider" aria-hidden="true" />
          <button
            type="button"
            className="customer-list-batch-dock__link"
            disabled={transferableRows.length === 0}
            onClick={toggleSelectAllTransferable}
          >
            {allTransferableSelected ? "取消全选" : "全选本页"}
          </button>
          {selectedCustomers.length > 0 ? (
            <button
              type="button"
              className="customer-list-batch-dock__link"
              onClick={() => {
                setSelectedCustomerIds([]);
                lastSelectedIdRef.current = null;
              }}
            >
              清空
            </button>
          ) : null}
          <span className="customer-list-batch-dock__divider" aria-hidden="true" />
          <button
            type="button"
            data-testid="customer-batch-transfer-button"
            className="customer-list-batch-dock__primary"
            disabled={selectedCustomers.length === 0}
            onClick={() => setTransferCustomers(selectedCustomers)}
          >
            <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {selectedCustomers.length > 0 ? `转移负责人 (${selectedCustomers.length})` : "转移负责人"}
          </button>
          <button
            type="button"
            className="customer-list-batch-dock__exit"
            title="退出批量选择 (Esc)"
            onClick={exitBatchMode}
          >
            退出
          </button>
        </div>
      ) : null}
      {transferCustomers && transferCustomers.length > 0 ? (
        <CustomerTransferModal
          open
          onOpenChange={open => { if (!open) setTransferCustomers(null); }}
          customers={transferCustomers}
          targets={transferTargets}
          onSuccess={async () => {
            exitBatchMode();
            await utils.customer.list.invalidate();
            void newInformationRows.query.refetch();
            void newInformationRows.retrySummary();
            if (unreadOnly) void unreadCustomers.retry();
          }}
        />
      ) : null}
      </AdminPage>
    </PlatformLayout>
  );
}

function gradeClass(grade: CustomerData["grade"]): string {
  return grade === "A"
    ? "bg-[#FCEBEB] text-[#A32D2D]"
    : grade === "B"
      ? "bg-[#FFF7E6] text-[#B8741A]"
      : grade === "C"
        ? "bg-[#e8f0fe] text-[#185FA5]"
        : "bg-slate-100 text-slate-500";
}
function ErrorPanel({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <AdminDataPanel className="border-[#F5C2C2] bg-[#FFF8F8] p-5 text-center">
      <p className="customer-list-error text-[#A32D2D]">加载失败：{message}</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="customer-list-control mt-3"
        onClick={onRetry}
      >
        重试
      </Button>
    </AdminDataPanel>
  );
}
