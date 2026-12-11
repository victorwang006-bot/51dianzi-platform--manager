import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FinanceAutoEntry, FinanceAutoEntrySource, FinanceEntry, FinanceEntryInput } from "@shared/financeEquity";
import { useEffect, useRef, useState } from "react";
import EntryEditor from "./EntryEditor";
import { CSV_HEADERS, csvEntries, ENTRY_LABELS } from "./csv";
import { centsText, CSV_MAX_BYTES, financeError } from "./input";
import { Status, WorkflowActions, type FinancePanelProps } from "./ui";

type SourceFilter = "all" | FinanceAutoEntrySource | "manual";
const SOURCE_LABELS: Record<FinanceAutoEntrySource, string> = {
  business_order: "业务订单",
  mall_order: "商城订单",
  procurement_inbound: "采购入库",
};
const SOURCE_FILTERS: readonly { key: SourceFilter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "business_order", label: "业务订单" },
  { key: "mall_order", label: "商城订单" },
  { key: "procurement_inbound", label: "采购入库" },
  { key: "manual", label: "手工调整" },
];

export default function EntriesPanel({ kinds, ...props }: FinancePanelProps & { kinds: readonly FinanceEntryInput["kind"][] }) {
  const { workspace, meta, send, busy } = props;
  const [editor, setEditor] = useState<{ entry?: FinanceEntry; correction: boolean } | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csv, setCsv] = useState<FinanceEntryInput[] | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const fileGeneration = useRef(0);
  useEffect(() => () => { ++fileGeneration.current; }, []);
  const isIncomeCostTab = kinds.includes("income") && kinds.includes("salesCost");
  const allAutoEntries: FinanceAutoEntry[] = isIncomeCostTab
    ? (workspace.autoEntries ?? []).filter(item => kinds.includes(item.kind))
    : [];
  const entries = workspace.store.entries.filter(entry => kinds.includes(entry.data.kind));
  const visibleAutoEntries = !isIncomeCostTab || sourceFilter === "manual"
    ? []
    : sourceFilter === "all"
      ? allAutoEntries
      : allAutoEntries.filter(item => item.source === sourceFilter);
  const visibleManualEntries = !isIncomeCostTab || sourceFilter === "all" || sourceFilter === "manual"
    ? entries
    : [];
  const hasVisibleRows = visibleAutoEntries.length > 0 || visibleManualEntries.length > 0;
  async function readFile(file: File | undefined) {
    const generation = ++fileGeneration.current; setCsv(null); setCsvError(null);
    if (!file) return;
    setReading(true);
    try {
      if (file.size > CSV_MAX_BYTES) throw new Error("CSV文件不得超过2MB");
      const text = await file.text();
      const rows = csvEntries(text, workspace.year, workspace.store.entries.map(entry => entry.data.sourceKey));
      if (generation !== fileGeneration.current) return;
      setCsv(rows);
    } catch (error) { if (generation === fileGeneration.current) setCsvError(financeError(error)); }
    finally { if (generation === fileGeneration.current) setReading(false); }
  }
  function closeCsv() { ++fileGeneration.current; setCsvOpen(false); setCsv(null); setCsvError(null); setReading(false); }
  return <Card className="fc-card"><div className="fc-toolbar"><h2>{kinds.length === 1 && kinds[0] === "payroll" ? "工资记录" : kinds.includes("expense") ? "费用记录" : "收入与采购成本"}</h2><span className="fc-muted">{isIncomeCostTab && allAutoEntries.length > 0 ? `自动同步 ${allAutoEntries.length} 条 · 手工调整 ${entries.length} 条` : `共 ${entries.length} 条 · 草稿不计入核定利润`}</span><span className="fc-spacer" />{meta.canWrite && <>
    <Button size="sm" variant="outline" disabled={busy} onClick={() => { setCsvOpen(true); }}>CSV全量导入草稿</Button>
    <Button size="sm" disabled={busy} onClick={() => setEditor({ correction: false })}>新增单据</Button>
  </>}</div>
    {isIncomeCostTab && allAutoEntries.length > 0 && <div className="fc-filter-bar" role="group" aria-label="来源筛选">{SOURCE_FILTERS.map(item => {
      const count = item.key === "all" ? allAutoEntries.length + entries.length : item.key === "manual" ? entries.length : allAutoEntries.filter(row => row.source === item.key).length;
      return <button key={item.key} type="button" className={`fc-filter-btn${sourceFilter === item.key ? " is-active" : ""}`} onClick={() => setSourceFilter(item.key)}>{item.label}（{count}）</button>;
    })}</div>}
    {kinds.includes("expense") && <p className="fc-note">资产、押金和预付款保留独立记录，不直接扣利润。固定月度费用请在下方模板中配置，再按月份生成草稿。</p>}
    {kinds.includes("payroll") && <p className="fc-note">gross已含提成；个人净工资仅扣个人税费和个人扣款，不能再次扣提成。本人已确认净工资在财务页面“本人工资”查看。</p>}
    <div className="fc-table-wrap"><table><thead><tr><th>月份 / 来源编号</th><th>类型 / 业务说明</th><th className="fc-number">金额（元）</th>{kinds.includes("payroll") && <><th>员工</th><th>gross / 提成</th><th>个人税 / 扣款</th></>}<th>凭证 / 支付日期</th><th>版本 / 状态</th><th>操作</th></tr></thead><tbody>{visibleAutoEntries.map(item => <tr key={item.id}>
      <td>{item.period}<div className="fc-muted">{item.orderNo}</div></td>
      <td><span className={`fc-source-tag fc-source-tag--${item.source}`}>{SOURCE_LABELS[item.source]}</span> {ENTRY_LABELS[item.kind]}<div>{item.description}</div></td>
      <td className="fc-number">{centsText(item.amountCents)}</td>
      <td><span className="fc-muted">实际{item.kind === "income" ? "收款" : "付款"} {centsText(item.paidCents)}元{item.paidDate ? ` · ${item.paidDate}` : ""}</span></td>
      <td><span className="fc-status">自动同步</span><div className="fc-muted">{item.status}</div></td>
      <td><span className="fc-muted">系统直连</span></td>
    </tr>)}{visibleManualEntries.map(entry => <tr key={entry.id}>
      <td>{entry.data.period}<div className="fc-muted">{entry.data.sourceKey}</div></td><td>{isIncomeCostTab && allAutoEntries.length > 0 && <><span className="fc-source-tag fc-source-tag--manual">手工调整</span> </>}{ENTRY_LABELS[entry.data.kind]}<div>{entry.data.description}</div></td><td className="fc-number">{centsText(entry.data.amountCents)}</td>
      {kinds.includes("payroll") && <><td>{meta.employees?.find(item => item.id === entry.data.beneficiaryId)?.name ?? entry.data.beneficiaryId}</td><td>{centsText(entry.data.grossCents)} / {centsText(entry.data.commissionCents)}</td><td>{centsText(entry.data.taxCents)} / {centsText(entry.data.personalDeductionsCents)}</td></>}
      <td>{entry.data.proof}<div className="fc-muted">实际收付 {centsText(entry.data.paidCents)}元 · {entry.data.paidDate ?? "未记录支付日期"}</div></td><td>v{entry.version}<div><Status workflow={entry.workflow} /></div>{entry.replacesId && <div className="fc-muted">更正自 {entry.replacesId}</div>}{entry.supersededBy && <div className="fc-muted">已被 {entry.supersededBy} 替代</div>}</td>
      <td>{!entry.supersededBy && <><WorkflowActions kind="entry" id={entry.id} workflow={entry.workflow} {...props} />{meta.canWrite && entry.workflow.status !== "review" && <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditor({ entry, correction: entry.workflow.status === "confirmed" })}>{entry.workflow.status === "confirmed" ? "更正版本" : "编辑草稿"}</Button>}</>}</td>
    </tr>)}</tbody></table>{!hasVisibleRows && <p className="fc-muted" style={{ padding: "8px 10px" }}>暂无真实单据。录入并复核后才参与年度核定。</p>}</div>
    {editor && <EntryEditor year={workspace.year} kinds={kinds} employees={meta.employees ?? []} initial={editor.entry?.data} title={editor.correction ? "更正已确认单据" : editor.entry ? "编辑草稿" : "新增财务单据"} correction={editor.correction} busy={busy} onClose={() => setEditor(null)} onSave={(data, reason) => editor.correction && editor.entry ? send({ type: "entry.correct", id: editor.entry.id, reason, data }) : send({ type: "entry.save", ...(editor.entry ? { id: editor.entry.id } : {}), data })} />}
    <Dialog open={csvOpen} onOpenChange={open => { if (!open && !busy) closeCsv(); }}><DialogContent className="fc-finance fc-dialog" style={{ maxWidth: 900 }}><DialogHeader><DialogTitle>CSV全量导入草稿</DialogTitle><DialogDescription>UTF-8，最多500条、2MB；所有行成功校验才提交，服务端原子校验，不会自动确认单据。</DialogDescription></DialogHeader>
      <p className="fc-muted">字段名：{CSV_HEADERS.join(", ")}。前7列必填，金额字段全部为整数分，paidCents为实际现金收付且非零须有paidDate；工资字段按kind=payroll填写。来源编号在文件及已有账套内不能重复，所有月份须属于{workspace.year}年。</p>
      <Input aria-label="选择CSV文件" type="file" accept=".csv,text/csv" disabled={busy || reading} onChange={event => { void readFile(event.target.files?.[0]); }} />
      {reading && <p role="status">正在全量校验文件…</p>}{csvError && <p className="fc-error" role="alert">{csvError}</p>}
      {csv && <><p>全部 {csv.length} 条草稿预览（未写入账套）</p><div className="fc-table-wrap"><table><thead><tr><th>月份</th><th>类型</th><th>来源</th><th>金额（元）</th><th>说明 / 凭证</th></tr></thead><tbody>{csv.map(row => <tr key={row.sourceKey}><td>{row.period}</td><td>{ENTRY_LABELS[row.kind]}</td><td>{row.sourceKey}</td><td>{centsText(row.amountCents)}</td><td>{row.description} / {row.proof}</td></tr>)}</tbody></table></div></>}
      <div className="fc-actions"><Button size="sm" variant="outline" disabled={busy} onClick={closeCsv}>取消</Button><Button size="sm" disabled={busy || reading || !csv} onClick={() => { if (csv) void send({ type: "entry.import", rows: csv }).then(ok => { if (ok) closeCsv(); }); }}>全量保存为草稿</Button></div>
    </DialogContent></Dialog>
  </Card>;
}
