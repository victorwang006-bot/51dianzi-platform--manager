import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { FinanceTemplate } from "@shared/financeEquity";
import { useState } from "react";
import EntryEditor from "./EntryEditor";
import { centsText } from "./input";
import type { FinancePanelProps } from "./ui";

export default function TemplatesPanel({ workspace, meta, send, busy }: FinancePanelProps) {
  const [editing, setEditing] = useState<{ template?: FinanceTemplate } | null>(null);
  const [month, setMonth] = useState(1);
  return <Card className="fc-card"><div className="fc-toolbar"><h2>固定费用模板</h2><span className="fc-muted">服务端保存，不默认填造费用</span><span className="fc-spacer" />{meta.canWrite && <><select aria-label="生成模板月份" value={month} onChange={event => setMonth(Number(event.target.value))}>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{workspace.year}年{index + 1}月</option>)}</select><Button size="sm" variant="outline" disabled={busy || !workspace.store.templates.some(item => item.active)} onClick={() => { void send({ type: "template.generate", month }); }}>生成当月草稿</Button><Button size="sm" disabled={busy} onClick={() => setEditing({})}>新增模板</Button></>}</div>
    <div className="fc-table-wrap"><table><thead><tr><th>模板名称</th><th className="fc-number">月度金额（元）</th><th>来源 / 凭证</th><th>状态</th><th>操作</th></tr></thead><tbody>{workspace.store.templates.map(template => <tr key={template.id}><td>{template.name}<div className="fc-muted">{template.entry.description}</div></td><td className="fc-number">{centsText(template.entry.amountCents)}</td><td>{template.entry.sourceKey} / {template.entry.proof}</td><td>{template.active ? "启用" : "停用"}</td><td>{meta.canWrite && <div className="fc-actions"><Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing({ template })}>编辑</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => { void send({ type: "template.save", id: template.id, name: template.name, entry: template.entry, active: !template.active }); }}>{template.active ? "停用" : "启用"}</Button></div>}</td></tr>)}</tbody></table>{!workspace.store.templates.length && <p className="fc-muted">暂无固定费用模板。可录入房租、物业、通讯、软件服务等真实月度费用；生成单据后仍须逐笔提交复核。</p>}</div>
    {editing && <EntryEditor year={workspace.year} kinds={["expense"]} employees={[]} initial={editing.template?.entry} templateName={editing.template?.name ?? ""} title={editing.template ? "编辑固定费用模板" : "新增固定费用模板"} busy={busy} onClose={() => setEditing(null)} onSave={(entry, _reason, name) => send({ type: "template.save", ...(editing.template ? { id: editing.template.id } : {}), name, entry, active: editing.template?.active ?? true })} />}
  </Card>;
}
