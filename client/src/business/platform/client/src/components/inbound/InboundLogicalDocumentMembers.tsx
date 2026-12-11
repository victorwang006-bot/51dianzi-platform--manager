import * as React from "react";
import {
  documentMembers,
  documentStatusLabel,
  documentSuppliers,
} from "../../lib/inboundLogicalDocument";
import { useAdminNewInformationContextRows } from "../../../../../../lib/adminNewInformation";
import { AdminNewInformationRowBadge } from "../../../../../../components/admin/AdminNewInformationBadge";
import { InboundDocumentDetails } from "./InboundDocuments";

const memberStatusDotClass: Record<string, string> = {
  in_transit: "text-[#378ADD]",
  received: "text-[#2E7D32]",
  cancelled: "text-[#94A3B8]",
};

function formatMemberQty(value: unknown): string {
  const num = Number(value);
  return Number.isFinite(num) ? num.toLocaleString("zh-CN") : "—";
}

export function InboundLogicalDocumentMembers({
  document,
  enabled,
  scope,
  storageScope,
  isCurrentScope,
  utils,
  onAuthorizationError,
  attachments = false,
}: any) {
  const members: any[] = documentMembers(document);
  const [keyword, setKeyword] = React.useState("");
  const suppliers = documentSuppliers(document).filter(Boolean);
  const showSupplierColumn = suppliers.length > 1;
  const totalQty = members.reduce(
    (sum, member) => sum + (Number(member.actualQty ?? member.qty) || 0),
    0
  );
  const normalized = keyword.trim().toLowerCase();
  const visibleMembers = normalized
    ? members.filter(member =>
        [
          member.slipNo,
          member.partNumber,
          member.brand,
          member.prodYear,
          member.location,
          member.supplierName,
        ]
          .map(value => String(value || "").toLowerCase())
          .some(value => value.includes(normalized))
      )
    : members;
  const notifications = useAdminNewInformationContextRows({
    module: "inbound",
    scope: String(scope),
    listReady: Boolean(enabled),
    refs: enabled ? members.map(member => `inbound:${member.id}`) : [],
  });
  return (
    <div className="inbound-document-members">
      <div className="i2-members-head">
        <div className="i2-members-meta">
          <span>共 <strong>{members.length}</strong> 种物料</span>
          <span className="i2-members-sep">·</span>
          <span>合计 <strong>{formatMemberQty(totalQty)}</strong> 件</span>
          {!showSupplierColumn && suppliers[0] && (
            <>
              <span className="i2-members-sep">·</span>
              <span className="i2-members-supplier" title={suppliers[0]}>
                供应商：{suppliers[0]}
              </span>
            </>
          )}
        </div>
        {members.length > 5 && (
          <input
            type="search"
            className="i2-members-filter"
            aria-label="筛选本单物料"
            placeholder="筛选料号 / 品牌 / 库房位置"
            value={keyword}
            onChange={event => setKeyword(event.target.value)}
            onClick={event => event.stopPropagation()}
          />
        )}
      </div>
      <div className="i2-members-scroll">
        <table className="crm-table i2-members-table" aria-label="完整物料明细">
          <thead>
            <tr>
              <th>追踪RK</th>
              <th>料号 / 品牌</th>
              <th>DC</th>
              <th className="inbound-numeric">计划 / 实到</th>
              <th>库房位置</th>
              <th>状态</th>
              {showSupplierColumn && <th>供应商</th>}
            </tr>
          </thead>
          <tbody>
            {visibleMembers.length === 0 ? (
              <tr>
                <td colSpan={showSupplierColumn ? 7 : 6} className="i2-members-empty">
                  未找到匹配“{keyword.trim()}”的物料
                </td>
              </tr>
            ) : (
              visibleMembers.map(member => (
                <tr
                  key={member.id}
                  ref={notifications.getRow(`inbound:${member.id}`).ref}
                >
                  <td className="i2-members-rk">
                    <span>{member.slipNo}</span>
                    <AdminNewInformationRowBadge
                      isNew={notifications.getRow(`inbound:${member.id}`).isNew}
                    />
                  </td>
                  <td>
                    <div className="i2-members-part">{member.partNumber}</div>
                    <div className="i2-members-brand">{member.brand || "—"}</div>
                  </td>
                  <td className="whitespace-nowrap">{member.prodYear || "—"}</td>
                  <td className="inbound-numeric whitespace-nowrap">
                    {formatMemberQty(member.qty)} / {member.actualQty == null ? "—" : formatMemberQty(member.actualQty)}
                  </td>
                  <td>{member.location || "未填库房位置"}</td>
                  <td className="whitespace-nowrap">
                    <span
                      className={`mr-1 text-[10px] ${memberStatusDotClass[member.status] || "text-slate-400"}`}
                      aria-hidden="true"
                    >
                      ●
                    </span>
                    {documentStatusLabel(member)}
                  </td>
                  {showSupplierColumn && <td>{member.supplierName || "—"}</td>}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {attachments &&
        members.map(member => (
          <section key={member.id} aria-label={`附件 ${member.slipNo}`}>
            <h4>{member.slipNo} · 附件与实拍</h4>
            <InboundDocumentDetails
              id={member.id}
              scope={storageScope}
              enabled={enabled}
              isCurrentScope={isCurrentScope}
              load={(id: number) =>
                utils.documents.fetch({ id }, { staleTime: 0 })
              }
              access={(id: number, key: string, mode: string) =>
                utils.documentAccess.fetch({ id, key, mode }, { staleTime: 0 })
              }
              onAuthorizationError={onAuthorizationError}
            />
            <MemberPhotos
              id={member.id}
              enabled={enabled}
              isCurrentScope={isCurrentScope}
              utils={utils}
              onAuthorizationError={onAuthorizationError}
            />
          </section>
        ))}
    </div>
  );
}
function MemberPhotos({
  id,
  enabled,
  isCurrentScope,
  utils,
  onAuthorizationError,
}: any) {
  const [photos, setPhotos] = React.useState<any[]>([]);
  React.useEffect(() => {
    let live = true;
    if (enabled)
      void utils.photos
        .fetch({ id }, { staleTime: 0 })
        .then((rows: any[]) => {
          if (live && isCurrentScope()) setPhotos(rows || []);
        })
        .catch((error: any) => {
          if (live && isCurrentScope()) onAuthorizationError?.(error);
        });
    return () => {
      live = false;
    };
  }, [id, enabled]);
  return (
    <div className="flex gap-2">
      {photos.map(photo => (
        <a key={photo.key} href={photo.url} target="_blank" rel="noreferrer">
          <img
            width={80}
            height={80}
            src={photo.url}
            alt={`入库实拍 ${photo.name || id}`}
          />
        </a>
      ))}
    </div>
  );
}
export type ReceiveMemberDraft = {
  id: number;
  selected: boolean;
  actualQty: string;
  actualInboundDate: string;
  location: string;
};
export function InboundReceiveMembers({
  document,
  rows,
  setRows,
  disabled,
}: {
  document: any;
  rows: ReceiveMemberDraft[];
  setRows: React.Dispatch<React.SetStateAction<ReceiveMemberDraft[]>>;
  disabled: boolean;
}) {
  const [batchLocation, setBatchLocation] = React.useState("");
  const members = documentMembers(document);
  const inTransitMembers = members.filter((member: any) => member.status === "in_transit");
  const inTransitIds = new Set(inTransitMembers.map((member: any) => member.id));
  const selectedInTransitCount = rows.filter(
    row => row.selected && inTransitIds.has(row.id)
  ).length;
  const allInTransitSelected =
    inTransitMembers.length > 0 && selectedInTransitCount === inTransitMembers.length;
  const someInTransitSelected =
    selectedInTransitCount > 0 && selectedInTransitCount < inTransitMembers.length;
  const selectAllRef = React.useRef<HTMLInputElement | null>(null);
  React.useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someInTransitSelected;
    }
  }, [someInTransitSelected]);
  const patch = (id: number, data: Partial<ReceiveMemberDraft>) =>
    setRows(current =>
      current.map(row => (row.id === id ? { ...row, ...data } : row))
    );
  const toggleAllInTransit = (checked: boolean) =>
    setRows(current =>
      current.map(row =>
        inTransitIds.has(row.id) ? { ...row, selected: checked } : row
      )
    );
  const applyBatchLocation = () => {
    const trimmed = batchLocation.trim();
    if (!trimmed || selectedInTransitCount === 0) return;
    setRows(current =>
      current.map(row =>
        row.selected && inTransitIds.has(row.id)
          ? { ...row, location: trimmed }
          : row
      )
    );
  };
  return (
    <div className="i2-receive-members">
      {inTransitMembers.length > 1 && (
        <div className="i2-receive-toolbar">
          <div className="i2-receive-summary">
            已选 <strong>{selectedInTransitCount}</strong> / {inTransitMembers.length} 种物料
          </div>
          <div className="i2-receive-batch-location">
            <input
              type="text"
              className="crm-input i2-receive-batch-input"
              aria-label="批量库房位置"
              placeholder="批量填写库房位置"
              value={batchLocation}
              disabled={disabled || selectedInTransitCount === 0}
              onChange={event => setBatchLocation(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  applyBatchLocation();
                }
              }}
            />
            <button
              type="button"
              className="crm-btn i2-receive-batch-btn"
              disabled={disabled || !batchLocation.trim() || selectedInTransitCount === 0}
              onClick={applyBatchLocation}
            >
              应用到已选
            </button>
          </div>
        </div>
      )}
      <div className="i2-receive-scroll">
        <table className="crm-table i2-receive-table" aria-label="本次到货物料">
          <colgroup>
            <col className="i2-receive-col-check" />
            <col className="i2-receive-col-part" />
            <col className="i2-receive-col-qty" />
            <col className="i2-receive-col-date" />
            <col className="i2-receive-col-loc" />
          </colgroup>
          <thead>
            <tr>
              <th className="i2-receive-check-cell">
                {inTransitMembers.length > 1 ? (
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    aria-label="全选本次到货"
                    checked={allInTransitSelected}
                    disabled={disabled}
                    onChange={event => toggleAllInTransit(event.target.checked)}
                  />
                ) : (
                  "本次到货"
                )}
              </th>
              <th>RK / 物料</th>
              <th>实到数量</th>
              <th>日期</th>
              <th>库房位置</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member: any) => {
              const row = rows.find(item => item.id === member.id);
              const readonly = disabled || member.status !== "in_transit";
              return (
                <tr key={member.id} className={member.status === "received" ? "i2-receive-row-done" : undefined}>
                  <td className="i2-receive-check-cell">
                    <input
                      type="checkbox"
                      aria-label={`本次到货 ${member.slipNo}`}
                      checked={row?.selected || false}
                      disabled={readonly}
                      onChange={event =>
                        patch(member.id, { selected: event.target.checked })
                      }
                    />
                  </td>
                  <td>
                    <div className="i2-receive-part" title={member.partNumber}>
                      {member.partNumber}
                    </div>
                    <div className="i2-receive-rk">
                      {member.slipNo}
                      {member.status === "received" && " · 已入库"}
                    </div>
                  </td>
                  <td>
                    <input
                      className="crm-input i2-receive-input"
                      aria-label={`实到数量 ${member.slipNo}`}
                      value={row?.actualQty ?? member.actualQty ?? ""}
                      disabled={readonly || !row?.selected}
                      onChange={event =>
                        patch(member.id, { actualQty: event.target.value })
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="date"
                      className="crm-input i2-receive-input"
                      aria-label={`到货日期 ${member.slipNo}`}
                      value={
                        row?.actualInboundDate ??
                        String(member.actualInboundDate || "").slice(0, 10)
                      }
                      disabled={readonly || !row?.selected}
                      onChange={event =>
                        patch(member.id, { actualInboundDate: event.target.value })
                      }
                    />
                  </td>
                  <td>
                    <input
                      className="crm-input i2-receive-input"
                      aria-label={`库房位置 ${member.slipNo}`}
                      placeholder="输入库房位置"
                      value={row?.location ?? member.location ?? ""}
                      disabled={readonly || !row?.selected}
                      onChange={event =>
                        patch(member.id, { location: event.target.value })
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
