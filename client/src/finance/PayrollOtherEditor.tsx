import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FinancePayrollOtherItem } from "@shared/financeEquity";
import { useState, type FormEvent } from "react";
import { centsInput, financeError, moneyInputToCents } from "./input";

type DraftItem = Omit<FinancePayrollOtherItem, "amountCents"> & { amount: string };
export default function PayrollOtherEditor({ employee, items, readOnly, busy, onClose, onApply, onDirty }: {
  employee: string; items: readonly FinancePayrollOtherItem[]; readOnly: boolean; busy: boolean;
  onClose(): void; onApply(items: FinancePayrollOtherItem[]): void; onDirty(): void;
}) {
  const [draft, setDraft] = useState<DraftItem[]>(() => items.map(item => ({ ...item, amount: centsInput(item.amountCents) })));
  const [error, setError] = useState<string | null>(null);
  function change(id: string, patch: Partial<DraftItem>) { onDirty(); setDraft(current => current.map(item => item.id === id ? { ...item, ...patch } : item)); }
  function submit(event: FormEvent) {
    event.preventDefault(); if (busy || readOnly) return;
    try {
      const result = draft.map(({ amount, ...item }) => {
        if (!item.label.trim()) throw new Error("请填写每项名称");
        if (item.label.trim().length > 2000 || item.note.length > 2000) throw new Error("名称或备注不得超过2000字");
        return { ...item, label: item.label.trim(), amountCents: moneyInputToCents(amount), note: item.note.trim() };
      });
      onApply(result); onClose();
    } catch (caught) { setError(financeError(caught)); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="fc-finance fc-dialog fc-payroll-other-dialog">
    <DialogHeader><DialogTitle>{employee} · 其他项目</DialogTitle><DialogDescription>报销不计入应发工资；奖金、额外工资按差额计入应发。应用后仍需在月表批量保存并双人复核。</DialogDescription></DialogHeader>
    <form onSubmit={submit}>
      <div className="fc-table-wrap"><table aria-label="工资其他项目"><thead><tr><th>分类</th><th>名称</th><th>金额（元）</th><th>项目备注</th><th>操作</th></tr></thead><tbody>{draft.map((item, index) => <tr key={item.id}>
        <td><select aria-label={`其他项目${index + 1}分类`} value={item.kind} disabled={busy || readOnly} onChange={event => change(item.id, { kind: event.target.value as FinancePayrollOtherItem["kind"] })}><option value="reimbursement">报销</option><option value="bonus">奖金</option><option value="extra">额外工资</option></select></td>
        <td><Input aria-label={`其他项目${index + 1}名称`} maxLength={2000} value={item.label} disabled={busy || readOnly} onChange={event => change(item.id, { label: event.target.value })} /></td>
        <td><Input aria-label={`其他项目${index + 1}金额`} inputMode="decimal" value={item.amount} disabled={busy || readOnly} onChange={event => change(item.id, { amount: event.target.value })} /></td>
        <td><Input aria-label={`其他项目${index + 1}备注`} maxLength={2000} value={item.note} disabled={busy || readOnly} onChange={event => change(item.id, { note: event.target.value })} /></td>
        <td>{!readOnly && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { onDirty(); setDraft(current => current.filter(candidate => candidate.id !== item.id)); }}>删除项目{index + 1}</Button>}</td>
      </tr>)}</tbody></table>{!draft.length && <p className="fc-muted fc-payroll-empty">暂无其他项目</p>}</div>
      {!readOnly && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { onDirty(); setDraft(current => [...current, { id: crypto.randomUUID(), kind: "reimbursement", label: "", amount: "", note: "" }]); }}>新增其他项目</Button>}
      {error && <p className="fc-error" role="alert">{error}</p>}
      <div className="fc-actions fc-payroll-dialog-actions"><Button type="button" size="sm" variant="outline" disabled={busy} onClick={onClose}>{readOnly ? "关闭" : "取消"}</Button>{!readOnly && <Button type="submit" size="sm" disabled={busy}>应用其他项目</Button>}</div>
    </form>
  </DialogContent></Dialog>;
}
