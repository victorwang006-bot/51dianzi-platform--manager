import * as React from "react";
import { toast } from "sonner";
import {
  documentActiveMembers,
  documentMembers,
  documentStatusLabel,
  documentSuppliers,
} from "../../lib/inboundLogicalDocument";
import {
  formatInboundPriceDisplay,
  formatInboundPricePlain,
  parsePlannedSalePriceInput,
} from "../../lib/inboundOrderEditorModel";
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

export function formatCompactRk(slipNo: unknown): string {
  const text = String(slipNo ?? "").trim();
  if (!text) return "—";
  const match = text.match(/(\d{4})$/);
  return match && text.length > 4 ? `#${match[1]}` : text;
}

async function copyText(text: string, label: string) {
  const value = String(text || "").trim();
  if (!value) return;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const ta = window.document.createElement("textarea");
      ta.value = value;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      window.document.body.appendChild(ta);
      ta.select();
      window.document.execCommand("copy");
      window.document.body.removeChild(ta);
    }
    toast.success(`已复制${label} ${value}`, { position: "bottom-right", duration: 1600 });
  } catch {
    toast.error(`复制${label}失败，请手动选中复制`, { position: "bottom-right", duration: 2000 });
  }
}

function isPackagePrimaryMember(member: any): boolean {
  if (member?.packagePoolId == null) return false;
  if (typeof member.isPackagePrimaryRow === "boolean") return member.isPackagePrimaryRow;
  if (member.packagePrimaryInboundOrderId != null) {
    return Number(member.packagePrimaryInboundOrderId) === Number(member.id);
  }
  return false;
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
  onSavePlannedSalePrice,
  onEditMember,
  onDeleteMember,
}: any) {
  const allMembers: any[] = documentMembers(document);
  const activeMembers: any[] = documentActiveMembers(document);
  const documentIsCancelled = (document?.documentStatus || document?.status) === "cancelled";
  const cancelledCount = documentIsCancelled
    ? 0
    : allMembers.filter(member => member.status === "cancelled").length;
  const [showCancelled, setShowCancelled] = React.useState(false);
  const members: any[] = documentIsCancelled || showCancelled ? allMembers : activeMembers;
  const [keyword, setKeyword] = React.useState("");
  const [editingPriceId, setEditingPriceId] = React.useState<number | null>(null);
  const [priceDraft, setPriceDraft] = React.useState("");
  const [savingPriceId, setSavingPriceId] = React.useState<number | null>(null);
  const suppliers = documentSuppliers(document).filter(Boolean);
  const showSupplierColumn = suppliers.length > 1;
  const showActionsColumn = Boolean(onEditMember || onDeleteMember);
  const totalQty = activeMembers.reduce(
    (sum, member) => sum + (Number(member.actualQty ?? member.qty) || 0),
    0
  );
  const normalized = keyword.trim().toLowerCase();
  const visibleMembers = normalized
    ? members.filter(member =>
        [
          member.slipNo,
          formatCompactRk(member.slipNo),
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
  const columnCount = 7 + (showSupplierColumn ? 1 : 0) + (showActionsColumn ? 1 : 0);

  const startPriceEdit = (member: any) => {
    if (!onSavePlannedSalePrice || member.status === "cancelled" || savingPriceId != null) return;
    setEditingPriceId(member.id);
    setPriceDraft(formatInboundPricePlain(member.plannedSalePrice));
  };

  const cancelPriceEdit = () => {
    setEditingPriceId(null);
    setPriceDraft("");
  };

  const commitPriceEdit = async (member: any) => {
    if (!onSavePlannedSalePrice || editingPriceId !== member.id || savingPriceId === member.id) return;
    const parsed = parsePlannedSalePriceInput(priceDraft);
    if (!parsed.ok) {
      toast.error(parsed.message, { position: "bottom-right", duration: 2200 });
      return;
    }
    const prevPlain = formatInboundPricePlain(member.plannedSalePrice);
    const nextPlain = formatInboundPricePlain(parsed.value);
    if (prevPlain === nextPlain) {
      cancelPriceEdit();
      return;
    }
    setSavingPriceId(member.id);
    try {
      await onSavePlannedSalePrice(member, parsed.value);
      setEditingPriceId(null);
      setPriceDraft("");
    } catch {
      // Error toast is handled by caller; keep input open so user can retry or adjust.
    } finally {
      setSavingPriceId(null);
    }
  };

  return (
    <div className="inbound-document-members">
      <div className="i2-members-head">
        <div className="i2-members-meta">
          <span>共 <strong>{activeMembers.length}</strong> 种物料</span>
          <span className="i2-members-sep">·</span>
          <span>合计 <strong>{formatMemberQty(totalQty)}</strong> 件</span>
          {cancelledCount > 0 && (
            <>
              <span className="i2-members-sep">·</span>
              <button
                type="button"
                className="i2-members-cancelled-toggle"
                onClick={event => {
                  event.stopPropagation();
                  setShowCancelled(prev => !prev);
                }}
              >
                {showCancelled ? `隐藏已删 (${cancelledCount})` : `已删 ${cancelledCount} 条`}
              </button>
            </>
          )}
          {!showSupplierColumn && suppliers[0] && (
            <>
              <span className="i2-members-sep">·</span>
              <span className="i2-members-supplier" title={suppliers[0]}>
                供应商：{suppliers[0]}
              </span>
            </>
          )}
        </div>
        {allMembers.length > 5 && (
          <input
            type="search"
            className="i2-members-filter"
            aria-label="筛选本单物料"
            placeholder="筛选料号 / 品牌 / RK / 库房"
            value={keyword}
            onChange={event => setKeyword(event.target.value)}
            onClick={event => event.stopPropagation()}
          />
        )}
      </div>
      <div className="i2-members-scroll">
        <table className="crm-table i2-members-table" aria-label="完整物料明细">
          <colgroup>
            <col className="i2-members-col-rk" />
            <col className="i2-members-col-part" />
            <col className="i2-members-col-dc" />
            <col className="i2-members-col-price" />
            <col className="i2-members-col-qty" />
            <col className="i2-members-col-loc" />
            <col className="i2-members-col-status" />
            {showSupplierColumn && <col className="i2-members-col-supplier" />}
            {showActionsColumn && <col className="i2-members-col-actions" />}
          </colgroup>
          <thead>
            <tr>
              <th title="明细入库流水号（显示后4位，悬停查看或点击复制完整RK）">明细号</th>
              <th>料号 / 品牌</th>
              <th>DC</th>
              <th className="inbound-numeric" title="预计出货价格，不参与采购成本核算">拟定价（元）</th>
              <th className="inbound-numeric">计划 / 实到</th>
              <th>库房位置</th>
              <th>状态</th>
              {showSupplierColumn && <th>供应商</th>}
              {showActionsColumn && <th className="i2-members-actions-col">操作</th>}
            </tr>
          </thead>
          <tbody>
            {visibleMembers.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="i2-members-empty">
                  未找到匹配“{keyword.trim()}”的物料
                </td>
              </tr>
            ) : (
              visibleMembers.map(member => {
                const isCancelled = member.status === "cancelled";
                const isEditingPrice = editingPriceId === member.id;
                const isSavingPrice = savingPriceId === member.id;
                const isPrimaryPoolRow = isPackagePrimaryMember(member);
                const deleteBlockedReason = isCancelled
                  ? "该明细已删除"
                  : activeMembers.length <= 1
                    ? "整单仅剩最后 1 条物料，请在外层操作菜单中使用「作废」"
                    : isPrimaryPoolRow
                      ? "该条为整单打包主单号，承载整单打包总价，请在外层使用「作废」"
                      : "";
                return (
                <tr
                  key={member.id}
                  ref={notifications.getRow(`inbound:${member.id}`).ref}
                  className={isCancelled ? "i2-members-row-cancelled" : undefined}
                >
                  <td className="i2-members-rk">
                    <button
                      type="button"
                      className="i2-members-rk-btn"
                      title={`${member.slipNo}（点击复制完整单号）`}
                      aria-label={`复制单号 ${member.slipNo}`}
                      onClick={event => {
                        event.stopPropagation();
                        void copyText(member.slipNo, "单号");
                      }}
                    >
                      {formatCompactRk(member.slipNo)}
                    </button>
                    <AdminNewInformationRowBadge
                      isNew={notifications.getRow(`inbound:${member.id}`).isNew}
                    />
                  </td>
                  <td className="i2-members-part-cell">
                    <div className="i2-members-part-row">
                      <span className="i2-members-part" title={member.partNumber}>
                        {member.partNumber}
                      </span>
                      <button
                        type="button"
                        className="i2-members-copy-btn"
                        title="复制完整料号"
                        aria-label={`复制料号 ${member.partNumber}`}
                        onClick={event => {
                          event.stopPropagation();
                          void copyText(member.partNumber, "料号");
                        }}
                      >
                        复制
                      </button>
                    </div>
                    <div className="i2-members-brand" title={member.brand || ""}>
                      {member.brand || "—"}
                    </div>
                  </td>
                  <td className="i2-members-truncate" title={member.prodYear || ""}>
                    {member.prodYear || "—"}
                  </td>
                  <td className="inbound-numeric i2-members-price-cell">
                    {isEditingPrice ? (
                      <input
                        type="text"
                        inputMode="decimal"
                        autoFocus
                        className="crm-input i2-members-price-input"
                        aria-label={`拟定价 ${member.slipNo}`}
                        placeholder="0.00"
                        value={priceDraft}
                        disabled={isSavingPrice}
                        onClick={event => event.stopPropagation()}
                        onChange={event => setPriceDraft(event.target.value)}
                        onBlur={() => void commitPriceEdit(member)}
                        onKeyDown={event => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            void commitPriceEdit(member);
                          } else if (event.key === "Escape") {
                            event.preventDefault();
                            cancelPriceEdit();
                          }
                        }}
                      />
                    ) : onSavePlannedSalePrice && !isCancelled ? (
                      <button
                        type="button"
                        className={
                          member.plannedSalePrice != null
                            ? "i2-members-price-btn"
                            : "i2-members-price-btn i2-members-price-empty"
                        }
                        title="预计出货拟定价（点击可直接录入或修改）"
                        aria-label={`修改拟定价 ${member.slipNo}`}
                        disabled={isSavingPrice}
                        onClick={event => {
                          event.stopPropagation();
                          startPriceEdit(member);
                        }}
                      >
                        {isSavingPrice
                          ? "保存中..."
                          : member.plannedSalePrice != null
                            ? formatInboundPriceDisplay(member.plannedSalePrice)
                            : "点击录入"}
                      </button>
                    ) : (
                      <span className="tabular-nums text-slate-600">
                        {formatInboundPriceDisplay(member.plannedSalePrice)}
                      </span>
                    )}
                  </td>
                  <td className="inbound-numeric whitespace-nowrap">
                    {formatMemberQty(member.qty)} / {member.actualQty == null ? "—" : formatMemberQty(member.actualQty)}
                  </td>
                  <td className="i2-members-truncate" title={member.location || "未填库房位置"}>
                    {member.location || "未填库房位置"}
                  </td>
                  <td className="whitespace-nowrap">
                    <span
                      className={`mr-1 text-[10px] ${memberStatusDotClass[member.status] || "text-slate-400"}`}
                      aria-hidden="true"
                    >
                      ●
                    </span>
                    {documentStatusLabel(member)}
                  </td>
                  {showSupplierColumn && (
                    <td className="i2-members-truncate" title={member.supplierName || ""}>
                      {member.supplierName || "—"}
                    </td>
                  )}
                  {showActionsColumn && (
                    <td className="i2-members-actions-cell">
                      <div className="i2-members-actions">
                        {onEditMember && (
                          <button
                            type="button"
                            className="i2-member-action-btn"
                            disabled={isCancelled}
                            title={isCancelled ? "已删除记录不可编辑" : "编辑本条物料"}
                            aria-label={`编辑物料 ${member.slipNo}`}
                            onClick={event => {
                              event.stopPropagation();
                              onEditMember(member, document);
                            }}
                          >
                            编辑
                          </button>
                        )}
                        {onDeleteMember && (
                          <button
                            type="button"
                            className="i2-member-action-btn i2-member-action-danger"
                            disabled={Boolean(deleteBlockedReason)}
                            title={deleteBlockedReason || "删除本条物料并冲销库存"}
                            aria-label={`删除物料 ${member.slipNo}`}
                            onClick={event => {
                              event.stopPropagation();
                              onDeleteMember(member, document);
                            }}
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
                );
              })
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
