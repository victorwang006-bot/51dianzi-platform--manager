import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowRight, Check, Info, Search, Users } from "lucide-react";
import { toast } from "sonner";
import type { CustomerMember, CustomerRecord } from "../../../../shared/crmCustomers";
import { trpc } from "../../../../../api/business-trpc";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { errorMessage } from "./customerUtils";
import "./CustomerTransferModal.css";

export const TRANSFER_REASON_PRESETS = [
  "员工离职",
  "岗位调整",
  "客户重新分配",
  "临时代跟",
] as const;

export type TransferableCustomer = Pick<CustomerRecord, "id" | "name" | "grade" | "version" | "assignedUserId" | "assignedName">;

interface CustomerTransferModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customers: TransferableCustomer[];
  targets: CustomerMember[];
  onSuccess?: (result: { transferredCount: number; skippedCount: number; targetName: string }) => void | Promise<void>;
}

function getAvatarInitial(name?: string | null): string {
  const cleaned = (name ?? "").trim();
  return cleaned ? cleaned.slice(0, 1).toUpperCase() : "?";
}

export function CustomerTransferModal({
  open,
  onOpenChange,
  customers,
  targets,
  onSuccess,
}: CustomerTransferModalProps) {
  const isSingle = customers.length === 1;
  const singleCustomer = isSingle ? customers[0] : null;
  const [searchText, setSearchText] = useState("");
  const [targetUserId, setTargetUserId] = useState<number | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<string>(TRANSFER_REASON_PRESETS[0]);
  const [customNote, setCustomNote] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const transferMutation = trpc.customer.transfer.useMutation();
  const batchTransferMutation = trpc.customer.batchTransfer.useMutation();
  const submitting = transferMutation.isPending || batchTransferMutation.isPending;

  useEffect(() => {
    if (!open) return;
    setSearchText("");
    setTargetUserId(null);
    setSelectedPreset(TRANSFER_REASON_PRESETS[0]);
    setCustomNote("");
    setErrorMsg("");
  }, [open, customers.length, singleCustomer?.id]);

  const sourceOwners = useMemo(() => {
    const map = new Map<number, { name: string; count: number }>();
    for (const item of customers) {
      const existing = map.get(item.assignedUserId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(item.assignedUserId, {
          name: item.assignedName?.trim() || `用户${item.assignedUserId}`,
          count: 1,
        });
      }
    }
    return Array.from(map.entries()).map(([id, info]) => ({ id, ...info }));
  }, [customers]);

  const gradeStats = useMemo(() => ({
    A: customers.filter(item => item.grade === "A").length,
    B: customers.filter(item => item.grade === "B").length,
    C: customers.filter(item => item.grade === "C").length,
    D: customers.filter(item => item.grade === "D").length,
  }), [customers]);

  const eligibleTargets = useMemo(() => {
    const excluded = isSingle && singleCustomer ? singleCustomer.assignedUserId : null;
    const kw = searchText.trim().toLocaleLowerCase("zh-CN");
    return targets.filter(member => {
      if (excluded !== null && member.userId === excluded) return false;
      if (!kw) return true;
      return member.name.toLocaleLowerCase("zh-CN").includes(kw) || String(member.userId).includes(kw);
    });
  }, [targets, isSingle, singleCustomer, searchText]);

  const selectedTarget = useMemo(
    () => (targetUserId === null ? null : targets.find(member => member.userId === targetUserId) ?? null),
    [targets, targetUserId],
  );

  const sameOwnerSkipCount = useMemo(() => {
    if (!targetUserId || isSingle) return 0;
    return customers.filter(item => item.assignedUserId === targetUserId).length;
  }, [customers, targetUserId, isSingle]);

  const effectiveTransferCount = Math.max(0, customers.length - sameOwnerSkipCount);
  const canConfirm = Boolean(selectedTarget) && !submitting && (isSingle || effectiveTransferCount > 0);

  const handleConfirm = async () => {
    if (submitting || customers.length === 0) return;
    setErrorMsg("");
    if (!targetUserId || !selectedTarget) {
      setErrorMsg("请先选择接手销售负责人");
      return;
    }
    const note = customNote.trim();
    const reason = note ? `${selectedPreset}：${note}` : selectedPreset;
    try {
      if (isSingle && singleCustomer) {
        await transferMutation.mutateAsync({
          id: singleCustomer.id,
          version: singleCustomer.version,
          assignedUserId: targetUserId,
          reason,
        });
        toast.success(`已将「${singleCustomer.name}」转移给 ${selectedTarget.name}`);
        onOpenChange(false);
        await onSuccess?.({ transferredCount: 1, skippedCount: 0, targetName: selectedTarget.name });
      } else {
        const res = await batchTransferMutation.mutateAsync({
          items: customers.map(item => ({ id: item.id, version: item.version })),
          assignedUserId: targetUserId,
          reason,
        });
        const message = res.transferredCount > 0
          ? res.skippedCount > 0
            ? `已将 ${res.transferredCount} 个客户转移给 ${selectedTarget.name}（跳过 ${res.skippedCount} 个原负责客户）`
            : `已将 ${res.transferredCount} 个客户转移给 ${selectedTarget.name}`
          : `所选客户均已由 ${selectedTarget.name} 负责，无需重复转移`;
        toast.success(message);
        onOpenChange(false);
        await onSuccess?.({ transferredCount: res.transferredCount, skippedCount: res.skippedCount, targetName: selectedTarget.name });
      }
    } catch (error) {
      setErrorMsg(errorMessage(error));
    }
  };

  return (
    <Dialog open={open} onOpenChange={next => { if (!submitting) onOpenChange(next); }}>
      <DialogContent
        className="d51-transfer-modal"
        onInteractOutside={event => { if (submitting) event.preventDefault(); }}
        onEscapeKeyDown={event => { if (submitting) event.preventDefault(); }}
      >
        <DialogHeader className="d51-transfer-modal__header">
          <DialogTitle className="d51-transfer-modal__title">
            {isSingle ? "转移销售负责人" : `批量转移销售负责人（${customers.length} 个客户）`}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {isSingle ? "转移单个客户销售负责人" : "批量转移多个客户销售负责人"}
          </DialogDescription>
        </DialogHeader>

        <div className="d51-transfer-modal__body">
          {isSingle && singleCustomer ? (
            <div className="d51-transfer-modal__card">
              <div className="d51-transfer-modal__card-head">
                <span className="d51-transfer-modal__customer-name" title={singleCustomer.name}>
                  {singleCustomer.name}
                </span>
                <span className={`d51-transfer-modal__grade-badge d51-transfer-modal__grade-badge--${singleCustomer.grade}`}>
                  {singleCustomer.grade}级
                </span>
              </div>
              <div className="d51-transfer-modal__flow">
                <div className="d51-transfer-modal__owner-pill" title={`当前负责人：${sourceOwners[0]?.name ?? "—"}`}>
                  <span className="d51-transfer-modal__avatar">
                    {getAvatarInitial(sourceOwners[0]?.name)}
                  </span>
                  <span className="d51-transfer-modal__owner-name">
                    {sourceOwners[0]?.name ?? "—"}
                  </span>
                </div>
                <ArrowRight
                  className={`d51-transfer-modal__arrow ${selectedTarget ? "d51-transfer-modal__arrow--active" : ""}`}
                  aria-hidden="true"
                />
                <div
                  className={`d51-transfer-modal__owner-pill ${
                    selectedTarget ? "d51-transfer-modal__owner-pill--target" : "d51-transfer-modal__owner-pill--empty"
                  }`}
                  title={selectedTarget ? `新负责人：${selectedTarget.name}` : "待选择新负责人"}
                >
                  <span
                    className={`d51-transfer-modal__avatar ${
                      selectedTarget ? "d51-transfer-modal__avatar--target" : "d51-transfer-modal__avatar--empty"
                    }`}
                  >
                    {selectedTarget ? getAvatarInitial(selectedTarget.name) : "?"}
                  </span>
                  <span
                    className={`d51-transfer-modal__owner-name ${
                      selectedTarget ? "d51-transfer-modal__owner-name--target" : "d51-transfer-modal__owner-name--empty"
                    }`}
                  >
                    {selectedTarget ? selectedTarget.name : "待选择新负责人"}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="d51-transfer-modal__card">
              <div className="d51-transfer-modal__card-head" style={{ marginBottom: 0 }}>
                <div className="d51-transfer-modal__batch-summary">
                  <Users size={14} style={{ color: "#185fa5" }} aria-hidden="true" />
                  <span>已选 {customers.length} 个客户</span>
                </div>
                <div className="d51-transfer-modal__grade-list">
                  {(["A", "B", "C", "D"] as const).map(grade =>
                    gradeStats[grade] > 0 ? (
                      <span
                        key={grade}
                        className={`d51-transfer-modal__grade-badge d51-transfer-modal__grade-badge--${grade}`}
                      >
                        {grade}级 {gradeStats[grade]}
                      </span>
                    ) : null,
                  )}
                </div>
              </div>
              <div className="d51-transfer-modal__owners-row">
                <span>原负责人：</span>
                {sourceOwners.map(owner => (
                  <span key={owner.id} className="d51-transfer-modal__owner-chip">
                    <span>{owner.name}</span>
                    <span style={{ color: "#64748b", fontWeight: 600 }}>({owner.count})</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="d51-transfer-modal__field">
            <div className="d51-transfer-modal__label-row">
              <label className="d51-transfer-modal__label" htmlFor="d51-transfer-staff-search">
                选择接手销售 <span className="d51-transfer-modal__required">*</span>
              </label>
              <span className="d51-transfer-modal__label-count">
                {searchText.trim() ? `匹配 ${eligibleTargets.length} 人` : `共 ${eligibleTargets.length} 人`}
              </span>
            </div>
            <div className="d51-transfer-modal__search-wrap">
              <Search className="d51-transfer-modal__search-icon" aria-hidden="true" />
              <input
                id="d51-transfer-staff-search"
                type="text"
                className="d51-transfer-modal__search-input"
                placeholder="输入姓名搜索在职销售…"
                value={searchText}
                disabled={submitting}
                onChange={event => setSearchText(event.target.value)}
              />
            </div>
            <div className="d51-transfer-modal__staff-list" role="listbox" aria-label="可选接手销售列表">
              {eligibleTargets.length === 0 ? (
                <div className="d51-transfer-modal__staff-empty">
                  {targets.length === 0 ? "暂无可接手的在职销售成员" : "未找到匹配的在职销售"}
                </div>
              ) : (
                eligibleTargets.map(member => {
                  const selected = member.userId === targetUserId;
                  return (
                    <button
                      key={member.userId}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={submitting}
                      title={member.name}
                      className={`d51-transfer-modal__staff-item ${selected ? "d51-transfer-modal__staff-item--selected" : ""}`}
                      onClick={() => {
                        setTargetUserId(member.userId);
                        setErrorMsg("");
                      }}
                    >
                      <span className="d51-transfer-modal__staff-left">
                        <span
                          className={`d51-transfer-modal__avatar ${selected ? "d51-transfer-modal__avatar--target" : ""}`}
                        >
                          {getAvatarInitial(member.name)}
                        </span>
                        <span className="d51-transfer-modal__staff-name">{member.name}</span>
                      </span>
                      {selected ? <Check size={14} className="d51-transfer-modal__staff-check" aria-hidden="true" /> : null}
                    </button>
                  );
                })
              )}
            </div>
            {sameOwnerSkipCount > 0 && selectedTarget ? (
              <p className="d51-transfer-modal__skip-note">
                <Info size={13} style={{ flexShrink: 0 }} aria-hidden="true" />
                <span>所选客户中有 {sameOwnerSkipCount} 个本就由 {selectedTarget.name} 负责，提交时将自动跳过。</span>
              </p>
            ) : null}
          </div>

          <div className="d51-transfer-modal__field">
            <label className="d51-transfer-modal__label" htmlFor="d51-transfer-reason-note">
              转移原因
            </label>
            <div className="d51-transfer-modal__presets">
              {TRANSFER_REASON_PRESETS.map(preset => {
                const active = selectedPreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={submitting}
                    aria-pressed={active}
                    className={`d51-transfer-modal__preset ${active ? "d51-transfer-modal__preset--active" : ""}`}
                    onClick={() => setSelectedPreset(preset)}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
            <input
              id="d51-transfer-reason-note"
              type="text"
              maxLength={300}
              disabled={submitting}
              value={customNote}
              onChange={event => setCustomNote(event.target.value)}
              placeholder="补充交接备注（选填，例如：重点跟进报价单）"
              className="d51-transfer-modal__note"
            />
          </div>

          {errorMsg ? (
            <div role="alert" className="d51-transfer-modal__error">
              <AlertCircle size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          ) : null}
        </div>

        <DialogFooter className="d51-transfer-modal__footer">
          <button
            type="button"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
            className="d51-transfer-modal__btn"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            title={!selectedTarget ? "请先选择接手销售负责人" : undefined}
            onClick={() => void handleConfirm()}
            className="d51-transfer-modal__btn d51-transfer-modal__btn--primary"
          >
            {submitting
              ? "转移中…"
              : isSingle
                ? selectedTarget
                  ? `确认转移给 ${selectedTarget.name}`
                  : "确认转移"
                : selectedTarget
                  ? `确认转移 ${effectiveTransferCount} 个客户`
                  : "确认转移"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
