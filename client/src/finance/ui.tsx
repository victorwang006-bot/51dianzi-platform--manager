import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { FinanceEquityAction, FinanceEquityMeta, FinanceEquityWorkspace, FinanceWorkflow } from "@shared/financeEquity";
import type { ReactNode } from "react";

export type FinanceActionSender = (action: FinanceEquityAction) => Promise<boolean>;
export type FinancePanelProps = {
  workspace: FinanceEquityWorkspace; meta: FinanceEquityMeta; send: FinanceActionSender; busy: boolean;
  onReturn(action: (reason: string) => FinanceEquityAction): void;
};
export type WorkflowKind = "entry" | "year" | "performance" | "allocation" | "payment";
export const WORKFLOW_LABEL = { draft: "草稿", review: "待复核", confirmed: "已确认" } as const;

export function Field({ label, id, children, wide = false }: { label: string; id: string; children: ReactNode; wide?: boolean }) {
  return <div className={`fc-field${wide ? " fc-wide" : ""}`}><Label htmlFor={id}>{label}</Label>{children}</div>;
}
export function TextField({ id, label, value, onChange, required = true, maxLength = 2000, disabled = false }: {
  id: string; label: string; value: string; onChange(value: string): void; required?: boolean; maxLength?: number; disabled?: boolean;
}) {
  return <Field id={id} label={label}><Input id={id} value={value} onChange={event => onChange(event.target.value)} required={required} maxLength={maxLength} disabled={disabled} /></Field>;
}
export function Status({ workflow, stale = false }: { workflow: FinanceWorkflow; stale?: boolean }) {
  return <><span className="fc-status">{WORKFLOW_LABEL[workflow.status]}{stale ? " · 来源已变化" : ""}</span>{workflow.returnReason && <div className="fc-muted">退回：{workflow.returnReason}</div>}</>;
}
function workflowAction(kind: WorkflowKind, intent: "submit" | "approve" | "return", id: string, reason = ""): FinanceEquityAction {
  switch (kind) {
    case "entry": return intent === "return" ? { type: "entry.return", id, reason } : intent === "submit" ? { type: "entry.submit", id } : { type: "entry.approve", id };
    case "year": return intent === "return" ? { type: "year.return", id, reason } : intent === "submit" ? { type: "year.submit", id } : { type: "year.approve", id };
    case "performance": return intent === "return" ? { type: "performance.return", id, reason } : intent === "submit" ? { type: "performance.submit", id } : { type: "performance.approve", id };
    case "allocation": return intent === "return" ? { type: "allocation.return", id, reason } : intent === "submit" ? { type: "allocation.submit", id } : { type: "allocation.approve", id };
    case "payment": return intent === "return" ? { type: "payment.return", id, reason } : intent === "submit" ? { type: "payment.submit", id } : { type: "payment.approve", id };
  }
}
export function WorkflowActions({ kind, id, workflow, meta, busy, send, onReturn }: {
  kind: WorkflowKind; id: string; workflow: FinanceWorkflow; meta: FinanceEquityMeta; busy: boolean;
  send: FinanceActionSender; onReturn(action: (reason: string) => FinanceEquityAction): void;
}) {
  return <div className="fc-actions">
    {workflow.status === "draft" && meta.canWrite && <Button size="sm" variant="outline" disabled={busy} onClick={() => { void send(workflowAction(kind, "submit", id)); }}>提交复核</Button>}
    {workflow.status === "review" && meta.canReview && <>
      <Button size="sm" disabled={busy} onClick={() => { void send(workflowAction(kind, "approve", id)); }}>确认</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => onReturn(reason => workflowAction(kind, "return", id, reason))}>退回</Button>
    </>}
  </div>;
}
