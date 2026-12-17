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
import {
  computeInboundDocumentProfit,
  formatSignedYuanFromCents,
  formatYuanFromCents,
} from "../../../../shared/inboundProfit";
import { useAdminNewInformationContextRows } from "../../../../../../lib/adminNewInformation";
import { AdminNewInformationRowBadge } from "../../../../../../components/admin/AdminNewInformationBadge";
import { InboundDocumentDetails } from "./InboundDocuments";

const memberStatusDotClass: Record<string, string> = {
  in_transit: "text-[#378ADD]",
  received: "text-[#2E7D32]",
  cancelled: "text-[#94A3B8]",
};

type InlineCellFeedback = {
  status: "idle" | "saving" | "saved" | "error";
  message?: string;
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

export function isPackagePrimaryMember(member: any): boolean {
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
  onSaveNote,
  onSaveLocation,
  onEditMember,
  onDeleteMember,
  onBatchDeleteMembers,
  onBundleMembers,
  modalMode = false,
  inboundDateText,
  costTotalText,
}: any) {
  const allMembers: any[] = documentMembers(document);
  const activeMembers: any[] = documentActiveMembers(document);
  const documentIsCancelled = (document?.documentStatus || document?.status) === "cancelled";
  const cancelledCount = documentIsCancelled
    ? 0
    : allMembers.filter(member => member.status === "cancelled").length;
  const [showCancelled, setShowCancelled] = React.useState(false);
  const [quickFilter, setQuickFilter] = React.useState<"all" | "unpriced" | "shipped" | "remaining">("all");
  const [selectedIds, setSelectedIds] = React.useState<Set<number>>(() => new Set());
  const members: any[] = documentIsCancelled || showCancelled ? allMembers : activeMembers;
  const [keyword, setKeyword] = React.useState("");
  const [priceDrafts, setPriceDrafts] = React.useState<Record<number, string>>({});
  const [priceFeedback, setPriceFeedback] = React.useState<Record<number, InlineCellFeedback>>({});
  const [noteDrafts, setNoteDrafts] = React.useState<Record<number, string>>({});
  const [noteFeedback, setNoteFeedback] = React.useState<Record<number, InlineCellFeedback>>({});
  const [locationDrafts, setLocationDrafts] = React.useState<Record<number, string>>({});
  const [locationFeedback, setLocationFeedback] = React.useState<Record<number, InlineCellFeedback>>({});
  const selectAllRef = React.useRef<HTMLInputElement | null>(null);

  const priceInputRefs = React.useRef<Record<number, HTMLInputElement | null>>({});
  const noteInputRefs = React.useRef<Record<number, HTMLInputElement | null>>({});
  const locationInputRefs = React.useRef<Record<number, HTMLInputElement | null>>({});
  const priceSkipBlurRef = React.useRef<Record<number, boolean>>({});
  const noteSkipBlurRef = React.useRef<Record<number, boolean>>({});
  const locationSkipBlurRef = React.useRef<Record<number, boolean>>({});
  const priceInFlightRef = React.useRef<Record<number, string>>({});
  const noteInFlightRef = React.useRef<Record<number, string>>({});
  const locationInFlightRef = React.useRef<Record<number, string>>({});
  const priceSeqRef = React.useRef<Record<number, number>>({});
  const noteSeqRef = React.useRef<Record<number, number>>({});
  const locationSeqRef = React.useRef<Record<number, number>>({});
  const priceTimersRef = React.useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const noteTimersRef = React.useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const locationTimersRef = React.useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const lastServerPriceRef = React.useRef<Record<number, string>>({});
  const lastServerNoteRef = React.useRef<Record<number, string>>({});
  const lastServerLocationRef = React.useRef<Record<number, string>>({});

  React.useEffect(() => {
    return () => {
      for (const timer of Object.values(priceTimersRef.current)) clearTimeout(timer);
      for (const timer of Object.values(noteTimersRef.current)) clearTimeout(timer);
      for (const timer of Object.values(locationTimersRef.current)) clearTimeout(timer);
    };
  }, []);

  // Sync server updates (e.g. from Edit Modal or refetch) back into idle inline cells.
  React.useEffect(() => {
    const priceToClear: number[] = [];
    const noteToClear: number[] = [];
    const locationToClear: number[] = [];
    for (const member of allMembers) {
      const id = Number(member.id);
      const serverPrice = formatInboundPricePlain(member.plannedSalePrice);
      const serverNote = String(member.note ?? "");
      const serverLocation = String(member.location ?? "");
      if (
        id in lastServerPriceRef.current &&
        lastServerPriceRef.current[id] !== serverPrice &&
        priceInputRefs.current[id] !== window.document.activeElement
      ) {
        priceToClear.push(id);
      }
      if (
        id in lastServerNoteRef.current &&
        lastServerNoteRef.current[id] !== serverNote &&
        noteInputRefs.current[id] !== window.document.activeElement
      ) {
        noteToClear.push(id);
      }
      if (
        id in lastServerLocationRef.current &&
        lastServerLocationRef.current[id] !== serverLocation &&
        locationInputRefs.current[id] !== window.document.activeElement
      ) {
        locationToClear.push(id);
      }
      lastServerPriceRef.current[id] = serverPrice;
      lastServerNoteRef.current[id] = serverNote;
      lastServerLocationRef.current[id] = serverLocation;
    }
    if (priceToClear.length > 0) {
      setPriceDrafts(prev => {
        let changed = false;
        const next = { ...prev };
        for (const id of priceToClear) {
          if (id in next) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    if (noteToClear.length > 0) {
      setNoteDrafts(prev => {
        let changed = false;
        const next = { ...prev };
        for (const id of noteToClear) {
          if (id in next) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    if (locationToClear.length > 0) {
      setLocationDrafts(prev => {
        let changed = false;
        const next = { ...prev };
        for (const id of locationToClear) {
          if (id in next) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
  }, [allMembers]);

  const suppliers = documentSuppliers(document).filter(Boolean);
  const showSupplierColumn = suppliers.length > 1;
  const showActionsColumn = Boolean(onEditMember || onDeleteMember);
  const isPackageOrder = document?.packagePoolId != null;
  const showBatchSelectColumn = Boolean(
    modalMode &&
      isPackageOrder &&
      !documentIsCancelled &&
      activeMembers.length > 1 &&
      (onBatchDeleteMembers || onBundleMembers),
  );

  // Prune stale selections when active members change (e.g. after batch delete or bundle)
  React.useEffect(() => {
    const activeSet = new Set(activeMembers.map(m => Number(m.id)));
    setSelectedIds(prev => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<number>();
      prev.forEach(id => {
        if (activeSet.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [activeMembers]);

  // Millisecond live profit recomputation using current inline price drafts
  const livePriceOverrides = React.useMemo(() => {
    const overrides: Record<number, number | null> = {};
    for (const [idStr, raw] of Object.entries(priceDrafts)) {
      const parsed = parsePlannedSalePriceInput(raw);
      if (parsed.ok) {
        overrides[Number(idStr)] = parsed.value;
      }
    }
    return overrides;
  }, [priceDrafts]);

  const profit = React.useMemo(
    () => computeInboundDocumentProfit(document, livePriceOverrides),
    [document, livePriceOverrides],
  );

  const shippedActiveCount = React.useMemo(
    () => activeMembers.filter(m => (profit.itemsById[Number(m.id)]?.shippedQty ?? 0) > 0).length,
    [activeMembers, profit],
  );
  const remainingActiveCount = React.useMemo(
    () => activeMembers.filter(m => (profit.itemsById[Number(m.id)]?.remainingQty ?? 0) > 0).length,
    [activeMembers, profit],
  );

  const totalQty = activeMembers.reduce(
    (sum, member) => sum + (Number(member.actualQty ?? member.qty) || 0),
    0
  );
  const memberSeqMap = React.useMemo(() => {
    const map = new Map<number, number>();
    allMembers.forEach((member, idx) => {
      map.set(Number(member.id), idx + 1);
    });
    return map;
  }, [allMembers]);
  const normalized = keyword.trim().toLowerCase();
  const keywordTerms = React.useMemo(() => {
    if (!normalized) return [] as string[];
    if (/[，,、/]/.test(normalized)) {
      return normalized.split(/[，,、/]+/).map(s => s.trim()).filter(Boolean);
    }
    return [normalized];
  }, [normalized]);

  const visibleMembers = members.filter(member => {
    const rowMetrics = profit.itemsById[Number(member.id)];
    if (quickFilter === "unpriced") {
      if (!rowMetrics?.needsPricing) return false;
    } else if (quickFilter === "shipped") {
      if ((rowMetrics?.shippedQty ?? 0) <= 0) return false;
    } else if (quickFilter === "remaining") {
      if (member.status === "cancelled" || (rowMetrics?.remainingQty ?? 0) <= 0) return false;
    }
    if (keywordTerms.length === 0) return true;
    const haystack = [
          String(memberSeqMap.get(Number(member.id)) ?? ""),
          member.slipNo,
          formatCompactRk(member.slipNo),
          member.partNumber,
          member.brand,
          member.packageType,
          member.prodYear,
          member.location,
          member.note,
          member.supplierName,
        ]
      .map(value => String(value || "").toLowerCase());
    return keywordTerms.some(term => haystack.some(value => value.includes(term)));
  });

  const selectableVisibleMembers = showBatchSelectColumn
    ? visibleMembers.filter(m => m.status !== "cancelled")
    : [];
  const selectedVisibleCount = selectableVisibleMembers.filter(m => selectedIds.has(Number(m.id))).length;
  const allVisibleSelected =
    selectableVisibleMembers.length > 0 && selectedVisibleCount === selectableVisibleMembers.length;
  const someVisibleSelected =
    selectedVisibleCount > 0 && selectedVisibleCount < selectableVisibleMembers.length;
  React.useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const selectedMembers = React.useMemo(
    () => activeMembers.filter(m => selectedIds.has(Number(m.id))),
    [activeMembers, selectedIds],
  );
  const selectedTotalQty = selectedMembers.reduce(
    (sum, m) => sum + (Number(m.actualQty ?? m.qty) || 0),
    0,
  );
  const toggleSelectMember = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleSelectAllVisible = (checked: boolean) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      for (const m of selectableVisibleMembers) {
        const id = Number(m.id);
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };
  const notifications = useAdminNewInformationContextRows({
    module: "inbound",
    scope: String(scope),
    listReady: Boolean(enabled),
    refs: enabled ? members.map(member => `inbound:${member.id}`) : [],
    retainUnreadWhileVisible: !modalMode,
  });
  const columnCount =
    8 +
    (showBatchSelectColumn ? 1 : 0) +
    (showSupplierColumn ? 1 : 0) +
    (showActionsColumn ? 1 : 0);

  const flashCellSaved = (
    id: number,
    setFeedback: React.Dispatch<React.SetStateAction<Record<number, InlineCellFeedback>>>,
    timersRef: React.MutableRefObject<Record<number, ReturnType<typeof setTimeout>>>,
  ) => {
    if (timersRef.current[id]) clearTimeout(timersRef.current[id]);
    setFeedback(prev => ({ ...prev, [id]: { status: "saved" } }));
    timersRef.current[id] = setTimeout(() => {
      delete timersRef.current[id];
      setFeedback(prev => (prev[id]?.status === "saved" ? { ...prev, [id]: { status: "idle" } } : prev));
    }, 1200);
  };

  const savePriceValue = async (member: any, numericValue: number | null, nextPlain: string) => {
    if (!onSavePlannedSalePrice || member.status === "cancelled") return;
    const id = Number(member.id);
    const prevPlain = formatInboundPricePlain(member.plannedSalePrice);
    if (prevPlain === nextPlain && !(id in priceInFlightRef.current)) {
      setPriceDrafts(prev => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setPriceFeedback(prev => (prev[id]?.status === "error" ? { ...prev, [id]: { status: "idle" } } : prev));
      return;
    }
    if (priceInFlightRef.current[id] === nextPlain) return;
    const seq = (priceSeqRef.current[id] || 0) + 1;
    priceSeqRef.current[id] = seq;
    priceInFlightRef.current[id] = nextPlain;
    setPriceDrafts(prev => ({ ...prev, [id]: nextPlain }));
    setPriceFeedback(prev => ({ ...prev, [id]: { status: "saving" } }));
    try {
      await onSavePlannedSalePrice(member, numericValue);
      if (priceSeqRef.current[id] === seq) {
        delete priceInFlightRef.current[id];
        flashCellSaved(id, setPriceFeedback, priceTimersRef);
      }
    } catch (error: any) {
      if (priceSeqRef.current[id] === seq) {
        delete priceInFlightRef.current[id];
        setPriceFeedback(prev => ({
          ...prev,
          [id]: { status: "error", message: error?.message || "保存拟定价失败" },
        }));
      }
    }
  };

  const commitPriceCell = (member: any, rowIndex: number, moveNext: boolean) => {
    return commitPriceCellDirection(member, rowIndex, moveNext ? 1 : 0);
  };

  const commitPriceCellDirection = (member: any, rowIndex: number, step: -1 | 0 | 1) => {
    if (!onSavePlannedSalePrice || member.status === "cancelled") return;
    const id = Number(member.id);
    const raw = priceDrafts[id] ?? formatInboundPricePlain(member.plannedSalePrice);
    const parsed = parsePlannedSalePriceInput(raw);
    if (!parsed.ok) {
      setPriceFeedback(prev => ({ ...prev, [id]: { status: "error", message: parsed.message } }));
      return;
    }
    const nextPlain = formatInboundPricePlain(parsed.value);
    if (step !== 0) {
      priceSkipBlurRef.current[id] = true;
      const candidates =
        step > 0
          ? visibleMembers.slice(rowIndex + 1)
          : [...visibleMembers.slice(0, rowIndex)].reverse();
      const nextEditable = candidates.find(item => item.status !== "cancelled");
      if (nextEditable) {
        const target = priceInputRefs.current[Number(nextEditable.id)];
        if (target) {
          target.focus();
          target.select();
        }
      } else {
        priceInputRefs.current[id]?.blur();
      }
    }
    void savePriceValue(member, parsed.value, nextPlain);
  };

  const saveNoteValue = async (member: any, rawNote: string) => {
    if (!onSaveNote || member.status === "cancelled") return;
    const id = Number(member.id);
    const nextNote = rawNote.trim();
    if (nextNote.length > 500) {
      setNoteFeedback(prev => ({ ...prev, [id]: { status: "error", message: "备注最多 500 字" } }));
      return;
    }
    const prevNote = String(member.note ?? "").trim();
    if (prevNote === nextNote && !(id in noteInFlightRef.current)) {
      setNoteDrafts(prev => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setNoteFeedback(prev => (prev[id]?.status === "error" ? { ...prev, [id]: { status: "idle" } } : prev));
      return;
    }
    if (noteInFlightRef.current[id] === nextNote) return;
    const seq = (noteSeqRef.current[id] || 0) + 1;
    noteSeqRef.current[id] = seq;
    noteInFlightRef.current[id] = nextNote;
    setNoteDrafts(prev => ({ ...prev, [id]: nextNote }));
    setNoteFeedback(prev => ({ ...prev, [id]: { status: "saving" } }));
    try {
      await onSaveNote(member, nextNote);
      if (noteSeqRef.current[id] === seq) {
        delete noteInFlightRef.current[id];
        flashCellSaved(id, setNoteFeedback, noteTimersRef);
      }
    } catch (error: any) {
      if (noteSeqRef.current[id] === seq) {
        delete noteInFlightRef.current[id];
        setNoteFeedback(prev => ({
          ...prev,
          [id]: { status: "error", message: error?.message || "保存备注失败" },
        }));
      }
    }
  };

  const commitNoteCell = (member: any, rowIndex: number, moveNext: boolean) => {
    if (!onSaveNote || member.status === "cancelled") return;
    const id = Number(member.id);
    const raw = noteDrafts[id] ?? String(member.note ?? "");
    if (raw.trim().length > 500) {
      setNoteFeedback(prev => ({ ...prev, [id]: { status: "error", message: "备注最多 500 字" } }));
      return;
    }
    if (moveNext) {
      noteSkipBlurRef.current[id] = true;
      const nextEditable = visibleMembers.slice(rowIndex + 1).find(item => item.status !== "cancelled");
      if (nextEditable) {
        const target = noteInputRefs.current[Number(nextEditable.id)];
        if (target) {
          target.focus();
          target.select();
        }
      } else {
        noteInputRefs.current[id]?.blur();
      }
    }
    void saveNoteValue(member, raw);
  };

  const saveLocationValue = async (member: any, rawLocation: string) => {
    if (!onSaveLocation || member.status === "cancelled") return;
    const id = Number(member.id);
    const nextLoc = rawLocation.trim();
    if (nextLoc.length > 64) {
      setLocationFeedback(prev => ({
        ...prev,
        [id]: { status: "error", message: "库房位置最多 64 字" },
      }));
      return;
    }
    if (member.status === "received" && !nextLoc) {
      setLocationFeedback(prev => ({
        ...prev,
        [id]: { status: "error", message: "已入库物料库房位置不能为空" },
      }));
      return;
    }
    const prevLoc = String(member.location ?? "").trim();
    if (prevLoc === nextLoc && !(id in locationInFlightRef.current)) {
      setLocationDrafts(prev => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setLocationFeedback(prev =>
        prev[id]?.status === "error" ? { ...prev, [id]: { status: "idle" } } : prev,
      );
      return;
    }
    if (locationInFlightRef.current[id] === nextLoc) return;
    const seq = (locationSeqRef.current[id] || 0) + 1;
    locationSeqRef.current[id] = seq;
    locationInFlightRef.current[id] = nextLoc;
    setLocationDrafts(prev => ({ ...prev, [id]: nextLoc }));
    setLocationFeedback(prev => ({ ...prev, [id]: { status: "saving" } }));
    try {
      await onSaveLocation(member, nextLoc);
      if (locationSeqRef.current[id] === seq) {
        delete locationInFlightRef.current[id];
        flashCellSaved(id, setLocationFeedback, locationTimersRef);
      }
    } catch (error: any) {
      if (locationSeqRef.current[id] === seq) {
        delete locationInFlightRef.current[id];
        setLocationFeedback(prev => ({
          ...prev,
          [id]: { status: "error", message: error?.message || "保存库房位置失败" },
        }));
      }
    }
  };

  const commitLocationCellDirection = (member: any, rowIndex: number, step: -1 | 0 | 1) => {
    if (!onSaveLocation || member.status === "cancelled") return;
    const id = Number(member.id);
    const raw = locationDrafts[id] ?? String(member.location ?? "");
    const trimmed = raw.trim();
    if (trimmed.length > 64) {
      setLocationFeedback(prev => ({
        ...prev,
        [id]: { status: "error", message: "库房位置最多 64 字" },
      }));
      return;
    }
    if (member.status === "received" && !trimmed) {
      setLocationFeedback(prev => ({
        ...prev,
        [id]: { status: "error", message: "已入库物料库房位置不能为空" },
      }));
      return;
    }
    if (step !== 0) {
      locationSkipBlurRef.current[id] = true;
      const candidates =
        step > 0
          ? visibleMembers.slice(rowIndex + 1)
          : visibleMembers.slice(0, rowIndex).reverse();
      const targetMember = candidates.find(item => item.status !== "cancelled");
      if (targetMember) {
        const target = locationInputRefs.current[Number(targetMember.id)];
        if (target) {
          target.focus();
          target.select();
        }
      } else {
        locationInputRefs.current[id]?.blur();
      }
    }
    void saveLocationValue(member, raw);
  };

  return (
    <div className={modalMode ? "inbound-document-members i2-members-in-modal" : "inbound-document-members"}>
      <div className="i2-members-head">
        <div className="i2-members-meta">
          <span>共 <strong>{activeMembers.length}</strong> 种物料</span>
          <span className="i2-members-sep">·</span>
          <span>合计 <strong>{formatMemberQty(totalQty)}</strong> 件</span>
          {costTotalText && !modalMode && (
            <>
              <span className="i2-members-sep">·</span>
              <span>采购总成本 <strong>{costTotalText}</strong></span>
            </>
          )}
          {inboundDateText && (
            <>
              <span className="i2-members-sep">·</span>
              <span>日期 <strong>{inboundDateText}</strong></span>
            </>
          )}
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
        {(modalMode || allMembers.length > 5) && (
          <input
            type="search"
            className="i2-members-filter"
            aria-label="筛选本单物料"
            placeholder="筛选料号 / 品牌"
            value={keyword}
            onChange={event => setKeyword(event.target.value)}
            onClick={event => event.stopPropagation()}
          />
        )}
      </div>
      {modalMode && (
        <>
          <div className="i2-members-profit-bar" aria-label="本单真实与预期利润看板">
            <div
              className="i2-profit-card"
              title={
                isPackageOrder
                  ? "整单打包采购总成本（含采购费用）"
                  : "本单采购总成本（含采购费用）"
              }
            >
              <div className="i2-profit-label">采购成本</div>
              <div className="i2-profit-main">
                {profit.costTotalCents != null
                  ? formatYuanFromCents(profit.costTotalCents)
                  : costTotalText || "—"}
              </div>
            </div>

            <div
              className={`i2-profit-card${
                profit.realizedProfitCents != null && profit.realizedProfitCents > 0n
                  ? " is-positive"
                  : ""
              }`}
              title={`已实出 ${formatMemberQty(profit.totalShippedQty)} 件${profit.totalReservedQty > 0 ? `，预留待发 ${formatMemberQty(profit.totalReservedQty)} 件` : ""}`}
            >
              <div className="i2-profit-label">
                已出货
                {profit.totalShippedQty > 0 ? ` · ${formatMemberQty(profit.totalShippedQty)} 件` : ""}
                {profit.totalReservedQty > 0 ? ` · 预留 ${formatMemberQty(profit.totalReservedQty)}` : ""}
              </div>
              <div className="i2-profit-main">
                {formatYuanFromCents(profit.realizedSalesCents)}
              </div>
              <div className="i2-profit-sub">
                {isPackageOrder ? (
                  profit.costTotalCents == null ? (
                    "—"
                  ) : profit.isPaidBack ? (
                    <span className="i2-profit-pos">
                      实利 {formatSignedYuanFromCents(profit.realizedProfitCents)}
                    </span>
                  ) : profit.totalShippedQty === 0 ? (
                    <span className="i2-profit-accent">回本 0%</span>
                  ) : (
                    <>
                      <span className="i2-profit-accent">回本 {profit.paybackRatePct ?? 0}%</span>
                      {" · "}差 {formatYuanFromCents(profit.paybackGapCents)}
                    </>
                  )
                ) : profit.hasRealizedSales && profit.realizedProfitCents != null ? (
                  <span className={profit.realizedProfitCents >= 0n ? "i2-profit-pos" : "i2-profit-neg"}>
                    实利 {formatSignedYuanFromCents(profit.realizedProfitCents)}
                  </span>
                ) : (
                  "—"
                )}
              </div>
            </div>

            <div
              className={`i2-profit-card${
                profit.expectedProfitCents != null && profit.expectedProfitCents > 0n
                  ? " is-positive"
                  : ""
              }`}
              title={`余货 ${formatMemberQty(profit.totalRemainingQty)} 件`}
            >
              <div className="i2-profit-label">预期货值</div>
              <div className="i2-profit-main">
                {formatYuanFromCents(profit.remainingExpectedValueCents)}
              </div>
              <div className="i2-profit-sub">
                {profit.expectedProfitCents != null &&
                (profit.pricedItemCount > 0 || profit.totalShippedQty > 0) ? (
                  <span className={profit.expectedProfitCents >= 0n ? "i2-profit-pos" : "i2-profit-neg"}>
                    预期利润 {formatSignedYuanFromCents(profit.expectedProfitCents)}
                  </span>
                ) : (
                  "预期利润 —"
                )}
              </div>
            </div>

            <div className={`i2-profit-card${profit.unpricedRemainingItemCount > 0 ? " is-warn" : ""}`}>
              <div className="i2-profit-label">定价进度</div>
              <div className="i2-profit-main">
                {profit.pricedItemCount} / {profit.activeItemCount}
              </div>
            </div>
          </div>

          <div className="i2-members-toolbar">
            <div className="i2-members-pills" role="group" aria-label="物料快速筛选">
              {(
                [
                  ["all", `全部 (${members.length})`],
                  ["unpriced", `待定价 (${profit.unpricedRemainingItemCount})`],
                  ["shipped", `已出货 (${shippedActiveCount})`],
                  ["remaining", `有余货 (${remainingActiveCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`i2-members-pill${quickFilter === key ? " on" : ""}`}
                  aria-pressed={quickFilter === key}
                  onClick={event => {
                    event.stopPropagation();
                    setQuickFilter(key);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {showBatchSelectColumn && selectableVisibleMembers.length > 0 && (
              <button
                type="button"
                className="i2-batch-btn"
                onClick={event => {
                  event.stopPropagation();
                  toggleSelectAllVisible(!allVisibleSelected);
                }}
              >
                {allVisibleSelected
                  ? "取消全选当前筛选"
                  : `全选当前筛选 (${selectableVisibleMembers.length})`}
              </button>
            )}
          </div>

          {showBatchSelectColumn && selectedMembers.length > 0 && (
            <div className="i2-members-batch-bar" role="region" aria-label="低值物料批量操作">
              <span>
                已勾选 <strong>{selectedMembers.length}</strong> 种物料（共 <strong>{formatMemberQty(selectedTotalQty)}</strong> 件）
              </span>
              <div className="i2-members-batch-actions">
                {onBundleMembers && (
                  <button
                    type="button"
                    className="i2-batch-btn is-primary"
                    disabled={selectedMembers.length < 2}
                    title={
                      selectedMembers.length < 2
                        ? "请至少勾选 2 条低值物料进行打包归并"
                        : "将勾选的低值物料（如阻容感）归并为 1 条清尾汇总包，打包总价与付款不变且可直接走业务订单售出"
                    }
                    onClick={event => {
                      event.stopPropagation();
                      onBundleMembers(selectedMembers, document);
                    }}
                  >
                    一键打包归并 ({selectedMembers.length})
                  </button>
                )}
                {onBatchDeleteMembers && (
                  <button
                    type="button"
                    className="i2-batch-btn is-danger"
                    disabled={activeMembers.length - selectedMembers.length < 1}
                    title={
                      activeMembers.length - selectedMembers.length < 1
                        ? "整单至少保留 1 条活跃物料；如需作废整单请在外层使用「作废」"
                        : "批量删除勾选物料，整单打包总价、付款与高值物料保持不变"
                    }
                    onClick={event => {
                      event.stopPropagation();
                      onBatchDeleteMembers(selectedMembers, document);
                    }}
                  >
                    批量删除 ({selectedMembers.length})
                  </button>
                )}
                <button
                  type="button"
                  className="i2-batch-btn"
                  onClick={event => {
                    event.stopPropagation();
                    setSelectedIds(new Set());
                  }}
                >
                  取消勾选
                </button>
              </div>
            </div>
          )}
        </>
      )}
      <div className="i2-members-scroll">
        <table className="crm-table i2-members-table" aria-label="完整物料明细">
          <colgroup>
            {showBatchSelectColumn && <col className="i2-members-col-check" />}
            <col className="i2-members-col-rk" />
            <col className="i2-members-col-part" />
            <col className="i2-members-col-dc" />
            <col className="i2-members-col-price" />
            <col className="i2-members-col-qty" />
            <col className="i2-members-col-loc" />
            <col className="i2-members-col-note" />
            <col className="i2-members-col-status" />
            {showSupplierColumn && <col className="i2-members-col-supplier" />}
            {showActionsColumn && <col className="i2-members-col-actions" />}
          </colgroup>
          <thead>
            <tr>
              {showBatchSelectColumn && (
                <th className="i2-members-check-cell">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    aria-label="全选当前物料"
                    checked={allVisibleSelected}
                    disabled={selectableVisibleMembers.length === 0}
                    onChange={event => toggleSelectAllVisible(event.target.checked)}
                    onClick={event => event.stopPropagation()}
                  />
                </th>
              )}
              <th className="i2-members-rk-head" title="本单物料序号（悬停查看或点击复制底层完整子单号）">序号</th>
              <th>料号 / 品牌</th>
              <th>DC</th>
              <th className="inbound-numeric" title="预计出货价格，回车或 Tab 自动保存并跳下一行">拟定价</th>
              <th className="inbound-numeric" title="计划入库 / 实到数量（有出货时次行显示已出货与剩余数量）">计划 / 实到</th>
              <th>库房位置</th>
              <th title="每条物料备注，直接输入后回车或失焦自动保存">备注</th>
              <th>状态</th>
              {showSupplierColumn && <th>供应商</th>}
              {showActionsColumn && <th className="i2-members-actions-col">操作</th>}
            </tr>
          </thead>
          <tbody>
            {visibleMembers.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="i2-members-empty">
                  {keyword.trim()
                    ? `未找到匹配“${keyword.trim()}”的物料`
                    : quickFilter === "unpriced"
                      ? "当前单据所有余货物料均已填写拟定价"
                      : quickFilter === "shipped"
                        ? "当前单据暂无已真实出货的物料"
                        : "暂无符合条件的物料"}
                </td>
              </tr>
            ) : (
              visibleMembers.map((member, rowIndex) => {
                const isCancelled = member.status === "cancelled";
                const id = Number(member.id);
                const seqNo = memberSeqMap.get(id) ?? rowIndex + 1;
                const rowProfit = profit.itemsById[id];
                const isSelected = showBatchSelectColumn && selectedIds.has(id);
                const priceValue = priceDrafts[id] ?? formatInboundPricePlain(member.plannedSalePrice);
                const priceCellState = priceFeedback[id] || { status: "idle" };
                const noteValue = noteDrafts[id] ?? String(member.note ?? "");
                const noteCellState = noteFeedback[id] || { status: "idle" };
                const locationValue = locationDrafts[id] ?? String(member.location ?? "");
                const locationCellState = locationFeedback[id] || { status: "idle" };
                const isPrimaryPoolRow = isPackagePrimaryMember(member);
                const deleteBlockedReason = isCancelled
                  ? "该明细已删除"
                  : activeMembers.length <= 1
                    ? "整单仅剩最后 1 条物料，请在外层操作菜单中使用「作废」"
                    : "";
                return (
                <tr
                  key={member.id}
                  ref={notifications.getRow(`inbound:${member.id}`).ref}
                  className={
                    isCancelled
                      ? "i2-members-row-cancelled"
                      : isSelected
                        ? "i2-members-row-selected"
                        : undefined
                  }
                >
                  {showBatchSelectColumn && (
                    <td className="i2-members-check-cell">
                      <input
                        type="checkbox"
                        aria-label={`选择物料 ${member.partNumber}`}
                        disabled={isCancelled}
                        checked={isSelected}
                        onChange={() => toggleSelectMember(id)}
                        onClick={event => event.stopPropagation()}
                      />
                    </td>
                  )}
                  <td className="i2-members-rk">
                    <button
                      type="button"
                      className="i2-members-rk-btn"
                      title={`${member.slipNo}（点击复制完整子单号）`}
                      aria-label={`复制单号 ${member.slipNo}`}
                      onClick={event => {
                        event.stopPropagation();
                        void copyText(member.slipNo, "单号");
                      }}
                    >
                      {seqNo}
                    </button>
                    {!modalMode && (
                      <AdminNewInformationRowBadge
                        isNew={notifications.getRow(`inbound:${member.id}`).isNew}
                      />
                    )}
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
                    {onSavePlannedSalePrice && !isCancelled ? (
                      <input
                        ref={node => {
                          priceInputRefs.current[id] = node;
                        }}
                        type="text"
                        inputMode="decimal"
                        className={`crm-input i2-members-inline-input i2-members-price-input${
                          priceCellState.status !== "idle" ? ` is-${priceCellState.status}` : ""
                        }`}
                        aria-label={`拟定价 ${member.slipNo}`}
                        aria-invalid={priceCellState.status === "error" || undefined}
                        placeholder="输入价格"
                        title={
                          priceCellState.status === "error"
                            ? priceCellState.message
                            : priceCellState.status === "saving"
                              ? "正在保存拟定价…"
                              : "预计出货拟定价（回车保存并跳下一行，失焦自动保存）"
                        }
                        value={priceValue}
                        onClick={event => event.stopPropagation()}
                        onChange={event => {
                          const nextVal = event.target.value;
                          setPriceDrafts(prev => ({ ...prev, [id]: nextVal }));
                          if (priceCellState.status === "error" || priceCellState.status === "saved") {
                            setPriceFeedback(prev => ({ ...prev, [id]: { status: "idle" } }));
                          }
                        }}
                        onBlur={() => {
                          if (priceSkipBlurRef.current[id]) {
                            priceSkipBlurRef.current[id] = false;
                            return;
                          }
                          commitPriceCell(member, rowIndex, false);
                        }}
                        onKeyDown={event => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitPriceCellDirection(member, rowIndex, 1);
                          } else if (event.key === "Tab") {
                            event.preventDefault();
                            commitPriceCellDirection(member, rowIndex, event.shiftKey ? -1 : 1);
                          } else if (event.key === "Escape") {
                            event.preventDefault();
                            event.stopPropagation();
                            event.nativeEvent.stopImmediatePropagation?.();
                            priceSkipBlurRef.current[id] = true;
                            setPriceDrafts(prev => {
                              if (!(id in prev)) return prev;
                              const next = { ...prev };
                              delete next[id];
                              return next;
                            });
                            setPriceFeedback(prev => ({ ...prev, [id]: { status: "idle" } }));
                            event.currentTarget.blur();
                          }
                        }}
                      />
                    ) : (
                      <span className="tabular-nums text-slate-600">
                        {formatInboundPriceDisplay(member.plannedSalePrice)}
                      </span>
                    )}
                    {modalMode && rowProfit && rowProfit.shippedQty > 0 ? (
                      <div
                        className="i2-members-sub-line is-realized"
                        title={`业务订单已真实出货 ${rowProfit.shippedQty} 件，累计实收 ${formatYuanFromCents(rowProfit.shippedRevenueCents)}`}
                      >
                        实售 {rowProfit.shippedAvgPrice != null ? `¥${formatInboundPricePlain(rowProfit.shippedAvgPrice)}` : "—"}
                      </div>
                    ) : modalMode && rowProfit && !isCancelled && rowProfit.hasPlannedPrice && rowProfit.remainingQty > 0 ? (
                      <div
                        className="i2-members-sub-line"
                        title={`剩余 ${rowProfit.remainingQty} 件 × 拟定价预计货值`}
                      >
                        余值 {formatYuanFromCents(rowProfit.remainingExpectedValueCents)}
                      </div>
                    ) : null}
                  </td>
                  {(() => {
                    const qtyText = `${formatMemberQty(member.qty)} / ${member.actualQty == null ? "—" : formatMemberQty(member.actualQty)}`;
                    return (
                      <td
                        className="inbound-numeric i2-members-qty-cell"
                        title={
                          rowProfit && (rowProfit.shippedQty > 0 || rowProfit.reservedQty > 0)
                            ? `${qtyText}｜已真实出货 ${rowProfit.shippedQty} 件｜锁单待发 ${rowProfit.reservedQty} 件｜剩余未出 ${rowProfit.remainingQty} 件`
                            : qtyText
                        }
                      >
                        <div>{qtyText}</div>
                        {modalMode && rowProfit && (rowProfit.shippedQty > 0 || rowProfit.reservedQty > 0) && (
                          <div className="i2-members-sub-line">
                            已出 {formatMemberQty(rowProfit.shippedQty)} · 余 {formatMemberQty(rowProfit.remainingQty)}
                          </div>
                        )}
                      </td>
                    );
                  })()}
                  <td className="i2-members-note-cell">
                    {onSaveLocation && !isCancelled ? (
                      <input
                        ref={node => {
                          locationInputRefs.current[id] = node;
                        }}
                        type="text"
                        maxLength={64}
                        className={`crm-input i2-members-inline-input i2-members-note-input${
                          locationCellState.status !== "idle" ? ` is-${locationCellState.status}` : ""
                        }`}
                        aria-label={`库房位置 ${member.slipNo}`}
                        aria-invalid={locationCellState.status === "error" || undefined}
                        placeholder="填写库房"
                        title={
                          locationCellState.status === "error"
                            ? locationCellState.message
                            : locationCellState.status === "saving"
                              ? "正在保存库房位置…"
                              : locationValue || "填写库房位置"
                        }
                        value={locationValue}
                        onClick={event => event.stopPropagation()}
                        onChange={event => {
                          const nextVal = event.target.value;
                          setLocationDrafts(prev => ({ ...prev, [id]: nextVal }));
                          if (locationCellState.status === "error" || locationCellState.status === "saved") {
                            setLocationFeedback(prev => ({ ...prev, [id]: { status: "idle" } }));
                          }
                        }}
                        onBlur={() => {
                          if (locationSkipBlurRef.current[id]) {
                            locationSkipBlurRef.current[id] = false;
                            return;
                          }
                          commitLocationCellDirection(member, rowIndex, 0);
                        }}
                        onKeyDown={event => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitLocationCellDirection(member, rowIndex, 1);
                          } else if (event.key === "Tab") {
                            event.preventDefault();
                            commitLocationCellDirection(member, rowIndex, event.shiftKey ? -1 : 1);
                          } else if (event.key === "Escape") {
                            event.preventDefault();
                            event.stopPropagation();
                            event.nativeEvent.stopImmediatePropagation?.();
                            locationSkipBlurRef.current[id] = true;
                            setLocationDrafts(prev => {
                              if (!(id in prev)) return prev;
                              const next = { ...prev };
                              delete next[id];
                              return next;
                            });
                            setLocationFeedback(prev => ({ ...prev, [id]: { status: "idle" } }));
                            event.currentTarget.blur();
                          }
                        }}
                      />
                    ) : (
                      <div className="i2-members-truncate" title={member.location || "未填库房位置"}>
                        {member.location || "—"}
                      </div>
                    )}
                  </td>
                  <td className="i2-members-note-cell">
                    {onSaveNote && !isCancelled ? (
                      <input
                        ref={node => {
                          noteInputRefs.current[id] = node;
                        }}
                        type="text"
                        maxLength={500}
                        className={`crm-input i2-members-inline-input i2-members-note-input${
                          noteCellState.status !== "idle" ? ` is-${noteCellState.status}` : ""
                        }`}
                        aria-label={`备注 ${member.slipNo}`}
                        aria-invalid={noteCellState.status === "error" || undefined}
                        placeholder="填写备注"
                        title={
                          noteCellState.status === "error"
                            ? noteCellState.message
                            : noteCellState.status === "saving"
                              ? "正在保存备注…"
                              : noteValue || "点击填写备注（回车保存并跳下一行，失焦自动保存）"
                        }
                        value={noteValue}
                        onClick={event => event.stopPropagation()}
                        onChange={event => {
                          const nextVal = event.target.value;
                          setNoteDrafts(prev => ({ ...prev, [id]: nextVal }));
                          if (noteCellState.status === "error" || noteCellState.status === "saved") {
                            setNoteFeedback(prev => ({ ...prev, [id]: { status: "idle" } }));
                          }
                        }}
                        onBlur={() => {
                          if (noteSkipBlurRef.current[id]) {
                            noteSkipBlurRef.current[id] = false;
                            return;
                          }
                          commitNoteCell(member, rowIndex, false);
                        }}
                        onKeyDown={event => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitNoteCell(member, rowIndex, true);
                          } else if (event.key === "Escape") {
                            event.preventDefault();
                            event.stopPropagation();
                            event.nativeEvent.stopImmediatePropagation?.();
                            noteSkipBlurRef.current[id] = true;
                            setNoteDrafts(prev => {
                              if (!(id in prev)) return prev;
                              const next = { ...prev };
                              delete next[id];
                              return next;
                            });
                            setNoteFeedback(prev => ({ ...prev, [id]: { status: "idle" } }));
                            event.currentTarget.blur();
                          }
                        }}
                      />
                    ) : (
                      <div className="i2-members-truncate text-slate-600" title={member.note || ""}>
                        {member.note || "—"}
                      </div>
                    )}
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
                            title={
                              deleteBlockedReason ||
                              (isPrimaryPoolRow
                                ? "删除本条物料并自动将打包总价与主单归属迁移至下一条有效物料"
                                : "删除本条物料并冲销库存")
                            }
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
