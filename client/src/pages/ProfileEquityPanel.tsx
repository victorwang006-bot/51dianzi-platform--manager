import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { centsText, currentFinanceYear, financeError, validFinanceYear } from "@/finance/input";
import { useFinanceQuery } from "@/finance/query";
import "@/finance/finance.css";

export default function ProfileEquityPanel({ prefix, isCurrent, nativeAccount, actorId }: {
  prefix: readonly unknown[]; isCurrent(): boolean; nativeAccount: boolean; actorId?: number;
}) {
  const rpc = trpc.useUtils().client.financeEquity;
  const queryClient = useQueryClient(); const equityPrefix = useMemo(() => [...prefix, "equity-mine"], [prefix]);
  const live = useRef(true); const [year, setYear] = useState(currentFinanceYear); const [epoch, setEpoch] = useState(0);
  const token = `${year}:${epoch}`; const selectionRef = useRef(token); selectionRef.current = token;
  function current() { return live.current && isCurrent() && selectionRef.current === token; }
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; void queryClient.cancelQueries({ queryKey: equityPrefix }); queryClient.removeQueries({ queryKey: equityPrefix }); };
  }, [equityPrefix, queryClient]);
  const mineQuery = useFinanceQuery({ queryKey: [...equityPrefix, year, epoch], enabled: nativeAccount && Number.isSafeInteger(actorId) && validFinanceYear(year), isCurrent: current,
    read: async signal => { const result = await rpc.mine.query({ year }, { signal }); if (result.year !== year || result.actorId !== actorId) throw new Error("个人权益主体或年度不匹配"); return result; } });
  function changeYear(value: string) {
    const next = Number(value); if (!validFinanceYear(next) || next === year) return;
    const nextEpoch = epoch + 1; selectionRef.current = `${next}:${nextEpoch}`;
    void queryClient.cancelQueries({ queryKey: equityPrefix }); queryClient.removeQueries({ queryKey: equityPrefix }); setYear(next); setEpoch(nextEpoch);
  }
  const mine = !mineQuery.isFetching && !mineQuery.isError ? mineQuery.data : undefined;
  return <section className="pc-equity" aria-label="本人权益"><div className="fc-toolbar"><Label htmlFor="pc-equity-year">权益年度</Label><Input id="pc-equity-year" type="number" min={2000} max={2100} value={year} onChange={event => changeYear(event.target.value)} /><span className="fc-muted">仅本人核定权益及发放记录</span><span className="fc-spacer" />{nativeAccount && <Button size="sm" variant="outline" disabled={mineQuery.isFetching} onClick={() => { void mineQuery.refetch(); }}>刷新权益</Button>}</div>
    {!nativeAccount ? <p className="fc-note">权益仅支持真实原生后台员工账号，不支持OAuth虚拟身份。</p> : mineQuery.isFetching || mineQuery.isPending ? <div role="status" aria-label="正在加载本人权益"><Skeleton className="h-8 w-40" /><Skeleton className="h-24 w-full" /></div> : mineQuery.isError ? <p className="fc-error" role="alert">{financeError(mineQuery.error)} <Button size="sm" variant="outline" onClick={() => { void mineQuery.refetch(); }}>重试</Button></p> : mine ? <>
      <Card className="fc-card"><h2>本人年度核定权益</h2><p className="fc-note">{!mine.allocations.length || mine.allocations.every(row => row.stale) ? "待核定：本年度尚无有效本人权益核定，不显示预估分红。" : mine.pending ? "发放待复核：以下已有本人权益核定仍有效，核定不等于已付款。" : "以下为服务端核定的本人权益，核定不等于已付款。"}</p>
        <div className="fc-table-wrap"><table><thead><tr><th>核定版本</th><th className="fc-number">本人业绩（元）</th><th>本人核定比例</th><th className="fc-number">本人税前核定分配（元）</th><th>本人依据 / 状态</th></tr></thead><tbody>{mine.allocations.map(row => <tr key={row.allocationId}><td>分配v{row.version}<div className="fc-muted">财务v{row.financialVersion} · 业绩v{row.performanceVersion}</div></td><td className="fc-number">{centsText(row.performanceCents)}</td><td>{row.sharePercent}%</td><td className="fc-number">{centsText(row.grossCents)}</td><td>{row.evidence}<div className="fc-muted">{row.stale ? "来源变化，待更正核定" : "已核定"}</div></td></tr>)}</tbody></table>{!mine.allocations.length && <p className="fc-muted">待核定</p>}</div>
      </Card>
      <Card className="fc-card"><h2>本人权益发放记录</h2><div className="fc-table-wrap"><table><thead><tr><th>日期 / 核定版本</th><th className="fc-number">税前发放（元）</th><th className="fc-number">代扣税（元）</th><th className="fc-number">实发净额（元）</th><th>状态</th></tr></thead><tbody>{mine.payments.map(row => <tr key={row.id}><td>{row.paidDate}<div className="fc-muted">{row.allocationId}</div></td><td className="fc-number">{centsText(row.grossCents)}</td><td className="fc-number">{centsText(row.taxCents)}</td><td className="fc-number">{row.status === "confirmed" ? centsText(row.netCents) : "待复核"}</td><td>{row.status === "confirmed" ? "已确认发放" : "待复核付款"}</td></tr>)}</tbody></table>{!mine.payments.length && <p className="fc-muted">尚无本人权益发放记录，不以缺失台账补零。</p>}</div></Card>
    </> : <p className="fc-note">暂无可核实的本人权益，待核定。</p>}
  </section>;
}
