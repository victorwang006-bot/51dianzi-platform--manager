import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import type { FinancePayrollCommissionSource, FinancePayrollSources } from "@shared/financeEquity";
import { useEffect, useRef, useState } from "react";
import { centsText, financeError, moneyInputToCents } from "./input";
import { type PayrollRow } from "./payroll";

type SourceState = { loading: boolean; subject?: string; data?: FinancePayrollSources; reason?: string; sources?: FinancePayrollCommissionSource[] };
const kindLabel: Record<string, string> = { sales: "销售订单", procurement: "采购入库" };
const reasonLabels: Record<string, string> = {
  ready: "订单条件已满足", procurement_policy_pending: "采购提成规则待设定", unknown_policy: "未知提成规则，待设规则",
  missing_cost_evidence: "缺少成本凭据", missing_cost: "缺少完整成本凭据", not_collected: "尚未完成收款", not_shipped: "尚未完成发货",
  bank_cash_collection_pending: "银行或现金收款未足额", actual_shipment_pending: "实际发货未完成", incomplete_order_items: "订单明细不完整",
  package_dynamic_evidence_pending: "打包订单动态成本待核对", unknown_tax_basis: "含税口径待核对", missing_financial_audit: "缺少财务审核记录",
  invalid_financial_evidence: "财务凭据无效或不完整", audit_mismatch: "审核快照与当前订单不一致", incomplete_allocations: "库存分配不完整",
  current_cost_evidence_pending: "当前成本凭据待核对", current_allocations_changed: "当前库存分配已变化", claimed: "已关联其他工资",
};
function reasonLabel(reason: string) { return reasonLabels[reason] ?? (/^[a-z][a-z_\d]*$/i.test(reason) ? "来源条件待核对" : reason); }
function eligibleSources(data: FinancePayrollSources, own: readonly FinancePayrollCommissionSource[] = []): FinancePayrollCommissionSource[] {
  if (data.status !== "available" || !Array.isArray(data.items)) throw new Error(data.reason || "来源暂不可用");
  const ownKeys = new Set(own.map(item => item.key));
  const items = data.items.filter(item => item.paid && item.shipped && item.ruleReady && (!item.claimed || ownKeys.has(item.key)));
  if (items.some(item => !Number.isSafeInteger(item.amountCents) || item.amountCents === null || item.amountCents < 0 || !item.policyVersion || !item.key || !item.orderNo)) throw new Error("来源金额或规则版本无效");
  const sources = items.map(item => ({ key: item.key, kind: item.kind, enterpriseId: item.enterpriseId, orderId: item.orderId, orderNo: item.orderNo, amountCents: item.amountCents!, policyVersion: item.policyVersion!, ...(item.financialAuditId ? { financialAuditId: item.financialAuditId } : {}) }));
  // RPC total excludes every claimed key, including this row's own saved snapshot.
  // Keep own qualifying sources, but never adopt a key claimed only by another row.
  const total = items.filter(item => !item.claimed).reduce((sum, item) => sum + item.amountCents!, 0);
  if (!Number.isSafeInteger(total) || total !== data.totalCents || new Set(sources.map(item => item.key)).size !== sources.length) throw new Error("来源合计或唯一编号不一致");
  return sources;
}
export default function PayrollCommissionDialog({ row, employee, editable, disabled, revision, onApply, onManual }: {
  row: PayrollRow; employee: string; editable: boolean; disabled: boolean; revision: number;
  onApply(sources: FinancePayrollCommissionSource[]): void; onManual(value: string): void;
}) {
  const rpc = trpc.useUtils().client.financeEquity;
  const [open, setOpen] = useState(false); const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState<SourceState>({ loading: true });
  const [manual, setManual] = useState(row.commission); const [error, setError] = useState<string | null>(null);
  const latest = useRef({ row, editable, disabled, onApply }); latest.current = { row, editable, disabled, onApply };
  const queryRef = useRef(rpc); queryRef.current = rpc;
  const generation = useRef(0);
  const linked = row.commissionSources !== undefined;
  useEffect(() => {
    const current = ++generation.current; const controller = new AbortController(); let live = true;
    setState({ loading: true }); setError(null);
    const period = row.period; const employeeId = Number(row.employeeId);
    async function load() {
      try {
        if (!Number.isSafeInteger(employeeId) || employeeId <= 0) throw new Error("请先选择真实员工");
        const query = queryRef.current.payrollSources?.query;
        if (typeof query !== "function") throw new Error("来源接口暂不可用");
        const data = await query({ period, employeeId }, { signal: controller.signal });
        if (!live || current !== generation.current) return;
        if (!data || data.period !== period || data.employeeId !== employeeId) throw new Error("来源月份或员工不匹配");
        if (!Array.isArray(data.items)) throw new Error("来源订单列表无效");
        try {
          const sources = eligibleSources(data, latest.current.row.commissionSources);
          setState({ loading: false, subject: `${period}:${employeeId}`, data, sources });
        } catch (caught) { setState({ loading: false, subject: `${period}:${employeeId}`, data, reason: financeError(caught) }); }
      } catch (caught) { if (live && current === generation.current) setState({ loading: false, reason: financeError(caught) }); }
    }
    void load();
    return () => { live = false; ++generation.current; controller.abort(); };
  }, [row.key, row.period, row.employeeId, revision, refresh]);
  useEffect(() => {
    const current = latest.current;
    if (!state.sources || state.subject !== `${current.row.period}:${Number(current.row.employeeId)}` || !current.editable || current.disabled) return;
    // Legacy manual rows opt in explicitly. New and already-linked drafts reconcile only.
    if (current.row.id && current.row.commissionSources === undefined) return;
    try { current.onApply(state.sources); } catch (caught) { setError(financeError(caught)); }
  }, [state, editable, disabled]);
  function apply() {
    if (!editable || disabled || !state.sources || state.loading || state.subject !== `${row.period}:${Number(row.employeeId)}`) return;
    try { onApply(state.sources); setError(null); setOpen(false); } catch (caught) { setError(financeError(caught)); }
  }
  function applyManual() {
    if (!editable || disabled || linked) return;
    try { moneyInputToCents(manual); onManual(manual); setError(null); setOpen(false); } catch (caught) { setError(financeError(caught)); }
  }
  let amount = "—"; try { amount = centsText(moneyInputToCents(row.commission)); } catch { /* retain invalid draft for correction */ }
  return <><button type="button" className="fc-payroll-cell-link" aria-label={`${employee}提成来源`} disabled={disabled} onClick={() => { setManual(row.commission); setError(null); setOpen(true); }}>{amount}</button>
    <div className="fc-muted fc-payroll-source-state">{state.loading ? "核对中…" : state.reason || error ? "待核对" : linked ? "已关联" : "手填 · 未关联"}</div>
    <Dialog open={open} onOpenChange={value => { if (!disabled) setOpen(value); }}><DialogContent className="fc-finance fc-dialog fc-payroll-source-dialog"><DialogHeader><DialogTitle>{employee} · 提成来源</DialogTitle><DialogDescription>{row.period} · 按订单创建月展示，足额到账、实际出货完成且规则就绪的未重复来源才计入。提成已包含在应发工资内，不重复计入实发或成本。</DialogDescription></DialogHeader>
      {state.loading && <p role="status">正在核对订单来源…</p>}{state.reason && <p className="fc-muted" role="status">待核对：{state.reason}。原提成保留，不按零覆盖。</p>}
      {state.data && <><div className="fc-table-wrap"><table aria-label="工资提成订单来源"><thead><tr><th>类型 / 订单</th><th>往来方</th><th>已收款</th><th>已发货</th><th>规则 / 版本</th><th>财务审核</th><th>提成（元）</th><th>计入情况 / 原因</th></tr></thead><tbody>{state.data.items.map(item => {
        const counted = state.sources?.some(source => source.key === item.key);
        return <tr key={item.key}><td>{kindLabel[item.kind] ?? item.kind} · {item.orderNo}<div className="fc-muted">企业 {item.enterpriseId} · 订单 {item.orderId}</div></td><td>{item.party || "—"}</td><td>{item.paid ? "是" : "否"}</td><td>{item.shipped ? "是" : "否"}</td><td>{item.ruleReady ? "已就绪" : item.kind === "procurement" || !item.policyVersion ? "待设规则" : "待核对"}<div className="fc-muted">{item.policyVersion || "无规则版本"}</div></td><td>{item.financialAuditId || "—"}</td><td className="fc-number">{item.amountCents === null ? "—" : centsText(item.amountCents)}</td><td>{counted ? "计入" : "未计入"}{item.reason ? ` · ${reasonLabel(item.reason)}` : ""}{item.claimed && !counted ? " · 已关联其他工资" : ""}{!item.reason && !counted ? ` · ${[!item.ruleReady && "规则未就绪", !item.paid && "未收款", !item.shipped && "未发货"].filter(Boolean).join("、") || "金额或规则待核对"}` : ""}</td></tr>;
      })}</tbody></table>{!state.data.items.length && <p className="fc-muted fc-payroll-empty">没有合格订单来源</p>}</div><p className="fc-muted">本行合格来源合计 {state.sources ? centsText(state.sources.reduce((sum, source) => sum + source.amountCents, 0)) : "待核对"} 元；采购规则未设定时不计入。</p></>}
      {linked && <p className="fc-muted">当前关联 {row.commissionSources?.length ?? 0} 项；不能手改提成金额。{!editable ? "已确认或待复核记录不自动修改，请按原流程更正。" : "来源变化仅标记未保存，仍须批量保存并复核。"}</p>}
      {linked && !state.data && <div className="fc-table-wrap"><table aria-label="已存提成快照"><thead><tr><th>订单</th><th>规则版本</th><th>提成（元）</th></tr></thead><tbody>{row.commissionSources?.map(item => <tr key={item.key}><td>{item.orderNo}</td><td>{item.policyVersion}</td><td>{centsText(item.amountCents)}</td></tr>)}</tbody></table></div>}
      {!linked && editable && <label className="fc-field">手填提成（元；已包含在应发中）<Input aria-label={`${employee}其中提成`} inputMode="decimal" value={manual} disabled={disabled} onChange={event => setManual(event.target.value)} /></label>}
      {!linked && row.id && <p className="fc-muted">历史手填提成保留；只有明确点击“应用关联提成”才转换为订单关联。</p>}
      {error && <p className="fc-error" role="alert">{error}</p>}
      <div className="fc-actions"><Button size="sm" variant="outline" disabled={disabled || state.loading} onClick={() => setRefresh(value => value + 1)}>重新核对</Button><span className="fc-spacer" /><Button size="sm" variant="outline" disabled={disabled} onClick={() => setOpen(false)}>关闭</Button>{!linked && editable && <Button size="sm" variant="outline" disabled={disabled} onClick={applyManual}>保留手填提成</Button>}{editable && <Button size="sm" disabled={disabled || state.loading || !state.sources} onClick={apply}>应用关联提成</Button>}</div>
    </DialogContent></Dialog>
  </>;
}
