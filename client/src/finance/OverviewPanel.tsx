import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FinanceEquityWorkspace, FinanceMonthlyAdjustment, FinanceMonthlyAdjustmentField } from "@shared/financeEquity";
import { useState, type FormEvent } from "react";
import { centsInput, centsText, financeError, moneyInputToCents } from "./input";
import { Field, TextField, type FinancePanelProps } from "./ui";

type CheckKey = "income" | "salesCost" | "payroll" | "expense" | "tax" | "cash" | "profitShare";
type CheckDraft = { checked: boolean; description: string; proof: string; tax: string };
type MonthlyRow = FinanceEquityWorkspace["monthly"][number];

const CHECKS: readonly { key: CheckKey; label: string; hint: string }[] = [
  { key: "income", label: "收入与回款", hint: "核对销售收入、退款、含税口径和实际回款，说明未收款项。" },
  { key: "salesCost", label: "采购成本", hint: "核对采购入库（已入库与在途）金额、取消单回补及手工调账。" },
  { key: "payroll", label: "工资及雇主成本", hint: "gross包含提成，公司成本包含雇主承担费用；个人税与个人扣款不重复计成本。" },
  { key: "expense", label: "经营费用", hint: "核对固定模板与真实费用；资产、押金及预付款不直接扣利润。" },
  { key: "tax", label: "税费与其他收支", hint: "核对企业所得税、其他收入和其他支出，说明税务调整影响。" },
  { key: "cash", label: "现金与资产往来", hint: "核对银行、现金及往来凭证，区分损益与资产流动。" },
  { key: "profitShare", label: "利润分享与分配基数", hint: "核对利润分享口径及其对可分配基数的影响，权益分配独立核定。" },
];

const MONTHLY_FIELD_LABELS: Record<FinanceMonthlyAdjustmentField, string> = {
  income: "营业收入",
  salesCost: "采购成本",
  payroll: "工资成本",
  expense: "费用",
  cashInCents: "现金流入",
  cashOutCents: "现金流出",
};

const EDITABLE_LEFT_FIELDS: readonly FinanceMonthlyAdjustmentField[] = ["income", "salesCost", "payroll", "expense"];
const EDITABLE_RIGHT_FIELDS: readonly FinanceMonthlyAdjustmentField[] = ["cashInCents", "cashOutCents"];

function emptyCheck(): CheckDraft { return { checked: false, description: "", proof: "", tax: "" }; }
function emptyChecks(): Record<CheckKey, CheckDraft> { return { income: emptyCheck(), salesCost: emptyCheck(), payroll: emptyCheck(), expense: emptyCheck(), tax: emptyCheck(), cash: emptyCheck(), profitShare: emptyCheck() }; }

function rowFieldValue(row: MonthlyRow, field: FinanceMonthlyAdjustmentField): number {
  if (field === "cashInCents") return row.cashInCents;
  if (field === "cashOutCents") return row.cashOutCents;
  return row.profit[field];
}

function rowFieldBase(row: MonthlyRow, field: FinanceMonthlyAdjustmentField, adj?: FinanceMonthlyAdjustment): number {
  if (row.base) return row.base[field];
  const displayed = rowFieldValue(row, field);
  if (adj && adj.deltaCents !== 0) return Math.max(0, displayed - adj.deltaCents);
  return displayed;
}

function signedCentsText(cents: number): string {
  if (cents > 0) return `+${centsText(cents)}`;
  return centsText(cents);
}

function shortTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.valueOf())) return iso.slice(5, 16).replace("T", " ");
    const parts = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const pick = (type: string) => parts.find(p => p.type === type)?.value ?? "";
    return `${pick("month")}-${pick("day")} ${pick("hour")}:${pick("minute")}`;
  } catch {
    return iso.slice(5, 16).replace("T", " ");
  }
}

export default function OverviewPanel(props: FinancePanelProps) {
  const { workspace, meta, send, busy } = props;
  const [open, setOpen] = useState(false); const [checks, setChecks] = useState(emptyChecks);
  const [reason, setReason] = useState(""); const [error, setError] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<{ period: string; field: FinanceMonthlyAdjustmentField } | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const latest = workspace.store.years.at(-1);
  const certification = workspace.store.years.filter(record => record.workflow.status === "confirmed").at(-1);
  const confirmed = certification && !certification.stale ? certification : null;
  const profit = confirmed ? confirmed.snapshot.profit : workspace.profit;
  const autoSync = workspace.autoSync;
  const incomeSub = autoSync && (autoSync.businessOrderCents > 0 || autoSync.mallOrderCents > 0)
    ? `业务 ${centsText(autoSync.businessOrderCents)} · 商城 ${centsText(autoSync.mallOrderCents)}`
    : undefined;
  const costSub = autoSync && autoSync.procurementCount > 0
    ? `采购入库 ${autoSync.procurementCount} 单`
    : undefined;
  const payrollExpenseTotal = profit.payroll + profit.expense;
  const payrollExpenseSub = `工资 ${centsText(profit.payroll)} · 费用 ${centsText(profit.expense)}`;
  const inventoryValueCents = autoSync?.inventoryValueCents ?? 0;
  const inventoryParts: string[] = [];
  if (autoSync) {
    if (autoSync.regularInventoryCents > 0) inventoryParts.push(`现货 ${centsText(autoSync.regularInventoryCents)}`);
    if (autoSync.inTransitInventoryCents > 0) inventoryParts.push(`在途 ${centsText(autoSync.inTransitInventoryCents)}`);
    if (autoSync.packagePoolCount > 0 || autoSync.packageResidualCents > 0) inventoryParts.push(`打包残值 ${centsText(autoSync.packageResidualCents)}`);
  }
  const inventorySub = inventoryParts.length > 0 ? inventoryParts.join(" · ") : undefined;
  const poolSub = `可分配基数 ${centsText(profit.distributionBaseCents)}`;

  const allAdjustments = workspace.store.monthlyAdjustments ?? [];
  const adjMap = new Map<string, FinanceMonthlyAdjustment>();
  for (const adj of allAdjustments) adjMap.set(`${adj.period}:${adj.field}`, adj);
  const activeAdjustments = allAdjustments
    .filter(adj => adj.deltaCents !== 0)
    .sort((a, b) => (a.period === b.period ? a.field.localeCompare(b.field) : a.period.localeCompare(b.period)));
  const rowByPeriod = new Map<string, MonthlyRow>();
  for (const row of workspace.monthly) rowByPeriod.set(row.period, row);

  function actorName(id: number): string {
    return meta.employees?.find(e => e.id === id)?.name || `#${id}`;
  }

  function openCellEditor(row: MonthlyRow, field: FinanceMonthlyAdjustmentField) {
    if (!meta.canWrite || busy) return;
    const adj = adjMap.get(`${row.period}:${field}`);
    setEditTarget({ period: row.period, field });
    setEditAmount(centsInput(rowFieldValue(row, field)));
    setEditNote(adj && adj.deltaCents !== 0 ? adj.note : "");
    setEditError(null);
    setShowHistory(false);
  }

  function cellTitle(row: MonthlyRow, field: FinanceMonthlyAdjustmentField, adj?: FinanceMonthlyAdjustment): string | undefined {
    const label = MONTHLY_FIELD_LABELS[field];
    if (adj && adj.deltaCents !== 0) {
      const baseVal = rowFieldBase(row, field, adj);
      const suffix = meta.canWrite ? "（点击修改）" : "";
      return `系统值 ${centsText(baseVal)}（${signedCentsText(adj.deltaCents)}）｜备注：${adj.note}｜${actorName(adj.updatedBy)} ${shortTime(adj.updatedAt)}${suffix}`;
    }
    return meta.canWrite ? `点击调整${row.period} ${label}` : undefined;
  }

  function renderEditableCell(row: MonthlyRow, field: FinanceMonthlyAdjustmentField) {
    const value = rowFieldValue(row, field);
    const adj = adjMap.get(`${row.period}:${field}`);
    const hasAdj = !!adj && adj.deltaCents !== 0;
    const title = cellTitle(row, field, adj);
    if (!meta.canWrite) {
      return (
        <td key={field} className="fc-number" title={title} data-adjust-cell={`${row.period}:${field}`}>
          {hasAdj && <span className="fc-adj-dot" aria-hidden="true" />}
          {centsText(value)}
        </td>
      );
    }
    return (
      <td key={field} className="fc-number">
        <button
          type="button"
          className={`fc-cell-btn${hasAdj ? " is-adjusted" : ""}`}
          title={title}
          aria-label={`调整${row.period} ${MONTHLY_FIELD_LABELS[field]}，当前${centsText(value)}元`}
          data-adjust-cell={`${row.period}:${field}`}
          onClick={() => openCellEditor(row, field)}
        >
          {hasAdj && <span className="fc-adj-dot" aria-hidden="true" />}
          <span>{centsText(value)}</span>
        </button>
      </td>
    );
  }

  const editingRow = editTarget ? rowByPeriod.get(editTarget.period) : undefined;
  const editingAdj = editTarget ? adjMap.get(`${editTarget.period}:${editTarget.field}`) : undefined;
  const editingHasActiveAdj = !!editingAdj && editingAdj.deltaCents !== 0;
  const editingBaseCents = editTarget && editingRow ? rowFieldBase(editingRow, editTarget.field, editingAdj) : 0;

  let previewDelta: number | null = null;
  if (editTarget) {
    try {
      const parsed = moneyInputToCents(editAmount.trim());
      previewDelta = parsed - editingBaseCents;
    } catch {
      previewDelta = null;
    }
  }

  async function saveAdjustment(event: FormEvent) {
    event.preventDefault();
    if (!editTarget || !editingRow || busy) return;
    try {
      const targetCents = moneyInputToCents(editAmount.trim());
      const note = editNote.trim();
      if (!note) throw new Error("请填写备注说明");
      const deltaCents = targetCents - editingBaseCents;
      setEditError(null);
      if (deltaCents === 0) {
        if (!editingHasActiveAdj) throw new Error("金额与系统值一致，无需调整");
        if (await send({ type: "monthly.clear", period: editTarget.period, field: editTarget.field, note })) {
          setEditTarget(null);
        }
        return;
      }
      if (await send({
        type: "monthly.adjust",
        period: editTarget.period,
        field: editTarget.field,
        deltaCents,
        baseSnapshotCents: editingBaseCents,
        note,
      })) {
        setEditTarget(null);
      }
    } catch (caught) {
      setEditError(financeError(caught));
    }
  }

  async function clearAdjustment() {
    if (!editTarget || !editingHasActiveAdj || busy) return;
    try {
      setEditError(null);
      const note = editNote.trim();
      if (await send({
        type: "monthly.clear",
        period: editTarget.period,
        field: editTarget.field,
        ...(note && note !== editingAdj?.note ? { note } : {}),
      })) {
        setEditTarget(null);
      }
    } catch (caught) {
      setEditError(financeError(caught));
    }
  }

  function change(key: CheckKey, next: Partial<CheckDraft>) { setChecks(previous => ({ ...previous, [key]: { ...previous[key], ...next } })); }
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    try {
      if (CHECKS.some(item => !checks[item.key].checked || !checks[item.key].description.trim() || !checks[item.key].proof.trim() || !checks[item.key].tax.trim())) throw new Error("请逐项确认7项核对，填写说明、凭证和税费影响（无影响也需说明）");
      if (certification && !reason.trim()) throw new Error("已有核定版本，更正须说明原因");
      const description = CHECKS.map(item => `${item.label}：${checks[item.key].description.trim()}`).join("\n");
      const proof = CHECKS.map(item => `${item.label}：${checks[item.key].proof.trim()}`).join("\n");
      const taxNote = CHECKS.map(item => `${item.label}：${checks[item.key].tax.trim()}`).join("\n");
      setError(null);
      if (await send({ type: "year.save", data: { checks: { income: true, salesCost: true, payroll: true, expense: true, tax: true, cash: true, profitShare: true }, description, proof, taxNote, ...(reason.trim() ? { correctionReason: reason.trim() } : {}) } })) { setOpen(false); setChecks(emptyChecks()); setReason(""); }
    } catch (caught) { setError(financeError(caught)); }
  }

  const editingHistory = editingAdj?.history ? [...editingAdj.history].reverse() : [];
  const kpiCards = [
    { label: "营业收入（元）", value: profit.income, sub: incomeSub },
    { label: "采购成本（元）", value: profit.salesCost, sub: costSub },
    { label: "工资与费用（元）", value: payrollExpenseTotal, sub: payrollExpenseSub },
    { label: "年度净利润（元）", value: profit.netProfitCents, accent: true },
    { label: "实际现金流入（元）", value: workspace.cashInCents },
    { label: "实际现金流出（元）", value: workspace.cashOutCents },
    { label: "存货价值（元）", value: inventoryValueCents, sub: inventorySub },
    { label: "20%权益池（元）", value: profit.poolCents, sub: poolSub },
  ];

  const showLiveDiff = !!confirmed && (
    confirmed.snapshot.profit.income !== workspace.profit.income ||
    confirmed.snapshot.profit.netProfitCents !== workspace.profit.netProfitCents
  );

  return <>
    <Card className="fc-card">
      <div className="fc-toolbar">
        <h2>年度利润统计</h2>
        <span className="fc-muted">{confirmed ? `核定版本 v${confirmed.version}` : "实时汇总 · 待核定"}</span>
        <span className="fc-spacer" />
        {meta.canWrite && <Button size="sm" disabled={busy} onClick={() => { setOpen(true); setError(null); }}>{certification ? "年度更正核定" : "年度核对与核定"}</Button>}
      </div>
      {certification?.stale && <p className="fc-error" role="status">来源单据已变化，原核定仅供历史追溯。须更正年度核定后重新核定权益分配。</p>}
      <div className="fc-grid fc-grid--4">
        {kpiCards.map(item => (
          <div className={`fc-stat${item.accent ? " fc-stat--accent" : ""}`} key={item.label}>
            <span>{item.label}</span>
            <strong>{centsText(item.value)}</strong>
            {item.sub && <span className="fc-stat-sub" title={item.sub}>{item.sub}</span>}
          </div>
        ))}
      </div>
      {showLiveDiff && <p className="fc-muted" style={{ marginTop: 6 }}>实时累计收入 {centsText(workspace.profit.income)} · 实时累计净利润 {centsText(workspace.profit.netProfitCents)}（元）</p>}
      {(profit.incomeTax > 0 || profit.otherIncome > 0 || profit.otherExpense > 0 || profit.profitShare > 0 || confirmed) && <p className="fc-muted" style={{ marginTop: 6 }}>企业所得税 {centsText(profit.incomeTax)} · 其他收入 {centsText(profit.otherIncome)} · 其他支出 {centsText(profit.otherExpense)} · 利润分享 {centsText(profit.profitShare)}（元）</p>}
      {!confirmed && latest && <p className="fc-muted" style={{ marginTop: 6 }}>年度核对尚未形成有效核定版本。</p>}
    </Card>
    <Card className="fc-card">
      <div className="fc-toolbar">
        <h2>月度统计</h2>
        <span className="fc-spacer" />
        {activeAdjustments.length > 0 && (
          <button
            type="button"
            className="fc-adj-summary-btn"
            onClick={() => setSummaryOpen(true)}
          >
            已调 {activeAdjustments.length} 项
          </button>
        )}
      </div>
      <div className="fc-table-wrap"><table><thead><tr><th>月份</th><th className="fc-number">营业收入</th><th className="fc-number">采购成本</th><th className="fc-number">工资成本</th><th className="fc-number">费用</th><th className="fc-number">净利润</th><th className="fc-number">现金流入</th><th className="fc-number">现金流出</th></tr></thead><tbody>{workspace.monthly.map(row => <tr key={row.period}><td className="fc-period-cell">{row.period}</td>{EDITABLE_LEFT_FIELDS.map(field => renderEditableCell(row, field))}<td className="fc-number fc-net-val">{centsText(row.profit.netProfitCents)}</td>{EDITABLE_RIGHT_FIELDS.map(field => renderEditableCell(row, field))}</tr>)}</tbody><tfoot><tr><td>年度合计</td><td className="fc-number">{centsText(workspace.profit.income)}</td><td className="fc-number">{centsText(workspace.profit.salesCost)}</td><td className="fc-number">{centsText(workspace.profit.payroll)}</td><td className="fc-number">{centsText(workspace.profit.expense)}</td><td className="fc-number fc-net-val">{centsText(workspace.profit.netProfitCents)}</td><td className="fc-number">{centsText(workspace.cashInCents)}</td><td className="fc-number">{centsText(workspace.cashOutCents)}</td></tr></tfoot></table></div>
    </Card>

    <Dialog open={!!editTarget} onOpenChange={next => { if (!next && !busy) setEditTarget(null); }}>
      <DialogContent className="fc-finance fc-dialog" style={{ maxWidth: 380 }}>
        {editTarget && editingRow && <>
          <DialogHeader>
            <DialogTitle>{editTarget.period} · {MONTHLY_FIELD_LABELS[editTarget.field]}</DialogTitle>
            <DialogDescription>
              系统值 {centsText(editingBaseCents)} 元
              {editingAdj ? ` · ${actorName(editingAdj.updatedBy)} ${shortTime(editingAdj.updatedAt)}` : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={event => { void saveAdjustment(event); }}>
            <fieldset disabled={busy} className="fc-adj-form">
              <div className="fc-field">
                <div className="fc-adj-label-row">
                  <label htmlFor="fc-adj-amount">金额（元）</label>
                  {previewDelta !== null && (
                    <span className={`fc-adj-delta${previewDelta > 0 ? " is-pos" : previewDelta < 0 ? " is-neg" : ""}`}>
                      {previewDelta === 0 ? "与系统值一致" : signedCentsText(previewDelta)}
                    </span>
                  )}
                </div>
                <Input
                  id="fc-adj-amount"
                  required
                  inputMode="decimal"
                  value={editAmount}
                  onChange={event => setEditAmount(event.target.value)}
                />
              </div>
              <div className="fc-field">
                <label htmlFor="fc-adj-note">备注</label>
                <textarea
                  id="fc-adj-note"
                  required
                  rows={2}
                  maxLength={500}
                  placeholder="填写调整原因"
                  value={editNote}
                  onChange={event => setEditNote(event.target.value)}
                />
              </div>
              {editingHistory.length > 0 && (
                <div className="fc-adj-history">
                  <button
                    type="button"
                    className="fc-adj-link"
                    onClick={() => setShowHistory(v => !v)}
                  >
                    {showHistory ? "收起调整记录" : `调整记录 (${editingHistory.length})`}
                  </button>
                  {showHistory && (
                    <ul className="fc-adj-history-list">
                      {editingHistory.map((item, idx) => (
                        <li key={`${item.at}-${idx}`}>
                          <span>{shortTime(item.at)} · {actorName(item.actorId)} · {item.action === "clear" ? "恢复系统值" : signedCentsText(item.deltaCents)}</span>
                          <p>{item.note}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </fieldset>
            {editError && <p className="fc-error" role="alert">{editError}</p>}
            <div className="fc-adj-footer">
              {editingHasActiveAdj ? (
                <button
                  type="button"
                  className="fc-adj-link fc-adj-link--danger"
                  disabled={busy}
                  onClick={() => { void clearAdjustment(); }}
                >
                  恢复系统值
                </button>
              ) : <span />}
              <div className="fc-actions">
                <Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => setEditTarget(null)}>取消</Button>
                <Button size="sm" type="submit" disabled={busy}>保存</Button>
              </div>
            </div>
          </form>
        </>}
      </DialogContent>
    </Dialog>

    <Dialog open={summaryOpen} onOpenChange={setSummaryOpen}>
      <DialogContent className="fc-finance fc-dialog" style={{ maxWidth: 680 }}>
        <DialogHeader>
          <DialogTitle>手工调整记录（{activeAdjustments.length} 项）</DialogTitle>
          <DialogDescription>按差额叠加至系统实时汇总，当月新增业务单据仍会自动累加。</DialogDescription>
        </DialogHeader>
        <div className="fc-table-wrap" style={{ marginTop: 4 }}>
          <table>
            <thead>
              <tr>
                <th>月份</th>
                <th>科目</th>
                <th className="fc-number">系统值</th>
                <th className="fc-number">调整差额</th>
                <th className="fc-number">当前值</th>
                <th>备注</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {activeAdjustments.map(adj => {
                const row = rowByPeriod.get(adj.period);
                const baseVal = row ? rowFieldBase(row, adj.field, adj) : (adj.baseSnapshotCents ?? 0);
                const curVal = row ? rowFieldValue(row, adj.field) : Math.max(0, baseVal + adj.deltaCents);
                return (
                  <tr key={`${adj.period}:${adj.field}`}>
                    <td>{adj.period}</td>
                    <td>{MONTHLY_FIELD_LABELS[adj.field]}</td>
                    <td className="fc-number">{centsText(baseVal)}</td>
                    <td className="fc-number">{signedCentsText(adj.deltaCents)}</td>
                    <td className="fc-number fc-net-val">{centsText(curVal)}</td>
                    <td className="fc-adj-note-cell" title={adj.note}>{adj.note}</td>
                    <td>
                      <span className="fc-muted">{actorName(adj.updatedBy)} {shortTime(adj.updatedAt)}</span>
                      {meta.canWrite && row && (
                        <>
                          {" "}
                          <button
                            type="button"
                            className="fc-adj-link"
                            onClick={() => { setSummaryOpen(false); openCellEditor(row, adj.field); }}
                          >
                            修改
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={open} onOpenChange={next => { if (!next && !busy) setOpen(false); }}><DialogContent className="fc-finance fc-dialog" style={{ maxWidth: 760 }}><DialogHeader><DialogTitle>{certification ? "年度更正核定" : "年度核对与核定"}</DialogTitle><DialogDescription>7项全部有说明、凭证及税费影响后，保存服务端快照草稿，再提交独立复核。已核定历史版本不覆盖。</DialogDescription></DialogHeader><form onSubmit={event => { void save(event); }}><fieldset disabled={busy}>
      {CHECKS.map(item => <section key={item.key} className="fc-check"><label className="fc-actions"><input type="checkbox" checked={checks[item.key].checked} onChange={event => change(item.key, { checked: event.target.checked })} /><strong>{item.label}</strong></label><p className="fc-muted">{item.hint}</p><div className="fc-fields"><TextField id={`fc-check-${item.key}-description`} label="核对说明" value={checks[item.key].description} maxLength={200} onChange={description => change(item.key, { description })} /><TextField id={`fc-check-${item.key}-proof`} label="凭证编号或归档位置" value={checks[item.key].proof} maxLength={200} onChange={proof => change(item.key, { proof })} /><Field id={`fc-check-${item.key}-tax`} label="税费影响（无影响也请说明）"><Input id={`fc-check-${item.key}-tax`} required maxLength={200} value={checks[item.key].tax} onChange={event => change(item.key, { tax: event.target.value })} /></Field></div></section>)}
      <TextField id="fc-year-correction" label="更正原因" required={!!certification} value={reason} onChange={setReason} />
    </fieldset>{error && <p className="fc-error" role="alert">{error}</p>}<div className="fc-actions" style={{ marginTop: 12 }}><Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>取消</Button><Button size="sm" type="submit" disabled={busy}>保存年度核定草稿</Button></div></form></DialogContent></Dialog>
  </>;
}
