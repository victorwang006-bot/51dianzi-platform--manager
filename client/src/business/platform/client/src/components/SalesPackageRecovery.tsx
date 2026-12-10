import * as React from "react";
import type { SalesOrderPackageRecoverySummary } from "../../../shared/inboundPackagePricing";
import { __sv2_micro, __sv2_money } from "../lib/businessSalesOrderMoney";
import "./SalesPackageRecovery.css";

/** Only mounted in order details; no pricing badges are added to lists. */
export function SalesPackageRecovery({ recovery }: { recovery?: SalesOrderPackageRecoverySummary | null }) {
  if (!recovery || !Array.isArray(recovery.pools) || !recovery.pools.length) return null;
  return <section className="aui-data-panel __sv2_card sales-package-recovery" aria-label="打包采购回本进度">
    <div className="__sv2_heading"><strong>回本进度</strong></div>
    <p className="__sv2_muted">按银行 / 现金实际收款累计回本，月结登记不计入。</p>
    {recovery.pools.map(pool => {
      const total = __sv2_micro(pool.packageTotalCost);
      const collected = __sv2_micro(pool.cumulativeCollectedAfter);
      const percentage = total > 0n ? Number((collected > total ? total : collected < 0n ? 0n : collected) * 10000n / total) / 100 : 0;
      return <article key={pool.poolId} className="sales-package-pool">
        <div className="sales-package-pool-heading"><b>{pool.poolCode}</b><span>{pool.brokenEven ? "已回本" : "回本中"}</span></div>
        <div className="__sv2_kv"><span>整批成本</span><b>{__sv2_money(total)}</b></div>
        <div className="__sv2_kv"><span>累计实收</span><b>{__sv2_money(collected)}</b></div>
        <div className="sales-package-progress" role="progressbar" aria-label={`${pool.poolCode}回本进度`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage} aria-valuetext={pool.brokenEven ? "已回本" : `已回本 ${percentage}%`}><i style={{ width: `${percentage}%` }} /></div>
        <div className="__sv2_kv"><span>距回本还差</span><b>{__sv2_money(__sv2_micro(pool.remainingToBreakEven))}</b></div>
        <div className="__sv2_kv"><span>本单实收</span><b>{__sv2_money(__sv2_micro(pool.orderCollectedForPool))}</b></div>
        <div className="__sv2_kv"><span>本单打包差价</span><b>{__sv2_money(__sv2_micro(pool.orderPackageMargin))}</b></div>
      </article>;
    })}
    <p className="__sv2_muted">未回本前打包部分差价为 0；超过整批成本的实际收款计入打包差价。</p>
  </section>;
}
