import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { trpc } from "@/lib/trpc";
import { formatBeijingDateTimeWithSeconds } from "@shared/beijingTime";
import {
  CATEGORY_LABELS,
  SEVERITY_LABELS,
  type ExceptionCategory,
  type ExceptionSeverity,
} from "@shared/exceptionRules";

const PAGE_SIZE = 50;

/** 时间统一北京时间到秒，排查异常必须精确到秒。 */
const dateTime = (value: Date | string | null | undefined) =>
  value ? formatBeijingDateTimeWithSeconds(value) || "—" : "—";

const CATEGORY_OPTIONS: { value: ExceptionCategory | ""; label: string }[] = [
  { value: "", label: "全部类型" },
  { value: "attack_probe", label: CATEGORY_LABELS.attack_probe },
  { value: "server_error", label: CATEGORY_LABELS.server_error },
  { value: "integration", label: CATEGORY_LABELS.integration },
  { value: "auth_failure", label: CATEGORY_LABELS.auth_failure },
  { value: "rate_limit", label: CATEGORY_LABELS.rate_limit },
  { value: "slow_request", label: CATEGORY_LABELS.slow_request },
];

const RANGE_OPTIONS = [
  { value: 1, label: "近 1 小时" },
  { value: 24, label: "近 24 小时" },
  { value: 24 * 7, label: "近 7 天" },
  { value: 24 * 30, label: "近 30 天" },
];

const severityStyle: Record<ExceptionSeverity, string> = {
  critical: "bg-red-50 text-red-700 border-red-200",
  warning: "bg-amber-50 text-amber-700 border-amber-200",
  info: "bg-slate-50 text-slate-600 border-slate-200",
};

const categoryStyle: Record<ExceptionCategory, string> = {
  attack_probe: "bg-red-50 text-red-700 border-red-200",
  server_error: "bg-orange-50 text-orange-700 border-orange-200",
  integration: "bg-purple-50 text-purple-700 border-purple-200",
  auth_failure: "bg-amber-50 text-amber-700 border-amber-200",
  rate_limit: "bg-blue-50 text-blue-700 border-blue-200",
  slow_request: "bg-slate-50 text-slate-600 border-slate-200",
};

export default function ExceptionLogs() {
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState<ExceptionCategory | "">("");
  const [withinHours, setWithinHours] = useState(24);
  const [draftKeyword, setDraftKeyword] = useState("");
  const [keyword, setKeyword] = useState("");
  const [ipFilter, setIpFilter] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const input = useMemo(
    () => ({
      page,
      pageSize: PAGE_SIZE,
      category: category || undefined,
      withinHours,
      search: keyword || undefined,
      ipAddress: ipFilter || undefined,
    }),
    [page, category, withinHours, keyword, ipFilter],
  );

  const query = trpc.exceptionLogs.list.useQuery(input, { retry: 1 });
  const statsQuery = trpc.exceptionLogs.stats.useQuery(undefined, { retry: 1 });

  const rows = query.data?.data ?? [];
  const total = query.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const isRefreshing = query.isFetching || statsQuery.isFetching;

  // 态势卡片：按类别汇总近 24 小时
  const stats = statsQuery.data;
  const summary = useMemo(() => {
    const map = new Map<string, number>();
    (stats?.last24h ?? []).forEach(item => {
      map.set(item.category, (map.get(item.category) ?? 0) + item.count);
    });
    return [
      { key: "attack_probe", label: "攻击探测", value: map.get("attack_probe") ?? 0, danger: true },
      { key: "server_error", label: "服务器错误", value: map.get("server_error") ?? 0, danger: true },
      { key: "integration", label: "外部服务故障", value: map.get("integration") ?? 0, danger: true },
      { key: "auth_failure", label: "认证异常", value: map.get("auth_failure") ?? 0, danger: false },
      { key: "slow_request", label: "慢请求", value: map.get("slow_request") ?? 0, danger: false },
    ];
  }, [stats]);

  const resetToFirstPage = () => setPage(1);

  const applyKeyword = () => {
    setKeyword(draftKeyword.trim());
    resetToFirstPage();
  };

  const clearFilters = () => {
    setCategory("");
    setKeyword("");
    setDraftKeyword("");
    setIpFilter("");
    setWithinHours(24);
    resetToFirstPage();
  };

  const hasFilter = Boolean(category || keyword || ipFilter) || withinHours !== 24;

  return (
    <DashboardLayout>
      <div className="exclog-list-page" data-admin-header-family="exception-logs-inline-heading" data-admin-list-page="true">
        <h1 className="sr-only" data-admin-list-title="true">异常日志</h1>

        {/* 紧凑态势与筛选顶栏 */}
        <div className="exclog-metrics" data-admin-header-region="summary" aria-label="近24小时异常统计">
          {summary.map((item, idx) => (
            <div key={item.key} className="exclog-metric">
              <div className="exclog-metric__head">
                <span className="exclog-metric__label">{item.label}</span>
                {idx === 0 && <span className="exclog-metric__tag">近 24 小时</span>}
              </div>
              <strong className={`exclog-metric__value ${item.value > 0 && item.danger ? "text-red-600" : ""}`}>
                {item.value}
              </strong>
            </div>
          ))}
        </div>

        {/* 高频攻击源 */}
        {stats?.topIps && stats.topIps.length > 0 && (
          <Card className="exclog-attack-card py-0 gap-0 border-red-100 bg-red-50/40" data-admin-header-region="attack-sources">
            <CardContent className="px-5 py-3">
              <div className="mb-2 flex items-center gap-1.5 text-sm font-medium text-red-800">
                <ShieldAlert className="h-4 w-4" />
                近 7 天高频攻击来源
              </div>
              <div className="flex flex-wrap gap-2">
                {stats.topIps.map(ip => (
                  <button
                    key={ip.ipAddress}
                    type="button"
                    onClick={() => {
                      setIpFilter(ip.ipAddress);
                      setCategory("");
                      setWithinHours(24 * 7);
                      resetToFirstPage();
                    }}
                    className="rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs text-red-700 transition hover:bg-red-100"
                    title="点击查看该 IP 的全部行为"
                  >
                    <span className="font-mono">{ip.ipAddress}</span>
                    <span className="ml-1.5 text-red-500">{ip.count} 次</span>
                    {ip.ipOrigin && <span className="ml-1.5 text-slate-500">{ip.ipOrigin}</span>}
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* 列表 */}
        <Card className="exclog-table-card py-0 gap-0 overflow-hidden">
          <div className="exclog-card-toolbar" data-admin-header-region="filters">
            <div className="exclog-filter-left">
              <select
                value={category}
                onChange={e => {
                  setCategory(e.target.value as ExceptionCategory | "");
                  resetToFirstPage();
                }}
                className="exclog-select"
              >
                {CATEGORY_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <select
                value={withinHours}
                onChange={e => {
                  setWithinHours(Number(e.target.value));
                  resetToFirstPage();
                }}
                className="exclog-select"
              >
                {RANGE_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {ipFilter && (
                <Badge variant="outline" className="gap-1 border-red-200 bg-red-50 text-red-700">
                  IP: <span className="font-mono">{ipFilter}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setIpFilter("");
                      resetToFirstPage();
                    }}
                    className="ml-0.5"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {hasFilter && (
                <Button size="sm" variant="ghost" className="exclog-btn" onClick={clearFilters}>
                  清除筛选
                </Button>
              )}
            </div>
            <div className="exclog-filter-right">
              <Input
                value={draftKeyword}
                onChange={e => setDraftKeyword(e.target.value)}
                onKeyDown={e => e.key === "Enter" && applyKeyword()}
                placeholder="搜索摘要 / 路径 / IP"
                className="exclog-search-input"
              />
              <Button size="sm" variant="outline" className="exclog-btn" onClick={applyKeyword}>
                <Search className="h-4 w-4" />搜索
              </Button>
              <span className="exclog-total">共 {total} 条</span>
              <Button
                data-admin-list-actions="true"
                variant="outline"
                size="sm"
                className="exclog-icon-btn"
                aria-label="刷新"
                title="刷新日志与统计"
                onClick={() => {
                  void query.refetch();
                  void statsQuery.refetch();
                }}
                disabled={isRefreshing}
              >
                {isRefreshing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[150px]">时间</TableHead>
                  <TableHead className="w-[110px]">类型</TableHead>
                  <TableHead className="w-[70px]">级别</TableHead>
                  <TableHead>摘要</TableHead>
                  <TableHead className="w-[130px]">来源 IP</TableHead>
                  <TableHead className="w-[70px]">状态码</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {query.isLoading && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-12 text-center text-slate-400">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                    </TableCell>
                  </TableRow>
                )}
                {!query.isLoading && rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-12 text-center text-slate-400">
                      <AlertTriangle className="mx-auto mb-2 h-6 w-6 text-slate-300" />
                      所选范围内没有异常记录
                    </TableCell>
                  </TableRow>
                )}
                {rows.map(row => (
                  <>
                    <TableRow
                      key={row.id}
                      className="cursor-pointer"
                      onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}
                    >
                      <TableCell className="whitespace-nowrap text-xs text-slate-600">
                        {dateTime(row.createdAt)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={categoryStyle[row.category as ExceptionCategory]}
                        >
                          {CATEGORY_LABELS[row.category as ExceptionCategory] ?? row.category}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={severityStyle[row.severity as ExceptionSeverity]}
                        >
                          {SEVERITY_LABELS[row.severity as ExceptionSeverity] ?? row.severity}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-0">
                        <div className="truncate text-sm text-slate-800" title={row.summary}>
                          {row.summary}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-600">
                        {row.ipAddress ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">
                        {row.statusCode ?? "—"}
                      </TableCell>
                    </TableRow>
                    {expandedId === row.id && (
                      <TableRow key={`${row.id}-detail`}>
                        <TableCell colSpan={6} className="bg-slate-50 text-xs">
                          <dl className="grid grid-cols-1 gap-x-8 gap-y-1.5 md:grid-cols-2">
                            <Field label="完整路径" value={row.path} mono />
                            <Field label="请求方法" value={row.method} />
                            <Field label="来源" value={row.source === "portal" ? "前台网站" : "管理后台"} />
                            <Field
                              label="耗时"
                              value={row.durationMs != null ? `${row.durationMs} 毫秒` : null}
                            />
                            <Field label="用户" value={row.userName} />
                            <Field label="指纹" value={row.fingerprint} mono />
                            <Field label="User-Agent" value={row.userAgent} wide />
                            {row.detail != null && (
                              <div className="md:col-span-2">
                                <dt className="text-slate-500">详情</dt>
                                <dd className="mt-0.5">
                                  <pre className="overflow-x-auto rounded bg-white p-2 font-mono text-[11px] text-slate-700">
                                    {JSON.stringify(row.detail, null, 2)}
                                  </pre>
                                </dd>
                              </div>
                            )}
                          </dl>
                        </TableCell>
                      </TableRow>
                    )}
                  </>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* 分页 */}
        {pageCount > 1 && (
          <div className="flex items-center justify-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm text-slate-600">
              第 {page} / {pageCount} 页
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pageCount}
              onClick={() => setPage(p => Math.min(pageCount, p + 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
      <style>{`
        .admin-workspace-shell__main:has(.exclog-list-page) { padding-top: 12px; }
        .admin-workspace-shell__main:has(.exclog-list-page) > [data-admin-navigation="current-location"] { margin-bottom: 14px; }
        .exclog-list-page { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
        .exclog-list-page > * { margin-block: 0 !important; min-width: 0; }
        .exclog-metrics { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); background: #fff; border: 1px solid var(--border, #e2e8f0); border-radius: 12px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03); overflow: hidden; }
        .exclog-metric { display: flex; flex-direction: column; gap: 4px; padding: 14px 20px; border-right: 1px solid #f1f5f9; min-width: 0; }
        .exclog-metric:last-child { border-right: 0; }
        .exclog-metric__head { display: flex; align-items: center; gap: 6px; }
        .exclog-metric__label { color: #64748b; font-size: 12.5px; line-height: 1.3; }
        .exclog-metric__tag { font-size: 11px; color: #64748b; background: #f1f5f9; padding: 1px 6px; border-radius: 999px; white-space: nowrap; }
        .exclog-metric__value { color: #0f172a; font-size: 20px; font-weight: 600; line-height: 1.25; letter-spacing: -0.015em; font-variant-numeric: tabular-nums; }
        .exclog-attack-card { padding-block: 0 !important; gap: 0 !important; border-radius: 12px; }
        .exclog-table-card { padding-block: 0 !important; gap: 0 !important; overflow: hidden; border-radius: 12px; border-color: var(--border, #e2e8f0); box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03); }
        .exclog-card-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; padding: 10px 20px; min-height: 54px; border-bottom: 1px solid #edf2f7; background: #fff; }
        .exclog-filter-left { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
        .exclog-filter-right { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-left: auto; }
        .exclog-search-input { width: 224px; max-width: 100%; height: 34px; font-size: 13px; border-radius: 8px; background: #f8fafc; }
        .exclog-search-input:focus { background: #fff; }
        .exclog-select { height: 34px; border-radius: 8px; border: 1px solid #e2e8f0; background: #f8fafc; padding: 0 10px; font-size: 13px; color: #334155; }
        .exclog-select:focus { background: #fff; }
        .exclog-btn { height: 34px; padding-inline: 12px; gap: 5px; border-radius: 8px; flex-shrink: 0; }
        .exclog-icon-btn { width: 34px; height: 34px; padding: 0; border-radius: 8px; flex-shrink: 0; }
        .exclog-total { font-size: 12.5px; color: #94a3b8; white-space: nowrap; font-variant-numeric: tabular-nums; }
        @media (max-width: 1024px) { .exclog-metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); } .exclog-metric:nth-child(3n) { border-right: 0; } .exclog-metric:nth-child(-n+3) { border-bottom: 1px solid #f1f5f9; } }
        @media (max-width: 768px) { .exclog-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } .exclog-card-toolbar { padding: 10px 14px; } .exclog-filter-right { width: 100%; margin-left: 0; } .exclog-search-input { flex: 1 1 180px; width: auto; } }
      `}</style>
    </DashboardLayout>
  );
}

function Field({
  label,
  value,
  mono,
  wide,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
  wide?: boolean;
}) {
  if (!value) return null;
  return (
    <div className={wide ? "md:col-span-2" : undefined}>
      <dt className="text-slate-500">{label}</dt>
      <dd className={`mt-0.5 break-all text-slate-800 ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}
