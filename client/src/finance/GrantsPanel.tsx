import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { FinanceEquityMeta } from "@shared/financeEquity";
import { useState, type FormEvent } from "react";

export default function GrantsPanel({ meta, busy, grant }: {
  meta: FinanceEquityMeta; busy: boolean; grant(adminUserId: number, canWrite: boolean, canReview: boolean): Promise<boolean>;
}) {
  const [employeeId, setEmployeeId] = useState(""); const [write, setWrite] = useState(false); const [review, setReview] = useState(false);
  if (!meta.isSuper) return null;
  const employees = meta.employees ?? [];
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    const employee = employees.find(item => String(item.id) === employeeId);
    if (employee && await grant(employee.id, write, review)) { setEmployeeId(""); setWrite(false); setReview(false); }
  }
  return <Card className="fc-card"><h2>财务独立经办 / 复核委派</h2><p className="fc-note">仅超级管理员可委派，写入独立finance_equity_grants。不会修改旧RBAC、员工权限模板或自动授权现有员工；取消两项即可撤销该员工财务管理权限。</p><form onSubmit={event => { void save(event); }} className="fc-toolbar"><select aria-label="委派真实员工" required disabled={busy} value={employeeId} onChange={event => {
    const id = event.target.value; setEmployeeId(id); const existing = meta.grants?.find(item => String(item.adminUserId) === id); setWrite(existing?.canWrite ?? false); setReview(existing?.canReview ?? false);
  }}><option value="">选择真实在职员工</option>{employees.filter(item => item.status === "active").map(employee => <option key={employee.id} value={employee.id}>{employee.name} · {employee.id}</option>)}</select><label className="fc-actions"><input type="checkbox" disabled={busy} checked={write} onChange={event => setWrite(event.target.checked)} />财务经办</label><label className="fc-actions"><input type="checkbox" disabled={busy} checked={review} onChange={event => setReview(event.target.checked)} />财务复核</label><Button size="sm" type="submit" disabled={busy || !employeeId || meta.grantsRevision === undefined}>保存独立委派</Button></form><div className="fc-table-wrap"><table><thead><tr><th>员工</th><th>经办</th><th>复核</th></tr></thead><tbody>{meta.grants?.map(item => <tr key={item.adminUserId}><td>{employees.find(employee => employee.id === item.adminUserId)?.name ?? item.adminUserId}</td><td>{item.canWrite ? "有" : "无"}</td><td>{item.canReview ? "有" : "无"}</td></tr>)}</tbody></table>{!meta.grants?.length && <p className="fc-muted">暂无独立委派记录，不自动授权员工。</p>}</div></Card>;
}
