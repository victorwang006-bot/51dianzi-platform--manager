import {
  formatWorkDaysHundredths,
  type FinanceMyPayroll,
  type FinanceMyPayrollRecord,
} from "@shared/financeEquity";
import { trpc } from "@/lib/trpc";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useProfileBusinessQuery } from "./profileBusinessQuery";

const STATUS_LABELS: Record<FinanceMyPayrollRecord["status"], string> = {
  draft: "草稿",
  review: "待复核",
  confirmed: "已确认",
};

const OTHER_KIND_LABELS: Record<"reimbursement" | "bonus" | "extra", string> = {
  reimbursement: "报销",
  bonus: "奖金",
  extra: "额外工资",
};

function formatPayrollYuan(cents: number, masked: boolean, negative = false): string {
  if (masked) return "¥****";
  const absYuan = (Math.abs(cents) / 100).toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (cents < 0 || (negative && cents > 0)) return `-¥${absYuan}`;
  return `¥${absYuan}`;
}

function parseMonthYear(month: string): number | null {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const year = Number(month.slice(0, 4));
  return Number.isSafeInteger(year) && year >= 2000 && year <= 2100 ? year : null;
}

export interface ProfilePayrollStripProps {
  month: string;
  refreshRevision: number;
  prefix: readonly unknown[];
  isCurrent(): boolean;
  nativeAccount?: boolean;
  actorId?: number;
}

export function ProfilePayrollStrip({
  month,
  refreshRevision,
  prefix,
  isCurrent,
  nativeAccount,
  actorId,
}: ProfilePayrollStripProps) {
  const resolvedNative = Boolean(nativeAccount);
  const resolvedActorId = actorId;
  const year = parseMonthYear(month);
  const rpc = trpc.useUtils().client.financeEquity as {
    myPayroll?: {
      query(input: { year: number }, opts?: { signal?: AbortSignal }): Promise<FinanceMyPayroll>;
    };
  };
  const queryClient = useQueryClient();
  const payrollPrefix = useMemo(() => [...prefix, "payroll-mine"], [prefix]);
  const live = useRef(true);
  const [masked, setMasked] = useState(false);
  const [detailModal, setDetailModal] = useState<"commission" | "other" | null>(null);

  const selectionToken = `${year ?? "invalid"}:${refreshRevision}`;
  const selectionRef = useRef(selectionToken);
  selectionRef.current = selectionToken;

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      void queryClient.cancelQueries({ queryKey: payrollPrefix });
      queryClient.removeQueries({ queryKey: payrollPrefix });
    };
  }, [payrollPrefix, queryClient]);

  useEffect(() => {
    setDetailModal(null);
  }, [month]);

  useEffect(() => {
    if (!detailModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDetailModal(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detailModal]);

  const canQuery =
    resolvedNative &&
    typeof resolvedActorId === "number" &&
    Number.isSafeInteger(resolvedActorId) &&
    year !== null &&
    typeof rpc?.myPayroll?.query === "function";

  const payrollQuery = useProfileBusinessQuery<FinanceMyPayroll>({
    queryKey: [...payrollPrefix, year, refreshRevision],
    enabled: canQuery,
    isCurrent: () => live.current && isCurrent() && selectionRef.current === selectionToken,
    read: async signal => {
      const result = await rpc.myPayroll!.query({ year: year! }, { signal });
      if (result.year !== year || result.actorId !== resolvedActorId) {
        throw new Error("个人工资主体或年度不匹配");
      }
      return result;
    },
  });

  if (!resolvedNative || year === null || typeof rpc?.myPayroll?.query !== "function") {
    return null;
  }

  const loading = payrollQuery.isFetching || payrollQuery.isPending;
  const record = !loading && !payrollQuery.isError
    ? payrollQuery.data?.records.find(item => item.period === month) ?? null
    : null;

  if (payrollQuery.isError) {
    return (
      <div className="pc-kpi-strip pc-kpi-strip--payroll-empty" role="region" aria-label="当月工资情况">
        <span className="pc-kpi-label">
          本月工资（{month}）加载失败，不影响下方业绩查看。
        </span>
        <button
          type="button"
          className="pc-payroll-mask-btn"
          onClick={() => { void payrollQuery.refetch(); }}
        >
          重试
        </button>
      </div>
    );
  }

  if (!loading && !record) {
    return (
      <div className="pc-kpi-strip pc-kpi-strip--payroll-empty" role="region" aria-label="当月工资情况">
        <span className="pc-kpi-label">
          本月工资（{month}）：财务暂未录入本人有效工资记录
        </span>
        <span className="pc-kpi-sub">同步自财务中心 · 工资记录（仅本人只读）</span>
      </div>
    );
  }

  const statusText = record ? STATUS_LABELS[record.status] : "读取中";
  const hasCommSources = Boolean(record && record.commissionLinked && record.commissionSources.length > 0);
  const hasOtherItems = Boolean(record && record.otherItems.length > 0);

  return (
    <>
      <div className="pc-kpi-strip pc-kpi-strip--payroll" role="region" aria-label="当月工资情况">
        <div className="pc-kpi-cell">
          <span className="pc-kpi-label">固定工资</span>
          <strong className="pc-kpi-value">
            {record ? formatPayrollYuan(record.fixedCents, masked) : "…"}
          </strong>
          <small className="pc-kpi-sub">
            {!record
              ? "读取中"
              : record.expectedWorkDaysHundredths !== undefined &&
                  record.actualWorkDaysHundredths !== undefined
                ? `出勤 ${formatWorkDaysHundredths(record.actualWorkDaysHundredths)}/${formatWorkDaysHundredths(record.expectedWorkDaysHundredths)}天 · ${statusText}`
                : `${month} · ${statusText}`}
          </small>
        </div>

        <div className="pc-kpi-cell">
          <div className="pc-kpi-head">
            <span className="pc-kpi-label">提成</span>
            {record && (
              <span className={record.commissionLinked ? "pc-kpi-badge-linked" : "pc-kpi-badge-pending"}>
                {record.commissionLinked ? "已关联" : "待核对"}
              </span>
            )}
          </div>
          {hasCommSources && record ? (
            <button
              type="button"
              className="pc-kpi-value pc-kpi-value--primary pc-kpi-value-btn"
              onClick={() => setDetailModal("commission")}
              title="点击只读查看已关联的提成来源订单"
            >
              {formatPayrollYuan(record.commissionCents, masked)}
            </button>
          ) : (
            <strong className={`pc-kpi-value${record && record.commissionCents > 0 ? " pc-kpi-value--primary" : ""}`}>
              {record ? formatPayrollYuan(record.commissionCents, masked) : "…"}
            </strong>
          )}
          <small className="pc-kpi-sub">
            {!record
              ? "读取中"
              : hasCommSources
                ? `${record.commissionSources.length} 笔关联 · 查看来源`
                : record.commissionLinked
                  ? "已关联"
                  : "待财务核对"}
          </small>
        </div>

        <div className="pc-kpi-cell">
          <span className="pc-kpi-label">个人社保</span>
          <strong className="pc-kpi-value">
            {record ? formatPayrollYuan(record.personalSocialInsuranceCents, masked, true) : "…"}
          </strong>
          <small className="pc-kpi-sub">
            {record ? "个人承担" : "读取中"}
          </small>
        </div>

        <div className="pc-kpi-cell">
          <span className="pc-kpi-label">个人扣款</span>
          <strong className="pc-kpi-value">
            {record ? formatPayrollYuan(record.personalDeductionsCents, masked, true) : "…"}
          </strong>
          <small className="pc-kpi-sub">
            {!record
              ? "读取中"
              : record.taxCents > 0
                ? `另含历史个税 ${formatPayrollYuan(record.taxCents, masked)}`
                : "扣款项"}
          </small>
        </div>

        <div className="pc-kpi-cell">
          <span className="pc-kpi-label">其他</span>
          {hasOtherItems && record ? (
            <button
              type="button"
              className="pc-kpi-value pc-kpi-value--primary pc-kpi-value-btn"
              onClick={() => setDetailModal("other")}
              title="点击只读查看其他项明细"
            >
              {formatPayrollYuan(record.otherTotalCents, masked)}
            </button>
          ) : (
            <strong className="pc-kpi-value">
              {record ? formatPayrollYuan(record.otherTotalCents, masked) : "…"}
            </strong>
          )}
          <small className="pc-kpi-sub">
            {!record
              ? "读取中"
              : hasOtherItems
                ? `${record.otherItems.length} 项 · 查看明细`
                : "无其他项"}
          </small>
        </div>

        <div className="pc-kpi-cell pc-kpi-cell--help">
          <div className="pc-kpi-head">
            <span className="pc-kpi-label">实发工资</span>
            {record && (
              <button
                type="button"
                className="pc-payroll-mask-btn"
                aria-pressed={masked}
                onClick={() => setMasked(prev => !prev)}
                title={masked ? "显示工资金额" : "隐藏工资金额"}
              >
                {masked ? "显示" : "隐藏"}
              </button>
            )}
          </div>
          <strong className="pc-kpi-value pc-kpi-value--primary">
            {record ? formatPayrollYuan(record.netCents, masked) : "…"}
          </strong>
          <small className="pc-kpi-sub">
            {record ? `财务工资记录 · ${statusText}` : "读取中"}
          </small>
        </div>
      </div>

      {detailModal && record && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setDetailModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={detailModal === "commission" ? "工资提成来源明细" : "工资其他项明细"}
            className="w-full max-w-[520px] rounded-lg border border-[#e2e8f0] bg-white shadow-xl overflow-hidden"
            onClick={event => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-3">
              <div className="text-[14px] font-semibold text-[#0f172a]">
                {detailModal === "commission"
                  ? `${month} 工资提成来源（只读）`
                  : `${month} 工资「其他」明细（只读）`}
              </div>
              <button
                type="button"
                className="px-1.5 text-[18px] leading-none text-[#64748b] hover:text-[#0f172a]"
                aria-label="关闭"
                onClick={() => setDetailModal(null)}
              >
                ×
              </button>
            </div>
            <div className="p-4">
              {detailModal === "commission" ? (
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]">
                      <th className="px-2.5 py-2 text-left font-medium">关联单号</th>
                      <th className="px-2.5 py-2 text-left font-medium">类型</th>
                      <th className="px-2.5 py-2 text-right font-medium">计入提成</th>
                    </tr>
                  </thead>
                  <tbody>
                    {record.commissionSources.map(src => (
                      <tr key={src.key} className="border-b border-[#f1f5f9]">
                        <td className="px-2.5 py-2 font-medium text-[#185fa5]">{src.orderNo}</td>
                        <td className="px-2.5 py-2 text-[#475569]">
                          {src.kind === "sales" ? "销售订单" : "采购入库"}
                        </td>
                        <td className="px-2.5 py-2 text-right font-medium tabular-nums text-[#1e293b]">
                          {formatPayrollYuan(src.amountCents, false)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-[#e2e8f0] bg-[#f8fafc] font-semibold">
                      <td colSpan={2} className="px-2.5 py-2 text-[#0f172a]">合计（已关联）</td>
                      <td className="px-2.5 py-2 text-right tabular-nums text-[#185fa5]">
                        {formatPayrollYuan(record.commissionCents, false)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              ) : (
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]">
                      <th className="px-2.5 py-2 text-left font-medium">类别</th>
                      <th className="px-2.5 py-2 text-left font-medium">项目说明</th>
                      <th className="px-2.5 py-2 text-right font-medium">金额</th>
                    </tr>
                  </thead>
                  <tbody>
                    {record.otherItems.map(item => (
                      <tr key={item.id} className="border-b border-[#f1f5f9]">
                        <td className="px-2.5 py-2 text-[#475569]">{OTHER_KIND_LABELS[item.kind]}</td>
                        <td className="px-2.5 py-2 text-[#1e293b]">{item.label}</td>
                        <td className="px-2.5 py-2 text-right font-medium tabular-nums text-[#1e293b]">
                          {formatPayrollYuan(item.amountCents, false)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-[#e2e8f0] bg-[#f8fafc] font-semibold">
                      <td colSpan={2} className="px-2.5 py-2 text-[#0f172a]">其他合计</td>
                      <td className="px-2.5 py-2 text-right tabular-nums text-[#185fa5]">
                        {formatPayrollYuan(record.otherTotalCents, false)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </div>
            <div className="flex justify-end border-t border-[#f1f5f9] px-4 py-2.5">
              <button
                type="button"
                className="rounded-md border border-[#cbd5e1] bg-white px-3 py-1 text-[12px] text-[#334155] hover:bg-[#f8fafc]"
                onClick={() => setDetailModal(null)}
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
