import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useState, type FormEvent } from "react";
import { centsText, financeError } from "./input";
import { Field, Status, TextField, WorkflowActions, type FinancePanelProps } from "./ui";

type CheckKey = "income" | "salesCost" | "payroll" | "expense" | "tax" | "cash" | "profitShare";
type CheckDraft = { checked: boolean; description: string; proof: string; tax: string };
const CHECKS: readonly { key: CheckKey; label: string; hint: string }[] = [
  { key: "income", label: "收入与回款", hint: "核对销售收入、退款、含税口径和实际回款，说明未收款项。" },
  { key: "salesCost", label: "销售成本", hint: "核对采购、销售出库和成本归属，避免将存货采购直接作为销售成本。" },
  { key: "payroll", label: "工资及雇主成本", hint: "gross包含提成，公司成本包含雇主承担费用；个人税与个人扣款不重复计成本。" },
  { key: "expense", label: "经营费用", hint: "核对固定模板与真实费用；资产、押金及预付款不直接扣利润。" },
  { key: "tax", label: "税费与其他收支", hint: "核对企业所得税、其他收入和其他支出，说明税务调整影响。" },
  { key: "cash", label: "现金与资产往来", hint: "核对银行、现金及往来凭证，区分损益与资产流动。" },
  { key: "profitShare", label: "利润分享与分配基数", hint: "核对利润分享口径及其对可分配基数的影响，权益分配独立核定。" },
];
function emptyCheck(): CheckDraft { return { checked: false, description: "", proof: "", tax: "" }; }
function emptyChecks(): Record<CheckKey, CheckDraft> { return { income: emptyCheck(), salesCost: emptyCheck(), payroll: emptyCheck(), expense: emptyCheck(), tax: emptyCheck(), cash: emptyCheck(), profitShare: emptyCheck() }; }

export default function OverviewPanel(props: FinancePanelProps) {
  const { workspace, meta, send, busy } = props;
  const [open, setOpen] = useState(false); const [checks, setChecks] = useState(emptyChecks);
  const [reason, setReason] = useState(""); const [error, setError] = useState<string | null>(null);
  const latest = workspace.store.years.at(-1);
  const certification = workspace.store.years.filter(record => record.workflow.status === "confirmed").at(-1);
  const confirmed = certification && !certification.stale ? certification : null;
  const profit = confirmed?.snapshot.profit;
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
  return <>
    <Card className="fc-card"><h2>已确认单据累计与月度统计</h2><p className="fc-note">以下为服务端实时汇总，尚未代表年度核定。利润按归属月份，实际收付按付款日期统计；资产、押金及预付款不直接冲减利润。</p><div className="fc-grid"><div className="fc-stat">累计收入（元）<strong>{centsText(workspace.profit.income)}</strong></div><div className="fc-stat">累计净利润（元）<strong>{centsText(workspace.profit.netProfitCents)}</strong></div><div className="fc-stat">本年实际现金流入（元）<strong>{centsText(workspace.cashInCents)}</strong></div><div className="fc-stat">本年实际现金流出（元）<strong>{centsText(workspace.cashOutCents)}</strong></div></div><div className="fc-table-wrap"><table><thead><tr><th>月份</th><th className="fc-number">收入</th><th className="fc-number">销售成本</th><th className="fc-number">工资成本</th><th className="fc-number">费用</th><th className="fc-number">净利润</th><th className="fc-number">现金流入</th><th className="fc-number">现金流出</th></tr></thead><tbody>{workspace.monthly.map(row => <tr key={row.period}><td>{row.period}</td><td className="fc-number">{centsText(row.profit.income)}</td><td className="fc-number">{centsText(row.profit.salesCost)}</td><td className="fc-number">{centsText(row.profit.payroll)}</td><td className="fc-number">{centsText(row.profit.expense)}</td><td className="fc-number fc-net-val">{centsText(row.profit.netProfitCents)}</td><td className="fc-number">{centsText(row.cashInCents)}</td><td className="fc-number">{centsText(row.cashOutCents)}</td></tr>)}</tbody><tfoot><tr><td>年度合计</td><td className="fc-number">{centsText(workspace.profit.income)}</td><td className="fc-number">{centsText(workspace.profit.salesCost)}</td><td className="fc-number">{centsText(workspace.profit.payroll)}</td><td className="fc-number">{centsText(workspace.profit.expense)}</td><td className="fc-number fc-net-val">{centsText(workspace.profit.netProfitCents)}</td><td className="fc-number">{centsText(workspace.cashInCents)}</td><td className="fc-number">{centsText(workspace.cashOutCents)}</td></tr></tfoot></table></div></Card>
    <Card className="fc-card"><div className="fc-toolbar"><h2>年度利润统计</h2><span className="fc-muted">{confirmed ? `核定版本 v${confirmed.version}` : "待核定"}</span><span className="fc-spacer" />{meta.canWrite && <Button size="sm" disabled={busy} onClick={() => { setOpen(true); setError(null); }}>{certification ? "年度更正核定" : "年度核对与核定"}</Button>}</div>
      <p className="fc-note">利润仅展示服务端已复核且来源未变化的年度快照，不以草稿或空账本补零。权益池为核定可分配基数的20%，不是个人中心可见的公司数据。</p>
      {certification?.stale && <p className="fc-error" role="status">来源单据已变化，原核定仅供历史追溯。须更正年度核定后重新核定权益分配。</p>}
      <div className="fc-grid">{[{ label: "营业收入", value: profit?.income }, { label: "销售成本", value: profit?.salesCost }, { label: "工资公司成本", value: profit?.payroll }, { label: "经营费用", value: profit?.expense }, { label: "年度净利润", value: profit?.netProfitCents }, { label: "可分配基数", value: profit?.distributionBaseCents }, { label: "20%权益池", value: profit?.poolCents }].map(item => <div className="fc-stat" key={item.label}><span>{item.label}</span><strong>{centsText(item.value)}</strong></div>)}</div>
      {profit && <p className="fc-muted">企业所得税 {centsText(profit.incomeTax)} · 其他收入 {centsText(profit.otherIncome)} · 其他支出 {centsText(profit.otherExpense)} · 利润分享 {centsText(profit.profitShare)}（元）</p>}
      {!confirmed && <p className="fc-muted">{latest ? "年度核对尚未形成有效核定版本。" : "尚无真实年度核定，不展示假利润或分配数字。"}</p>}
    </Card>
    <Card className="fc-card"><h2>年度核定与更正版本</h2><div className="fc-table-wrap"><table><thead><tr><th>版本 / 核定编号</th><th>状态</th><th>净利润 / 基数 / 池（元）</th><th>凭证与税费影响</th><th>操作</th></tr></thead><tbody>{workspace.store.years.map(record => <tr key={record.id}><td>v{record.version}<div className="fc-muted">{record.id}</div></td><td><Status workflow={record.workflow} stale={record.stale} /></td><td>{centsText(record.snapshot.profit.netProfitCents)} / {centsText(record.snapshot.profit.distributionBaseCents)} / {centsText(record.snapshot.profit.poolCents)}<div className="fc-muted">{record.workflow.status !== "confirmed" ? "待复核快照，不是已核定结果" : "该版本归档快照"}</div></td><td><details><summary>7项核对详情</summary><p style={{ whiteSpace: "pre-wrap" }}>{record.input.description}</p><p style={{ whiteSpace: "pre-wrap" }}>凭证：{record.input.proof}</p><p style={{ whiteSpace: "pre-wrap" }}>税费影响：{record.input.taxNote}</p>{record.input.correctionReason && <p>更正：{record.input.correctionReason}</p>}<p className="fc-muted">来源哈希 {record.snapshotHash}</p></details></td><td><WorkflowActions kind="year" id={record.id} workflow={record.workflow} {...props} /></td></tr>)}</tbody></table>{!workspace.store.years.length && <p className="fc-muted">尚无年度核定记录。</p>}</div></Card>
    <Dialog open={open} onOpenChange={next => { if (!next && !busy) setOpen(false); }}><DialogContent className="fc-finance fc-dialog" style={{ maxWidth: 760 }}><DialogHeader><DialogTitle>{certification ? "年度更正核定" : "年度核对与核定"}</DialogTitle><DialogDescription>7项全部有说明、凭证及税费影响后，保存服务端快照草稿，再提交独立复核。已核定历史版本不覆盖。</DialogDescription></DialogHeader><form onSubmit={event => { void save(event); }}><fieldset disabled={busy}>
      {CHECKS.map(item => <section key={item.key} className="fc-check"><label className="fc-actions"><input type="checkbox" checked={checks[item.key].checked} onChange={event => change(item.key, { checked: event.target.checked })} /><strong>{item.label}</strong></label><p className="fc-muted">{item.hint}</p><div className="fc-fields"><TextField id={`fc-check-${item.key}-description`} label="核对说明" value={checks[item.key].description} maxLength={200} onChange={description => change(item.key, { description })} /><TextField id={`fc-check-${item.key}-proof`} label="凭证编号或归档位置" value={checks[item.key].proof} maxLength={200} onChange={proof => change(item.key, { proof })} /><Field id={`fc-check-${item.key}-tax`} label="税费影响（无影响也请说明）"><Input id={`fc-check-${item.key}-tax`} required maxLength={200} value={checks[item.key].tax} onChange={event => change(item.key, { tax: event.target.value })} /></Field></div></section>)}
      <TextField id="fc-year-correction" label="更正原因" required={!!certification} value={reason} onChange={setReason} />
    </fieldset>{error && <p className="fc-error" role="alert">{error}</p>}<div className="fc-actions" style={{ marginTop: 12 }}><Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>取消</Button><Button size="sm" type="submit" disabled={busy}>保存年度核定草稿</Button></div></form></DialogContent></Dialog>
  </>;
}
