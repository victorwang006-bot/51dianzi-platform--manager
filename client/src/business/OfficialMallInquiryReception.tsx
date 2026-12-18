import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import {
  CheckCircle2,
  Package,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  UserCheck,
  UserMinus,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  INQUIRY_RECEPTION_FILTER_LABELS,
  receptionConversationId,
  receptionRequestedQuantity,
  type InquiryReceptionFilter,
  type InquiryReceptionRow,
  type ReceptionConversation,
} from "./InquiryReceptionModel";
import {
  groupReceptionQueue,
  receptionMaterialKey,
  sortReceptionQueue,
} from "./InquiryReceptionGrouping";
import { formatBeijingDateTime, formatBeijingRelativeTime } from "./platform/shared/beijingTime";
import "./InquiryReception.css";

type InquiryCardPayload = {
  partNumber?: string;
  brand?: string | null;
  manufacturer?: string | null;
  quantity?: number | null;
  requestedQty?: number | null;
  unitPrice?: string | number | null;
  sourceKind?: string | null;
  sourcePublicId?: string | null;
  sourceLabel?: string | null;
  receptionBrand?: string | null;
  package?: string | null;
  dateCode?: string | null;
  remark?: string | null;
};

function parseInquiryCard(content: string): InquiryCardPayload | null {
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed === "object") return parsed as InquiryCardPayload;
    return null;
  } catch {
    return null;
  }
}

const STATUS_BADGE: Record<"open" | "replied" | "closed", { label: string; className: string }> = {
  open: { label: "待回复", className: "bg-amber-50 text-amber-700 border-amber-200" },
  replied: { label: "已回复", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  closed: { label: "已关闭", className: "bg-slate-100 text-slate-600 border-slate-200" },
};

export default function OfficialMallInquiryReception() {
  const rootRef = useRef<HTMLElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [location, navigate] = useLocation();
  const search = useSearch();
  const trpcUtils = trpc.useUtils();

  const [filter, setFilter] = useState<InquiryReceptionFilter>("all");
  const [keyword, setKeyword] = useState("");
  const [activeMaterialKey, setActiveMaterialKey] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");

  useLayoutEffect(() => {
    const section = rootRef.current;
    if (!section) return;
    const measure = () => {
      const height = window.visualViewport?.height ?? window.innerHeight;
      const top = section.getBoundingClientRect().top;
      section.style.setProperty("--reception-height", `${Math.max(480, height - Math.max(0, top))}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const listQuery = trpc.officialMallInquiry.list.useQuery(
    { status: "all", limit: 150 },
    {
      refetchInterval: 12_000,
      refetchOnWindowFocus: true,
    },
  );

  const selectedConversationId = receptionConversationId(search);

  type OfficialInquiryRow = InquiryReceptionRow & { buyerPhone?: string | null };
  const rows = useMemo<OfficialInquiryRow[]>(
    () => (listQuery.data?.rows ?? []) as unknown as OfficialInquiryRow[],
    [listQuery.data?.rows],
  );
  const conversations = useMemo<ReceptionConversation[]>(
    () => (listQuery.data?.conversations ?? []) as unknown as ReceptionConversation[],
    [listQuery.data?.conversations],
  );
  const claims = listQuery.data?.claims ?? {};
  const actor = listQuery.data?.actor ?? null;

  const conversationById = useMemo(
    () => new Map(conversations.map(item => [item.id, item])),
    [conversations],
  );

  const groups = useMemo(
    () => groupReceptionQueue(rows, conversations, "all", ""),
    [rows, conversations],
  );

  const filteredQueue = useMemo(() => {
    const scoped = activeMaterialKey
      ? rows.filter(row => receptionMaterialKey(row) === activeMaterialKey)
      : rows;
    const needle = keyword.trim().toLowerCase();
    const matched = scoped.filter(row => {
      const conv = conversationById.get(row.conversationId);
      if (filter === "unread" && !(Number(conv?.unreadCount) > 0)) return false;
      if (filter !== "all" && filter !== "unread" && row.status !== filter) return false;
      if (!needle) return true;
      return [
        row.buyerName,
        row.buyerCompanyName,
        row.partNumber,
        row.brand,
        row.sourcePublicId,
        conv?.otherUserName,
      ].some(val => String(val ?? "").toLowerCase().includes(needle));
    });
    return sortReceptionQueue(matched, conversations);
  }, [activeMaterialKey, conversationById, conversations, filter, keyword, rows]);

  const effectiveConversationId = useMemo(() => {
    if (selectedConversationId && conversationById.has(selectedConversationId)) {
      return selectedConversationId;
    }
    return filteredQueue[0]?.conversationId ?? null;
  }, [conversationById, filteredQueue, selectedConversationId]);

  const activeInquiryRow = useMemo(
    () =>
      filteredQueue.find(item => item.conversationId === effectiveConversationId) ??
      rows.find(item => item.conversationId === effectiveConversationId) ??
      null,
    [effectiveConversationId, filteredQueue, rows],
  ) as OfficialInquiryRow | null;

  const messagesQuery = trpc.officialMallInquiry.messages.useQuery(
    { conversationId: effectiveConversationId ?? 0, limit: 80 },
    {
      enabled: Boolean(effectiveConversationId),
      refetchInterval: 8_000,
      refetchOnWindowFocus: true,
    },
  );

  const markReadMutation = trpc.officialMallInquiry.markRead.useMutation({
    onSuccess: () => {
      void trpcUtils.officialMallInquiry.list.invalidate();
      void trpcUtils.officialMallInquiry.unreadCount.invalidate();
    },
  });

  const activeConvUnread = effectiveConversationId
    ? Number(conversationById.get(effectiveConversationId)?.unreadCount ?? 0)
    : 0;

  useEffect(() => {
    if (!effectiveConversationId || activeConvUnread <= 0 || markReadMutation.isPending) return;
    markReadMutation.mutate({ conversationId: effectiveConversationId });
  }, [activeConvUnread, effectiveConversationId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messagesQuery.data?.messages.length, effectiveConversationId]);

  const sendMutation = trpc.officialMallInquiry.sendMessage.useMutation({
    onSuccess: () => {
      setReplyText("");
      void trpcUtils.officialMallInquiry.messages.invalidate();
      void trpcUtils.officialMallInquiry.list.invalidate();
      void trpcUtils.officialMallInquiry.unreadCount.invalidate();
    },
    onError: error => {
      toast.error(error.message || "发送回复失败");
    },
  });

  const claimMutation = trpc.officialMallInquiry.claim.useMutation({
    onSuccess: () => {
      toast.success("已接手跟进该自营询价会话");
      void trpcUtils.officialMallInquiry.messages.invalidate();
      void trpcUtils.officialMallInquiry.list.invalidate();
    },
    onError: error => toast.error(error.message || "接手失败"),
  });

  const releaseClaimMutation = trpc.officialMallInquiry.releaseClaim.useMutation({
    onSuccess: () => {
      toast.success("已释放跟进人");
      void trpcUtils.officialMallInquiry.messages.invalidate();
      void trpcUtils.officialMallInquiry.list.invalidate();
    },
    onError: error => toast.error(error.message || "释放失败"),
  });

  const updateStatusMutation = trpc.officialMallInquiry.updateStatus.useMutation({
    onSuccess: () => {
      toast.success("询价状态已更新");
      void trpcUtils.officialMallInquiry.list.invalidate();
      void trpcUtils.officialMallInquiry.messages.invalidate();
    },
    onError: error => toast.error(error.message || "更新状态失败"),
  });

  const selectConversation = (conversationId: number) => {
    const params = new URLSearchParams(search);
    params.set("tab", "official");
    params.set("conversationId", String(conversationId));
    navigate(`${location.split("?")[0]}?${params.toString()}`);
  };

  const handleSend = () => {
    const content = replyText.trim();
    if (!content || !effectiveConversationId || sendMutation.isPending) return;
    sendMutation.mutate({ conversationId: effectiveConversationId, content });
  };

  const activeClaim = effectiveConversationId
    ? messagesQuery.data?.claim ?? claims[effectiveConversationId] ?? null
    : null;
  const activeConversation = effectiveConversationId
    ? conversationById.get(effectiveConversationId) ?? null
    : null;

  const canReleaseClaim = Boolean(
    activeClaim &&
      actor &&
      (actor.isSuperAdmin || activeClaim.claimedByAdminUserId === actor.adminUserId),
  );

  const totalUnread = conversations.reduce(
    (sum, item) => sum + Math.max(0, Number(item.unreadCount) || 0),
    0,
  );

  return (
    <section
      ref={rootRef}
      className="flex flex-col bg-slate-50 border-t border-slate-200"
      style={{ height: "var(--reception-height, calc(100vh - 110px))" }}
      data-testid="official-mall-inquiry-reception"
    >
      {/* Top info bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-white border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 border border-blue-200">
            <ShieldCheck className="h-3.5 w-3.5" />
            51电子网自营接待台
          </span>
          <span className="text-xs text-slate-500 truncate">
            仅超级管理员及授权人员（ocean / victor）可见；对外统一展示「51电子网自营」，对内保留真实回复人与跟进人记录
          </span>
        </div>
        <div className="flex items-center gap-2">
          {totalUnread > 0 && (
            <span className="inline-flex items-center rounded-full bg-red-500 px-2 py-0.5 text-xs font-semibold text-white">
              未读 {totalUnread}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              void listQuery.refetch();
              if (effectiveConversationId) void messagesQuery.refetch();
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${listQuery.isFetching ? "animate-spin" : ""}`} />
            刷新
          </button>
        </div>
      </div>

      {/* 3-pane workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_320px_minmax(0,1fr)] flex-1 min-h-0 overflow-hidden">
        {/* Pane 1: Material groups */}
        <aside className="hidden lg:flex flex-col border-r border-slate-200 bg-white min-h-0">
          <div className="px-3 py-2.5 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Package className="h-3.5 w-3.5 text-blue-600" />
              按自营物料分组 ({groups.length})
            </span>
            {activeMaterialKey && (
              <button
                type="button"
                onClick={() => setActiveMaterialKey(null)}
                className="text-[11px] text-blue-600 hover:underline"
              >
                全部
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            <button
              type="button"
              onClick={() => setActiveMaterialKey(null)}
              className={`w-full text-left px-3 py-2.5 text-xs transition ${
                activeMaterialKey === null
                  ? "bg-blue-50/80 text-blue-700 font-semibold"
                  : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-between">
                <span>全部自营询价</span>
                <span className="text-[11px] text-slate-400">{rows.length}</span>
              </div>
            </button>
            {groups.map(group => {
              const selected = activeMaterialKey === group.key;
              return (
                <button
                  key={group.key}
                  type="button"
                  onClick={() => setActiveMaterialKey(selected ? null : group.key)}
                  className={`w-full text-left px-3 py-2.5 transition ${
                    selected ? "bg-blue-50/80" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {group.partNumber}
                    </span>
                    {group.unreadCount > 0 && (
                      <span className="shrink-0 rounded-full bg-red-500 px-1.5 text-[10px] font-semibold text-white">
                        {group.unreadCount}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                    {group.brand} · {group.customerCount} 位买家
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400 truncate">
                    {group.sourceSummary}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Pane 2: Buyer inquiry queue */}
        <div className="flex flex-col border-r border-slate-200 bg-white min-h-0">
          <div className="p-2.5 border-b border-slate-100 space-y-2 shrink-0">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={keyword}
                onChange={e => setKeyword(e.target.value)}
                placeholder="搜型号 / 品牌 / 买家 / 企业 / OM编号"
                className="w-full rounded-md border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {(["all", "unread", "open", "replied", "closed"] as InquiryReceptionFilter[]).map(tab => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                    filter === tab
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {INQUIRY_RECEPTION_FILTER_LABELS[tab]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {listQuery.isLoading ? (
              <div className="p-6 text-center text-xs text-slate-400">正在加载自营询价列表…</div>
            ) : listQuery.isError ? (
              <div className="p-6 text-center text-xs text-red-600">
                {listQuery.error.message || "加载失败"}
              </div>
            ) : filteredQueue.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                当前筛选条件下暂无51自营询价记录
              </div>
            ) : (
              filteredQueue.map(row => {
                const conv = conversationById.get(row.conversationId);
                const unread = Math.max(0, Number(conv?.unreadCount) || 0);
                const claim = claims[row.conversationId];
                const isSelected = effectiveConversationId === row.conversationId;
                const qty = receptionRequestedQuantity(row);
                const statusInfo = STATUS_BADGE[row.status] ?? STATUS_BADGE.open;
                const buyerLabel =
                  row.buyerCompanyName || row.buyerName || conv?.otherUserName || "采购客户";

                return (
                  <button
                    key={`${row.conversationId}-${row.id}`}
                    type="button"
                    onClick={() => selectConversation(row.conversationId)}
                    className={`w-full text-left px-3 py-3 transition ${
                      isSelected
                        ? "bg-blue-50/90 border-l-2 border-l-blue-600"
                        : "hover:bg-slate-50 border-l-2 border-l-transparent"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {buyerLabel}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {unread > 0 && (
                          <span className="rounded-full bg-red-500 px-1.5 py-0.2 text-[10px] font-semibold text-white">
                            {unread}
                          </span>
                        )}
                        <span className="text-[10px] text-slate-400">
                          {conv?.lastMessageAt || row.lastActivityAt
                            ? formatBeijingRelativeTime(conv?.lastMessageAt || row.lastActivityAt || row.createdAt)
                            : ""}
                        </span>
                      </div>
                    </div>

                    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-mono font-medium text-blue-700 truncate max-w-[170px]">
                        {row.partNumber}
                      </span>
                      {qty !== null && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700">
                          需求 {qty.toLocaleString()}
                        </span>
                      )}
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] ${statusInfo.className}`}>
                        {statusInfo.label}
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500 truncate">
                        {conv?.lastMessagePreview || "询价卡片"}
                      </span>
                      <span
                        className={`shrink-0 text-[10px] rounded px-1.5 py-0.5 ${
                          claim
                            ? "bg-indigo-50 text-indigo-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {claim ? `跟进：${claim.claimedByName}` : "待认领"}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Pane 3: Conversation + Inquiry Cards + Collaboration */}
        <div className="flex flex-col bg-slate-50 min-h-0">
          {!effectiveConversationId ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
              请在左侧选择一条51自营询价会话开始接待
            </div>
          ) : (
            <>
              {/* Conversation Header */}
              <div className="px-4 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-semibold text-slate-900 truncate">
                      {activeInquiryRow?.buyerCompanyName ||
                        activeInquiryRow?.buyerName ||
                        messagesQuery.data?.buyerName ||
                        activeConversation?.otherUserName ||
                        "采购客户"}
                    </h3>
                    {activeInquiryRow?.buyerName &&
                      activeInquiryRow.buyerCompanyName &&
                      activeInquiryRow.buyerName !== activeInquiryRow.buyerCompanyName && (
                        <span className="text-xs text-slate-500">
                          联系人：{activeInquiryRow.buyerName}
                        </span>
                      )}
                    {activeInquiryRow?.buyerPhone && (
                      <span className="text-xs text-slate-500 font-mono">
                        {activeInquiryRow.buyerPhone}
                      </span>
                    )}
                  </div>
                  {activeInquiryRow && (
                    <div className="mt-0.5 text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-blue-700 font-medium">
                        {activeInquiryRow.partNumber}
                      </span>
                      {activeInquiryRow.brand && <span>{activeInquiryRow.brand}</span>}
                      {activeInquiryRow.sourcePublicId && (
                        <span className="text-slate-400">{activeInquiryRow.sourcePublicId}</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {/* Follower claim controls */}
                  {activeClaim ? (
                    <div className="inline-flex items-center gap-1.5 rounded-md bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-xs text-indigo-800">
                      <UserCheck className="h-3.5 w-3.5" />
                      <span>跟进人：{activeClaim.claimedByName}</span>
                      {canReleaseClaim && (
                        <button
                          type="button"
                          onClick={() =>
                            releaseClaimMutation.mutate({ conversationId: effectiveConversationId })
                          }
                          disabled={releaseClaimMutation.isPending}
                          className="ml-1 text-[11px] text-indigo-600 hover:text-indigo-900 underline"
                        >
                          释放
                        </button>
                      )}
                      {actor && activeClaim.claimedByAdminUserId !== actor.adminUserId && (
                        <button
                          type="button"
                          onClick={() =>
                            claimMutation.mutate({ conversationId: effectiveConversationId })
                          }
                          disabled={claimMutation.isPending}
                          className="ml-1 text-[11px] text-blue-600 hover:text-blue-900 underline"
                        >
                          转为我跟进
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        claimMutation.mutate({ conversationId: effectiveConversationId })
                      }
                      disabled={claimMutation.isPending}
                      className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      接手跟进
                    </button>
                  )}

                  {/* Inquiry status buttons */}
                  {activeInquiryRow && (
                    <div className="inline-flex items-center rounded-md border border-slate-200 bg-white overflow-hidden">
                      {(["open", "replied", "closed"] as const).map(st => (
                        <button
                          key={st}
                          type="button"
                          onClick={() =>
                            updateStatusMutation.mutate({
                              inquiryId: activeInquiryRow.id,
                              status: st,
                            })
                          }
                          disabled={updateStatusMutation.isPending}
                          className={`px-2 py-1 text-[11px] font-medium transition ${
                            activeInquiryRow.status === st
                              ? "bg-slate-900 text-white"
                              : "text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          {STATUS_BADGE[st].label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Message Timeline */}
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
                {messagesQuery.isLoading ? (
                  <div className="text-center text-xs text-slate-400 py-8">正在加载会话消息…</div>
                ) : (messagesQuery.data?.messages ?? []).length === 0 ? (
                  <div className="text-center text-xs text-slate-400 py-8">暂无消息记录</div>
                ) : (
                  (messagesQuery.data?.messages ?? []).map(msg => {
                    const isDesk = msg.isFromDesk;
                    const inquiryCard =
                      msg.msgType === "inquiry" ? parseInquiryCard(msg.content) : null;

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isDesk ? "items-end" : "items-start"}`}
                      >
                        <div className="mb-1 flex items-center gap-2 text-[11px] text-slate-400">
                          <span className="font-medium text-slate-600">
                            {isDesk ? "51电子网自营" : msg.senderName}
                          </span>
                          {isDesk && msg.replyActor && (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.2 text-[10px] font-medium text-indigo-700 border border-indigo-200">
                              内部记录：{msg.replyActor.adminName}（{msg.replyActor.adminUsername}）回复
                            </span>
                          )}
                          <span>{formatBeijingDateTime(msg.createdAt)}</span>
                        </div>

                        {inquiryCard ? (
                          <div className="max-w-md w-full rounded-xl border border-blue-200 bg-white shadow-sm overflow-hidden">
                            <div className="bg-blue-600 px-3.5 py-2 flex items-center justify-between text-white">
                              <span className="text-xs font-semibold flex items-center gap-1.5">
                                <Package className="h-3.5 w-3.5" />
                                物料询价单 · 51电子网自营
                              </span>
                              {inquiryCard.sourcePublicId && (
                                <span className="text-[11px] font-mono opacity-90">
                                  {inquiryCard.sourcePublicId}
                                </span>
                              )}
                            </div>
                            <div className="p-3.5 space-y-1.5 text-xs text-slate-700">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-slate-500 shrink-0">物料型号</span>
                                <span className="font-mono font-semibold text-slate-900 text-right">
                                  {inquiryCard.partNumber || activeInquiryRow?.partNumber || "-"}
                                </span>
                              </div>
                              {(inquiryCard.brand || inquiryCard.manufacturer) && (
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-slate-500 shrink-0">品牌厂商</span>
                                  <span className="text-right">
                                    {inquiryCard.brand || inquiryCard.manufacturer}
                                  </span>
                                </div>
                              )}
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-slate-500 shrink-0">采购数量</span>
                                <span className="font-semibold text-blue-700">
                                  {inquiryCard.requestedQty ?? inquiryCard.quantity ?? "待确认"} PCS
                                </span>
                              </div>
                              {inquiryCard.unitPrice !== null &&
                                inquiryCard.unitPrice !== undefined &&
                                String(inquiryCard.unitPrice).trim() !== "" && (
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-slate-500 shrink-0">参考单价</span>
                                    <span className="font-mono text-emerald-700 font-medium">
                                      ¥{inquiryCard.unitPrice}
                                    </span>
                                  </div>
                                )}
                              {inquiryCard.package && (
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-slate-500 shrink-0">封装规格</span>
                                  <span>{inquiryCard.package}</span>
                                </div>
                              )}
                              {inquiryCard.remark && (
                                <div className="pt-1.5 mt-1.5 border-t border-slate-100 text-[11px] text-slate-600">
                                  备注：{inquiryCard.remark}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : msg.msgType === "image" ? (
                          <img
                            src={msg.content}
                            alt="询价附图"
                            className="max-w-xs rounded-lg border border-slate-200 bg-white"
                          />
                        ) : (
                          <div
                            className={`max-w-lg rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words shadow-xs ${
                              isDesk
                                ? "bg-blue-600 text-white"
                                : "bg-white text-slate-800 border border-slate-200"
                            }`}
                          >
                            {msg.content}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Reply Composer */}
              <div className="p-3 bg-white border-t border-slate-200 shrink-0">
                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={e => setReplyText(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder="输入报价或交期回复…（对外以「51电子网自营」发送，Enter 发送 / Shift+Enter 换行）"
                    className="flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={!replyText.trim() || sendMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    <Send className="h-4 w-4" />
                    {sendMutation.isPending ? "发送中…" : "发送"}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
