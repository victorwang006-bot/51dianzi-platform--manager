import { useState } from "react";
import "./SalesCustomerPicker.css";
import { trpc } from "../../../../../api/business-trpc";
import {
  useCompanyStockScope,
  useCompanyStockSession,
} from "./useCompanyStockSession";
export type SalesCustomer = {
  id: number;
  name: string;
  archivedAt?: string | Date | null;
};
export function SalesCustomerPicker(
  props: Parameters<typeof SalesCustomerSession>[0]
) {
  const scope = useCompanyStockScope();
  return (
    <SalesCustomerSession
      key={scope.identityKey}
      {...props}
      enabled={props.enabled && scope.ready}
    />
  );
}
function SalesCustomerSession({
  onSelect,
  enabled,
  customerSearch,
  onCustomerSearchChange,
  onQuickCreate,
}: {
  onSelect: (customer: SalesCustomer) => void;
  enabled: boolean;
  customerSearch?: string;
  onCustomerSearchChange?: (value: string) => void;
  onQuickCreate?: (keyword: string) => void;
}) {
  const [localDraft, setLocalDraft] = useState("");
  const draft = customerSearch ?? localDraft;
  const setDraft = (value: string) => {
    setLocalDraft(value);
    onCustomerSearchChange?.(value);
  };
  const [keyword, setKeyword] = useState("");
  const [range, setRange] = useState<"current_team" | "enterprise">(
    "current_team"
  );
  const [page, setPage] = useState(1);
  const scope = useCompanyStockScope();
  const session = useCompanyStockSession(enabled);
  enabled = enabled && scope.ready;
  const context = trpc.customer.context.useQuery(undefined, {
    enabled,
    staleTime: 0,
    retry: false,
    refetchOnMount: "always",
  });
  const contextReady =
    enabled &&
    context.isSuccess &&
    !context.isFetching &&
    !context.isError &&
    !context.isPlaceholderData &&
    context.isFetchedAfterMount !== false;
  const defaults = context.data?.salesOrderPicker;
  // Old backend versions must not silently strip picker flags and return all CRM rows.
  const rangeAllowed =
    range !== "enterprise" || context.data?.canReadEnterprise === true;
  const searchReady = Boolean(
    contextReady &&
      defaults &&
      rangeAllowed &&
      keyword &&
      draft.trim() === keyword
  );
  const query = trpc.customer.list.useQuery(
    {
      keyword,
      scope: "mine",
      salesOrderPicker: range,
      archived: false,
      due: "all",
      page,
      pageSize: 10,
      expectedActorUserId: context.data?.actorUserId,
    },
    {
      enabled: enabled && searchReady,
      staleTime: 0,
      retry: false,
      placeholderData: undefined,
      refetchOnMount: "always",
    }
  );
  const resultsReady =
    searchReady &&
    query.isSuccess &&
    !query.isFetching &&
    !query.isError &&
    !query.isPlaceholderData &&
    query.isFetchedAfterMount !== false;
  const rows = resultsReady ? (query.data?.items ?? []) : [];
  const search = () => {
    const term = draft.trim();
    if (!term || !contextReady || !defaults || !rangeAllowed) return;
    if (term === keyword && page === 1) void query.refetch();
    setKeyword(term);
    setPage(1);
  };
  const switchRange = (next: "current_team" | "enterprise") => {
    if (next === "enterprise" && !context.data?.canReadEnterprise) return;
    setRange(next);
    setDraft("");
    setKeyword("");
    setPage(1);
  };
  const defaultLabel =
    defaults?.scope === "team" ? defaults.teamName || "当前团队" : "本人";
  return (
    <div className="sales-customer-picker space-y-2">
      <div className="company-stock-toolbar">
        <label>
          客户范围{" "}
          <select
            className="crm-input"
            aria-label="客户搜索范围"
            value={range}
            disabled={!contextReady || !defaults}
            onChange={e =>
              switchRange(
                e.target.value === "enterprise" ? "enterprise" : "current_team"
              )
            }
          >
            <option value="current_team">{defaultLabel}</option>
            {context.data?.canReadEnterprise && (
              <option value="enterprise">全企业</option>
            )}
          </select>
        </label>
        <input
          className="crm-input"
          aria-label="搜索有权限客户"
          placeholder="输入客户名称或联系人后搜索"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter") {
              e.preventDefault();
              search();
            }
          }}
        />
        <button
          type="button"
          className="crm-btn"
          disabled={
            !draft.trim() || !contextReady || !defaults || !rangeAllowed
          }
          onClick={search}
        >
          搜索
        </button>
        {onQuickCreate ? (
          <button
            type="button"
            className="crm-btn"
            disabled={!enabled}
            onClick={() => onQuickCreate(draft.trim())}
          >
            录入
          </button>
        ) : null}
      </div>
      {context.isError ? (
        <div role="alert">
          {context.error?.message || "客户读取失败"}{" "}
          <button
            type="button"
            className="crm-btn"
            onClick={() => void context.refetch()}
          >
            重试
          </button>
        </div>
      ) : context.isFetching ? (
        <div role="status">正在核验客户…</div>
      ) : contextReady && !defaults ? (
        <div role="alert">客户范围暂不可用，请刷新重试。</div>
      ) : null}
      {searchReady ? (
        <div className="company-stock-scroll">
          <table className="company-stock-table" aria-label="有权限客户">
            <thead>
              <tr>
                <th>客户</th>
                <th>负责人 / 团队</th>
                <th>选择</th>
              </tr>
            </thead>
            <tbody>
              {query.isError ? (
                <tr>
                  <td colSpan={3} role="alert">
                    {query.error?.message || "客户读取失败"}{" "}
                    <button
                      type="button"
                      className="crm-btn"
                      onClick={() => void query.refetch()}
                    >
                      重试
                    </button>
                  </td>
                </tr>
              ) : !resultsReady ? (
                <tr>
                  <td colSpan={3} role="status">
                    正在核验客户…
                  </td>
                </tr>
              ) : !rows.length ? (
                <tr>
                  <td colSpan={3}>
                    <span>当前范围无匹配客户</span>
                    {onQuickCreate ? (
                      <button
                        type="button"
                        className="crm-btn"
                        style={{ marginLeft: 10 }}
                        onClick={() => onQuickCreate(keyword || draft.trim())}
                      >
                        录入{keyword ? `“${keyword}”` : "客户"}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ) : (
                rows.map(customer => (
                  <tr key={customer.id}>
                    <td>{customer.name}</td>
                    <td>
                      {customer.assignedName || "—"}
                      <div className="crm-muted">
                        {customer.pickerProvenance?.teamName || "—"}
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="crm-btn"
                        disabled={Boolean(customer.archivedAt)}
                        onClick={() => {
                          if (
                            searchReady &&
                            session.isWritable() &&
                            !customer.archivedAt
                          )
                            onSelect(customer);
                        }}
                      >
                        选择客户
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : null}
      {resultsReady && (query.data?.total ?? 0) > 10 ? (
        <nav className="company-stock-toolbar" aria-label="客户搜索结果分页">
          <button
            type="button"
            className="crm-btn"
            disabled={!searchReady || page <= 1 || query.isFetching}
            onClick={() => setPage(p => p - 1)}
          >
            上一页
          </button>
          <span>{page}</span>
          <button
            type="button"
            className="crm-btn"
            disabled={
              !searchReady ||
              page * 10 >= (query.data?.total ?? 0) ||
              query.isFetching
            }
            onClick={() => setPage(p => p + 1)}
          >
            下一页
          </button>
        </nav>
      ) : null}
    </div>
  );
}
