import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FinanceEntry } from "@shared/financeEquity";
import { Fragment, useEffect, useRef, useState, type ClipboardEvent } from "react";
import EntryEditor from "./EntryEditor";
import PayrollOtherEditor from "./PayrollOtherEditor";
import PayrollCommissionDialog from "./PayrollCommissionDialog";
import { centsText, financeError, moneyInputToCents } from "./input";
import { activePayroll, applyPayrollCommission, applyPayrollFixedSalary, applyPayrollManualCommission, applyPayrollOther, copyPreviousPayroll, entryPayrollRow, initialPayrollMonth, newPayrollRow, payrollAnnual, payrollFixedSalary, payrollOtherTotal, payrollReimbursement, payrollTaxableOther, payrollPasteMoney, payrollRowData, payrollSaveRows, payrollSourceKey, payrollTotals, rowNet, PAYROLL_MAX_BYTES, type PayrollMoneyField, type PayrollRow } from "./payroll";
import { payrollDownload, payrollImportedRows, payrollPaste, payrollReadExcel, payrollTemplate, payrollWorkbook } from "./payrollExcel";
import { Status, WorkflowActions, type FinancePanelProps } from "./ui";

const MONEY_COLUMNS: readonly { field: PayrollMoneyField; label: string }[] = [{ field: "gross", label: "固定工资" }, { field: "commission", label: "提成" }, { field: "socialInsurance", label: "个人社保" }, { field: "personal", label: "个人扣款" }];
export default function PayrollPanel(props: FinancePanelProps) {
  const { workspace, meta, busy, send } = props; const employees = meta.employees ?? [];
  const [month, setMonth] = useState(() => initialPayrollMonth(workspace.year)); const period = `${workspace.year}-${month}`;
  const [annual, setAnnual] = useState(false); const [edits, setEdits] = useState<PayrollRow[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set()); const [error, setError] = useState<string | null>(null);
  const [correction, setCorrection] = useState<FinanceEntry | null>(null);
  const [otherKey, setOtherKey] = useState<string | null>(null);
  const [otherDirty, setOtherDirty] = useState(false);
  const [importOpen, setImportOpen] = useState(false); const [preview, setPreview] = useState<PayrollRow[] | null>(null);
  const [importError, setImportError] = useState<string | null>(null); const [reading, setReading] = useState(false); const [pasteText, setPasteText] = useState("");
  const [saving, setSaving] = useState(false); const lock = useRef(false); const generation = useRef(0); const live = useRef(true);
  const disabled = busy || saving; const dirty = edits.length > 0 || preview !== null || pasteText !== "" || reading || otherDirty;
  useEffect(() => { live.current = true; return () => { live.current = false; ++generation.current; }; }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const active = activePayroll(workspace.store.entries, workspace.year);
  const records = active.filter(entry => entry.data.period === period);
  const rows = records.map(entry => edits.find(row => row.id === entry.id) ?? entryPayrollRow(entry)).concat(edits.filter(row => !row.id && row.period === period));
  const annualRows = payrollAnnual(workspace.store.entries, workspace.year);
  const annualTotal = payrollTotals(active.map(entry => entry.data));
  const savedTotal = payrollTotals(records.map(entry => entry.data));
  // Monthly amounts include valid local input; incomplete rows are never counted as zero pay.
  const currentData = rows.flatMap(row => { try { return [payrollRowData(row, employees)]; } catch { return []; } });
  const total = payrollTotals(currentData);
  function employeeName(row: PayrollRow) { return employees.find(item => String(item.id) === row.employeeId)?.name ?? (row.employeeId ? `员工${row.employeeId}` : "新员工"); }
  function closeImport() { ++generation.current; setImportOpen(false); setPreview(null); setImportError(null); setPasteText(""); setReading(false); }
  function changeMonth(next: string) {
    if (disabled || next === month) { if (!disabled) setAnnual(false); return; }
    if (dirty && !window.confirm("工资尚未保存，切换月份将放弃未保存输入，是否继续？")) return;
    setEdits([]); setExpanded(new Set()); setOtherKey(null); setOtherDirty(false); setError(null); closeImport(); setMonth(next); setAnnual(false);
  }
  function update(row: PayrollRow, patch: Partial<PayrollRow>) {
    if (disabled || !meta.canWrite) return;
    const entry = row.id ? active.find(item => item.id === row.id) : undefined;
    if (row.id && entry?.workflow.status !== "draft") return;
    const next = { ...row, ...patch };
    if (!next.id && next.employeeId && !next.sourceKey) next.sourceKey = payrollSourceKey(next.period, next.employeeId);
    if (JSON.stringify(next) === JSON.stringify(row)) return;
    setEdits(current => [...current.filter(item => item.key !== row.key), next]); setError(null);
  }
  async function save(input: PayrollRow[], imported = false) {
    if (disabled || lock.current || !meta.canWrite) return;
    lock.current = true; setSaving(true); setError(null); if (imported) setImportError(null);
    try {
      const rowsToSave = payrollSaveRows(input, workspace.store.entries, employees, workspace.year);
      const ok = await send({ type: "payroll.save", rows: rowsToSave });
      if (!live.current) return;
      if (ok) { setEdits(current => current.filter(row => !input.some(saved => saved.key === row.key))); if (imported) closeImport(); }
      else { const message = "保存未成功，输入已保留，请核对最新账套后重试。"; if (imported) setImportError(message); else setError(message); }
    } catch (caught) { if (live.current) { if (imported) setImportError(financeError(caught)); else setError(financeError(caught)); } }
    finally { lock.current = false; if (live.current) setSaving(false); }
  }
  function previewRows(input: PayrollRow[]) {
    const matched = payrollImportedRows(input, workspace.store.entries, workspace.year);
    if (matched.some(row => edits.some(edit => edit.period === row.period && edit.employeeId === row.employeeId))) throw new Error("导入与尚未保存的员工工资重叠，请先保存或移除该输入");
    payrollSaveRows(matched, workspace.store.entries, employees, workspace.year); return matched;
  }
  async function readFile(file: File | undefined) {
    const current = ++generation.current; setPreview(null); setImportError(null); setReading(false);
    if (!file) return;
    setReading(true);
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw new Error("请选择Excel文件（.xlsx或.xls）");
      if (file.size > PAYROLL_MAX_BYTES) throw new Error("Excel文件不得超过2MB");
      const buffer = await file.arrayBuffer();
      if (current !== generation.current || !live.current) return;
      const input = previewRows(payrollReadExcel(buffer, employees, workspace.year, period, workspace.store.entries));
      if (current === generation.current && live.current) setPreview(input);
    } catch (caught) { if (current === generation.current && live.current) setImportError(financeError(caught)); }
    finally { if (current === generation.current && live.current) setReading(false); }
  }
  function previewPaste(text: string) {
    ++generation.current; setReading(false); setPreview(null); setImportError(null);
    try { setPreview(previewRows(payrollPaste(text, employees, workspace.year, period, workspace.store.entries))); }
    catch (caught) { setImportError(financeError(caught)); }
  }
  function paste(event: ClipboardEvent<HTMLElement>) {
    if (!meta.canWrite || disabled) return;
    const text = event.clipboardData.getData("text/plain");
    if (!text.includes("\t") && !text.includes("\n")) return;
    event.preventDefault();
    const target = event.target;
    if (target instanceof HTMLInputElement && target.dataset.payrollField && /^(?:0|[1-9]\d*)(?:\.\d{1,2})?(?:\t|\r?\n|$)/.test(text)) {
      try {
        const columns = ["gross", "commission", "socialInsurance", "personal"];
        const column = columns.indexOf(target.dataset.payrollField);
        const start = rows.findIndex(row => row.key === target.dataset.payrollKey);
        const cells = text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").map(line => line.split("\t"));
        if (cells.some((line, index) => rows[start + index]?.commissionSources !== undefined && column <= 1 && column + line.length > 1)) throw new Error("关联提成为只读，不能通过矩形粘贴覆盖；请在来源弹窗核对");
        const changed = payrollPasteMoney(text, rows, target.dataset.payrollKey ?? "", target.dataset.payrollField as PayrollMoneyField, employees);
        if (changed.some(row => row.id && active.find(entry => entry.id === row.id)?.workflow.status !== "draft")) throw new Error("粘贴不能覆盖已确认或待复核工资");
        setEdits(current => [...current.filter(row => !changed.some(next => next.key === row.key)), ...changed]); setError(null);
      } catch (caught) { setError(financeError(caught)); }
      return;
    }
    setImportOpen(true); setPasteText(text); previewPaste(text);
  }
  function add() {
    if (disabled) return;
    if (rows.length >= 500) { setError("当月最多录入500行"); return; }
    const available = employees.find(employee => !rows.some(row => row.employeeId === String(employee.id)));
    if (!available) { setError("本月所有真实员工均已录入，请编辑已有草稿或更正已确认记录"); return; }
    setEdits(current => [...current, newPayrollRow(period, String(available.id))]); setAnnual(false); setError(null);
  }
  function copyPrevious() {
    try {
      const copied = copyPreviousPayroll(workspace.store.entries, workspace.year, period, rows.map(row => row.employeeId));
      if (!copied.length) throw new Error("上月没有可复制的工资，或员工本月已有记录");
      if (rows.length + copied.length > 500) throw new Error("复制后超过500行");
      setEdits(current => [...current, ...copied]); setError(null); setAnnual(false);
    } catch (caught) { setError(financeError(caught)); }
  }
  const numberInput = (row: PayrollRow, field: PayrollMoneyField, label: string, editable: boolean) => {
    const value = field === "gross" ? payrollFixedSalary(row) : (row[field] ?? "0");
    return editable
      ? <Input aria-label={`${employeeName(row)}${label}`} data-payroll-field={field} data-payroll-key={row.key} inputMode="decimal" value={value} disabled={disabled} className="fc-payroll-money" onChange={event => update(row, field === "gross" ? applyPayrollFixedSalary(row, event.target.value) : { [field]: event.target.value })} />
      : <span>{centsText(moneyInputToCents(value))}</span>;
  };
  const otherRow = rows.find(row => row.key === otherKey);
  const otherEditable = !!otherRow && meta.canWrite && (!otherRow.id || active.find(entry => entry.id === otherRow.id)?.workflow.status === "draft");
  return <Card className="fc-card fc-payroll" data-payroll-dirty={dirty ? "true" : "false"}>
    <div className="fc-toolbar"><h2>{annual ? `${workspace.year}年工资汇总` : `${period}工资表`}</h2><label htmlFor="fc-payroll-month">月份</label><select id="fc-payroll-month" aria-label="工资月份" value={month} disabled={disabled} onChange={event => changeMonth(event.target.value)}>{Array.from({ length: 12 }, (_, index) => { const value = String(index + 1).padStart(2, "0"); return <option value={value} key={value}>{index + 1}月</option>; })}</select>
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => setAnnual(value => !value)}>{annual ? "返回当月" : "年度视图"}</Button><span className="fc-spacer" />
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => payrollDownload(payrollWorkbook(workspace.store.entries, employees, workspace.year, month), `${period}工资.xlsx`)}>导出当月</Button>
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => payrollDownload(payrollWorkbook(workspace.store.entries, employees, workspace.year), `${workspace.year}全年工资.xlsx`)}>导出全年</Button>
      {meta.canWrite && <><Button size="sm" variant="outline" disabled={disabled} onClick={() => payrollDownload(payrollTemplate(employees, period), "工资中文模板.xlsx")}>下载中文模板</Button><Button size="sm" variant="outline" disabled={disabled} onClick={() => setImportOpen(true)}>Excel导入 / 粘贴</Button></>}
    </div>
    {error && <p className="fc-error" role="alert">{error}</p>}
    {annual ? <div className="fc-table-wrap"><table aria-label="年度工资汇总"><thead><tr><th>月份</th><th className="fc-number">人数</th><th className="fc-number">应发工资（元）</th><th className="fc-number">个人社保（元）</th><th className="fc-number">实发工资（元）</th><th>确认情况</th></tr></thead><tbody>{annualRows.map(row => <tr key={row.period}><td><button type="button" className="fc-payroll-month-link" disabled={disabled} onClick={() => changeMonth(row.period.slice(5))}>{Number(row.period.slice(5))}月</button></td><td className="fc-number">{row.count}</td><td className="fc-number">{centsText(row.gross)}</td><td className="fc-number">{centsText(row.socialInsurance)}</td><td className="fc-number">{centsText(row.net)}</td><td>{row.count ? `已确认 ${row.confirmed} · 待复核 ${row.review} · 草稿 ${row.draft}` : "未录入"}</td></tr>)}</tbody><tfoot><tr><td>年度合计</td><td className="fc-number">{annualRows.reduce((sum, row) => sum + row.count, 0)}人次</td><td className="fc-number">{centsText(annualTotal.gross)}</td><td className="fc-number">{centsText(annualTotal.socialInsurance)}</td><td className="fc-number">{centsText(annualTotal.net)}</td><td>已保存记录</td></tr></tfoot></table></div> : <>
      <div className="fc-grid fc-grid--4 fc-payroll-summary"><div className="fc-stat">本月人数<strong>{new Set(rows.filter(row => row.employeeId).map(row => row.employeeId)).size}人</strong></div><div className="fc-stat">应发工资（元）<strong>{centsText(total.gross)}</strong></div><div className="fc-stat">实发工资（元）<strong>{centsText(total.net)}</strong></div><div className="fc-stat">确认情况<strong>{records.filter(entry => entry.workflow.status === "confirmed").length}/{records.length}</strong></div></div>
      {edits.length > 0 && <p className="fc-muted">有{edits.length}行未保存；金额仅汇总有效输入。已保存应发 {centsText(savedTotal.gross)} 元。导出仅含已保存记录。</p>}
      {meta.canWrite && <div className="fc-toolbar fc-payroll-entry-tools"><Button size="sm" disabled={disabled} onClick={add}>新增员工工资</Button><Button size="sm" variant="outline" disabled={disabled} onClick={copyPrevious}>复制上月固定工资</Button><span className="fc-muted">支持Tab逐格录入及Excel多行粘贴</span><span className="fc-spacer" /><Button size="sm" disabled={disabled || !edits.length} onClick={() => { void save(edits); }}>{saving ? "正在保存…" : `批量保存${edits.length ? `（${edits.length}行）` : ""}`}</Button></div>}
      <div className="fc-table-wrap" onPaste={paste}><table aria-label="月度工资表"><thead><tr><th>员工</th>{MONEY_COLUMNS.map(column => <th className="fc-number" key={column.field}>{column.label}（元）</th>)}<th className="fc-number">其他（元）</th><th className="fc-number">实发工资（元）</th><th>备注</th><th>状态</th><th>操作</th></tr></thead><tbody>{rows.map(row => {
        const entry = row.id ? active.find(item => item.id === row.id) : undefined; const editable = meta.canWrite && (!entry || entry.workflow.status === "draft"); const pending = edits.some(edit => edit.key === row.key);
        return <Fragment key={row.key}><tr data-payroll-row={row.key}><td>{!row.id && meta.canWrite ? <select aria-label="工资员工" value={row.employeeId} disabled={disabled} onChange={event => { try { update(row, { employeeId: event.target.value, sourceKey: "", commissionSources: undefined }); } catch (caught) { setError(financeError(caught)); } }}><option value="">选择员工</option>{employees.map(employee => <option key={employee.id} value={employee.id} disabled={rows.some(other => other.key !== row.key && other.employeeId === String(employee.id))}>{employee.name}{employee.status !== "active" ? "（非在职）" : ""}</option>)}</select> : employeeName(row)}</td>
          {MONEY_COLUMNS.map(column => <td className="fc-number" key={column.field}>{column.field === "commission" ? <PayrollCommissionDialog row={row} employee={employeeName(row)} editable={editable} disabled={disabled} revision={workspace.revision} onApply={sources => update(row, applyPayrollCommission(row, sources))} onManual={commission => { if (row.commissionSources === undefined) update(row, applyPayrollManualCommission(row, commission)); }} /> : numberInput(row, column.field, column.label, editable)}</td>)}<td className="fc-number"><button type="button" className="fc-payroll-cell-link" aria-label={`${employeeName(row)}其他项目`} disabled={disabled} onClick={() => setOtherKey(row.key)}>{centsText(payrollOtherTotal(row.otherItems))}</button></td><td className="fc-number fc-net-val">{rowNet(row) === null ? "—" : centsText(rowNet(row))}</td><td className="fc-payroll-note-cell">{editable ? <Input aria-label={`${employeeName(row)}工资备注`} className="fc-payroll-note" value={row.note ?? ""} maxLength={2000} disabled={disabled} onChange={event => update(row, { note: event.target.value })} /> : <span>{row.note || "—"}</span>}</td><td>{entry ? <Status workflow={entry.workflow} /> : <span className="fc-status">未保存</span>}{entry && pending && <span className="fc-muted"> · 未保存</span>}</td><td><div className="fc-actions">
            <Button size="sm" variant="outline" disabled={disabled} aria-expanded={expanded.has(row.key)} onClick={() => setExpanded(current => { const next = new Set(current); if (next.has(row.key)) next.delete(row.key); else next.add(row.key); return next; })}>{expanded.has(row.key) ? "收起详情" : "详情"}</Button>
            {entry && <WorkflowActions kind="entry" id={entry.id} workflow={entry.workflow} {...props} busy={disabled || pending} />}
            {entry?.workflow.status === "confirmed" && meta.canWrite && <Button size="sm" variant="outline" disabled={disabled || dirty} onClick={() => setCorrection(entry)}>更正版本</Button>}
            {!entry && <Button size="sm" variant="outline" disabled={disabled} onClick={() => setEdits(current => current.filter(item => item.key !== row.key))}>移除</Button>}
            {entry && pending && <Button size="sm" variant="outline" disabled={disabled} onClick={() => setEdits(current => current.filter(item => item.key !== row.key))}>撤销修改</Button>}
          </div></td></tr>
          {expanded.has(row.key) && <tr className="fc-payroll-details"><td colSpan={10}><div className="fc-fields">{moneyInputToCents(row.tax) > 0 && <p className="fc-note fc-wide">历史个税 {centsText(moneyInputToCents(row.tax))} 元（保留原数据，不可编辑）</p>}<label>公司承担费用（元）{numberInput(row, "employer", "公司承担费用", editable)}</label><label>公司实际支付（元）{numberInput(row, "paid", "公司实际支付", editable)}</label><label>支付日期<Input type="date" aria-label={`${employeeName(row)}支付日期`} value={row.paidDate} disabled={disabled || !editable} onChange={event => update(row, { paidDate: event.target.value })} /></label><label>凭证<Input aria-label={`${employeeName(row)}凭证`} value={row.proof} maxLength={2000} disabled={disabled || !editable} placeholder="未归档，可补充编号或位置" onChange={event => update(row, { proof: event.target.value })} /></label><label className="fc-wide">说明<Input aria-label={`${employeeName(row)}说明`} value={row.description} maxLength={2000} disabled={disabled || !editable} onChange={event => update(row, { description: event.target.value })} /></label></div><p className="fc-muted">公司成本 {(() => { try { return centsText(moneyInputToCents(row.gross) + moneyInputToCents(row.employer) + payrollReimbursement(row.otherItems)); } catch { return "—"; } })()} 元（应发工资 + 雇主费用 + 报销）；实际支付按公司现金口径记录，不等于员工实发。</p>{entry && <p className="fc-muted">版本 v{entry.version} · 来源 {entry.data.sourceKey}{entry.replacesId ? ` · 更正自 ${entry.replacesId}` : ""}{entry.correctionReason ? ` · 更正原因 ${entry.correctionReason}` : ""}</p>}</td></tr>}
        </Fragment>;
      })}</tbody><tfoot><tr><td>本月合计</td><td className="fc-number">{centsText(total.gross - total.commission - currentData.reduce((sum, data) => sum + payrollTaxableOther(data.payrollOtherItems), 0))}</td><td className="fc-number">{centsText(total.commission)}</td><td className="fc-number">{centsText(total.socialInsurance)}</td><td className="fc-number">{centsText(total.personal)}</td><td className="fc-number">{centsText(currentData.reduce((sum, data) => sum + payrollOtherTotal(data.payrollOtherItems), 0))}</td><td className="fc-number">{centsText(total.net)}</td><td colSpan={3}>{rows.length}行</td></tr></tfoot></table>{!rows.length && <p className="fc-muted fc-payroll-empty">本月尚未录入工资</p>}</div>
    </>}
    {otherRow && <PayrollOtherEditor key={otherRow.key} employee={employeeName(otherRow)} items={otherRow.otherItems ?? []} readOnly={!otherEditable} busy={disabled} onDirty={() => setOtherDirty(true)} onClose={() => { setOtherKey(null); setOtherDirty(false); }} onApply={items => update(otherRow, applyPayrollOther(otherRow, items))} />}
    {correction && <EntryEditor year={workspace.year} kinds={["payroll"]} employees={employees} initial={correction.data} title="更正已确认工资" correction busy={disabled} onClose={() => setCorrection(null)} onSave={(data, reason) => send({ type: "entry.correct", id: correction.id, reason, data })} />}
    <Dialog open={importOpen} onOpenChange={open => { if (!open && !disabled) closeImport(); }}><DialogContent className="fc-finance fc-dialog fc-payroll-import"><DialogHeader><DialogTitle>工资Excel导入预览</DialogTitle><DialogDescription>最多2MB、500行。金额单位元，最多两位小数；拒绝公式。全量保存为草稿，不自动确认。</DialogDescription></DialogHeader>
      <Input type="file" aria-label="选择工资Excel文件" accept=".xlsx,.xls" disabled={disabled} onChange={event => { void readFile(event.target.files?.[0]); }} />
      <label htmlFor="fc-payroll-paste">粘贴Excel多行（可带中文表头；无表头兼容旧顺序：员工、应发工资、其中提成、历史个税、个人扣款、实发工资、状态；个人社保请带中文表头）</label><textarea id="fc-payroll-paste" value={pasteText} disabled={disabled || reading} onChange={event => { ++generation.current; setPreview(null); setImportError(null); setPasteText(event.target.value); }} />
      <Button size="sm" variant="outline" disabled={disabled || reading || !pasteText} onClick={() => previewPaste(pasteText)}>校验粘贴并预览</Button>
      {reading && <p role="status">正在读取并校验Excel…</p>}{importError && <p className="fc-error" role="alert">{importError}</p>}
      {preview && <><p>预览{preview.length}行，尚未保存；其中更新草稿{preview.filter(row => row.id).length}行，新增{preview.filter(row => !row.id).length}行。</p><div className="fc-table-wrap"><table aria-label="工资导入预览"><thead><tr><th>月份</th><th>员工</th><th>应发（元）</th><th>提成（元）</th><th>个人社保（元）</th><th>个人扣款（元）</th><th>其他（元）</th><th>实发（元）</th><th>备注</th><th>凭证</th></tr></thead><tbody>{preview.map(row => <tr key={row.key}><td>{row.period}</td><td>{employeeName(row)}</td><td>{row.gross}</td><td>{row.commission}</td><td>{row.socialInsurance ?? "0"}</td><td>{row.personal}</td><td>{centsText(payrollOtherTotal(row.otherItems))}</td><td>{centsText(rowNet(row))}</td><td>{row.note || "—"}</td><td>{row.proof}{moneyInputToCents(row.tax) > 0 && <span className="fc-muted"> · 历史个税 {row.tax} 元</span>}</td></tr>)}</tbody></table></div><p>应发合计 {centsText(payrollTotals(preview.map(row => payrollRowData(row, employees))).gross)} 元 · 实发合计 {centsText(payrollTotals(preview.map(row => payrollRowData(row, employees))).net)} 元</p></>}
      <div className="fc-actions"><Button size="sm" variant="outline" disabled={disabled} onClick={closeImport}>取消</Button><Button size="sm" disabled={disabled || reading || !preview} onClick={() => { if (preview) void save(preview, true); }}>全量保存为草稿</Button></div>
    </DialogContent></Dialog>
  </Card>;
}
