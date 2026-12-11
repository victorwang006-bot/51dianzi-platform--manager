import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useState, type FormEvent } from "react";
import { centsText, financeError } from "./input";
import { Field, TextField, type FinancePanelProps } from "./ui";

type CheckKey = "income" | "salesCost" | "payroll" | "expense" | "tax" | "cash" | "profitShare";
type CheckDraft = { checked: boolean; description: string; proof: string; tax: string };
const CHECKS: readonly { key: CheckKey; label: string; hint: string }[] = [
  { key: "income", label: "收入与回款", hint: "核对销售收入、退款、含税口径和实际回款，说明未收款项。" },
  { key: "salesCost", label: "采购成本", hint: "核对采购入库（已入库与在途）金额、取消单回补及手工调账。" },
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
  const profit = confirmed ? confirmed.snapshot.profit : workspace.profit;
  const autoSync = workspace.autoSync;
  const incomeSub = autoSync && (autoSync.businessOrderCents > 0 || autoSync.mallOrderCents > 0)
    ? `业务 ${centsText(autoSync.businessOrderCents)} · 商城 ${centsText(autoSync.mallOrderCents)}`
    : undefined;
  const costSub = autoSync && autoSync.procurementCount > 0
    ? `采购入库 ${autoSync.procurementCount} 单`
    : undefined;
  const inventoryValueCents = autoSync?.inventoryValueCents ?? 0;
  const inventoryParts: string[] = [];
  if (autoSync) {
    if (autoSync.regularInventoryCents > 0) inventoryParts.push(`现货 ${centsText(autoSync.regularInventoryCents)}`);
    if (autoSync.inTransitInventoryCents > 0) inventoryParts.push(`在途 ${centsText(autoSync.inTransitInventoryCents)}`);
    if (autoSync.packagePoolCount > 0 || autoSync.packageResidualCents > 0) inventoryParts.push(`打包残值 ${centsText(autoSync.packageResidualCents)}`);
  }
  const inventorySub = inventoryParts.length > 0 ? inventoryParts.join(" · ") : undefined;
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
    <Card className="fc-card"><div className="fc-toolbar"><h2>年度利润统计</h2><span className="fc-muted">{confirmed ? `核定版本 v${confirmed.version}` : "实时汇总 · 待核定"}</span><span className="fc-spacer" />{meta.canWrite && <Button size="sm" disabled={busy} onClick={() => { setOpen(true); setError(null); }}>{certification ? "年度更正核定" : "年度核对与核定"}</Button>}</div>
      {certification?.stale && <p className="fc-error" role="status">来源单据已变化，原核定仅供历史追溯。须更正年度核定后重新核定权益分配。</p>}
      <div className="fc-grid fc-grid--7">{[{ label: "营业收入", value: profit.income, sub: incomeSub }, { label: "采购成本", value: profit.salesCost, sub: costSub }, { label: "工资公司成本", value: profit.payroll }, { label: "经营费用", value: profit.expense }, { label: "年度净利润", value: profit.netProfitCents }, { label: "可分配基数", value: profit.distributionBaseCents }, { label: "20%权益池", value: profit.poolCents }].map(item => <div className="fc-stat" key={item.label}><span>{item.label}</span><strong>{centsText(item.value)}</strong>{item.sub && <span className="fc-stat-sub" title={item.sub}>{item.sub}</span>}</div>)}</div>
      {(profit.incomeTax > 0 || profit.otherIncome > 0 || profit.otherExpense > 0 || profit.profitShare > 0 || confirmed) && <p className="fc-muted" style={{ marginTop: 6 }}>企业所得税 {centsText(profit.incomeTax)} · 其他收入 {centsText(profit.otherIncome)} · 其他支出 {centsText(profit.otherExpense)} · 利润分享 {centsText(profit.profitShare)}（元）</p>}
      {!confirmed && latest && <p className="fc-muted" style={{ marginTop: 6 }}>年度核对尚未形成有效核定版本。</p>}
    </Card>
    <Card className="fc-card"><h2>已确认单据累计与月度统计</h2><div className="fc-grid fc-grid--5"><div className="fc-stat"><span>累计收入（元）</span><strong>{centsText(workspace.profit.income)}</strong></div><div className="fc-stat"><span>累计净利润（元）</span><strong>{centsText(workspace.profit.netProfitCents)}</strong></div><div className="fc-stat"><span>本年实际现金流入（元）</span><strong>{centsText(workspace.cashInCents)}</strong></div><div className="fc-stat"><span>本年实际现金流出（元）</span><strong>{centsText(workspace.cashOutCents)}</strong></div><div className="fc-stat"><span>存货价值（元）</span><strong>{centsText(inventoryValueCents)}</strong>{inventorySub && <span className="fc-stat-sub" title={inventorySub}>{inventorySub}</span>}</div></div><div className="fc-table-wrap"><table><thead><tr><th>月份</th><th className="fc-number">营业收入</th><th className="fc-number">采购成本</th><th className="fc-number">工资成本</th><th className="fc-number">费用</th><th className="fc-number">净利润</th><th className="fc-number">现金流入</th><th className="fc-number">现金流出</th></tr></thead><tbody>{workspace.monthly.map(row => <tr key={row.period}><td>{row.period}</td><td className="fc-number">{centsText(row.profit.income)}</td><td className="fc-number">{centsText(row.profit.salesCost)}</td><td className="fc-number">{centsText(row.profit.payroll)}</td><td className="fc-number">{centsText(row.profit.expense)}</td><td className="fc-number fc-net-val">{centsText(row.profit.netProfitCents)}</td><td className="fc-number">{centsText(row.cashInCents)}</td><td className="fc-number">{centsText(row.cashOutCents)}</td></tr>)}</tbody><tfoot><tr><td>年度合计</td><td className="fc-number">{centsText(workspace.profit.income)}</td><td className="fc-number">{centsText(workspace.profit.salesCost)}</td><td className="fc-number">{centsText(workspace.profit.payroll)}</td><td className="fc-number">{centsText(workspace.profit.expense)}</td><td className="fc-number fc-net-val">{centsText(workspace.profit.netProfitCents)}</td><td className="fc-number">{centsText(workspace.cashInCents)}</td><td className="fc-number">{centsText(workspace.cashOutCents)}</td></tr></tfoot></table></div></Card>
    <Dialog open={open} onOpenChange={next => { if (!next && !busy) setOpen(false); }}><DialogContent className="fc-finance fc-dialog" style={{ maxWidth: 760 }}><DialogHeader><DialogTitle>{certification ? "年度更正核定" : "年度核对与核定"}</DialogTitle><DialogDescription>7项全部有说明、凭证及税费影响后，保存服务端快照草稿，再提交独立复核。已核定历史版本不覆盖。</DialogDescription></DialogHeader><form onSubmit={event => { void save(event); }}><fieldset disabled={busy}>
      {CHECKS.map(item => <section key={item.key} className="fc-check"><label className="fc-actions"><input type="checkbox" checked={checks[item.key].checked} onChange={event => change(item.key, { checked: event.target.checked })} /><strong>{item.label}</strong></label><p className="fc-muted">{item.hint}</p><div className="fc-fields"><TextField id={`fc-check-${item.key}-description`} label="核对说明" value={checks[item.key].description} maxLength={200} onChange={description => change(item.key, { description })} /><TextField id={`fc-check-${item.key}-proof`} label="凭证编号或归档位置" value={checks[item.key].proof} maxLength={200} onChange={proof => change(item.key, { proof })} /><Field id={`fc-check-${item.key}-tax`} label="税费影响（无影响也请说明）"><Input id={`fc-check-${item.key}-tax`} required maxLength={200} value={checks[item.key].tax} onChange={event => change(item.key, { tax: event.target.value })} /></Field></div></section>)}
      <TextField id="fc-year-correction" label="更正原因" required={!!certification} value={reason} onChange={setReason} />
    </fieldset>{error && <p className="fc-error" role="alert">{error}</p>}<div className="fc-actions" style={{ marginTop: 12 }}><Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>取消</Button><Button size="sm" type="submit" disabled={busy}>保存年度核定草稿</Button></div></form></DialogContent></Dialog>
  </>;
}
