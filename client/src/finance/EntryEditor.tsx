import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DEFAULT_PERSONAL_SOCIAL_INSURANCE_CENTS, financeEntryInputSchema, type FinanceEmployee, type FinanceEntryInput } from "@shared/financeEquity";
import { useState, type FormEvent } from "react";
import { ENTRY_LABELS } from "./csv";
import { centsInput, financeError, moneyInputToCents } from "./input";
import { applyPayrollFixedSalary, newPayrollRow, payrollFixedSalary, payrollOtherTotal, payrollReimbursement } from "./payroll";
import { Field, TextField } from "./ui";

export default function EntryEditor({ year, kinds, employees, initial, title, busy, correction = false, templateName, onClose, onSave }: {
  year: number; kinds: readonly FinanceEntryInput["kind"][]; employees: readonly FinanceEmployee[];
  initial?: FinanceEntryInput; title: string; busy: boolean; correction?: boolean; templateName?: string;
  onClose(): void; onSave(data: FinanceEntryInput, reason: string, name: string): Promise<boolean>;
}) {
  const [kind, setKind] = useState<FinanceEntryInput["kind"]>(initial?.kind ?? kinds[0]);
  const [period, setPeriod] = useState(initial?.period ?? `${year}-01`);
  const [amount, setAmount] = useState(initial ? centsInput(initial.amountCents) : "");
  const [paidAmount, setPaidAmount] = useState(initial ? centsInput(initial.paidCents) : "0");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [proof, setProof] = useState(initial?.proof ?? "");
  const [sourceKey, setSourceKey] = useState(initial?.sourceKey ?? "");
  const [paidDate, setPaidDate] = useState(initial?.paidDate ?? "");
  const [employee, setEmployee] = useState(initial?.beneficiaryId ? String(initial.beneficiaryId) : "");
  const [payrollSeed] = useState(() => newPayrollRow(initial?.period ?? `${year}-01`));
  const [fixedSalary, setFixedSalary] = useState(() => payrollFixedSalary({
    ...payrollSeed,
    gross: initial?.grossCents !== undefined ? centsInput(initial.grossCents) : "",
    commission: centsInput(initial?.commissionCents ?? 0),
    otherItems: initial?.payrollOtherItems,
  }));
  const [commission, setCommission] = useState(initial?.commissionCents !== undefined ? centsInput(initial.commissionCents) : "");
  const [employer, setEmployer] = useState(initial?.employerCostCents !== undefined ? centsInput(initial.employerCostCents) : "");
  const [socialInsurance, setSocialInsurance] = useState<string | undefined>(
    initial ? (initial.personalSocialInsuranceCents !== undefined ? centsInput(initial.personalSocialInsuranceCents) : undefined) : centsInput(DEFAULT_PERSONAL_SOCIAL_INSURANCE_CENTS),
  );
  const [personal, setPersonal] = useState(initial?.personalDeductionsCents !== undefined ? centsInput(initial.personalDeductionsCents) : "");
  const [payrollNote, setPayrollNote] = useState(initial?.payrollNote ?? "");
  const linkedCommission = initial?.payrollCommissionSources !== undefined;
  const [reason, setReason] = useState(""); const [name, setName] = useState(templateName ?? "");
  const [error, setError] = useState<string | null>(null);
  const isTemplate = templateName !== undefined;
  function computePayrollAmounts() {
    moneyInputToCents(fixedSalary); moneyInputToCents(commission);
    const next = applyPayrollFixedSalary({ ...payrollSeed, commission, otherItems: initial?.payrollOtherItems }, fixedSalary);
    const grossCents = moneyInputToCents(next.gross);
    return { grossCents, amountCents: grossCents + moneyInputToCents(employer) + payrollReimbursement(initial?.payrollOtherItems) };
  }
  let payrollCostDisplay = "";
  if (kind === "payroll") {
    try { payrollCostDisplay = centsInput(computePayrollAmounts().amountCents); } catch {}
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    try {
      if (!period.startsWith(`${year}-`)) throw new Error("单据月份须属于当前年度");
      if (correction && !reason.trim()) throw new Error("更正须填写原因，原确认单据保留");
      const base: FinanceEntryInput = { kind, period, amountCents: kind === "payroll" ? computePayrollAmounts().amountCents : moneyInputToCents(amount), paidCents: moneyInputToCents(paidAmount), description: description.trim(), proof: proof.trim(), sourceKey, ...(paidDate ? { paidDate } : {}) };
      let data = base;
      if (kind === "payroll") {
        const beneficiary = employees.find(item => String(item.id) === employee);
        if (!beneficiary) throw new Error("请选择真实员工");
        if (linkedCommission && (moneyInputToCents(commission) !== initial?.commissionCents || beneficiary.id !== initial?.beneficiaryId || period !== initial?.period)) throw new Error("关联提成的员工、月份及金额不能手工更换，请返回月表核对来源");
        if (payrollNote.length > 2000) throw new Error("工资备注不得超过2000字");
        data = { ...base, beneficiaryId: beneficiary.id, grossCents: computePayrollAmounts().grossCents, commissionCents: moneyInputToCents(commission), employerCostCents: moneyInputToCents(employer), personalDeductionsCents: moneyInputToCents(personal),
          ...(!initial || initial.taxCents !== undefined ? { taxCents: initial?.taxCents ?? 0 } : {}),
          ...(socialInsurance !== undefined ? { personalSocialInsuranceCents: moneyInputToCents(socialInsurance) } : {}),
          ...(initial?.payrollOtherItems !== undefined ? { payrollOtherItems: initial.payrollOtherItems } : {}),
          ...(initial?.payrollCommissionSources !== undefined ? { payrollCommissionSources: initial.payrollCommissionSources } : {}),
          ...(initial?.payrollNote !== undefined || payrollNote ? { payrollNote } : {}) };
        const parsed = financeEntryInputSchema.safeParse(data);
        if (!parsed.success) throw new Error(parsed.error.issues.map(issue => issue.message).join("；"));
        data = parsed.data;
      }
      setError(null);
      if (await onSave(data, reason.trim(), name.trim())) onClose();
    } catch (caught) { setError(financeError(caught)); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="fc-finance fc-dialog">
    <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>人民币元录入，严格转换为整数分提交；保存为草稿，需提交并由另一名复核人确认。</DialogDescription></DialogHeader>
    <form onSubmit={event => { void submit(event); }}><fieldset disabled={busy} className="fc-fields">
      {isTemplate && <TextField id="fc-template-name" label="固定费用模板名称" maxLength={128} value={name} onChange={setName} />}
      <Field id="fc-entry-kind" label="单据类型"><select id="fc-entry-kind" value={kind} onChange={event => {
        const next = kinds.find(candidate => candidate === event.target.value); if (next) setKind(next);
      }}>{kinds.map(item => <option key={item} value={item}>{ENTRY_LABELS[item]}</option>)}</select></Field>
      <Field id="fc-entry-period" label={isTemplate ? "模板归属月份（生成时按选择月份替换）" : "归属月份"}><Input id="fc-entry-period" type="month" required min={`${year}-01`} max={`${year}-12`} value={period} disabled={kind === "payroll" && linkedCommission} onChange={event => setPeriod(event.target.value)} /></Field>
      {kind === "payroll"
        ? <Field id="fc-entry-amount" label="公司工资成本（应发工资＋雇主费用＋报销）"><Input id="fc-entry-amount" value={payrollCostDisplay} readOnly /></Field>
        : <TextField id="fc-entry-amount" label="金额（元）" value={amount} onChange={setAmount} />}
      <TextField id="fc-entry-source" label="唯一来源编号" value={sourceKey} maxLength={80} onChange={setSourceKey} />
      <TextField id="fc-entry-description" label="业务说明 / 费用分类" value={description} onChange={setDescription} />
      <TextField id="fc-entry-proof" label="凭证编号或归档位置" value={proof} onChange={setProof} />
      <TextField id="fc-entry-paid" label="实际公司收付款金额（元；未收付填0）" value={paidAmount} onChange={setPaidAmount} />
      <Field id="fc-entry-date" label="实际支付日期（可选）"><Input id="fc-entry-date" type="date" value={paidDate} onChange={event => setPaidDate(event.target.value)} /></Field>
      {kind === "payroll" && <>
        <Field id="fc-entry-employee" label="工资归属员工"><select id="fc-entry-employee" required value={employee} disabled={linkedCommission} onChange={event => setEmployee(event.target.value)}><option value="">选择真实员工</option>{employees.map(item => <option key={item.id} value={item.id}>{item.name} · {item.id} · {item.status}</option>)}</select></Field>
        <TextField id="fc-entry-gross" label="固定工资（元）" value={fixedSalary} onChange={setFixedSalary} />
        <TextField id="fc-entry-commission" label="提成（元）" value={commission} disabled={linkedCommission} onChange={value => { if (!linkedCommission) setCommission(value); }} />
        <TextField id="fc-entry-employer" label="雇主承担成本" value={employer} onChange={setEmployer} />
        <TextField id="fc-entry-social-insurance" label="个人社保（元）" value={socialInsurance ?? "0"} onChange={setSocialInsurance} />
        <TextField id="fc-entry-personal" label="个人扣款（元）" value={personal} onChange={setPersonal} />
        {!!initial?.taxCents && <p className="fc-note fc-wide">历史个税 {centsInput(initial.taxCents)} 元（保留原数据，不可编辑）</p>}
        <TextField id="fc-entry-payroll-note" label="工资备注" required={false} maxLength={2000} value={payrollNote} onChange={setPayrollNote} />
        {initial?.payrollOtherItems !== undefined && <p className="fc-note fc-wide">其他项目合计 {centsInput(payrollOtherTotal(initial.payrollOtherItems))} 元，其中报销 {centsInput(payrollReimbursement(initial.payrollOtherItems))} 元。更正保留原项目明细。</p>}
        {linkedCommission && <p className="fc-note fc-wide">已关联订单提成 {initial?.payrollCommissionSources?.length ?? 0} 项；此处只读保留原来源。先保存更正草稿，再返回工资月表核对或应用新来源，提交复核前须重新验证。</p>}
        <p className="fc-note fc-wide">实发 = 固定工资 ＋ 提成 ＋ 工资性其他 ＋ 报销 − 个人社保 − 个人扣款{initial?.taxCents ? " − 历史个税" : ""}；公司成本自动计算，保存时仍由服务端校验。</p>
      </>}
      {["asset", "deposit", "prepayment"].includes(kind) && <p className="fc-note fc-wide">资产购置、押金及预付款不直接冲减年度利润；折旧、摊销或实际费用应以有凭证的费用单据另行核实。</p>}
      {correction && <TextField id="fc-entry-reason" label="更正原因（生成独立版本，保留原单据）" value={reason} onChange={setReason} />}
    </fieldset>{error && <p className="fc-error" role="alert">{error}</p>}<div className="fc-actions" style={{ marginTop: 12 }}><Button type="button" size="sm" variant="outline" disabled={busy} onClick={onClose}>取消</Button><Button type="submit" size="sm" disabled={busy}>保存草稿</Button></div></form>
  </DialogContent></Dialog>;
}
