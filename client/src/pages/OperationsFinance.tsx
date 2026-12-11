import { useAuth } from "@/_core/hooks/useAuth";
import { installAuthSessionClearListener } from "@/business/platform/client/src/lib/authSessionEvents";
import DashboardLayout from "@/components/DashboardLayout";
import { hasNativeFinanceAccount } from "@/components/admin/adminWorkspaceNavigationModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FinanceEquityAction, FinanceEquityGrantInput, FinanceEquityMutation } from "@shared/financeEquity";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import EntriesPanel from "@/finance/EntriesPanel";
import OverviewPanel from "@/finance/OverviewPanel";
import TemplatesPanel from "@/finance/TemplatesPanel";
import EquityPanel from "@/finance/EquityPanel";
import GrantsPanel from "@/finance/GrantsPanel";
import MinePayroll from "@/finance/MinePayroll";
import { currentFinanceYear, financeError, requestId, validFinanceYear } from "@/finance/input";
import { useFinanceQuery } from "@/finance/query";
import { personalCenterIdentity } from "./profileModel";
import "@/finance/finance.css";

const TABS = [{ key: "overview", label: "利润统计" }, { key: "income", label: "收入销售成本" }, { key: "expense", label: "费用记录" }, { key: "payroll", label: "工资记录" }] as const;
type FinanceTab = typeof TABS[number]["key"] | "equity" | "mine";
function Loading() { return <div role="status" aria-label="正在加载财务记录"><Skeleton className="h-8 w-40" /><Skeleton className="h-24 w-full" /></div>; }
function Failure({ error, retry, busy = false }: { error: unknown; retry(): void; busy?: boolean }) { return <div className="fc-error" role="alert">{financeError(error)} <Button size="sm" variant="outline" disabled={busy} onClick={retry}>重试</Button></div>; }

export default function OperationsFinance() {
  const auth = useAuth(); const [epoch, setEpoch] = useState(0); const [cleared, setCleared] = useState(false);
  const identity = auth.user ? personalCenterIdentity(auth.user) : null;
  const scope = !auth.loading && !auth.error && !cleared && hasNativeFinanceAccount(auth.user) ? `${identity}:${epoch}` : null;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const refreshRef = useRef(auth.refresh); refreshRef.current = auth.refresh;
  const generation = useRef(0);
  useEffect(() => installAuthSessionClearListener(() => {
    const current = ++generation.current; scopeRef.current = null; setCleared(true); setEpoch(value => value + 1);
    void refreshRef.current().then(result => { if (current === generation.current && !result.error && result.data) setCleared(false); }).catch(() => {});
  }), []);
  return <DashboardLayout><section className="fc-finance" aria-label="财务中心">{auth.loading ? <Loading /> : auth.error ? <Failure error={auth.error} retry={() => { void auth.refresh(); }} /> : scope ? <FinanceSession key={scope} identity={scope} actorId={auth.user?.id} isCurrent={() => scopeRef.current === scope} /> : <p className="fc-note">仅支持真实在职原生后台账号；登录状态或原生账号资格不可用。</p>}</section></DashboardLayout>;
}

function FinanceSession({ identity, actorId, isCurrent }: { identity: string; actorId?: number; isCurrent(): boolean }) {
  const rpc = trpc.useUtils().client.financeEquity;
  const queryClient = useQueryClient(); const prefix = useMemo(() => ["finance-equity-native", identity] as const, [identity]);
  const live = useRef(true); const [year, setYear] = useState(currentFinanceYear); const [selectionEpoch, setSelectionEpoch] = useState(0);
  const selection = `${year}:${selectionEpoch}`; const selectionRef = useRef(selection); selectionRef.current = selection;
  const [tab, setTab] = useState<FinanceTab>("overview"); const [error, setError] = useState<string | null>(null);
  const [returnAction, setReturnAction] = useState<((reason: string) => FinanceEquityAction) | null>(null); const [returnReason, setReturnReason] = useState("");
  const lock = useRef(false); const [busy, setBusy] = useState(false);
  const pendingRequest = useRef<FinanceEquityMutation | null>(null);
  const pendingGrant = useRef<FinanceEquityGrantInput | null>(null);
  function current() { return live.current && isCurrent(); }
  function selected() { return current() && selectionRef.current === selection; }
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      void queryClient.cancelQueries({ queryKey: prefix }); queryClient.removeQueries({ queryKey: prefix });
      for (const mutation of queryClient.getMutationCache().findAll({ mutationKey: prefix })) queryClient.getMutationCache().remove(mutation);
    };
  }, [prefix, queryClient]);
  const metaQuery = useFinanceQuery({ queryKey: [...prefix, "meta"], enabled: true, isCurrent: current, read: async signal => {
    const result = await rpc.meta.query(undefined, { signal });
    if (result.actorId !== actorId) throw new Error("财务资格读取主体不匹配");
    return result;
  } });
  const meta = !metaQuery.isFetching && !metaQuery.isError ? metaQuery.data : undefined;
  const workspaceKey = [...prefix, "workspace", year, selectionEpoch];
  const workspaceQuery = useFinanceQuery({ queryKey: workspaceKey, enabled: meta?.canRead === true && validFinanceYear(year), isCurrent: selected,
    read: async signal => { const result = await rpc.workspace.query({ year }, { signal }); if (result.year !== year || result.companyId !== meta?.companyId) throw new Error("财务账套或年度不匹配"); return result; } });
  useEffect(() => {
    if (meta?.canRead !== false) return;
    void queryClient.cancelQueries({ queryKey: [...prefix, "workspace"] });
    queryClient.removeQueries({ queryKey: [...prefix, "workspace"] });
  }, [meta?.canRead, prefix, queryClient]);
  const mineQuery = useFinanceQuery({ queryKey: [...prefix, "mine", year, selectionEpoch], enabled: !!meta && validFinanceYear(year) && (!meta.canRead || tab === "mine"), isCurrent: selected,
    read: async signal => { const result = await rpc.mine.query({ year }, { signal }); if (result.year !== year || result.actorId !== meta?.actorId) throw new Error("本人工资读取主体或年度不匹配"); return result; } });
  const workspace = !workspaceQuery.isFetching && !workspaceQuery.isError ? workspaceQuery.data : undefined;
  const mutation = useMutation({ mutationKey: [...prefix, "mutate"], gcTime: 0,
    mutationFn: (input: FinanceEquityMutation) => { if (!selected()) throw new Error("登录主体或年度已变化"); return rpc.mutate.mutate(input); },
  });
  const grants = useMutation({ mutationKey: [...prefix, "grant"], gcTime: 0,
    mutationFn: (input: FinanceEquityGrantInput) => { if (!current()) throw new Error("登录主体已变化"); return rpc.grant.mutate(input); },
  });
  async function send(action: FinanceEquityAction): Promise<boolean> {
    if (!selected() || lock.current || !workspace || !meta) return false;
    lock.current = true; setBusy(true); setError(null); const token = selection;
    try {
      const previous = pendingRequest.current;
      const input: FinanceEquityMutation = previous && previous.year === year && previous.expectedRevision === workspace.revision && JSON.stringify(previous.action) === JSON.stringify(action)
        ? previous : { year, expectedRevision: workspace.revision, requestId: requestId(), action };
      pendingRequest.current = input;
      const next = await mutation.mutateAsync(input);
      if (!current() || selectionRef.current !== token) return false;
      if (next.year !== year || next.companyId !== meta.companyId) throw new Error("返回财务账套不匹配，请刷新");
      pendingRequest.current = null;
      queryClient.setQueryData(workspaceKey, next);
      void queryClient.invalidateQueries({ queryKey: [...prefix, "mine"] });
      toast.success("已保存服务端财务记录"); return true;
    } catch (caught) { if (current() && selectionRef.current === token) setError(financeError(caught)); return false; }
    finally { lock.current = false; if (current()) setBusy(false); }
  }
  async function grant(adminUserId: number, canWrite: boolean, canReview: boolean): Promise<boolean> {
    if (!current() || lock.current || !meta?.isSuper || meta.grantsRevision === undefined) return false;
    lock.current = true; setBusy(true); setError(null);
    try {
      const previous = pendingGrant.current;
      const input: FinanceEquityGrantInput = previous && previous.adminUserId === adminUserId && previous.canWrite === canWrite && previous.canReview === canReview && previous.expectedRevision === meta.grantsRevision
        ? previous : { adminUserId, canWrite, canReview, expectedRevision: meta.grantsRevision, requestId: requestId() };
      pendingGrant.current = input;
      await grants.mutateAsync(input);
      if (!current()) return false;
      pendingGrant.current = null;
      await metaQuery.refetch(); toast.success("独立财务委派已保存"); return true;
    } catch (caught) { if (current()) setError(financeError(caught)); return false; }
    finally { lock.current = false; if (current()) setBusy(false); }
  }
  function changeYear(value: string) {
    const next = Number(value); if (!validFinanceYear(next) || next === year || busy) return;
    const nextEpoch = selectionEpoch + 1; selectionRef.current = `${next}:${nextEpoch}`;
    void queryClient.cancelQueries({ queryKey: [...prefix, "workspace"] }); queryClient.removeQueries({ queryKey: [...prefix, "workspace"] });
    void queryClient.cancelQueries({ queryKey: [...prefix, "mine"] }); queryClient.removeQueries({ queryKey: [...prefix, "mine"] });
    pendingRequest.current = null;
    setYear(next); setSelectionEpoch(nextEpoch); setReturnAction(null); setReturnReason(""); setError(null);
  }
  const panelProps = workspace && meta ? { workspace, meta, send, busy, onReturn: (action: (reason: string) => FinanceEquityAction) => { setReturnAction(() => action); setReturnReason(""); } } : null;
  const visibleTabs = [...TABS, { key: "equity", label: "权益管理" }, { key: "mine", label: "本人工资" }];
  const yearTools = <div className="fc-top-tools"><Label htmlFor="fc-year">年度</Label><Input id="fc-year" type="number" min={2000} max={2100} value={year} disabled={busy} onChange={event => changeYear(event.target.value)} /><Button size="sm" variant="outline" disabled={busy || metaQuery.isFetching} onClick={() => { setError(null); void metaQuery.refetch(); if (meta?.canRead) void workspaceQuery.refetch(); else if (meta) void mineQuery.refetch(); }}>刷新</Button></div>;
  const showTabs = !metaQuery.isFetching && !metaQuery.isPending && !metaQuery.isError && meta?.canRead === true;
  return <><div className={showTabs ? "fc-top-bar" : "fc-top-bar fc-top-bar--tools-only"}>
    {showTabs && <div className="fc-tabs" role="tablist" aria-label="财务功能">{visibleTabs.map((item, index) => <button key={item.key} id={`fc-tab-${item.key}`} type="button" role="tab" aria-selected={tab === item.key} tabIndex={tab === item.key ? 0 : -1} aria-controls={`fc-panel-${item.key}`} onClick={() => setTab(item.key === "equity" || item.key === "mine" ? item.key : TABS.find(candidate => candidate.key === item.key)?.key ?? "overview")} onKeyDown={event => {
      const next = event.key === "ArrowRight" ? (index + 1) % visibleTabs.length : event.key === "ArrowLeft" ? (index + visibleTabs.length - 1) % visibleTabs.length : event.key === "Home" ? 0 : event.key === "End" ? visibleTabs.length - 1 : null;
      if (next === null) return; event.preventDefault(); const target = visibleTabs[next]; setTab(target.key === "equity" || target.key === "mine" ? target.key : TABS.find(candidate => candidate.key === target.key)?.key ?? "overview"); document.getElementById(`fc-tab-${target.key}`)?.focus();
    }}>{item.label}</button>)}</div>}
    {yearTools}
  </div>
    {error && <div className="fc-error" role="alert">{error}<p className="fc-muted">如版本冲突请刷新后核对最新数据再提交；未收到成功响应不代表写入失败，请先核对记录，勿重复付款。</p></div>}
    {metaQuery.isFetching || metaQuery.isPending ? <Loading /> : metaQuery.isError ? <Failure error={metaQuery.error} retry={() => { void metaQuery.refetch(); }} /> : !meta ? <p className="fc-note">财务资格暂不可核实。</p> : !meta.canRead ? <>{mineQuery.isFetching || mineQuery.isPending ? <Loading /> : mineQuery.isError ? <Failure error={mineQuery.error} retry={() => { void mineQuery.refetch(); }} /> : mineQuery.data ? <MinePayroll mine={mineQuery.data} /> : <p>暂无已确认本人工资。</p>}</> : <>
      <div id={`fc-panel-${tab}`} role="tabpanel" aria-labelledby={`fc-tab-${tab}`} key={selection}>
        {tab === "mine" ? mineQuery.isFetching || mineQuery.isPending ? <Loading /> : mineQuery.isError ? <Failure error={mineQuery.error} retry={() => { void mineQuery.refetch(); }} /> : mineQuery.data ? <MinePayroll mine={mineQuery.data} /> : null : workspaceQuery.isFetching || workspaceQuery.isPending ? <Loading /> : workspaceQuery.isError ? <Failure error={workspaceQuery.error} retry={() => { void workspaceQuery.refetch(); }} /> : panelProps ? <>
          {tab === "overview" && <OverviewPanel {...panelProps} />}
          {tab === "income" && <EntriesPanel {...panelProps} kinds={["income", "salesCost", "otherIncome", "incomeTax", "profitShare"]} />}
          {tab === "expense" && <><EntriesPanel {...panelProps} kinds={["expense", "otherExpense", "asset", "deposit", "prepayment"]} /><TemplatesPanel {...panelProps} /></>}
          {tab === "payroll" && <EntriesPanel {...panelProps} kinds={["payroll"]} />}
          {tab === "equity" && <EquityPanel {...panelProps} />}
        </> : null}
      </div><GrantsPanel meta={meta} busy={busy} grant={grant} />
    </>}
    <Dialog open={returnAction !== null} onOpenChange={open => { if (!open && !busy) setReturnAction(null); }}><DialogContent className="fc-finance fc-dialog"><DialogHeader><DialogTitle>退回单据</DialogTitle><DialogDescription>填写明确原因，退回草稿后由经办更正并重新提交。</DialogDescription></DialogHeader><form onSubmit={event => { event.preventDefault(); if (returnAction && returnReason.trim()) void send(returnAction(returnReason.trim())).then(ok => { if (ok) setReturnAction(null); }); }}><Label htmlFor="fc-return-reason">退回原因</Label><Input id="fc-return-reason" required maxLength={2000} value={returnReason} disabled={busy} onChange={event => setReturnReason(event.target.value)} /><div className="fc-actions" style={{ marginTop: 12 }}><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setReturnAction(null)}>取消</Button><Button size="sm" type="submit" disabled={busy || !returnReason.trim()}>确认退回</Button></div></form></DialogContent></Dialog>
  </>;
}
