import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useState, type FormEvent } from "react";
import { centsInput, financeError, moneyInputToCents } from "./input";
import { TextField, type FinancePanelProps } from "./ui";

export default function PerformanceEditor({ onClose, ...props }: FinancePanelProps & { onClose(): void }) {
  const { workspace, meta, send, busy } = props;
  const previous = workspace.equity.performanceRecords.at(-1);
  const [rows, setRows] = useState(() => (meta.employees ?? []).map(employee => {
    const old = previous?.input.rows.find(row => row.adminUserId === employee.id);
    return { adminUserId: employee.id, name: employee.name, status: employee.status, eligible: old?.eligible ?? false, amount: old ? centsInput(old.performance) : "", evidence: old?.evidence ?? "" };
  }));
  const [description, setDescription] = useState(""); const [proof, setProof] = useState(""); const [reason, setReason] = useState("");
  const [roster, setRoster] = useState(false); const [scope, setScope] = useState(false); const [error, setError] = useState<string | null>(null);
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    try {
      if (!roster || !scope) throw new Error("须确认完整真实员工名单和年度范围");
      if (!rows.length || rows.some(row => !row.evidence.trim())) throw new Error("所有员工须记录参与情况、真实业绩和依据；不参与也须说明");
      if (previous?.workflow.status === "confirmed" && !reason.trim()) throw new Error("已有业绩核定，更正须填写原因");
      const inputRows = rows.map(row => ({ adminUserId: row.adminUserId, eligible: row.eligible, performance: moneyInputToCents(row.amount), evidence: row.evidence.trim() }));
      setError(null);
      if (await send({ type: "performance.save", data: { rows: inputRows, rosterComplete: true, annualScopeConfirmed: true, description: description.trim(), proof: proof.trim(), ...(reason.trim() ? { correctionReason: reason.trim() } : {}) } })) onClose();
    } catch (caught) { setError(financeError(caught)); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="fc-finance fc-dialog" style={{ maxWidth: 940 }}><DialogHeader><DialogTitle>{workspace.year}年员工参与与业绩依据</DialogTitle><DialogDescription>全员真实名单来自meta，不通过旧员工权限模板自动授权。业绩按元输入、整数分提交；核定与利润审核独立。</DialogDescription></DialogHeader><form onSubmit={event => { void save(event); }}><fieldset disabled={busy}>
    <div className="fc-table-wrap"><table><thead><tr><th>真实员工 / 状态</th><th>年度参与</th><th>本人年度业绩（元）</th><th>业绩及参与依据</th></tr></thead><tbody>{rows.map(row => <tr key={row.adminUserId}><td>{row.name} · {row.adminUserId}<div className="fc-muted">{row.status}</div></td><td><input aria-label={`${row.name}年度参与`} type="checkbox" checked={row.eligible} onChange={event => setRows(current => current.map(item => item.adminUserId === row.adminUserId ? { ...item, eligible: event.target.checked } : item))} /></td><td><Input aria-label={`${row.name}年度业绩`} required value={row.amount} onChange={event => setRows(current => current.map(item => item.adminUserId === row.adminUserId ? { ...item, amount: event.target.value } : item))} /></td><td><Input aria-label={`${row.name}业绩依据`} required maxLength={2000} value={row.evidence} onChange={event => setRows(current => current.map(item => item.adminUserId === row.adminUserId ? { ...item, evidence: event.target.value } : item))} /></td></tr>)}</tbody></table></div>
    <p className="fc-note">参与比例由服务端按“本人业绩 / 全部参与员工总业绩”核定；页面不自行计算权益份额，未核定不补假数字。</p>
    <div className="fc-fields"><TextField id="fc-performance-description" label="年度范围与参与说明" value={description} onChange={setDescription} /><TextField id="fc-performance-proof" label="业绩汇总凭证" value={proof} onChange={setProof} /><TextField id="fc-performance-correction" label="更正原因" required={previous?.workflow.status === "confirmed"} value={reason} onChange={setReason} /></div>
    <label className="fc-actions"><input type="checkbox" checked={roster} onChange={event => setRoster(event.target.checked)} />已核对完整员工名单（含不参与和非在职员工的年度依据）</label>
    <label className="fc-actions"><input type="checkbox" checked={scope} onChange={event => setScope(event.target.checked)} />年度范围和全员参与口径已确认</label>
  </fieldset>{error && <p className="fc-error" role="alert">{error}</p>}<div className="fc-actions"><Button type="button" size="sm" variant="outline" disabled={busy} onClick={onClose}>取消</Button><Button size="sm" type="submit" disabled={busy}>保存业绩核定草稿</Button></div></form></DialogContent></Dialog>;
}
