import { useMemo, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { ArrowLeft, Building2, Loader2, RefreshCw, Search } from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { trpc } from "@/lib/trpc";
import { formatBeijingDateTimeWithSeconds } from "@shared/beijingTime";
import { useAdminNewInformationContextRows } from "@/lib/adminNewInformation";
import { AdminNewInformationRowBadge } from "@/components/admin/AdminNewInformationBadge";

/**
 * 订单状态展示配置。
 *
 * 必须与前台 `ORDER_STATUSES` 保持全集一致。
 * 后台是独立仓库、独立部署，枚举不会自动同步，
 * 漏一个值就会让整个订单管理页白屏（参见 orderStatusCoverage 契约测试）。
 */
const statusMeta = {
  pending: { label: "待付款", className: "bg-amber-100 text-amber-800" },
  paid: { label: "待发货", className: "bg-blue-100 text-blue-800" },
  shipped: { label: "已发货", className: "bg-violet-100 text-violet-800" },
  done: { label: "已完成", className: "bg-emerald-100 text-emerald-800" },
  refund: { label: "退款/售后", className: "bg-rose-100 text-rose-800" },
  cancel: { label: "已取消", className: "bg-slate-100 text-slate-700" },
  /*
   * 退款完成终态。与 refund（退款申请中）必须区分：
   * 前台 schema 已说明两者合并会导致订单无出口、财务无法对账。
   * 本次白屏就是因为后台漏了这个值，
   * 平台第一笔退款走完后订单页即不可用。
   */
  refunded: { label: "已退款", className: "bg-rose-50 text-rose-600" },
} as const;

/** 未知状态的降级样式：宁可显示一个陌生标签，也不能让整页打不开 */
const UNKNOWN_STATUS_CLASS = "bg-slate-100 text-slate-700";

const payMethodLabels = { corp: "对公转账", alipay: "支付宝", wechat: "微信支付" } as const;
const money = (value: string | number | null | undefined) =>
  `¥${Number(value ?? 0).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// 订单时间固定北京时间：需与微信/支付宝账单、财务对账口径一致。
const dateTime = (value: Date | string | null | undefined) =>
  value ? formatBeijingDateTimeWithSeconds(value) || "—" : "—";

function OrderStatus({ status }: { status: string }) {
  /*
   * 必须对未知状态兜底。
   *
   * 前台与后台是两个仓库、各自部署，订单状态枚举天然会漂移。
   * 原实现直接读 meta.className，一旦前台新增状态（本次是 refunded），
   * meta 为 undefined 就抛 TypeError，整个订单管理页白屏。
   *
   * 只补枚举不够：下次前台再加状态仍会在同一处崩溃。
   * 显示一个不认识的状态名，与整页不可用，严重程度完全不在一个量级。
   */
  const meta = statusMeta[status as keyof typeof statusMeta];
  if (!meta) {
    return <Badge className={UNKNOWN_STATUS_CLASS}>{status || "未知状态"}</Badge>;
  }
  return <Badge className={meta.className}>{meta.label}</Badge>;
}

function OrderList() {
  return <DashboardLayout><OrderListContent /></DashboardLayout>;
}

function OrderListContent() {
  const [, navigate] = useLocation();
  const [page, setPage] = useState(1);
  const [draftKeyword, setDraftKeyword] = useState("");
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState<"all" | keyof typeof statusMeta>("all");
  const input = useMemo(() => ({
    page,
    pageSize: 20,
    keyword: keyword || undefined,
    status: status === "all" ? undefined : status,
  }), [keyword, page, status]);
  const query = trpc.order.list.useQuery(input, { retry: 1 });
  const statsQuery = trpc.order.stats.useQuery(undefined, { retry: 1 });
  const stats = statsQuery.data;
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / 20));
  const isRefreshing = query.isFetching || statsQuery.isFetching;
  const pageRows = query.data?.rows ?? [];
  const newInformationRows = useAdminNewInformationContextRows({
    module: "sales",
    refs: pageRows.map(order => `order:${order.id}`),
    listReady: query.isSuccess && !query.isError && !query.isFetching &&
      !query.isPlaceholderData && query.isFetchedAfterMount !== false,
  });
  const displayedRows = [...pageRows].sort((a, b) =>
    Number(newInformationRows.getRow(`order:${b.id}`).isNew) -
    Number(newInformationRows.getRow(`order:${a.id}`).isNew));

  const submitSearch = () => {
    setPage(1);
    setKeyword(draftKeyword.trim());
  };

  return (
      <div className="orders-list-page" data-admin-page-family="platform-orders-list" data-admin-list-page="true">
        <h1 className="sr-only">平台订单</h1>
        <div className="orders-topbar" data-admin-filterbar="primary">
          <div className="orders-stats" aria-label="订单统计摘要" data-admin-header-region="summary">
            <div className="orders-stat">
              <span className="orders-stat__label">订单总数</span>
              <strong className="orders-stat__value">{stats?.totalOrders ?? "—"}</strong>
              <span className="orders-stat__detail">今日 {stats?.todayOrders ?? "—"}</span>
            </div>
            <div className="orders-stat" title="含取消、退款订单；非实收金额">
              <span className="orders-stat__label">订单总额</span>
              <strong className="orders-stat__value">{stats ? money(stats.grossAmount) : "—"}</strong>
            </div>
            <div className="orders-stat">
              <span className="orders-stat__label">近7日订单</span>
              <strong className="orders-stat__value">{stats?.sevenDayOrders ?? "—"}</strong>
            </div>
            <div className="orders-stat">
              <span className="orders-stat__label">交易用户</span>
              <strong className="orders-stat__value">{stats?.buyerCount ?? "—"}</strong>
              <span className="orders-stat__detail">供应商 {stats?.sellerCount ?? "—"} 家</span>
            </div>
          </div>
          <div className="orders-toolbar-actions">
            <Input
              className="orders-search-input"
              value={draftKeyword}
              onChange={event => setDraftKeyword(event.target.value)}
              onKeyDown={event => event.key === "Enter" && submitSearch()}
              placeholder="订单号、买家、供应商、收货人或手机号"
            />
            <Button size="sm" className="orders-btn" onClick={submitSearch}>
              <Search className="h-4 w-4" />搜索
            </Button>
            {(keyword || status !== "all") && (
              <Button
                size="sm"
                variant="ghost"
                className="orders-btn"
                onClick={() => { setDraftKeyword(""); setKeyword(""); setStatus("all"); setPage(1); }}
              >
                重置筛选
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="orders-btn"
              data-admin-list-actions="true"
              onClick={() => void Promise.all([query.refetch(), statsQuery.refetch()])}
              disabled={isRefreshing}
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />刷新
            </Button>
          </div>
        </div>

        <div className="orders-status-bar" data-admin-header-region="status">
          <button
            type="button"
            className={`orders-status-pill ${status === "all" ? "orders-status-pill--active" : ""}`}
            onClick={() => { setStatus("all"); setPage(1); }}
          >
            全部状态
          </button>
          {Object.entries(statusMeta).map(([value, meta]) => (
            <button
              key={value}
              type="button"
              className={`orders-status-pill ${status === value ? "orders-status-pill--active" : ""}`}
              onClick={() => { setStatus(value as keyof typeof statusMeta); setPage(1); }}
            >
              {meta.label} <span className="orders-status-pill__count">{stats?.statusCounts[value as keyof typeof statusMeta] ?? "—"}</span>
            </button>
          ))}
          {statsQuery.error && <span className="text-xs text-destructive">统计暂不可用：{statsQuery.error.message}</span>}
        </div>

        <Card className="orders-table-card py-0 gap-0 overflow-hidden">
          <CardContent className="p-0">
            {query.isLoading ? (
              <div className="flex min-h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            ) : query.error ? (
              <div className="p-10 text-center">
                <p className="font-medium text-destructive">商城订单服务暂不可用</p>
                <p className="mt-2 text-sm text-muted-foreground">{query.error.message}</p>
                <Button className="mt-4" variant="outline" onClick={() => query.refetch()}>重试</Button>
              </div>
            ) : !query.data?.rows.length ? (
              <div className="p-12 text-center text-sm text-muted-foreground">没有符合条件的真实订单</div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead className="sticky left-0 z-20 min-w-44 bg-muted/90">订单</TableHead><TableHead>买家</TableHead><TableHead>供应商</TableHead>
                    <TableHead>状态</TableHead><TableHead className="text-right">金额</TableHead>
                    <TableHead>下单时间</TableHead><TableHead className="sticky right-0 z-20 bg-muted/90 text-right">详情</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {displayedRows.map(order => (
                      <TableRow key={order.id} ref={newInformationRows.getRow(`order:${order.id}`).ref} className="cursor-pointer" onClick={() => navigate(`/orders/${order.id}`)}>
                        <TableCell className="sticky left-0 z-10 bg-card">
                          <Link href={`/orders/${order.id}`} onClick={event => event.stopPropagation()} className="font-mono text-sm font-semibold text-primary hover:underline">{order.orderNo}</Link>
                          <AdminNewInformationRowBadge isNew={newInformationRows.getRow(`order:${order.id}`).isNew} />
                          <div className="mt-1 text-xs text-muted-foreground">
                            {order.batchNo ? `父单 ${order.batchNo} · 子单 ${String(order.batchSeq).padStart(2, "0")}` : "历史 DZ 订单"}
                          </div>
                        </TableCell>
                        {/*
                          * 买家列：主行展示工商名称，副行展示联系人与归属销售。
                          * 沿用订单列已有的「主行 + mt-1 text-xs 副行」结构，行高不变，不影响表格布局。
                          * 个人买家或未提交企业资料时 buyerCompanyName 为 null，
                          * 回退到联系人名，避免出现空单元格让运营无法识别买家。
                          */}
                        <TableCell>
                          <div className="font-medium">
                            {order.buyerCompanyName
                              || order.buyerName
                              || order.buyerUsername
                              || `用户 ${order.buyerId}`}
                          </div>
                          <div className="mt-1 text-xs text-muted-foreground">
                            {/* 公司名已占主行时，副行才重复展示联系人，否则会两行同字 */}
                            {order.buyerCompanyName
                              ? (order.buyerName || order.buyerUsername || `用户 ${order.buyerId}`)
                              : "未填企业资料"}
                            {order.buyerSalesOwner ? ` · 销售 ${order.buyerSalesOwner}` : ""}
                          </div>
                        </TableCell>
                        <TableCell>{order.sellerName}</TableCell>
                        <TableCell><OrderStatus status={order.status} /></TableCell>
                        <TableCell className="text-right font-medium">{money(order.totalAmount)}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{dateTime(order.createdAt)}</TableCell>
                        <TableCell className="sticky right-0 z-10 bg-card text-right"><Button size="sm" variant="ghost" onClick={event => { event.stopPropagation(); navigate(`/orders/${order.id}`); }}>查看详情</Button></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>共 {query.data?.total ?? 0} 条</span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>上一页</Button>
            <span>{page} / {pageCount}</span>
            <Button size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage(value => value + 1)}>下一页</Button>
          </div>
        </div>
        <style>{`
          .admin-workspace-shell__main:has(> .orders-list-page) { padding-top: 8px; }
          .admin-workspace-shell__main:has(> .orders-list-page) > [data-admin-navigation="current-location"] { margin-bottom: 10px; }
          .orders-list-page { display: flex; flex-direction: column; gap: 10px; padding: 0; min-width: 0; }
          .orders-list-page > * { margin-block: 0 !important; min-width: 0; }
          .orders-topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 18px; padding: 10px 14px; background: #fff; border: 1px solid var(--border, #e2e8f0); border-radius: 10px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03); }
          .orders-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 0; font-size: 13px; line-height: 1.4; min-width: 0; }
          .orders-stat { display: inline-flex; align-items: baseline; gap: 6px; white-space: nowrap; padding-right: 16px; margin-right: 16px; border-right: 1px solid #e2e8f0; }
          .orders-stat:last-child { padding-right: 0; margin-right: 0; border-right: 0; }
          .orders-stat__label { color: #64748b; font-size: 13px; }
          .orders-stat__value { color: #0f172a; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
          .orders-stat__detail { color: #94a3b8; font-size: 12px; }
          .orders-toolbar-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: 1 1 320px; justify-content: flex-end; min-width: 0; }
          .orders-search-input { width: 260px; max-width: 100%; flex: 0 1 260px; height: 32px; font-size: 13px; }
          .orders-btn { height: 32px; padding-inline: 12px; gap: 5px; flex-shrink: 0; }
          .orders-status-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 12px; background: #fff; border: 1px solid var(--border, #e2e8f0); border-radius: 10px; }
          .orders-status-pill { display: inline-flex; align-items: center; gap: 5px; padding: 4px 11px; border-radius: 999px; border: 1px solid #e2e8f0; background: #fff; color: #475569; font-size: 12.5px; line-height: 1.3; cursor: pointer; transition: all 0.15s ease; }
          .orders-status-pill:hover { border-color: #2563eb; color: #1d4ed8; }
          .orders-status-pill--active { border-color: #2563eb; background: #eff6ff; color: #1d4ed8; font-weight: 500; }
          .orders-status-pill__count { font-weight: 600; font-variant-numeric: tabular-nums; }
          .orders-table-card { padding-block: 0 !important; gap: 0 !important; overflow: hidden; border-radius: 10px; }
          @media (max-width: 900px) { .orders-toolbar-actions { justify-content: flex-start; flex-basis: 100%; } .orders-search-input { flex: 1 1 200px; width: auto; } }
        `}</style>
      </div>
  );
}

function OrderDetail({ orderId }: { orderId: number }) {
  const query = trpc.order.detail.useQuery({ orderId }, { retry: 1 });
  const data = query.data;

  if (query.isLoading) return <DashboardLayout><div className="flex min-h-[70vh] items-center justify-center"><Loader2 className="h-7 w-7 animate-spin" /></div></DashboardLayout>;
  if (query.error || !data) return (
    <DashboardLayout><div className="p-6"><Link href="/orders"><Button variant="ghost"><ArrowLeft className="mr-2 h-4 w-4" />返回订单管理</Button></Link><Card className="mt-4"><CardContent className="p-10 text-center text-destructive">{query.error?.message || "订单不存在"}</CardContent></Card></div></DashboardLayout>
  );

  const order = data.order;
  return (
    <DashboardLayout>
      <div className="space-y-6 p-4 sm:p-6">
        <div>
          <Link href="/orders"><Button variant="ghost" className="-ml-3"><ArrowLeft className="mr-2 h-4 w-4" />返回订单管理</Button></Link>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div><div className="flex flex-wrap items-center gap-2 aui-page-header"><h1 className="font-mono text-xl font-semibold aui-page-title">{order.orderNo}</h1><OrderStatus status={order.status} /></div><p className="mt-1 text-sm text-muted-foreground">{order.batchNo ? `父订单 ${order.batchNo} · 第 ${String(order.batchSeq).padStart(2, "0")} 张子订单` : "历史 DZ 订单（无父批次）"}</p></div>
            <div className="text-left sm:text-right"><div className="text-2xl font-semibold">{money(order.totalAmount)}</div><div className="text-xs text-muted-foreground">{dateTime(order.createdAt)}</div></div>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><Building2 className="h-4 w-4" />交易信息</CardTitle></CardHeader><CardContent className="space-y-2 text-sm"><p>买家：{order.buyerCompanyName || order.buyerName || order.buyerUsername || `用户 ${order.buyerId}`} <span className="text-muted-foreground">（用户ID {order.buyerId}）</span></p>{order.buyerCompanyName ? <p className="text-muted-foreground">联系人：{order.buyerName || order.buyerUsername || "—"}</p> : null}{order.buyerSalesOwner ? <p className="text-muted-foreground">归属销售：{order.buyerSalesOwner}</p> : null}<p>供应商：{order.sellerName} <span className="text-muted-foreground">（用户ID {order.sellerId}）</span></p><p>支付方式：{payMethodLabels[order.payMethod]}</p><p>未税 {money(order.amountEx)} · 税额 {money(order.taxAmount)} · 运费 {money(order.shippingFee)}</p></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">收货与物流</CardTitle></CardHeader><CardContent className="space-y-2 text-sm"><p>{order.receiver} · {order.receiverPhone}</p><p className="text-muted-foreground">{order.receiverAddress}</p><p>{order.expressCo && order.expressNo ? `${order.expressCo} · ${order.expressNo}` : "尚未发货"}</p></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">备注</CardTitle></CardHeader><CardContent className="space-y-2 text-sm"><p>{order.note || "无买家备注"}</p>{order.statusNote && <p className="text-muted-foreground">状态说明：{order.statusNote}</p>}</CardContent></Card>
        </div>

        {data.siblings.length > 1 && <Card><CardHeader><CardTitle className="text-base">同一父订单的子订单</CardTitle></CardHeader><CardContent className="grid gap-2 md:grid-cols-2">{data.siblings.map(item => <Link key={item.id} href={`/orders/${item.id}`}><div className={`rounded-lg border p-3 transition-colors hover:bg-muted ${item.id === orderId ? "border-primary bg-primary/5" : ""}`}><div className="flex items-center justify-between gap-2"><span className="font-mono text-sm">{item.orderNo}</span><OrderStatus status={item.status} /></div><div className="mt-2 flex justify-between text-sm text-muted-foreground"><span>{item.sellerName}</span><span>{money(item.totalAmount)}</span></div></div></Link>)}</CardContent></Card>}

        <Card><CardHeader><CardTitle className="text-base">商品项</CardTitle></CardHeader><CardContent className="overflow-x-auto p-0"><Table><TableHeader><TableRow><TableHead>物料</TableHead><TableHead>品牌/封装</TableHead><TableHead className="text-right">数量</TableHead><TableHead className="text-right">单价</TableHead><TableHead className="text-right">小计</TableHead></TableRow></TableHeader><TableBody>{data.items.map(item => <TableRow key={item.id}><TableCell><div className="font-medium">{item.partNumber}</div><div className="text-xs text-muted-foreground">{item.materialCode || "无平台物料码"}</div></TableCell><TableCell>{item.brand}{item.pkg ? ` / ${item.pkg}` : ""}</TableCell><TableCell className="text-right">{item.qty.toLocaleString()} {item.unit}</TableCell><TableCell className="text-right">{money(item.unitPrice)}</TableCell><TableCell className="text-right font-medium">{money(item.subtotal)}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card>

        <Card><CardHeader><CardTitle className="text-base">状态轨迹</CardTitle></CardHeader><CardContent>{data.tracks.length ? <div className="space-y-4">{data.tracks.map(track => <div key={track.id} className="relative border-l-2 border-primary/30 pl-4"><div className="absolute -left-[5px] top-1 h-2 w-2 rounded-full bg-primary" /><p className="text-sm">{track.content}</p><p className="mt-1 text-xs text-muted-foreground">{dateTime(track.createdAt)}</p></div>)}</div> : <p className="text-sm text-muted-foreground">暂无轨迹</p>}</CardContent></Card>
      </div>
    </DashboardLayout>
  );
}

export default function Orders() {
  const [, params] = useRoute<{ id: string }>("/orders/:id");
  const orderId = params?.id ? Number(params.id) : null;
  if (orderId && Number.isSafeInteger(orderId) && orderId > 0) return <OrderDetail orderId={orderId} />;
  return <OrderList />;
}
