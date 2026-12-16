import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import type { FinancePayrollCommissionSource, FinancePayrollSourceItem, FinancePayrollSources, FinancePayrollSourceScope } from "@shared/financeEquity";
import { previousCommissionPeriod } from "@shared/payrollCommissionPeriod";
import { useEffect, useRef, useState } from "react";
import { centsText, financeError, moneyInputToCents } from "./input";
import { type PayrollRow } from "./payroll";
import { groupPayrollSourceItems, sumPayrollSourceAmounts } from "./payrollSourceDisplay";

type ScopeState = { loading: boolean; subject: string; data?: FinancePayrollSources; reason?: string };
const kindLabel: Record<string, string> = { sales: "销售订单", procurement: "采购入库" };
const reasonLabels: Record<string, string> = {
  ready: "订单条件已满足", procurement_policy_pending: "采购提成规则待设定", unknown_policy: "未知提成规则，待设规则",
  missing_cost_evidence: "缺少成本凭据", missing_cost: "缺少完整成本凭据", not_collected: "尚未完成收款", not_shipped: "尚未完成发货",
  bank_cash_collection_pending: "银行或现金收款未足额", actual_shipment_pending: "实际发货未完成", incomplete_order_items: "订单明细不完整",
  package_dynamic_evidence_pending: "打包订单动态成本待核对", unknown_tax_basis: "含税口径待核对", missing_financial_audit: "缺少财务审核记录",
  invalid_financial_evidence: "财务凭据无效或不完整", audit_mismatch: "审核快照与当前订单不一致", incomplete_allocations: "库存分配不完整",
  current_cost_evidence_pending: "当前成本凭据待核对", current_allocations_changed: "当前库存分配已变化", claimed: "已关联其他工资",
  invalid_procurement_linkage: "采购关联无效", missing_procurement_sales: "尚无关联销售", missing_linked_sales_evidence: "缺少关联销售凭据",
  missing_procurement_mapping: "缺少采购批次对应关系", procurement_line_amount_mismatch: "销售明细金额待核对", invalid_procurement_mapping: "采购批次对应关系无效",
  procurement_owner_mismatch: "采购归属待核对", invalid_procurement_shipment: "出货凭据待核对", procurement_shipment_mapping_pending: "出货批次对应关系待核对",
  incomplete_procurement_mapping: "采购数量分配不完整", procurement_actual_shipment_pending: "采购物料尚未全部出货",
};
function reasonLabel(reason: string) { return reasonLabels[reason] ?? (/^[a-z][a-z_\d]*$/i.test(reason) ? "来源条件待核对" : reason); }
function formatPeriod(period: string) { return `${period.slice(0, 4)}年${Number(period.slice(5))}月`; }
const sourceKeyPeriod = (item: { key: string; sourcePeriod?: string }) => `${item.key}@${item.sourcePeriod ?? ""}`;
function eligibleSources(
  data: FinancePayrollSources,
  scope: FinancePayrollSourceScope,
  commissionPeriod: string,
  own: readonly FinancePayrollCommissionSource[],
): FinancePayrollCommissionSource[] {
  if (data.status !== "available" || !Array.isArray(data.items)) throw new Error(data.reason || "来源暂不可用");
  const ownKeys = new Set(own.map(item => item.key));
  const items = data.items.filter(item => item.reason === "ready" && item.paid && item.shipped && item.ruleReady && (!item.claimed || ownKeys.has(item.key)));
  if (items.some(item => !/^\d{4}-(0[1-9]|1[0-2])$/.test(item.sourcePeriod ?? "") || (scope === "current" ? item.sourcePeriod !== commissionPeriod : item.sourcePeriod! >= commissionPeriod))) {
    throw new Error("来源提成月份无效，请重新核对");
  }
  if (items.some(item => !Number.isSafeInteger(item.amountCents) || item.amountCents === null || item.amountCents < 0 || !item.policyVersion || !item.key || !item.orderNo)) {
    throw new Error("来源金额或规则版本无效");
  }
  const sources: FinancePayrollCommissionSource[] = items.map(item => ({
    key: item.key,
    kind: item.kind,
    enterpriseId: item.enterpriseId,
    orderId: item.orderId,
    orderNo: item.orderNo,
    amountCents: item.amountCents!,
    policyVersion: item.policyVersion!,
    sourcePeriod: item.sourcePeriod!,
    ...(item.financialAuditId ? { financialAuditId: item.financialAuditId } : {}),
  }));
  // RPC total excludes every claimed key, including this row's own saved snapshot.
  // Keep own qualifying sources, but never adopt a key claimed only by another row.
  const total = items.filter(item => !item.claimed).reduce((sum, item) => sum + item.amountCents!, 0);
  if (!Number.isSafeInteger(total) || total !== data.totalCents || new Set(data.items.map(item => item.key)).size !== data.items.length) {
    throw new Error("来源合计或唯一编号不一致");
  }
  return sources;
}
function useScopeSources(row: PayrollRow, revision: number, refresh: number, scope: FinancePayrollSourceScope, enabled: boolean): ScopeState {
  const rpc = trpc.useUtils().client.financeEquity;
  const queryRef = useRef(rpc); queryRef.current = rpc;
  const subject = `${row.key}:${row.period}:${Number(row.employeeId)}:${scope}`;
  const generation = useRef(0);
  const [state, setState] = useState<ScopeState>({ loading: enabled, subject });
  useEffect(() => {
    const current = ++generation.current; const controller = new AbortController(); let live = true;
    setState({ loading: enabled, subject });
    if (!enabled) return () => { live = false; ++generation.current; controller.abort(); };
    const period = row.period; const employeeId = Number(row.employeeId);
    async function load() {
      try {
        if (!Number.isSafeInteger(employeeId) || employeeId <= 0) throw new Error("请先选择真实员工");
        const query = queryRef.current.payrollSources?.query;
        if (typeof query !== "function") throw new Error("来源接口暂不可用");
        const data = await query({ period, employeeId, scope }, { signal: controller.signal });
        if (!live || current !== generation.current) return;
        if (!data || data.period !== period || data.employeeId !== employeeId) throw new Error("来源月份或员工不匹配");
        if ((data.scope ?? "current") !== scope || (data.sourcePeriod !== undefined && data.sourcePeriod !== previousCommissionPeriod(period))) {
          throw new Error("来源范围或提成月份不匹配");
        }
        if (!Array.isArray(data.items)) throw new Error("来源订单列表无效");
        setState({ loading: false, subject, data });
      } catch (caught) {
        if (live && current === generation.current) setState({ loading: false, subject, reason: financeError(caught) });
      }
    }
    void load();
    return () => { live = false; ++generation.current; controller.abort(); };
  }, [subject, revision, refresh, enabled]);
  return state.subject === subject ? state : { loading: enabled, subject };
}
export default function PayrollCommissionDialog({ row, employee, editable, disabled, revision, autoReconcile = true, onApply, onManual }: {
  row: PayrollRow; employee: string; editable: boolean; disabled: boolean; revision: number; autoReconcile?: boolean;
  onApply(sources: FinancePayrollCommissionSource[]): void; onManual(value: string): void;
}) {
  const subject = `${row.key}:${row.period}:${Number(row.employeeId)}`;
  const commissionPeriod = previousCommissionPeriod(row.period);
  const [open, setOpen] = useState(false); const [refresh, setRefresh] = useState(0);
  const [manual, setManual] = useState(row.commission); const [error, setError] = useState<string | null>(null);
  const [arrearsOpenSubject, setArrearsOpenSubject] = useState<string | null>(null);
  const [recheckedSubject, setRecheckedSubject] = useState<string | null>(null);
  const [selectedArrearsState, setSelectedArrearsState] = useState<{ subject: string; keys: Set<string> } | null>(null);
  const [expandedDocs, setExpandedDocs] = useState<Set<string>>(new Set());
  const linked = row.commissionSources !== undefined;
  const own = row.commissionSources ?? [];
  const hasLegacyMissingPeriod = own.some(item => !item.sourcePeriod);
  const ownArrears = own.filter(item => item.sourcePeriod && item.sourcePeriod < commissionPeriod);
  const loadArrears = arrearsOpenSubject === subject || ownArrears.length > 0 || (hasLegacyMissingPeriod && recheckedSubject === subject);
  const currentState = useScopeSources(row, revision, refresh, "current", true);
  const arrearsState = useScopeSources(row, revision, refresh, "arrears", loadArrears);
  const selectedArrears = selectedArrearsState?.subject === subject ? selectedArrearsState.keys : new Set(ownArrears.map(sourceKeyPeriod));
  const latest = useRef({ row, editable, disabled, autoReconcile, onApply }); latest.current = { row, editable, disabled, autoReconcile, onApply };
  useEffect(() => {
    setOpen(false); setError(null); setExpandedDocs(new Set());
    setArrearsOpenSubject(null); setRecheckedSubject(null); setSelectedArrearsState(null);
  }, [subject]);
  let currentSources: FinancePayrollCommissionSource[] | undefined;
  let arrearsSources: FinancePayrollCommissionSource[] | undefined;
  let currentReason = currentState.reason;
  try {
    if (currentState.data) currentSources = eligibleSources(currentState.data, "current", commissionPeriod, own);
  } catch (caught) { currentReason = financeError(caught); }
  let arrearsReason = arrearsState.reason;
  try {
    if (arrearsState.data) arrearsSources = eligibleSources(arrearsState.data, "arrears", commissionPeriod, own);
  } catch (caught) { arrearsReason = financeError(caught); }
  let combined: FinancePayrollCommissionSource[] | undefined;
  if (currentSources) {
    try {
      if (hasLegacyMissingPeriod && recheckedSubject !== subject) throw new Error("历史来源缺少提成月份，请重新核对");
      if (own.some(item => item.sourcePeriod && item.sourcePeriod > commissionPeriod)) throw new Error("已存来源提成月份待核对，原提成保留");
      if (own.some(item => item.sourcePeriod === commissionPeriod && !currentSources!.some(candidate => sourceKeyPeriod(candidate) === sourceKeyPeriod(item)))) {
        throw new Error("已关联来源未完成核对，原提成保留");
      }
      if (!currentSources.length && !own.length && moneyInputToCents(row.commission) !== 0) throw new Error("没有已就绪来源，原提成保留");
      if (loadArrears && (arrearsState.loading || !arrearsSources)) throw new Error(arrearsReason || "往期来源待核对");
      const allLoaded = [...currentSources, ...(arrearsSources ?? [])];
      const matchedLegacy = own.filter(item => !item.sourcePeriod).map(item => {
        const match = allLoaded.find(candidate => candidate.key === item.key);
        if (!match) throw new Error("历史来源未完成核对，原提成保留");
        return match;
      });
      const chosenArrears = [...selectedArrears].map(token => {
        const loaded = arrearsSources?.find(candidate => sourceKeyPeriod(candidate) === token);
        if (loaded) return loaded;
        const saved = ownArrears.find(candidate => sourceKeyPeriod(candidate) === token);
        if (!loadArrears && saved) return saved;
        throw new Error("已选往期来源未完成核对，原提成保留");
      });
      const legacyArrears = matchedLegacy.filter(item => item.sourcePeriod! < commissionPeriod);
      combined = [...currentSources, ...chosenArrears, ...legacyArrears.filter(item => !chosenArrears.some(candidate => candidate.key === item.key))];
      if (new Set(combined.map(item => item.key)).size !== combined.length) throw new Error("提成来源key不能重复");
    } catch (caught) {
      combined = undefined;
      currentReason = financeError(caught);
    }
  }
  const combinedRef = useRef({ combined, subject }); combinedRef.current = { combined, subject };
  useEffect(() => {
    const current = latest.current;
    const latestCombined = combinedRef.current;
    if (!current.autoReconcile || !latestCombined.combined || latestCombined.subject !== `${current.row.key}:${current.row.period}:${Number(current.row.employeeId)}` || !current.editable || current.disabled) return;
    // Legacy manual rows opt in explicitly. New and already-linked drafts reconcile only.
    if (current.row.id && current.row.commissionSources === undefined) return;
    try { current.onApply(latestCombined.combined); } catch (caught) { setError(financeError(caught)); }
  }, [currentState, arrearsState, editable, disabled, autoReconcile]);
  function apply(nextSources = combined, close = true) {
    if (!editable || disabled || !nextSources || currentState.loading) return;
    try { onApply(nextSources); setError(null); if (close) setOpen(false); } catch (caught) { setError(financeError(caught)); }
  }
  function toggleArrears(source: FinancePayrollCommissionSource) {
    if (!editable || disabled || !combined || !arrearsSources) return;
    const next = new Set(selectedArrears);
    const token = sourceKeyPeriod(source);
    if (next.has(token)) next.delete(token); else next.add(token);
    setSelectedArrearsState({ subject, keys: next });
    const updated = [...currentSources!, ...arrearsSources.filter(item => next.has(sourceKeyPeriod(item)))];
    if (!row.id || linked) apply(updated, false);
  }
  function applyManual() {
    if (!editable || disabled || linked) return;
    try { moneyInputToCents(manual); onManual(manual); setError(null); setOpen(false); } catch (caught) { setError(financeError(caught)); }
  }
  let amount = "—"; try { amount = centsText(moneyInputToCents(row.commission)); } catch { /* retain invalid draft for correction */ }
  const renderRow = (item: FinancePayrollSourceItem, scope: FinancePayrollSourceScope, detail = false) => {
    const counted = scope === "current"
      ? (editable ? currentSources : own)?.some(source => sourceKeyPeriod(source) === sourceKeyPeriod(item))
      : selectedArrears.has(sourceKeyPeriod(item));
    const arrearsCandidate = scope === "arrears" ? arrearsSources?.find(source => sourceKeyPeriod(source) === sourceKeyPeriod(item)) : undefined;
    return <tr key={item.key} data-payroll-source-detail={detail || undefined}>
      <td>
        {kindLabel[item.kind] ?? item.kind} · {item.orderNo}
        {scope === "arrears" && <div className="fc-muted">{item.sourcePeriod ? formatPeriod(item.sourcePeriod) : "月份待核对"}</div>}
        {item.procurementDocument?.partNumber && <div>{item.procurementDocument.partNumber}</div>}
        <div className="fc-muted">企业 {item.enterpriseId} · 订单 {item.orderId}</div>
      </td>
      <td>{item.party || "—"}</td>
      <td>{item.paid ? "是" : "否"}</td>
      <td>{item.shipped ? "是" : "否"}</td>
      <td>{item.ruleReady ? "已就绪" : item.kind === "procurement" || !item.policyVersion ? "待设规则" : "待核对"}<div className="fc-muted">{item.policyVersion || "无规则版本"}</div></td>
      <td>{item.financialAuditId || "—"}</td>
      <td className="fc-number">{item.amountCents === null ? "—" : centsText(item.amountCents)}</td>
      <td>
        {scope === "arrears"
          ? <label><input type="checkbox" aria-label={`补发 ${item.orderNo}`} checked={!!counted} disabled={!editable || disabled || !arrearsCandidate || !combined} onChange={() => { if (arrearsCandidate) toggleArrears(arrearsCandidate); }} />{counted ? "计入" : "未计入"}</label>
          : counted ? "计入" : "未计入"}
        {item.reason ? ` · ${reasonLabel(item.reason)}` : ""}
        {item.claimed && !counted ? " · 已关联其他工资" : ""}
        {!item.reason && !counted ? ` · ${[!item.ruleReady && "规则未就绪", !item.paid && "未收款", !item.shipped && "未发货"].filter(Boolean).join("、") || "金额或规则待核对"}` : ""}
      </td>
    </tr>;
  };
  const aggregateFlag = (items: readonly FinancePayrollSourceItem[], field: "paid" | "shipped") =>
    items.every(item => item[field]) ? "是" : items.some(item => item[field]) ? "部分" : "否";
  function renderTable(items: readonly FinancePayrollSourceItem[], scope: FinancePayrollSourceScope) {
    return <div className="fc-table-wrap">
      <table aria-label={scope === "current" ? "工资提成订单来源" : "往期补发订单来源"}>
        <thead><tr><th>类型 / 订单</th><th>往来方</th><th>已收款</th><th>已发货</th><th>规则 / 版本</th><th>财务审核</th><th>提成（元）</th><th>计入情况 / 原因</th></tr></thead>
        <tbody>{groupPayrollSourceItems(items).flatMap(group => {
          if (!group.document) return [renderRow(group.items[0], scope)];
          const members = [...group.items];
          const doc = group.document;
          const docKey = `${scope}:${group.key}`;
          const expanded = expandedDocs.has(docKey);
          const countedCount = members.filter(item =>
            scope === "current"
              ? (editable ? currentSources : own)?.some(source => sourceKeyPeriod(source) === sourceKeyPeriod(item))
              : selectedArrears.has(sourceKeyPeriod(item)),
          ).length;
          const groupTotal = sumPayrollSourceAmounts(members);
          return [
            <tr key={group.key} data-payroll-source-document={group.key}>
              <td>
                采购入库 · {doc.primarySlipNo}
                <div className="fc-muted">企业 {members[0].enterpriseId} · 主单 {doc.primaryInboundOrderId}</div>
                <button type="button" className="fc-payroll-cell-link" aria-label={`${expanded ? "收起" : "展开"}物料 ${doc.primarySlipNo}`} aria-expanded={expanded} onClick={() => setExpandedDocs(current => {
                  const next = new Set(current);
                  if (next.has(docKey)) next.delete(docKey); else next.add(docKey);
                  return next;
                })}>{expanded ? "收起物料" : "查看物料"}（{members.length}项）</button>
              </td>
              <td>{members[0].party}</td>
              <td>{aggregateFlag(members, "paid")}</td>
              <td>{aggregateFlag(members, "shipped")}</td>
              <td>{members.every(item => item.ruleReady) ? "已就绪" : members.some(item => item.ruleReady) ? "部分就绪" : "待设规则"}<div className="fc-muted">逐项核对规则版本</div></td>
              <td>见物料明细</td>
              <td className="fc-number">{groupTotal === null ? "—" : centsText(groupTotal)}</td>
              <td>{countedCount ? `${countedCount}/${members.length}项计入` : "未计入"}<div className="fc-muted">{members.every(item => item.reason === "procurement_policy_pending") ? "采购提成规则待设定" : "按物料逐项核对计入条件"}</div></td>
            </tr>,
            ...(expanded ? members.map(item => renderRow(item, scope, true)) : []),
          ];
        })}</tbody>
      </table>
      {!items.length && <p className="fc-muted fc-payroll-empty">没有合格订单来源</p>}
    </div>;
  }
  const arrearsItems = arrearsState.data?.items.filter(item => arrearsSources?.some(source => sourceKeyPeriod(source) === sourceKeyPeriod(item))) ?? [];
  const totalDisplay = editable && combined ? centsText(combined.reduce((sum, source) => sum + source.amountCents, 0)) : amount;
  return <><button type="button" className="fc-payroll-cell-link" aria-label={`${employee}提成来源`} disabled={disabled} onClick={() => { setManual(row.commission); setError(null); setOpen(true); }}>{amount}</button>
    <div className="fc-muted fc-payroll-source-state">{currentState.loading ? "核对中…" : currentReason || error ? "待核对" : linked ? "已关联" : "手填 · 未关联"}</div>
    <Dialog open={open} onOpenChange={value => { if (!disabled) setOpen(value); }}><DialogContent className="fc-finance fc-dialog fc-payroll-source-dialog"><DialogHeader><DialogTitle>{employee} · 提成来源</DialogTitle><DialogDescription>提成月份：{formatPeriod(commissionPeriod)}</DialogDescription></DialogHeader>
      {currentState.loading && <p role="status">正在核对订单来源…</p>}{currentReason && <p className="fc-muted" role="status">待核对：{currentReason}。原提成保留。</p>}
      {currentState.data && renderTable(currentState.data.items, "current")}
      <button type="button" className="fc-payroll-cell-link" aria-expanded={arrearsOpenSubject === subject} onClick={() => setArrearsOpenSubject(current => current === subject ? null : subject)}>往期补发</button>
      {arrearsOpenSubject === subject && <section aria-label="往期补发">
        {arrearsState.loading && <p role="status">正在核对往期来源…</p>}
        {arrearsReason && <p role="status">待核对：{arrearsReason}。原提成保留。</p>}
        {arrearsState.data && renderTable(arrearsItems, "arrears")}
      </section>}
      {linked && (currentReason || !editable || !currentState.data) && <div className="fc-table-wrap"><table aria-label="已存提成快照"><thead><tr><th>订单</th><th>提成月份</th><th>规则版本</th><th>提成（元）</th></tr></thead><tbody>{own.map(item => <tr key={item.key}><td>{item.orderNo}</td><td>{item.sourcePeriod ? formatPeriod(item.sourcePeriod) : "待核对"}</td><td>{item.policyVersion}</td><td>{centsText(item.amountCents)}</td></tr>)}</tbody></table></div>}
      <p className="fc-muted">合计 ¥{totalDisplay}</p>
      {!linked && editable && <label className="fc-field">手填提成（元；已包含在应发中）<Input aria-label={`${employee}其中提成`} inputMode="decimal" value={manual} disabled={disabled} onChange={event => setManual(event.target.value)} /></label>}
      {error && <p className="fc-error" role="alert">{error}</p>}
      <div className="fc-actions"><Button size="sm" variant="outline" disabled={disabled || currentState.loading || (loadArrears && arrearsState.loading)} onClick={() => { setRecheckedSubject(subject); setRefresh(value => value + 1); }}>重新核对</Button><span className="fc-spacer" /><Button size="sm" variant="outline" disabled={disabled} onClick={() => setOpen(false)}>关闭</Button>{!linked && editable && <Button size="sm" variant="outline" disabled={disabled} onClick={applyManual}>保留手填提成</Button>}{editable && <Button size="sm" disabled={disabled || currentState.loading || !combined} onClick={() => apply()}>应用关联提成</Button>}</div>
    </DialogContent></Dialog>
  </>;
}
