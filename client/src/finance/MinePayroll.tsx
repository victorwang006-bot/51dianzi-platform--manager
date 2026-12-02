import { Card } from "@/components/ui/card";
import type { FinanceEquityMine } from "@shared/financeEquity";
import { centsText } from "./input";

export default function MinePayroll({ mine }: { mine: FinanceEquityMine }) {
  return <Card className="fc-card"><h2>本人已确认工资</h2><p className="fc-note">仅展示服务端确认的本人工资。净工资 = gross（含提成）−个人所得税−个人扣款，提成不再重复扣减。</p><div className="fc-table-wrap"><table><thead><tr><th>月份</th><th className="fc-number">税前gross（元）</th><th className="fc-number">其中提成（元）</th><th className="fc-number">个税（元）</th><th className="fc-number">个人扣款（元）</th><th className="fc-number">本人净工资（元）</th><th>付款日期</th></tr></thead><tbody>{mine.payroll.map(row => <tr key={row.id}><td>{row.period}</td><td className="fc-number">{centsText(row.grossCents)}</td><td className="fc-number">{centsText(row.commissionCents)}</td><td className="fc-number">{centsText(row.taxCents)}</td><td className="fc-number">{centsText(row.personalDeductionsCents)}</td><td className="fc-number">{centsText(row.netCents)}</td><td>{row.paidDate ?? "未记录实际付款"}</td></tr>)}</tbody></table>{!mine.payroll.length && <p className="fc-muted">本年度暂无已确认本人工资，不以草稿或缺失数据补零。</p>}</div></Card>;
}
