import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FinancePayment } from "@shared/financeEquity";
import { useState, type FormEvent } from "react";
import { centsInput, centsText, financeError, moneyInputToCents } from "./input";
import { Field, TextField, type FinancePanelProps } from "./ui";

export default function PaymentEditor({ payment, onClose, ...props }: FinancePanelProps & { payment?: FinancePayment; onClose(): void }) {
  const { workspace, send, busy } = props;
  const allocations = workspace.equity.allocationRecords.filter(record => record.workflow.status === "confirmed" && !record.stale);
  const [allocationId, setAllocationId] = useState(payment?.data.allocationId ?? "");
  const [employeeId, setEmployeeId] = useState(payment ? String(payment.data.adminUserId) : "");
  const [gross, setGross] = useState(payment ? centsInput(payment.data.grossCents) : "");
  const [tax, setTax] = useState(payment ? centsInput(payment.data.taxCents) : "");
  const [date, setDate] = useState(payment?.data.paidDate ?? "");
  const [source, setSource] = useState(payment?.data.sourceKey ?? "");
  const [description, setDescription] = useState(payment?.data.description ?? ""); const [proof, setProof] = useState(payment?.data.proof ?? "");
  const [error, setError] = useState<string | null>(null);
  const allocation = allocations.find(record => record.id === allocationId);
  const employee = allocation?.snapshot.rows.find(row => String(row.adminUserId) === employeeId);
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    try {
      if (!allocation || !employee) throw new Error("请选择有效已核定分配版本与真实受益员工");
      setError(null);
      if (await send({ type: "payment.save", ...(payment ? { id: payment.id } : {}), data: { allocationId: allocation.id, adminUserId: employee.adminUserId, grossCents: moneyInputToCents(gross), taxCents: moneyInputToCents(tax), paidDate: date, sourceKey: source, description: description.trim(), proof: proof.trim() } })) onClose();
    } catch (caught) { setError(financeError(caught)); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="fc-finance fc-dialog"><DialogHeader><DialogTitle>权益发放单据</DialogTitle><DialogDescription>付款须引用独立已核定版本。实发与代扣税由服务端校验，保存草稿后提交复核；不与工资或利润重复扣减。</DialogDescription></DialogHeader><form onSubmit={event => { void save(event); }}><fieldset className="fc-fields" disabled={busy}>
    <Field id="fc-payment-allocation" label="已核定分配版本"><select id="fc-payment-allocation" required value={allocationId} onChange={event => { setAllocationId(event.target.value); setEmployeeId(""); }}><option value="">选择分配版本</option>{allocations.map(record => <option key={record.id} value={record.id}>v{record.version} · {record.id}</option>)}</select></Field>
    <Field id="fc-payment-employee" label="受益员工"><select id="fc-payment-employee" required value={employeeId} onChange={event => setEmployeeId(event.target.value)}><option value="">选择受益员工</option>{allocation?.snapshot.rows.filter(row => row.eligible).map(row => <option key={row.adminUserId} value={row.adminUserId}>{row.name} · {row.adminUserId}</option>)}</select></Field>
    {employee && <p className="fc-muted fc-wide">该版本核定应分配：{centsText(employee.grossCents)}元。服务端校验累计付款，页面不自行核定剩余额。</p>}
    <TextField id="fc-payment-gross" label="本笔发放税前金额（元）" value={gross} onChange={setGross} /><TextField id="fc-payment-tax" label="本笔代扣税（元）" value={tax} onChange={setTax} />
    <Field id="fc-payment-date" label="实际支付日期"><Input id="fc-payment-date" type="date" required value={date} onChange={event => setDate(event.target.value)} /></Field>
    <TextField id="fc-payment-source" label="唯一付款来源编号" value={source} maxLength={80} onChange={setSource} /><TextField id="fc-payment-description" label="发放说明" value={description} onChange={setDescription} /><TextField id="fc-payment-proof" label="支付凭证编号或归档位置" value={proof} onChange={setProof} />
  </fieldset>{error && <p className="fc-error" role="alert">{error}</p>}<div className="fc-actions"><Button type="button" size="sm" variant="outline" disabled={busy} onClick={onClose}>取消</Button><Button type="submit" size="sm" disabled={busy}>保存发放草稿</Button></div></form></DialogContent></Dialog>;
}
