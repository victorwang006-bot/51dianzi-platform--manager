import {
  emptyForm,
  todayLocal,
  newRequestId,
  uppercasePartNumber,
  formatInboundPriceDisplay,
  formatInboundPricePlain,
  parsePlannedSalePriceInput,
  type InboundPhoto,
} from "../lib/inboundOrderEditorModel";
import { documentActiveMembers, documentMembers, documentMemberIds, documentHasNew, documentHasSales, documentStatusLabel, documentPartPreviewTitle, presentInboundDocument } from "../lib/inboundLogicalDocument";
import { buildSupplierCorrection, hasSinglePaymentSupplier, paymentSupplierNames, supplierCategoryOptions, supplierPaymentAcknowledgementRequired, type SupplierCorrectionPayload } from "../lib/inboundSupplierCorrection";
import { InboundLogicalDocumentMembers, InboundReceiveMembers, isPackagePrimaryMember, type ReceiveMemberDraft } from "../components/inbound/InboundLogicalDocumentMembers";
import { inboundPackageFormValues } from "../lib/inboundPackagePricing";
import { InboundOrderEditor } from "../components/inbound/InboundOrderEditor";
import {
  __i2_fmt,
  __i2_scaled,
  __i2_round,
  __i2_money,
} from "../lib/inboundOrderMoney";
import "./InboundManagement.v2.css";
import * as React from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import PlatformLayout from "../../../../BusinessContentFrame";
import {
  AdminPage,
  AdminFilterBar,
  AdminDataPanel,
} from "@/components/admin/UnifiedAdminPage";
import "./InboundManagement.css";
import { CompanyStockReconciliationAction } from "../components/companyStock/CompanyStockReconciliationAction";
import { CompanyStockReconciliationForm } from "../components/companyStock/CompanyStockReconciliationForm";
import { useCompanyStockScope } from "../components/companyStock/useCompanyStockSession";
import type { CompanyStockReconciliationCandidate } from "../../../shared/companyStock";
import {
  computeInboundDocumentProfit,
  formatSignedYuanFromCents,
} from "../../../shared/inboundProfit";
import { BulkInboundForm } from "../components/inbound/BulkInboundForm";
import {
  InboundDocuments,
  InboundDocumentDetails,
} from "../components/inbound/InboundDocuments";
import {
  stableInboundDocuments,
  useInboundDocumentDraft,
  type AccessInboundDocument,
  type AuthorizedInboundDocument,
  type InboundDocumentUploadInput,
} from "../components/inbound/inboundDocumentDraft";
import {
  businessStorageScope,
  useBusinessScope,
} from "../../../../BusinessScope";
import { useAdminNewInformationContextRows } from "../../../../../lib/adminNewInformation";
import { AdminNewInformationRowBadge } from "../../../../../components/admin/AdminNewInformationBadge";
import {
  defaultProcurementBuyer,
  procurementBuyerOptionLabel,
  readProcurementBuyerScope,
  selectedProcurementBuyer,
} from "../components/inbound/procurementBuyerSelection";
import { ConfirmDialog } from "../components/customers/ConfirmDialog";
import {
  ErpHelperText,
  ErpSegmentedControl,
} from "../components/erp/ErpFormControls";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import { Input } from "../components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { trpc } from "../../../../api/business-trpc";
import { toast } from "sonner";
import { ChevronDown, Loader2, Plus, X } from "lucide-react";
import { useLocation } from "wouter";
import {
  CNY_TAX_EXCLUDED,
  CNY_TAX_INCLUDED,
  DEFAULT_INBOUND_TAX_RATE,
  INBOUND_TAX_RATE_OPTIONS,
  MAX_INBOUND_TAX_RATE,
  normalizeInboundPricing,
  type InboundPriceBasis,
} from "../../../shared/inboundPricing";
import {
  INBOUND_PAYMENT_PAID,
  INBOUND_PAYMENT_PARTIAL,
  INBOUND_PAYMENT_UNPAID,
  MAX_INBOUND_QTY,
  formatInboundMoney,
  inboundMoneyCents,
  inboundMoneyStringFromCents,
  inboundPayableCents,
  normalizeInboundMoney,
  type InboundPaymentMode,
} from "../../../shared/inboundPayment";

const PAGE_SIZE = 10;
const PART_NUMBER_LOOKUP_MIN_LENGTH = 2;
const PART_NUMBER_LOOKUP_LIMIT = 8;
const currentYear = new Date().getFullYear();
const yearSuggestions = Array.from({ length: currentYear - 1989 }, (_, i) =>
  String(currentYear - i),
);
const readFileAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(file);
  });

type InboundStatus = "in_transit" | "received" | "cancelled";
type InboundPaymentCategory =
  | "untracked"
  | "unpaid"
  | "partial"
  | "paid"
  | "overpaid"
  | "refunded"
  | "cancelled_pending";
type InboundRow = {
  id: number;
  slipNo: string;
  partNumber: string;
  brand: string | null;
  qty: number;
  unitCost: string | null;
  unitCostBasis: string | null;
  taxRate: string | null;
  unitCostTaxIncluded: string | null;
  costTotal?: string | null;
  unitCostWithFees?: string | null;
  unitCostTaxExcluded: string | null;
  prodYear: string | null;
  supplierName: string | null;
  supplierContact: string | null;
  supplierPhone: string | null;
  packageType: string | null;
  lotNumber: string | null;
  supplierOrderNo: string | null;
  status: InboundStatus;
  inboundDate: string;
  actualInboundDate: string | null;
  actualQty: number | null;
  operator: string | null;
  buyerUserId?: number | null;
  location: string | null;
  warehouseAddress?: string | null;
  procurementRegion?: string | null;
  priceMissing?: boolean | number;
  bulkBatchId?: number | null;
  packagePoolId?: number | null;
  packagePoolCode?: string | null;
  packagePricingBasis?: string | null;
  packageTaxRate?: string | number | null;
  packageTotalCostTaxIncluded?: string | null;
  packageTotalCostTaxExcluded?: string | null;
  packagePoolVersion?: number | null;
  packagePoolItemCount?: number | null;
  packagePrimaryInboundOrderId?: number | null;
  isPackagePrimaryRow?: boolean;
  plannedSalePrice?: string | null;
  note: string | null;
  receivedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  photos: unknown;
  paymentTrackedAt: Date | null;
  paymentTracked: boolean;
  paymentCategory: InboundPaymentCategory;
  payableAmount: string | null;
  paidAmount: string;
  outstandingAmount: string | null;
  paymentPercentage: number | null;
  linkedSalesOrderCount?: number;
  createdAt: Date;
  revision?: number;
  documentKey?: string;
  items?: InboundRow[];
  documentStatus?: "in_transit" | "partial" | "received" | "cancelled";
  documentItemCount?: number;
  documentTotalQty?: number;
  documentCostTotal?: string | null;
  documentPayableAmount?: string | null;
  documentPaidAmount?: string;
  documentOutstandingAmount?: string | null;
  documentPaymentCategory?: InboundPaymentCategory;
  documentRevision?: string;
  costs?: any[];
  shippedQty?: number;
  shippedRevenue?: string;
  reservedQty?: number;
  documentUnpricedItemCount?: number;
  documentHasUnpriced?: boolean;
};
type InboundCancelScope = { ids: number[] } | { bulkBatchId: number };
type InboundCancelPreview = {
  count: number;
  ignoredCount: number;
  paidCount: number;
  paidAmount: string;
  paymentFingerprint: string;
  rows: Array<{
    id: number;
    slipNo: string;
    partNumber: string;
    status: InboundStatus;
    bulkBatchId: number | null;
    paidAmount: string;
  }>;
};

const emptyFilters = () => ({
  supplierName: "",
  operator: "",
  partNumber: "",
  slipNo: "",
  status: "",
  paymentCategory: "",
  dateFrom: "",
  dateTo: "",
});
const fmtDate = (value?: string | null) => (value || "").slice(0, 10);
const fmtQty = (value: number) => Number(value).toLocaleString("zh-CN");
const fmtMoney = (value: number) =>
  value.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
const fmtUnitCost = (value: number) =>
  value.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
const priceBasisLabel = (basis?: string | null, hasCost = false) =>
  basis === CNY_TAX_EXCLUDED ? "未税" : hasCost ? "含税" : "-";
const statusMeta: Record<InboundStatus, { label: string; className: string }> =
  {
    in_transit: { label: "在途", className: "bg-[#E8F0FE] text-[#185FA5]" },
    received: { label: "已入库", className: "bg-[#EAF6EE] text-[#1B7F4B]" },
    cancelled: { label: "已作废", className: "bg-[#F4F4F4] text-[#777]" },
  };
const paymentMeta: Record<
  InboundPaymentCategory,
  { label: string; className: string }
> = {
  untracked: { label: "未登记", className: "bg-[#F4F4F4] text-[#777]" },
  unpaid: { label: "未付款", className: "bg-[#FFF4E5] text-[#8A4B08]" },
  partial: { label: "部分付款", className: "bg-[#E8F0FE] text-[#185FA5]" },
  paid: { label: "已付全款", className: "bg-[#EAF6EE] text-[#1B7F4B]" },
  overpaid: { label: "超付待处理", className: "bg-[#FDECEC] text-[#B42318]" },
  refunded: { label: "已线下退款", className: "bg-[#F4F4F4] text-[#666]" },
  cancelled_pending: {
    label: "作废待退款",
    className: "bg-[#FDECEC] text-[#B42318]",
  },
};
const inboundStatusDotClass: Record<InboundStatus, string> = {
  in_transit: "text-blue-500",
  received: "text-emerald-500",
  cancelled: "text-slate-400",
};
const paymentStatusDotClass: Record<InboundPaymentCategory, string> = {
  untracked: "text-slate-400",
  unpaid: "text-amber-500",
  partial: "text-blue-500",
  paid: "text-emerald-500",
  overpaid: "text-red-500",
  refunded: "text-slate-400",
  cancelled_pending: "text-amber-500",
};

export default function InboundManagement() {
  const [location, navigate] = useLocation();
  const {
    frontUser,
    merchantId,
    staffPrincipal,
    storageScope,
    contextVerification,
    onAuthorizationError,
  } = useBusinessScope();
  const companyScope = useCompanyStockScope();
  const activeInboundIdentity =
    location.split(/[?#]/, 1)[0] === "/inbound" &&
    contextVerification.state === "verified" &&
    contextVerification.identity === storageScope &&
    businessStorageScope() === storageScope &&
    staffPrincipal.frontendUserId === frontUser.id;
  const buyerDefaultInitialized = useRef(false);
  const readUrlSlipNo = () => {
    try {
      return typeof window !== "undefined"
        ? (new URLSearchParams(window.location.search).get("slipNo") || "").trim()
        : "";
    } catch {
      return "";
    }
  };
  const initialUrlSlipNo = readUrlSlipNo();
  const autoOpenedSlipRef = useRef<string | null>(null);
  const [filterInput, setFilterInput] = useState(() => ({
    ...emptyFilters(),
    ...(initialUrlSlipNo ? { slipNo: initialUrlSlipNo } : {}),
  }));
  const [filters, setFilters] = useState(() => ({
    ...emptyFilters(),
    ...(initialUrlSlipNo ? { slipNo: initialUrlSlipNo } : {}),
  }));
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [entryMode, setEntryMode] = useState<"single" | "bulk">("single");
  const [bulkDirty, setBulkDirty] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkClose, setConfirmBulkClose] = useState(false);
  const [editingRow, setEditingRow] = useState<InboundRow | null>(null);
  const [detailRow, setDetailRow] = useState<InboundRow | null>(null);
  const [receiveRow, setReceiveRow] = useState<InboundRow | null>(null);
  const [receiveForm, setReceiveForm] = useState({
    actualInboundDate: todayLocal(),
    actualQty: "",
    location: "",
  });
  const [receiveMembers, setReceiveMembers] = useState<ReceiveMemberDraft[]>([]);
  const [membersModalDocId, setMembersModalDocId] = useState<number | null>(null);
  const [documentPaymentData, setDocumentPaymentData] = useState<any>(null);
  const [documentPaymentLoading, setDocumentPaymentLoading] = useState(false);
  const [documentPaymentError, setDocumentPaymentError] = useState("");
  const [receiveRequestId, setReceiveRequestId] = useState(newRequestId());
  const [createRequestId, setCreateRequestId] = useState(newRequestId());
  const [cancelRow, setCancelRow] = useState<InboundRow | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelRefundConfirmed, setCancelRefundConfirmed] = useState(false);
  const [cancelPaymentFingerprint, setCancelPaymentFingerprint] = useState("");
  const [batchCancelScope, setBatchCancelScope] =
    useState<InboundCancelScope | null>(null);
  const [batchCancelPreview, setBatchCancelPreview] =
    useState<InboundCancelPreview | null>(null);
  const [batchCancelReason, setBatchCancelReason] = useState("");
  const [batchRefundConfirmed, setBatchRefundConfirmed] = useState(false);
  const [batchCancelLoading, setBatchCancelLoading] = useState(false);
  const [paymentRow, setPaymentRow] = useState<InboundRow | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: "",
    paymentDate: todayLocal(),
    note: "",
  });
  const paymentOpenGeneration = useRef(0);
  const paymentIdentity = `${storageScope}:${frontUser.id}:${merchantId}:${staffPrincipal.frontendUserId}:${contextVerification.state}:${contextVerification.authorizationVersion}:${activeInboundIdentity}`;
  const livePaymentIdentity = useRef(paymentIdentity);
  const [supplierCorrectionOpen, setSupplierCorrectionOpen] = useState(false);
  const [supplierNameDraft, setSupplierNameDraft] = useState("");
  const [sameSupplierConfirmed, setSameSupplierConfirmed] = useState(false);
  const [paymentHistoryConfirmed, setPaymentHistoryConfirmed] = useState(false);
  const [supplierCategoryNames, setSupplierCategoryNames] = useState<string[]>([]);
  const [supplierCorrectionPreview, setSupplierCorrectionPreview] = useState<ReturnType<typeof buildSupplierCorrection> | null>(null);
  const [supplierCorrectionStatus, setSupplierCorrectionStatus] = useState<"editing" | "preview" | "busy" | "unknown" | "conflict">("editing");
  const [supplierCorrectionError, setSupplierCorrectionError] = useState("");
  const supplierCorrectionAttempt = useRef<{ payload: SupplierCorrectionPayload; ticket: number; identity: string } | null>(null);
  const supplierCorrectionBusy = useRef(false);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const paymentSubmittingRef = useRef(false);
  const paymentDialogFlow = useRef<"supplier" | "void" | null>(null);
  const closePayment = () => {
    if (supplierCorrectionBusy.current || supplierCorrectionAttempt.current || paymentSubmittingRef.current) return;
    paymentOpenGeneration.current++;
    paymentDialogFlow.current = null;
    setPaymentRow(null); setDocumentPaymentData(null); setDocumentPaymentError("");
    setSupplierCorrectionOpen(false); setSupplierCorrectionPreview(null);
    setVoidPaymentEntry(null); setVoidPaymentReason("");
  };
  useLayoutEffect(() => {
    livePaymentIdentity.current = paymentIdentity;
    paymentOpenGeneration.current++;
    supplierCorrectionAttempt.current = null;
    supplierCorrectionBusy.current = false;
    paymentSubmittingRef.current = false;
    paymentDialogFlow.current = null;
    setPaymentSubmitting(false);
    setPaymentRow(null); setDocumentPaymentData(null); setDocumentPaymentLoading(false); setDocumentPaymentError("");
    setSupplierCorrectionOpen(false); setSupplierCorrectionPreview(null); setSupplierCorrectionStatus("editing");
    setVoidPaymentEntry(null); setVoidPaymentReason("");
    return () => { paymentOpenGeneration.current++; };
  }, [paymentIdentity]);
  const [paymentRequestId, setPaymentRequestId] = useState(newRequestId());
  const [voidPaymentEntry, setVoidPaymentEntry] = useState<{
    id: number;
    amount: string;
    ticket: number;
    identity: string;
  } | null>(null);
  const [voidPaymentReason, setVoidPaymentReason] = useState("");
  const [form, setForm] = useState(emptyForm());
  const [showMore, setShowMore] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [partLookupKeyword, setPartLookupKeyword] = useState("");
  const [partDropdownOpen, setPartDropdownOpen] = useState(false);
  const [activePartIndex, setActivePartIndex] = useState(-1);
  const [actionMenu, setActionMenu] = useState<{
    row: InboundRow;
    x: number;
    y: number;
  } | null>(null);
  const [reconciliation, setReconciliation] = useState<{
    candidate: CompanyStockReconciliationCandidate;
    identity: string;
  } | null>(null);
  const [reconciliationDirty, setReconciliationDirty] = useState(false);
  const [reconciliationBusy, setReconciliationBusy] = useState(false);
  const reconciliationIdentity = companyScope.identityKey;
  useEffect(() => {
    setReconciliation(null);
    setReconciliationDirty(false);
    setReconciliationBusy(false);
  }, [reconciliationIdentity]);
  const closeReconciliation = () => {
    if (
      reconciliationBusy ||
      (reconciliationDirty && !window.confirm("核对尚未保存，确认放弃？"))
    )
      return;
    setReconciliation(null);
  };
  const [paymentOverviewOpen, setPaymentOverviewOpen] = useState(false);
  const partLookupDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const activePartLookupRef = useRef("");
  const partInputWrapRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const paymentOverviewWrapRef = useRef<HTMLDivElement>(null);
  const paymentOverviewTriggerRef = useRef<HTMLButtonElement>(null);
  const paymentOverviewPopoverRef = useRef<HTMLDivElement>(null);
  const closePaymentOverview = useCallback(() => {
    setPaymentOverviewOpen(false);
    requestAnimationFrame(() => paymentOverviewTriggerRef.current?.focus());
  }, []);
  const trpcUtils = trpc.useUtils();
  // These tax/photo procedures are deployed with the inbound API migration; keep the UI compatible while this frontend file is replayed independently.
  const inboundApi = trpc.inbound as any;
  const inboundUtils = trpcUtils.inbound as any;

  // One parent-owned candidate query serves both entry modes; editing preserves history.
  const buyersQuery = inboundApi.procurementBuyers.useQuery(undefined, {
    enabled: formOpen && !editingRow,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const buyerScope = useMemo(
    () =>
      buyersQuery.isError || buyersQuery.isFetching
        ? null
        : readProcurementBuyerScope(buyersQuery.data, frontUser.id),
    [
      buyersQuery.data,
      buyersQuery.isError,
      buyersQuery.isFetching,
      frontUser.id,
    ],
  );
  const buyerError = buyersQuery.isError
    ? "采购员候选读取失败，请重试；不能使用自由文本代替"
    : buyersQuery.isFetching || buyersQuery.isLoading
      ? "正在核验采购员候选…"
      : !buyerScope
        ? "采购员候选与当前业务身份不一致或不可用，请重新获取"
        : "";
  const selectedBuyer = selectedProcurementBuyer(buyerScope, form.buyerUserId);
  useEffect(() => {
    if (
      !formOpen ||
      editingRow ||
      !buyerScope ||
      buyerDefaultInitialized.current
    )
      return;
    buyerDefaultInitialized.current = true;
    const buyer = defaultProcurementBuyer(buyerScope);
    setForm((current) => ({
      ...current,
      buyerUserId: buyer ? String(buyer.userId) : "",
      operator: buyer?.name ?? "",
    }));
  }, [formOpen, editingRow, buyerScope]);

  const queryInput = useMemo(() => {
    const next: Record<string, string> = { status: filters.status || "all" };
    for (const [key, value] of Object.entries(filters))
      if (value) next[key] = value;
    return Object.keys(next).length ? (next as any) : undefined;
  }, [filters]);
  const allRowsQuery = inboundApi.listDocuments.useQuery({ status: "all" });
  const listQuery = inboundApi.listDocuments.useQuery(queryInput);
  const { data: rows = [], isLoading, refetch } = listQuery;
  const { data: overview } = inboundApi.overview.useQuery() as {
    data?: {
      totalPaidAmount: string;
      inTransitPaidAmount: string;
      receivedPaidAmount: string;
      cancelledPaidAmount: string;
      untrackedCount: number;
      totalInventoryValue: string;
      totalInventoryQty: number;
      totalInventoryValueComplete: boolean;
      inventoryScopeAvailable?: boolean;
    };
  };
  const { data: detailPhotos = [], isFetching: detailPhotosLoading } =
    inboundApi.photos.useQuery(
      { id: detailRow?.id ?? 0 },
      { enabled: detailRow != null },
    ) as { data?: InboundPhoto[]; isFetching: boolean };
  const partLookupQuery = trpc.inbound.suggestPartNumbers.useQuery(
    { keyword: partLookupKeyword, limit: PART_NUMBER_LOOKUP_LIMIT },
    {
      enabled:
        formOpen && partLookupKeyword.length >= PART_NUMBER_LOOKUP_MIN_LENGTH,
      staleTime: 60_000,
      retry: false,
    },
  );
  const partSuggestions =
    partLookupKeyword === form.partNumber.trim()
      ? (partLookupQuery.data ?? [])
      : [];
  const pricingPreview = useMemo(() => {
    if (!form.unitCost.trim() || !form.taxRate.trim()) return null;
    try {
      return normalizeInboundPricing(
        Number(form.unitCost),
        form.unitCostBasis,
        Number(form.taxRate),
      );
    } catch {
      return null;
    }
  }, [form.unitCost, form.unitCostBasis, form.taxRate]);
  const payablePreview = useMemo(() => {
    const qty = Number(form.qty);
    if (!pricingPreview || !Number.isInteger(qty) || qty <= 0) return null;
    try {
      return inboundMoneyStringFromCents(
        inboundPayableCents(pricingPreview.unitCostTaxIncluded, qty),
      );
    } catch {
      return null;
    }
  }, [pricingPreview, form.qty]);
  const initialPaidPreview = useMemo(() => {
    if (form.paymentMode === INBOUND_PAYMENT_UNPAID) return "0.00";
    if (form.paymentMode === INBOUND_PAYMENT_PAID) return payablePreview;
    if (payablePreview == null) return null;
    if (form.paymentPercent === "custom") {
      try {
        return form.paymentAmount.trim()
          ? normalizeInboundMoney(form.paymentAmount)
          : null;
      } catch {
        return null;
      }
    }
    const percentage = BigInt(Number(form.paymentPercent));
    return inboundMoneyStringFromCents(
      (inboundMoneyCents(payablePreview) * percentage + BigInt(50)) /
        BigInt(100),
    );
  }, [
    form.paymentAmount,
    form.paymentMode,
    form.paymentPercent,
    payablePreview,
  ]);
  const initialOutstandingPreview = useMemo(() => {
    if (payablePreview == null || initialPaidPreview == null) return null;
    const payableCents = inboundMoneyCents(payablePreview);
    const paidCents = inboundMoneyCents(initialPaidPreview);
    return inboundMoneyStringFromCents(
      payableCents > paidCents ? payableCents - paidCents : BigInt(0),
    );
  }, [initialPaidPreview, payablePreview]);
  const list = useMemo(() => (rows as any[]).map(presentInboundDocument) as InboundRow[], [rows]);
  const membersModalDoc = useMemo(
    () =>
      membersModalDocId != null
        ? list.find(
            (item) =>
              item.id === membersModalDocId ||
              documentMemberIds(item).includes(membersModalDocId),
          ) ?? null
        : null,
    [list, membersModalDocId],
  );
  const filteredPaidSummary = useMemo(() => {
    let totalCents = BigInt(0);
    let inTransitCents = BigInt(0);
    let receivedCents = BigInt(0);
    let cancelledCents = BigInt(0);
    for (const row of list) {
      const cents = __i2_scaled(row?.paidAmount ?? "0", 2) ?? BigInt(0);
      totalCents += cents;
      if (row.status === "in_transit") inTransitCents += cents;
      else if (row.status === "received") receivedCents += cents;
      else if (row.status === "cancelled") cancelledCents += cents;
    }
    return {
      totalCents,
      inTransitCents,
      receivedCents,
      cancelledCents,
      orderCount: list.length,
    };
  }, [list]);
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = list.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  useEffect(() => {
    const slip = readUrlSlipNo();
    if (!slip || autoOpenedSlipRef.current === slip || !list.length) return;
    const matched = list.find((row) => documentMembers(row).some(member => member.slipNo === slip));
    if (matched) {
      autoOpenedSlipRef.current = slip;
      const member = documentMembers(matched).find(item => item.slipNo === slip)!;
      void openDetail({ ...matched, id: member.id });
    }
  }, [list]);
  // Never inspect the returned full array, hidden pages, preview rows or bulk proof rows.
  const notificationListReady =
    activeInboundIdentity &&
    companyScope.ready &&
    listQuery.isSuccess &&
    !listQuery.isError &&
    !listQuery.isFetching &&
    !listQuery.isPlaceholderData;
  const editorNotifications = useAdminNewInformationContextRows({ module: "inbound", scope: String(merchantId), listReady: Boolean(activeInboundIdentity && companyScope.ready && formOpen && editingRow), refs: activeInboundIdentity && companyScope.ready && formOpen && editingRow ? documentMemberIds(editingRow).map(id => `inbound:${id}`) : [] });
  const listTableRef = useRef<HTMLTableElement | null>(null);
  const [acknowledgedMemberRefs, setAcknowledgedMemberRefs] = useState<string[]>([]);
  const [dismissedMemberIds, setDismissedMemberIds] = useState<Set<number>>(() => new Set());
  useEffect(() => {
    setAcknowledgedMemberRefs([]);
    setDismissedMemberIds(new Set());
  }, [merchantId, storageScope]);
  const acknowledgeDocumentMembers = useCallback((row: InboundRow) => {
    const ids = documentMemberIds(row);
    if (ids.length === 0) return;
    setDismissedMemberIds((prev) => {
      let changed = false;
      for (const id of ids) {
        if (!prev.has(id)) {
          changed = true;
          break;
        }
      }
      if (!changed) return prev;
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
    setAcknowledgedMemberRefs((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const id of ids) {
        const ref = `inbound:${id}`;
        if (!next.has(ref)) {
          next.add(ref);
          changed = true;
        }
      }
      return changed ? Array.from(next) : prev;
    });
  }, []);
  const openedDocNotifications = useAdminNewInformationContextRows({
    module: "inbound",
    scope: String(merchantId),
    listReady: Boolean(
      activeInboundIdentity &&
        companyScope.ready &&
        acknowledgedMemberRefs.length > 0,
    ),
    refs: acknowledgedMemberRefs,
    retainUnreadWhileVisible: false,
  });
  useEffect(() => {
    const hostNode = listTableRef.current;
    if (!hostNode || acknowledgedMemberRefs.length === 0) return;
    const bound = acknowledgedMemberRefs
      .map((ref) => openedDocNotifications.getRow(ref)?.ref)
      .filter((callback): callback is (node: HTMLElement | null) => void => typeof callback === "function");
    bound.forEach((callback) => callback(hostNode));
    return () => {
      bound.forEach((callback) => callback(null));
    };
  }, [acknowledgedMemberRefs]);
  const newInformationRows = useAdminNewInformationContextRows({
    module: "inbound",
    refs: notificationListReady
      ? pageRows.flatMap((row) => documentMemberIds(row).map(id => `inbound:${id}`))
      : [],
    scope: String(merchantId),
    listReady: notificationListReady,
  });
  const isRowNew = (row: InboundRow) => {
    const ids = documentMemberIds(row);
    if (ids.length > 0 && ids.every((id) => dismissedMemberIds.has(id))) {
      return false;
    }
    return documentHasNew(row, newInformationRows.getRow);
  };
  // Preserve the original filtered page membership/pagination; only stable-sort this page.
  const displayedPageRows = [...pageRows].sort(
    (a, b) =>
      Number(isRowNew(b)) -
      Number(isRowNew(a)),
  );

  const createMutation = trpc.inbound.create.useMutation({
    onSuccess: (result) => {
      toast.success(
        result.status === "received"
          ? `入库单 ${result.slipNo} 已完成入库`
          : `在途单 ${result.slipNo} 已创建`,
      );
      setFormOpen(false);
      refetch();
      void inboundUtils.overview.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });
  const updateMutation = trpc.inbound.update.useMutation({
    onSuccess: () => {
      toast.success("在途单已更新");
      setFormOpen(false);
      setEditingRow(null);
      refetch();
      void inboundUtils.overview.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });
  const updateDetailsMutation = inboundApi.updateDetails.useMutation({
    onSuccess: () => {
      toast.success("入库单资料已更新");
      setFormOpen(false);
      setEditingRow(null);
      refetch();
    },
    onError: (error: { message: string }) => toast.error(error.message),
  });
  const memberUpdateDetailsMutation = inboundApi.updateDetails.useMutation({ retry: false });
  const memberReviseMutation = inboundApi.revise.useMutation({ retry: false });
  const memberUpdateInTransitMutation = trpc.inbound.update.useMutation({ retry: false });
  const memberCancelMutation = trpc.inbound.cancel.useMutation({ retry: false });
  const memberBatchDeleteMutation = trpc.inbound.batchDeletePackageMembers.useMutation({ retry: false });
  const memberBundleMutation = trpc.inbound.bundlePackageMembers.useMutation({ retry: false });
  const [memberEditState, setMemberEditState] = useState<{
    member: any;
    parentDoc: any;
    partNumber: string;
    brand: string;
    prodYear: string;
    qty: string;
    plannedSalePrice: string;
    location: string;
    note: string;
    reason: string;
  } | null>(null);
  const [memberEditSaving, setMemberEditSaving] = useState(false);
  const [memberEditError, setMemberEditError] = useState("");
  const [memberDeleteState, setMemberDeleteState] = useState<{
    member: any;
    parentDoc: any;
    reason: string;
  } | null>(null);
  const [memberDeleteSaving, setMemberDeleteSaving] = useState(false);
  const [memberDeleteError, setMemberDeleteError] = useState("");
  const [memberBatchDeleteState, setMemberBatchDeleteState] = useState<{
    members: any[];
    parentDoc: any;
    reason: string;
  } | null>(null);
  const [memberBatchDeleteSaving, setMemberBatchDeleteSaving] = useState(false);
  const [memberBatchDeleteError, setMemberBatchDeleteError] = useState("");
  const [memberBundleState, setMemberBundleState] = useState<{
    members: any[];
    parentDoc: any;
    partNumber: string;
    brand: string;
    qty: string;
    plannedSalePrice: string;
    location: string;
    note: string;
    reason: string;
  } | null>(null);
  const [memberBundleSaving, setMemberBundleSaving] = useState(false);
  const [memberBundleError, setMemberBundleError] = useState("");

  const refreshAfterMemberAction = useCallback(async () => {
    await Promise.allSettled([
      refetch(),
      inboundUtils.listDocuments.invalidate(),
      inboundUtils.overview.invalidate(),
    ]);
  }, [refetch, inboundUtils]);

  const handleSaveMemberPlannedSalePrice = useCallback(
    async (member: any, value: number | null) => {
      try {
        await memberUpdateDetailsMutation.mutateAsync({
          id: member.id,
          plannedSalePrice: value,
          plannedSalePriceOnly: true,
        });
        await refreshAfterMemberAction();
      } catch (error: any) {
        toast.error(error?.message || "保存拟定价失败");
        throw error;
      }
    },
    [memberUpdateDetailsMutation, refreshAfterMemberAction],
  );

  const handleSaveMemberNote = useCallback(
    async (member: any, note: string) => {
      try {
        await memberUpdateDetailsMutation.mutateAsync({
          id: member.id,
          note,
          noteOnly: true,
        });
        await refreshAfterMemberAction();
      } catch (error: any) {
        toast.error(error?.message || "保存备注失败");
        throw error;
      }
    },
    [memberUpdateDetailsMutation, refreshAfterMemberAction],
  );

  useEffect(() => {
    if (!membersModalDoc) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (
        memberEditState ||
        memberDeleteState ||
        memberBatchDeleteState ||
        memberBundleState
      )
        return;
      setMembersModalDocId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    membersModalDoc,
    memberEditState,
    memberDeleteState,
    memberBatchDeleteState,
    memberBundleState,
  ]);

  const handleOpenEditMember = useCallback((member: any, parentDoc: any) => {
    setMemberEditError("");
    setMemberEditState({
      member,
      parentDoc,
      partNumber: String(member.partNumber || ""),
      brand: String(member.brand || ""),
      prodYear: String(member.prodYear || ""),
      qty: String(
        member.status === "received"
          ? (member.actualQty ?? member.qty ?? "")
          : (member.qty ?? ""),
      ),
      plannedSalePrice: formatInboundPricePlain(member.plannedSalePrice),
      location: String(member.location || ""),
      note: String(member.note || ""),
      reason: "",
    });
  }, []);

  const handleSubmitEditMember = useCallback(async () => {
    if (!memberEditState || memberEditSaving) return;
    const {
      member,
      parentDoc,
      partNumber,
      brand,
      prodYear,
      qty,
      plannedSalePrice,
      location,
      note,
      reason,
    } = memberEditState;
    const isReceived = member.status === "received";
    const trimmedPart = uppercasePartNumber(partNumber).trim();
    const trimmedBrand = brand.trim();
    const trimmedDc = prodYear.trim();
    const trimmedLoc = location.trim();
    const trimmedNote = note.trim();
    if (!trimmedPart) {
      setMemberEditError("请输入料号/型号");
      return;
    }
    if (!trimmedDc) {
      setMemberEditError("请输入年份/DC");
      return;
    }
    if (!/^\d+$/.test(qty.trim()) || Number(qty.trim()) < 1 || Number(qty.trim()) > MAX_INBOUND_QTY) {
      setMemberEditError(`数量须为 1–${MAX_INBOUND_QTY.toLocaleString("zh-CN")} 的整数`);
      return;
    }
    const plannedParsed = parsePlannedSalePriceInput(plannedSalePrice);
    if (!plannedParsed.ok) {
      setMemberEditError(plannedParsed.message);
      return;
    }
    if (isReceived && !trimmedLoc) {
      setMemberEditError("已入库物料必须填写库房位置");
      return;
    }
    const nextQty = Number(qty.trim());
    const oldQty = Number(isReceived ? (member.actualQty ?? member.qty) : member.qty);
    const qtyChanged = nextQty !== oldQty;
    if (isReceived && qtyChanged && reason.trim().length < 2) {
      setMemberEditError("修改已入库数量请填写至少 2 个字的修改原因");
      return;
    }
    setMemberEditSaving(true);
    setMemberEditError("");
    try {
      if (isReceived) {
        if (qtyChanged) {
          await memberReviseMutation.mutateAsync({
            id: member.id,
            revision: Number(member.revision ?? 0),
            requestId: "rv-" + newRequestId().slice(0, 50),
            reason: reason.trim(),
            qty: nextQty,
          });
        }
        const brandChanged = trimmedBrand !== String(member.brand || "").trim();
        const dcChanged = trimmedDc !== String(member.prodYear || "").trim();
        const locChanged = trimmedLoc !== String(member.location || "").trim();
        const noteChanged = trimmedNote !== String(member.note || "").trim();
        const priceChanged =
          formatInboundPricePlain(plannedParsed.value) !==
          formatInboundPricePlain(member.plannedSalePrice);
        const onlyPriceChanged =
          priceChanged && !brandChanged && !dcChanged && !locChanged && !noteChanged;
        if (onlyPriceChanged) {
          await memberUpdateDetailsMutation.mutateAsync({
            id: member.id,
            plannedSalePrice: plannedParsed.value,
            plannedSalePriceOnly: true,
          });
        } else if (brandChanged || dcChanged || locChanged || noteChanged || priceChanged) {
          await memberUpdateDetailsMutation.mutateAsync({
            id: member.id,
            supplierName: String(member.supplierName || parentDoc?.supplierName || "").trim() || "未填供应商",
            supplierContact: String(member.supplierContact || parentDoc?.supplierContact || ""),
            supplierPhone: String(member.supplierPhone || parentDoc?.supplierPhone || ""),
            supplierOrderNo: String(member.supplierOrderNo || parentDoc?.supplierOrderNo || ""),
            operator: String(member.operator || parentDoc?.operator || ""),
            ...(member.buyerUserId != null ? { buyerUserId: member.buyerUserId } : {}),
            packageType: String(member.packageType || ""),
            lotNumber: String(member.lotNumber || ""),
            location: trimmedLoc,
            note: trimmedNote,
            brand: trimmedBrand,
            prodYear: trimmedDc,
            plannedSalePrice: plannedParsed.value,
            syncUnsoldMetadata: true,
          });
        }
      } else {
        const inboundDate = member.inboundDate
          ? String(member.inboundDate).slice(0, 10)
          : parentDoc?.inboundDate
            ? String(parentDoc.inboundDate).slice(0, 10)
            : todayLocal();
        await memberUpdateInTransitMutation.mutateAsync({
          id: member.id,
          data: {
            status: "in_transit",
            partNumber: trimmedPart,
            brand: trimmedBrand,
            prodYear: trimmedDc,
            qty: nextQty,
            plannedSalePrice: plannedParsed.value,
            location: trimmedLoc,
            note: trimmedNote,
            supplierName: String(member.supplierName || parentDoc?.supplierName || "").trim(),
            supplierContact: String(member.supplierContact || parentDoc?.supplierContact || ""),
            supplierPhone: String(member.supplierPhone || parentDoc?.supplierPhone || ""),
            supplierOrderNo: String(member.supplierOrderNo || parentDoc?.supplierOrderNo || ""),
            operator: String(member.operator || parentDoc?.operator || ""),
            ...(member.buyerUserId != null ? { buyerUserId: member.buyerUserId } : {}),
            packageType: String(member.packageType || ""),
            lotNumber: String(member.lotNumber || ""),
            inboundDate,
          },
        });
      }
      toast.success(qtyChanged && isReceived ? "物料已更新，库存数量已联动调整" : "物料明细已更新", {
        position: "bottom-right",
        duration: 2000,
      });
      setMemberEditState(null);
      await refreshAfterMemberAction();
    } catch (error: any) {
      setMemberEditError(error?.message || "保存物料修改失败");
    } finally {
      setMemberEditSaving(false);
    }
  }, [
    memberEditState,
    memberEditSaving,
    memberReviseMutation,
    memberUpdateDetailsMutation,
    memberUpdateInTransitMutation,
    refreshAfterMemberAction,
  ]);

  const handleOpenDeleteMember = useCallback((member: any, parentDoc: any) => {
    setMemberDeleteError("");
    setMemberDeleteState({
      member,
      parentDoc,
      reason: "删除多余物料明细",
    });
  }, []);

  const handleSubmitDeleteMember = useCallback(async () => {
    if (!memberDeleteState || memberDeleteSaving) return;
    const { member, reason } = memberDeleteState;
    if (reason.trim().length < 2) {
      setMemberDeleteError("请填写至少 2 个字的删除原因");
      return;
    }
    setMemberDeleteSaving(true);
    setMemberDeleteError("");
    try {
      const cancelRes = await memberCancelMutation.mutateAsync({
        id: member.id,
        reason: reason.trim(),
        ...(member.packagePoolId != null ? { allowSinglePackageMember: true } : {}),
      });
      const migrationInfo = cancelRes as {
        promotedPrimaryInboundOrderId?: number;
        promotedPrimarySlipNo?: string;
      } | undefined;
      if (migrationInfo?.promotedPrimaryInboundOrderId) {
        const nextPrimaryId = Number(migrationInfo.promotedPrimaryInboundOrderId);
        setMembersModalDocId((prev) => (prev === member.id ? nextPrimaryId : prev));
      }
      toast.success(
        migrationInfo?.promotedPrimarySlipNo
          ? `已删除 ${member.partNumber}${member.status === "received" ? " 并扣回库存" : ""}，整单打包总价与主单已自动迁移至 ${migrationInfo.promotedPrimarySlipNo}`
          : member.status === "received"
            ? `已删除 ${member.partNumber} 并扣回库存`
            : `已删除在途物料 ${member.partNumber}`,
        { position: "bottom-right", duration: 2800 },
      );
      setMemberDeleteState(null);
      await refreshAfterMemberAction();
    } catch (error: any) {
      setMemberDeleteError(error?.message || "删除物料失败");
    } finally {
      setMemberDeleteSaving(false);
    }
  }, [memberDeleteState, memberDeleteSaving, memberCancelMutation, refreshAfterMemberAction]);

  const handleOpenBatchDeleteMembers = useCallback((members: any[], parentDoc: any) => {
    if (!members.length) return;
    setMemberBatchDeleteError("");
    setMemberBatchDeleteState({
      members,
      parentDoc,
      reason: "批量清理低价值物料明细",
    });
  }, []);

  const handleSubmitBatchDeleteMembers = useCallback(async () => {
    if (!memberBatchDeleteState || memberBatchDeleteSaving) return;
    const { members, reason } = memberBatchDeleteState;
    if (reason.trim().length < 2) {
      setMemberBatchDeleteError("请填写至少 2 个字的删除原因");
      return;
    }
    setMemberBatchDeleteSaving(true);
    setMemberBatchDeleteError("");
    try {
      const ids = members.map((item) => Number(item.id)).filter((id) => id > 0);
      const res = await memberBatchDeleteMutation.mutateAsync({
        ids,
        reason: reason.trim(),
      });
      if (res.promotedPrimaryInboundOrderId) {
        const nextPrimaryId = Number(res.promotedPrimaryInboundOrderId);
        setMembersModalDocId((prev) =>
          prev != null && ids.includes(prev) ? nextPrimaryId : prev,
        );
      }
      toast.success(
        res.promotedPrimarySlipNo
          ? `已批量删除 ${res.deletedCount} 条物料，整单打包总价与主单已自动迁移至 ${res.promotedPrimarySlipNo}`
          : `已批量删除 ${res.deletedCount} 条物料，整单打包总价与其余高价值物料不受影响`,
        { position: "bottom-right", duration: 3000 },
      );
      setMemberBatchDeleteState(null);
      await refreshAfterMemberAction();
    } catch (error: any) {
      setMemberBatchDeleteError(error?.message || "批量删除物料失败");
    } finally {
      setMemberBatchDeleteSaving(false);
    }
  }, [
    memberBatchDeleteState,
    memberBatchDeleteSaving,
    memberBatchDeleteMutation,
    refreshAfterMemberAction,
  ]);

  const handleOpenBundleMembers = useCallback((members: any[], parentDoc: any) => {
    if (members.length < 2) return;
    setMemberBundleError("");
    const uniqueBrands = Array.from(
      new Set(members.map((item) => String(item.brand || "").trim()).filter(Boolean)),
    );
    const firstLocation =
      members.map((item) => String(item.location || "").trim()).find(Boolean) || "";
    setMemberBundleState({
      members,
      parentDoc,
      partNumber: `低值清尾包(${members.length}项)`,
      brand: uniqueBrands.length === 1 ? uniqueBrands[0] : "混合/阻容感",
      qty: "1",
      plannedSalePrice: "",
      location: firstLocation,
      note: "",
      reason: "低价值物料打包归并清尾",
    });
  }, []);

  const handleSubmitBundleMembers = useCallback(async () => {
    if (!memberBundleState || memberBundleSaving) return;
    const {
      members,
      partNumber,
      brand,
      qty,
      plannedSalePrice,
      location,
      note,
      reason,
    } = memberBundleState;
    if (!partNumber.trim()) {
      setMemberBundleError("请输入打包后的清尾包名称/料号");
      return;
    }
    const parsedQty = Number(qty.trim());
    if (!Number.isInteger(parsedQty) || parsedQty < 1) {
      setMemberBundleError("清尾包数量必须为大于等于 1 的整数");
      return;
    }
    const parsedPlanned = parsePlannedSalePriceInput(plannedSalePrice);
    if (!parsedPlanned.ok) {
      setMemberBundleError(parsedPlanned.message);
      return;
    }
    if (reason.trim().length < 2) {
      setMemberBundleError("请填写至少 2 个字的归并原因");
      return;
    }
    setMemberBundleSaving(true);
    setMemberBundleError("");
    try {
      const ids = members.map((item) => Number(item.id)).filter((id) => id > 0);
      const res = await memberBundleMutation.mutateAsync({
        ids,
        bundlePartNumber: partNumber.trim(),
        bundleBrand: brand.trim() || undefined,
        bundleQty: parsedQty,
        plannedSalePrice: parsedPlanned.value,
        location: location.trim() || undefined,
        note: note.trim() || undefined,
        reason: reason.trim(),
      });
      if (res.promotedPrimaryInboundOrderId) {
        const nextPrimaryId = Number(res.promotedPrimaryInboundOrderId);
        setMembersModalDocId((prev) =>
          prev != null && ids.includes(prev) ? nextPrimaryId : prev,
        );
      }
      toast.success(
        `已将 ${res.bundledCount} 条物料打包归并为 ${res.bundleSlipNo}，整单打包总价与其余物料保持不变`,
        { position: "bottom-right", duration: 3200 },
      );
      setMemberBundleState(null);
      await refreshAfterMemberAction();
    } catch (error: any) {
      setMemberBundleError(error?.message || "打包归并清尾失败");
    } finally {
      setMemberBundleSaving(false);
    }
  }, [
    memberBundleState,
    memberBundleSaving,
    memberBundleMutation,
    refreshAfterMemberAction,
  ]);
  const uploadPhotoMutation = inboundApi.uploadPhoto.useMutation();
  const saveDocumentsMutation = inboundApi.saveDocuments.useMutation();
  const editFormSnapshot = useRef("");
  const uploadDocumentMutation = inboundApi.uploadDocument.useMutation();
  const uploadDocument = (input: InboundDocumentUploadInput) =>
    uploadDocumentMutation.mutateAsync(input);
  const accessDocument: AccessInboundDocument = (input) =>
    inboundUtils.documentAccess.fetch(input, { staleTime: 0 });
  const documentDraft = useInboundDocumentDraft({
    ownerScope: `${storageScope}:single`,
    responseFence: `${storageScope}:${contextVerification.state}:${contextVerification.authorizationVersion}:${form.buyerUserId}:${buyerScope?.actorUserId ?? ""}:${buyerScope?.teamId ?? ""}:${createRequestId}`,
    clientRequestId: createRequestId,
    orderId: editingRow?.id,
    enabled: formOpen && activeInboundIdentity,
    isCurrentScope: () => businessStorageScope() === storageScope,
    upload: uploadDocument,
    access: accessDocument,
    onAuthorizationError,
  });
  const editOpenGeneration = useRef(0);
  const liveInboundIdentity = useRef(activeInboundIdentity);
  useLayoutEffect(() => { liveInboundIdentity.current = activeInboundIdentity; }, [activeInboundIdentity]);
  useEffect(
    () => () => {
      editOpenGeneration.current += 1;
    },
    [],
  );
  const receiveMutation = inboundApi.receiveDocument.useMutation({
    onSuccess: (result: any) => {
      toast.success(result.replayed ? "本次到货已处理，未重复增加库存" : `本次到货已确认：${result.document?.documentStatus === "partial" ? "部分入库" : "已入库"}`);
      setReceiveRow(null);
      setDetailRow(null);
      refetch();
      void inboundUtils.overview.invalidate();
    },
    onError: (error: { message: string }) => toast.error(error.message),
  });
  const cancelMutation = trpc.inbound.cancel.useMutation({
    onSuccess: (result) => {
      toast.success(
        result.alreadyCancelled ? "该单已作废" : "已作废，可在“已作废”中查看",
      );
      setDetailRow(null);
      setCancelRow(null);
      setCancelReason("");
      setCancelRefundConfirmed(false);
      setCancelPaymentFingerprint("");
      setFormOpen(false);
      setEditingRow(null);
      refetch();
      void inboundUtils.overview.invalidate();
    },
    onError: (error) => {
      toast.error(error.message);
      if (error.message.includes("付款记录已变化")) {
        setCancelRow(null);
        setCancelPaymentFingerprint("");
      }
    },
  });
  const cancelManyMutation = inboundApi.cancelMany.useMutation({
    onSuccess: async (result: { count: number }) => {
      toast.success(`已作废 ${result.count} 单，可在“已作废”中查看`);
      setBatchCancelScope(null);
      setBatchCancelPreview(null);
      setBatchCancelReason("");
      setBatchRefundConfirmed(false);
      setSelectedIds(new Set());
      setDetailRow(null);
      setFormOpen(false);
      setEditingRow(null);
      await refetch();
      void inboundUtils.overview.invalidate();
    },
    onError: (error: { message: string }) => {
      toast.error(error.message);
      if (error.message.includes("付款记录已变化")) {
        setBatchCancelScope(null);
        setBatchCancelPreview(null);
      }
    },
  });
  const refreshPaymentViews = async (ticket = paymentOpenGeneration.current, identity = paymentIdentity) => {
    if (!paymentScopeCurrent(ticket, identity)) return;
    await Promise.all([
      refetch(),
      paymentRow ? loadDocumentPayments(paymentRow, ticket) : Promise.resolve(),
      inboundUtils.overview.invalidate(),
    ]);
  };
  const markPaymentUnpaidMutation = inboundApi.markPaymentUnpaid.useMutation({ retry: false });
  const supplierCorrectionMutation = inboundApi.updateDocument.useMutation({ retry: false });
  const recordPaymentMutation = inboundApi.recordDocumentPayment.useMutation({ retry: false });
  const voidPaymentMutation = inboundApi.voidPayment.useMutation({ retry: false });

  useEffect(() => {
    const onDocumentMouseDown = (event: MouseEvent) => {
      if (!partInputWrapRef.current?.contains(event.target as Node)) {
        setPartDropdownOpen(false);
        setActivePartIndex(-1);
      }
    };
    document.addEventListener("mousedown", onDocumentMouseDown);
    return () => document.removeEventListener("mousedown", onDocumentMouseDown);
  }, []);

  useEffect(
    () => () => {
      if (partLookupDebounceRef.current)
        clearTimeout(partLookupDebounceRef.current);
      const activeKeyword = activePartLookupRef.current;
      if (activeKeyword) {
        void trpcUtils.inbound.suggestPartNumbers.cancel({
          keyword: activeKeyword,
          limit: PART_NUMBER_LOOKUP_LIMIT,
        });
      }
    },
    [trpcUtils],
  );

  useEffect(() => {
    if (!paymentOverviewOpen) return;
    paymentOverviewPopoverRef.current?.focus();
    const onDocumentMouseDown = (event: MouseEvent) => {
      if (!paymentOverviewWrapRef.current?.contains(event.target as Node)) {
        closePaymentOverview();
      }
    };
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closePaymentOverview();
    };
    document.addEventListener("mousedown", onDocumentMouseDown);
    document.addEventListener("keydown", onDocumentKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocumentMouseDown);
      document.removeEventListener("keydown", onDocumentKeyDown);
    };
  }, [paymentOverviewOpen, closePaymentOverview]);

  const resetPartLookup = () => {
    if (partLookupDebounceRef.current)
      clearTimeout(partLookupDebounceRef.current);
    setPartLookupKeyword("");
    setPartDropdownOpen(false);
    setActivePartIndex(-1);
  };
  const changePartNumber = (rawValue: string) => {
    const value = uppercasePartNumber(rawValue);
    setForm((current) => ({ ...current, partNumber: value }));
    const keyword = value.trim();
    // 输入一变化就隐藏并清空旧关键词候选，避免防抖窗口内误选旧型号。
    setPartLookupKeyword("");
    setPartDropdownOpen(false);
    setActivePartIndex(-1);
    const activeKeyword = activePartLookupRef.current;
    if (activeKeyword && activeKeyword !== keyword) {
      void trpcUtils.inbound.suggestPartNumbers.cancel({
        keyword: activeKeyword,
        limit: PART_NUMBER_LOOKUP_LIMIT,
      });
    }
    if (partLookupDebounceRef.current)
      clearTimeout(partLookupDebounceRef.current);
    if (keyword.length < PART_NUMBER_LOOKUP_MIN_LENGTH) {
      activePartLookupRef.current = "";
      return;
    }
    partLookupDebounceRef.current = setTimeout(
      () => {
        activePartLookupRef.current = keyword;
        setPartLookupKeyword(keyword);
        setPartDropdownOpen(true);
        setActivePartIndex(-1);
      },
      keyword.length <= 2 ? 320 : 180,
    );
  };
  const selectPartSuggestion = (item: {
    partNumber: string;
    brand: string;
    package: string;
  }) => {
    const partNumber = uppercasePartNumber(item.partNumber).trim();
    setForm((current) => ({
      ...current,
      partNumber,
      brand: item.brand || current.brand,
      packageType: item.package || current.packageType,
    }));
    setPartLookupKeyword(partNumber);
    setPartDropdownOpen(false);
    setActivePartIndex(-1);
  };
  const onPartNumberKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "Escape") {
      setPartDropdownOpen(false);
      setActivePartIndex(-1);
      return;
    }
    if (
      (event.key === "ArrowDown" || event.key === "ArrowUp") &&
      partSuggestions.length > 0
    ) {
      event.preventDefault();
      setPartDropdownOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const initialIndex =
        event.key === "ArrowDown" ? 0 : partSuggestions.length - 1;
      setActivePartIndex((index) =>
        index < 0
          ? initialIndex
          : (index + step + partSuggestions.length) % partSuggestions.length,
      );
      return;
    }
    if (
      event.key === "Enter" &&
      partDropdownOpen &&
      activePartIndex >= 0 &&
      partSuggestions[activePartIndex]
    ) {
      event.preventDefault();
      selectPartSuggestion(partSuggestions[activePartIndex]);
    }
  };

  const openCreate = () => {
    editOpenGeneration.current += 1;
    documentDraft.reset();
    buyerDefaultInitialized.current = false;
    setEntryMode("single");
    setBulkDirty(false);
    setBulkBusy(false);
    setConfirmBulkClose(false);
    setEditingRow(null);
    setForm(emptyForm());
    setCreateRequestId(newRequestId());
    setShowMore(false);
    resetPartLookup();
    setFormOpen(true);
  };
  const closeCreate = () => {
    if (
      bulkBusy ||
      createMutation.isPending ||
      updateMutation.isPending ||
      updateDetailsMutation.isPending ||
      uploadPhotoMutation.isPending ||
      saveDocumentsMutation.isPending ||
      documentDraft.busy
    )
      return;
    editOpenGeneration.current += 1;
    if (!editingRow && bulkDirty) {
      setConfirmBulkClose(true);
      return;
    }
    setFormOpen(false);
  };
  useEffect(() => {
    if (!formOpen || !bulkDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [formOpen, bulkDirty]);
  const loadCompleteDocument = async (row: InboundRow) => {
    if (!liveInboundIdentity.current || businessStorageScope() !== storageScope) throw new Error("业务身份尚未核验，请稍后重试");
    const result = await inboundUtils.getDocument.fetch({ id: row.id }, { staleTime: 0 });
    if (!liveInboundIdentity.current || businessStorageScope() !== storageScope) throw new Error("业务身份已变化，请重新打开单据");
    return presentInboundDocument(result) as InboundRow;
  };
  const openDetail = async (row: InboundRow) => {
    acknowledgeDocumentMembers(row);
    const ticket = ++editOpenGeneration.current;
    try {
      const document = await loadCompleteDocument(row);
      acknowledgeDocumentMembers(document);
      if (ticket === editOpenGeneration.current) setDetailRow(document);
    } catch (error) { onAuthorizationError?.(error); toast.error(error instanceof Error ? error.message : "完整入库单读取失败"); }
  };
  const openEdit = async (row: InboundRow) => {
    if (!activeInboundIdentity)
      return toast.error("业务身份尚未核验，请稍后重试");
    acknowledgeDocumentMembers(row);
    const ticket = ++editOpenGeneration.current;
    let photos: InboundPhoto[] = [];
    let documents: AuthorizedInboundDocument[] = [];
    try {
      row = await loadCompleteDocument(row);
      acknowledgeDocumentMembers(row);
      [photos, documents] = await Promise.all([
        inboundUtils.photos.fetch({ id: row.id }),
        row.status === "cancelled"
          ? Promise.resolve([])
          : inboundUtils.documents.fetch({ id: row.id }, { staleTime: 0 }),
      ]);
    } catch (error) {
      if (
        ticket !== editOpenGeneration.current ||
        businessStorageScope() !== storageScope
      )
        return;
      onAuthorizationError?.(error);
      toast.error(
        error instanceof Error
          ? error.message
          : "入库照片或单据附件加载失败，请重试",
      );
      return;
    }
    if (
      ticket !== editOpenGeneration.current ||
      !liveInboundIdentity.current ||
      businessStorageScope() !== storageScope
    )
      return;
    documentDraft.reset(documents);
    setCreateRequestId(newRequestId());
    setEditingRow(row);
    const nextForm: ReturnType<typeof emptyForm> = {
      status: row.status === "received" ? "received" : "in_transit",
      partNumber: uppercasePartNumber(row.partNumber),
      brand: row.brand || "",
      qty: String(row.qty),
      unitCost: row.unitCost != null ? String(Number(row.unitCost)) : "",
      plannedSalePrice: formatInboundPricePlain((row as any).plannedSalePrice),
      ...inboundPackageFormValues(row),
      prodYear: row.prodYear || String(currentYear),
      supplierName: row.supplierName || "",
      supplierContact: row.supplierContact || "",
      supplierPhone: row.supplierPhone || "",
      packageType: row.packageType || "",
      lotNumber: row.lotNumber || "",
      supplierOrderNo: row.supplierOrderNo || "",
      inboundDate: fmtDate(row.inboundDate),
      operator: row.operator || "",
      buyerUserId: row.buyerUserId != null ? String(row.buyerUserId) : "",
      location: row.location || "",
      note: row.note || "",
      photos,
      paymentMode: INBOUND_PAYMENT_UNPAID,
      paymentPercent: "50",
      paymentAmount: "",
      paymentDate: todayLocal(),
      paymentNote: "",
    };
    editFormSnapshot.current = JSON.stringify(nextForm);
    setForm(nextForm);
    resetPartLookup();
    setShowMore(
      Boolean(
        row.status === "received" ||
          row.packageType ||
          row.lotNumber ||
          row.supplierOrderNo ||
          photos.length,
      ),
    );
    setFormOpen(true);
  };
  const uploadInboundPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const available = 5 - form.photos.length;
    if (available <= 0) return toast.error("入库照片最多5张");
    const selected = Array.from(files).slice(0, available);
    if (files.length > available) toast.info(`最多还能上传${available}张照片`);
    try {
      for (const file of selected) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
          throw new Error("仅支持 JPG、PNG、WebP 图片");
        if (file.size <= 0 || file.size > 5 * 1024 * 1024)
          throw new Error("单张图片不能超过5MB");
        const result = await uploadPhotoMutation.mutateAsync({
          fileName: file.name,
          mimeType: file.type as InboundPhoto["mimeType"],
          base64: await readFileAsDataUrl(file),
        });
        setForm((value) => ({ ...value, photos: [...value.photos, result] }));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "照片上传失败");
    } finally {
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  };
  const openReceive = async (row: InboundRow) => {
    try {
      const document = await loadCompleteDocument(row);
      setReceiveRow(document);
      setReceiveRequestId(newRequestId());
      setReceiveMembers(documentMembers(document).filter(member => member.status === "in_transit").map(member => ({
        id: member.id, selected: true, actualInboundDate: todayLocal(), actualQty: String(member.qty), location: member.location || "",
      })));
    } catch (error) { onAuthorizationError?.(error); toast.error(error instanceof Error ? error.message : "读取失败"); }
  };
  const paymentScopeCurrent = (ticket: number, identity = paymentIdentity) =>
    ticket === paymentOpenGeneration.current && identity === livePaymentIdentity.current &&
    liveInboundIdentity.current && businessStorageScope() === storageScope;
  // The ref closes same-render races; mutation pending flags also cover native hook transitions.
  const paymentWriteInFlight = () => paymentSubmittingRef.current || recordPaymentMutation.isPending || markPaymentUnpaidMutation.isPending || voidPaymentMutation.isPending;
  const loadDocumentPayments = async (row: InboundRow, ticket = paymentOpenGeneration.current) => {
    const identity = paymentIdentity;
    if (!paymentScopeCurrent(ticket, identity)) return;
    setDocumentPaymentLoading(true); setDocumentPaymentError(""); setDocumentPaymentData(null);
    try {
      const document = await loadCompleteDocument(row);
      const members = documentMembers(document);
      if (!document.documentKey || !/^[a-f0-9]{64}$/.test(document.documentRevision ?? "") || !Array.isArray(document.items) || members.length !== document.documentItemCount || members.some(member => !Number.isInteger(member.revision) || member.revision! < 0))
        throw new Error("完整单据成员或版本不可用，请关闭后重新打开");
      const histories = await Promise.all(members.map(member => inboundUtils.paymentHistory.fetch({ id: member.id }, { staleTime: 0 })));
      if (!paymentScopeCurrent(ticket, identity)) return;
      if (histories.some(history => !history || !Array.isArray(history.entries))) throw new Error("付款记录返回不完整，请重新加载");
      if (histories.some((history, index) => history.order && (history.order.id !== members[index].id || history.order.revision !== members[index].revision)))
        throw new Error("付款资料读取期间单据版本已变化，请关闭后重新打开核对");
      setPaymentRow(document);
      setDocumentPaymentData({ order: document, entries: histories.flatMap((history: any, index) => history.entries.map((entry: any) => ({ ...entry, inboundOrderId: members[index].id, slipNo: members[index].slipNo, supplierName: members[index].supplierName }))) });
    } catch (error) {
      if (!paymentScopeCurrent(ticket, identity)) return;
      onAuthorizationError?.(error);
      setDocumentPaymentError(error instanceof Error ? error.message : "付款记录读取失败");
    } finally { if (paymentScopeCurrent(ticket, identity)) setDocumentPaymentLoading(false); }
  };
  const openPayment = async (row: InboundRow) => {
    if (paymentDialogFlow.current || supplierCorrectionBusy.current || supplierCorrectionAttempt.current || paymentWriteInFlight()) return;
    if (!activeInboundIdentity || businessStorageScope() !== storageScope) return toast.error("业务身份尚未核验，请稍后重试");
    const ticket = ++paymentOpenGeneration.current;
    setSupplierCorrectionOpen(false); setSupplierCorrectionPreview(null); setSupplierCorrectionStatus("editing");
    setDocumentPaymentData(null); setDocumentPaymentError(""); setDocumentPaymentLoading(true);
    setPaymentRow(row);
    setPaymentForm({ amount: row.outstandingAmount != null && inboundMoneyCents(row.outstandingAmount) > 0n ? row.outstandingAmount : "", paymentDate: todayLocal(), note: "" });
    setPaymentRequestId(newRequestId());
    await loadDocumentPayments(row, ticket);
  };
  const openSupplierCorrection = () => {
    if (paymentWriteInFlight() || paymentDialogFlow.current || !paymentRow || !documentPaymentData || documentPaymentLoading || documentPaymentError || !paymentScopeCurrent(paymentOpenGeneration.current)) return;
    paymentDialogFlow.current = "supplier";
    const names = paymentSupplierNames(documentPaymentData.order);
    setSupplierNameDraft(names.length === 1 ? names[0] : "");
    setSameSupplierConfirmed(false); setPaymentHistoryConfirmed(false);
    setSupplierCategoryNames([]);
    setSupplierCorrectionError(""); setSupplierCorrectionPreview(null); setSupplierCorrectionStatus("editing"); setSupplierCorrectionOpen(true);
  };
  const previewSupplierCorrection = () => {
    if (paymentWriteInFlight() || paymentDialogFlow.current !== "supplier" || supplierCorrectionBusy.current || supplierCorrectionAttempt.current || !paymentScopeCurrent(paymentOpenGeneration.current)) return;
    try {
      const preview = buildSupplierCorrection({ document: documentPaymentData?.order, entries: documentPaymentData?.entries,
        loaded: Boolean(documentPaymentData && !documentPaymentLoading && !documentPaymentError), supplierName: supplierNameDraft,
        sameSupplierConfirmed, paymentHistoryConfirmed, categoryNames: supplierCategoryNames, requestId: newRequestId() });
      setSupplierCorrectionPreview(preview); setSupplierCorrectionStatus("preview"); setSupplierCorrectionError("");
    } catch (error) { setSupplierCorrectionError(error instanceof Error ? error.message : "供应商修改校验失败"); }
  };
  const submitSupplierCorrection = async () => {
    if (paymentWriteInFlight() || paymentDialogFlow.current !== "supplier" || supplierCorrectionBusy.current || !paymentScopeCurrent(paymentOpenGeneration.current)) return;
    const attempt = supplierCorrectionAttempt.current ?? (supplierCorrectionStatus === "preview" && supplierCorrectionPreview
      ? { payload: supplierCorrectionPreview.payload, ticket: paymentOpenGeneration.current, identity: paymentIdentity } : null);
    if (!attempt || !paymentScopeCurrent(attempt.ticket, attempt.identity) || documentPaymentLoading || documentPaymentError || !documentPaymentData) return;
    // Freeze this exact object/UUID before crossing the network. Unknown outcomes may only replay it.
    attempt.payload.rows.forEach(row => Object.freeze(row));
    Object.freeze(attempt.payload.rows); Object.freeze(attempt.payload);
    supplierCorrectionAttempt.current = attempt; supplierCorrectionBusy.current = true;
    setSupplierCorrectionStatus("busy"); setSupplierCorrectionError("");
    try {
      const result = await supplierCorrectionMutation.mutateAsync(attempt.payload);
      if (!paymentScopeCurrent(attempt.ticket, attempt.identity)) return;
      const returnedIds = result?.document ? documentMemberIds(result.document).sort((a, b) => a - b) : [];
      if (!result?.document || result.document.documentKey !== documentPaymentData.order.documentKey || !/^[a-f0-9]{64}$/.test(result.document.documentRevision ?? "") ||
        JSON.stringify(returnedIds) !== JSON.stringify(attempt.payload.rows.map(row => row.id).sort((a, b) => a - b)))
        throw new Error("修改结果未完整返回，请重试原校正确认结果");
      const document = presentInboundDocument(result.document) as InboundRow;
      setPaymentRow(document);
      // The authoritative transaction result owns both the next revision and all amounts/fees.
      // Payment entries are never recreated, reassigned or removed by this metadata operation.
      setDocumentPaymentData({ order: document, entries: documentPaymentData.entries });
      setPaymentForm(value => ({ ...value, amount: document.outstandingAmount ?? "" }));
      setPaymentRequestId(newRequestId());
      supplierCorrectionAttempt.current = null;
      paymentDialogFlow.current = null;
      setSupplierCorrectionOpen(false); setSupplierCorrectionPreview(null); setSupplierCorrectionStatus("editing");
      toast.success(result.replayed ? "原供应商修改已确认，未重复修改" : "供应商已修改，金额及付款记录保持不变");
      void Promise.allSettled([refetch(), inboundUtils.listDocuments.invalidate(), inboundUtils.overview.invalidate()]);
    } catch (error: any) {
      if (!paymentScopeCurrent(attempt.ticket, attempt.identity)) return;
      onAuthorizationError?.(error);
      const code = String(error?.data?.code ?? error?.shape?.data?.code ?? "");
      if (["BAD_REQUEST", "CONFLICT", "FORBIDDEN", "UNAUTHORIZED", "NOT_FOUND", "TOO_MANY_REQUESTS", "UNPROCESSABLE_CONTENT"].includes(code)) {
        supplierCorrectionAttempt.current = null;
        setSupplierCorrectionStatus("conflict");
        setSupplierCorrectionError(`${error?.message || "修改未完成"}。单据或权限可能已变化，请关闭后重新打开核对；不会自动重算或提交。`);
      } else {
        setSupplierCorrectionStatus("unknown");
        setSupplierCorrectionError("网络结果尚未确认，输入和原请求已冻结。请使用“重试原校正”确认结果，不要另建请求。");
      }
    } finally {
      if (paymentScopeCurrent(attempt.ticket, attempt.identity)) supplierCorrectionBusy.current = false;
    }
  };
  const submitPayment = async () => {
    const order = documentPaymentData?.order as InboundRow | undefined;
    if (!order || paymentWriteInFlight() || paymentDialogFlow.current || documentPaymentLoading || documentPaymentError || supplierCorrectionOpen || supplierCorrectionAttempt.current) return;
    const ticket = paymentOpenGeneration.current;
    if (!paymentScopeCurrent(ticket)) return toast.error("业务身份尚未核验，请稍后重试");
    if (!/^[a-f0-9]{64}$/.test(order.documentRevision ?? "")) return toast.error("单据版本不可用，请关闭后重新打开");
    if (!hasSinglePaymentSupplier(order)) return toast.error("请先核对供应商资料；真实多供应商不能混付");
    let amount: string;
    try { amount = normalizeInboundMoney(paymentForm.amount); }
    catch { return toast.error("请输入有效付款金额"); }
    if (inboundMoneyCents(amount) <= 0n) return toast.error("请输入有效付款金额");
    if (order.outstandingAmount == null || inboundMoneyCents(amount) > inboundMoneyCents(order.outstandingAmount)) return toast.error("本次付款不能超过整单待付金额");
    if (!paymentForm.paymentDate) return toast.error("请选择付款日期");
    if (paymentForm.paymentDate > todayLocal()) return toast.error("付款日期不能晚于今天");
    paymentSubmittingRef.current = true; setPaymentSubmitting(true);
    try {
      const result = await recordPaymentMutation.mutateAsync({ id: order.id, expectedRevision: order.documentRevision,
        requestId: paymentRequestId, amount, paymentDate: paymentForm.paymentDate, note: paymentForm.note.trim() || undefined });
      if (!paymentScopeCurrent(ticket)) return;
      toast.success(result.replayed ? "该笔付款已登记，未重复入账" : "付款已登记");
      setPaymentForm({ amount: "", paymentDate: todayLocal(), note: "" }); setPaymentRequestId(newRequestId());
      await refreshPaymentViews();
    } catch (error) { if (paymentScopeCurrent(ticket)) { onAuthorizationError?.(error); toast.error(error instanceof Error ? error.message : "付款登记失败"); } }
    finally { if (paymentScopeCurrent(ticket)) { paymentSubmittingRef.current = false; setPaymentSubmitting(false); } }
  };
  const requestVoidPayment = (paymentId: number, amount: string) => {
    if (paymentDialogFlow.current || supplierCorrectionOpen || supplierCorrectionAttempt.current || paymentWriteInFlight() || !documentPaymentData || documentPaymentLoading || documentPaymentError || !paymentScopeCurrent(paymentOpenGeneration.current)) return;
    paymentDialogFlow.current = "void";
    setVoidPaymentEntry({ id: paymentId, amount, ticket: paymentOpenGeneration.current, identity: paymentIdentity });
    setVoidPaymentReason("");
  };
  const closeVoidPayment = () => {
    if (paymentWriteInFlight()) return;
    paymentDialogFlow.current = null; setVoidPaymentEntry(null); setVoidPaymentReason("");
  };
  const submitVoidPayment = async () => {
    if (!voidPaymentEntry || paymentDialogFlow.current !== "void" || paymentWriteInFlight() || supplierCorrectionOpen || supplierCorrectionAttempt.current || !paymentScopeCurrent(voidPaymentEntry.ticket, voidPaymentEntry.identity)) return;
    const { ticket, identity } = voidPaymentEntry;
    const reason = voidPaymentReason.trim();
    if (reason.length < 2) return toast.error("请填写至少2个字的作废原因");
    paymentSubmittingRef.current = true; setPaymentSubmitting(true);
    try {
      await voidPaymentMutation.mutateAsync({ paymentId: voidPaymentEntry.id, reason });
      if (!paymentScopeCurrent(ticket, identity)) return;
      paymentDialogFlow.current = null;
      toast.success("付款记录已作废"); setVoidPaymentEntry(null); setVoidPaymentReason("");
      await refreshPaymentViews(ticket, identity);
    } catch (error) { if (paymentScopeCurrent(ticket, identity)) { onAuthorizationError?.(error); toast.error(error instanceof Error ? error.message : "付款作废失败"); } }
    finally { if (paymentScopeCurrent(ticket, identity)) { paymentSubmittingRef.current = false; setPaymentSubmitting(false); } }
  };
  const submitMarkPaymentUnpaid = async () => {
    const ticket = paymentOpenGeneration.current, identity = paymentIdentity;
    if (!documentPaymentData || documentPaymentLoading || documentPaymentError || paymentDialogFlow.current || paymentWriteInFlight() || supplierCorrectionOpen || supplierCorrectionAttempt.current || !paymentScopeCurrent(ticket, identity)) return;
    paymentSubmittingRef.current = true; setPaymentSubmitting(true);
    try {
      await markPaymentUnpaidMutation.mutateAsync({ id: documentPaymentData.order.id });
      if (!paymentScopeCurrent(ticket, identity)) return;
      toast.success("已确认当前未付款"); await refreshPaymentViews(ticket, identity);
    } catch (error) { if (paymentScopeCurrent(ticket, identity)) { onAuthorizationError?.(error); toast.error(error instanceof Error ? error.message : "确认未付款失败"); } }
    finally { if (paymentScopeCurrent(ticket, identity)) { paymentSubmittingRef.current = false; setPaymentSubmitting(false); } }
  };

  const submitForm = () => {
    if (!activeInboundIdentity || businessStorageScope() !== storageScope)
      return toast.error("业务身份尚未核验，请稍后重试");
    if (documentDraft.isBlocked())
      return toast.error("请等待附件上传完成，并重试或删除失败附件");
    const documents = stableInboundDocuments(documentDraft.documents);
    if (editingRow && documentDraft.isDocumentsOnly()) {
      if (JSON.stringify(form) !== editFormSnapshot.current)
        return toast.error("仅可保存附件；其他修改未保存，请重新打开编辑");
      const ticket = editOpenGeneration.current;
      const current = () =>
        ticket === editOpenGeneration.current &&
        liveInboundIdentity.current &&
        businessStorageScope() === storageScope;
      if (!saveDocumentsMutation.isPending)
        saveDocumentsMutation.mutate(
          { id: editingRow.id, documents },
          {
            onSuccess: () => {
              if (current()) {
                toast.success("附件已保存");
                setFormOpen(false);
                setEditingRow(null);
                void refetch();
              }
            },
            onError: (error: { message: string }) => {
              if (current()) {
                onAuthorizationError?.(error);
                toast.error(error.message);
              }
            },
          },
        );
      return;
    }
    const photos = form.photos.map(({ key, name, mimeType, size }) => ({
      key,
      name,
      mimeType,
      size,
    }));
    const buyer = selectedProcurementBuyer(buyerScope, form.buyerUserId);
    if (!editingRow && !buyer)
      return toast.error(buyerError || "请选择当前可用范围内的采购员");
    // Created attribution is immutable; do not guess an ID for legacy operator text.
    const buyerFields = editingRow
      ? {
          operator: editingRow.operator ?? "",
          ...(editingRow.buyerUserId != null
            ? { buyerUserId: editingRow.buyerUserId }
            : {}),
        }
      : { operator: buyer!.name, buyerUserId: buyer!.userId };
    if (editingRow?.status === "received") {
      if (!form.supplierName.trim()) return toast.error("请输入供应商名称");
      if (!form.location.trim()) return toast.error("请输入库房位置");
      updateDetailsMutation.mutate({
        id: editingRow.id,
        supplierName: form.supplierName.trim(),
        supplierContact: form.supplierContact.trim(),
        supplierPhone: form.supplierPhone.trim(),
        packageType: form.packageType.trim(),
        lotNumber: form.lotNumber.trim(),
        supplierOrderNo: form.supplierOrderNo.trim(),
        ...buyerFields,
        location: form.location.trim(),
        note: form.note.trim(),
        photos,
        documents,
      });
      return;
    }
    const qty = Number(form.qty),
      partNumber = uppercasePartNumber(form.partNumber).trim();
    if (!partNumber) return toast.error("请输入料号/型号");
    if (!Number.isInteger(qty) || qty <= 0 || qty > MAX_INBOUND_QTY)
      return toast.error("数量须为1–999,999,999的整数");
    if (!form.prodYear.trim()) return toast.error("请输入年份/DC");
    if (!form.supplierName.trim()) return toast.error("请输入供应商名称");
    if (!form.inboundDate)
      return toast.error(
        form.status === "in_transit" ? "请选择预计到货日期" : "请选择入库日期",
      );
    if (form.status === "received" && !form.location.trim())
      return toast.error("直接入库时请填写库房位置");
    const unitCost = form.unitCost.trim() ? Number(form.unitCost) : undefined;
    if (unitCost != null && (!Number.isFinite(unitCost) || unitCost < 0))
      return toast.error("请输入有效采购单价");
    const taxRate =
      unitCost != null && form.taxRate.trim()
        ? Number(form.taxRate)
        : undefined;
    const legacyPriceUnchanged = Boolean(
      editingRow?.status === "in_transit" &&
        editingRow.unitCost != null &&
        editingRow.taxRate == null &&
        unitCost != null &&
        Math.abs(Number(editingRow.unitCost) - unitCost) < 0.0000005 &&
        form.unitCostBasis ===
          (editingRow.unitCostBasis === CNY_TAX_EXCLUDED
            ? CNY_TAX_EXCLUDED
            : CNY_TAX_INCLUDED),
    );
    if (unitCost != null && taxRate == null && !legacyPriceUnchanged)
      return toast.error("请选择采购税率");
    if (
      taxRate != null &&
      (!Number.isFinite(taxRate) ||
        taxRate < 0 ||
        taxRate > MAX_INBOUND_TAX_RATE ||
        Math.round(taxRate * 10) !== taxRate * 10)
    )
      return toast.error("税率须为0%至13%，最多保留1位小数");
    let pricing: ReturnType<typeof normalizeInboundPricing> | null = null;
    if (unitCost != null && taxRate != null) {
      try {
        pricing = normalizeInboundPricing(
          unitCost,
          form.unitCostBasis,
          taxRate,
        );
      } catch (error) {
        return toast.error(
          error instanceof Error ? error.message : "采购单价或税率无效",
        );
      }
    }
    const payload = {
      status: editingRow ? ("in_transit" as const) : form.status,
      partNumber,
      brand: form.brand.trim() || undefined,
      qty,
      unitCost: pricing?.unitCost,
      unitCostBasis:
        pricing?.unitCostBasis ??
        (legacyPriceUnchanged ? form.unitCostBasis : undefined),
      taxRate: pricing?.taxRate,
      prodYear: form.prodYear.trim(),
      supplierName: form.supplierName.trim(),
      supplierContact: form.supplierContact.trim() || undefined,
      supplierPhone: form.supplierPhone.trim() || undefined,
      packageType: form.packageType.trim() || undefined,
      lotNumber: form.lotNumber.trim() || undefined,
      supplierOrderNo: form.supplierOrderNo.trim() || undefined,
      inboundDate: form.inboundDate,
      ...buyerFields,
      location: form.location.trim() || undefined,
      note: form.note.trim() || undefined,
      photos,
      documents,
    };
    if (legacyPriceUnchanged) payload.unitCost = unitCost;
    if (editingRow) {
      updateMutation.mutate({ id: editingRow.id, data: payload as any });
      return;
    }
    if (form.paymentMode !== INBOUND_PAYMENT_UNPAID) {
      if (
        payablePreview == null ||
        inboundMoneyCents(payablePreview) <= BigInt(0)
      )
        return toast.error("登记付款前请填写有效采购单价、税率和数量");
      if (
        initialPaidPreview == null ||
        inboundMoneyCents(initialPaidPreview) <= BigInt(0) ||
        inboundMoneyCents(initialPaidPreview) >
          inboundMoneyCents(payablePreview)
      )
        return toast.error("已付款金额须大于0且不能超过采购货款");
      if (
        form.paymentMode === INBOUND_PAYMENT_PARTIAL &&
        inboundMoneyCents(initialPaidPreview) >=
          inboundMoneyCents(payablePreview)
      )
        return toast.error("付款金额等于全款时请选择“已付全款”");
      if (!form.paymentDate) return toast.error("请选择付款日期");
      if (form.paymentDate > todayLocal())
        return toast.error("付款日期不能晚于今天");
    }
    createMutation.mutate({
      ...payload,
      clientRequestId: createRequestId,
      payment: {
        mode: form.paymentMode,
        amount:
          form.paymentMode === INBOUND_PAYMENT_PARTIAL
            ? (initialPaidPreview ?? undefined)
            : undefined,
        paymentDate:
          form.paymentMode === INBOUND_PAYMENT_UNPAID
            ? undefined
            : form.paymentDate,
        note: form.paymentNote.trim() || undefined,
      },
    } as any);
  };
  const submitReceive = () => {
    if (!receiveRow || receiveMutation.isPending) return;
    if (!activeInboundIdentity || businessStorageScope() !== storageScope) return toast.error("业务身份尚未核验，请稍后重试");
    const selected = receiveMembers.filter(member => member.selected);
    if (!selected.length) return toast.error("请选择本次到货的在途物料");
    for (const member of selected) {
      if (!/^\d+$/.test(member.actualQty) || Number(member.actualQty) < 1 || Number(member.actualQty) > MAX_INBOUND_QTY) return toast.error("实到数量须为1–999,999,999的整数");
      if (!member.actualInboundDate || !member.location.trim()) return toast.error("每行到货物料必须填写日期及库房位置");
    }
    receiveMutation.mutate({ id: receiveRow.id, expectedRevision: receiveRow.documentRevision, clientRequestId: receiveRequestId,
      rows: selected.map(({ id, actualQty, actualInboundDate, location }) => ({ id, actualQty: Number(actualQty), actualInboundDate, location: location.trim() })),
    });
  };
  const requestCancel = async (row: InboundRow) => {
    try { const document = await loadCompleteDocument(row); await requestBatchCancel({ ids: documentMemberIds(document) }); }
    catch (error) { onAuthorizationError?.(error); toast.error(error instanceof Error ? error.message : "预检失败"); }
  };
  const submitCancel = () => {
    if (!cancelRow) return;
    const reason = cancelReason.trim();
    if (reason.length < 2) return toast.error("请填写至少2个字的作废原因");
    const hasPayment =
      inboundMoneyCents(cancelRow.paidAmount || "0") > BigInt(0);
    if (hasPayment && !cancelRefundConfirmed)
      return toast.error("请确认线下退款");
    cancelMutation.mutate({
      id: cancelRow.id,
      reason,
      refundConfirmed: cancelRefundConfirmed,
      paymentFingerprint: cancelPaymentFingerprint,
    });
  };
  const requestBatchCancel = async (scope: InboundCancelScope) => {
    setBatchCancelLoading(true);
    try {
      const preview = (await inboundUtils.cancelPreview.fetch(
        scope,
      )) as InboundCancelPreview;
      if (!preview.count) return toast.error("没有可作废单据");
      setBatchCancelScope(scope);
      setBatchCancelPreview(preview);
      setBatchCancelReason("");
      setBatchRefundConfirmed(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "预检失败");
    } finally {
      setBatchCancelLoading(false);
    }
  };
  const submitBatchCancel = () => {
    if (!batchCancelScope || !batchCancelPreview) return;
    const reason = batchCancelReason.trim();
    if (reason.length < 2) return toast.error("请填写至少2个字的作废原因");
    if (batchCancelPreview.paidCount > 0 && !batchRefundConfirmed)
      return toast.error("请确认线下退款");
    cancelManyMutation.mutate({
      ...batchCancelScope,
      reason,
      refundConfirmed: batchRefundConfirmed,
      paymentFingerprint: batchCancelPreview.paymentFingerprint,
    } as any);
  };
  const toggleSelect = (id: number) =>
    setSelectedIds((previous) => {
      const next = new Set(previous);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const toggleBatchMode = () => {
    setBatchMode((value) => !value);
    setSelectedIds(new Set());
  };
  const toggleActionMenu = (row: InboundRow, button: HTMLButtonElement) => {
    if (actionMenu?.row.id === row.id) return setActionMenu(null);
    const rect = button.getBoundingClientRect();
    setActionMenu({
      row,
      x: Math.max(8, Math.min(window.innerWidth - 168, rect.right - 160)),
      y: Math.max(8, Math.min(window.innerHeight - 220, rect.bottom + 6)),
    });
  };
  const applyFilters = () => {
    setFilters({ ...filterInput });
    setPage(1);
  };
  const resetFilters = () => {
    setFilterInput(emptyFilters());
    setFilters(emptyFilters());
    setShowAdvancedFilters(false);
    setPage(1);
    try {
      if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("slipNo")) {
        const url = new URL(window.location.href);
        url.searchParams.delete("slipNo");
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      }
    } catch {
      // ignore URL cleanup errors
    }
  };
  const documentsOnlyEdit = Boolean(editingRow && documentDraft.documentsOnly);
  const immutableEdit = editingRow?.status === "received";
  const currentPaymentOrder = (documentPaymentData?.order ?? paymentRow) as InboundRow | null;
  const currentPaymentEntries = documentPaymentData?.entries ?? [];
  const supplierCorrectionLocked = supplierCorrectionStatus !== "editing";
  const paymentWritesBusy = paymentSubmitting || recordPaymentMutation.isPending || markPaymentUnpaidMutation.isPending || voidPaymentMutation.isPending;
  const paymentModalLocked = paymentWritesBusy || supplierCorrectionStatus === "busy" || supplierCorrectionStatus === "unknown";
  const cancelHasPayment = Boolean(
    cancelRow && inboundMoneyCents(cancelRow.paidAmount || "0") > BigInt(0),
  );
  const hasAdvancedFilterInput = Boolean(
    filterInput.supplierName ||
      filterInput.paymentCategory ||
      filterInput.operator ||
      filterInput.slipNo ||
      filterInput.dateFrom ||
      filterInput.dateTo,
  );
  const hasAnyFilterInput = Object.values(filterInput).some(Boolean);
  const hasAppliedFilters = Object.values(filters).some(Boolean);
  const selectablePageIds = pageRows
    .filter((row) => row.status !== "cancelled")
    .map((row) => row.id);
  const allSelectablePageRowsSelected =
    selectablePageIds.length > 0 &&
    selectablePageIds.every((id) => selectedIds.has(id));
  const toggleSelectablePageRows = () =>
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (allSelectablePageRowsSelected)
        selectablePageIds.forEach((id) => next.delete(id));
      else selectablePageIds.forEach((id) => next.add(id));
      return next;
    });

  return (
    <PlatformLayout>
      <AdminPage
        className="erp-ui inbound-management-page"
        aria-label="采购入库"
      >
        <h1 className="sr-only">采购入库</h1>
        <AdminFilterBar
          className="inbound-toolbar"
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              (event.target as HTMLElement).tagName === "INPUT"
            )
              applyFilters();
          }}
        >
          <div className="inbound-toolbar-main">
            <div className="inbound-toolbar-filters flex flex-wrap items-center gap-2">
              <Input
                className="h-8 w-[150px] bg-white text-xs"
                placeholder="搜索料号"
                value={filterInput.partNumber}
                onChange={(event) =>
                  setFilterInput((value) => ({
                    ...value,
                    partNumber: event.target.value,
                  }))
                }
              />
              <div
                className="i2-list-tabs"
              >
                <div
                  className="i2-list-tab-group"
                  role="tablist"
                  aria-label="入库状态"
                >
                  {(
                    [
                      ["all", "全部"],
                      ["in_transit", "在途"],
                      ["received", "已入库"],
                      ["unpriced", "待定价"],
                      ["cancelled", "已作废"],
                      ["sold", "已售"],
                    ] as const
                  ).map(([status, label]) => (
                    <button
                      type="button"
                      role="tab"
                      key={status}
                      aria-selected={(filters.status || "all") === status}
                      className={
                        (filters.status || "all") === status ? "on" : ""
                      }
                      onClick={() => {
                        setFilterInput((value) => ({ ...value, status }));
                        setFilters((value) => ({ ...value, status }));
                        setPage(1);
                        setSelectedIds(new Set());
                      }}
                    >
                      {label +
                        (allRowsQuery.data
                          ? " " +
                            allRowsQuery.data.filter((row: any) =>
                              status === "all"
                                ? true
                                : status === "unpriced"
                                  ? Boolean(
                                      row.documentHasUnpriced ??
                                        computeInboundDocumentProfit(row)
                                          .unpricedItemCount > 0,
                                    )
                                : status === "sold"
                                  ? documentHasSales(row)
                                  : row.status === status,
                            ).length
                          : "")}
                    </button>
                  ))}
                </div>
                <div ref={paymentOverviewWrapRef} className="i2-tabs-paid-wrap">
                  <button
                    ref={paymentOverviewTriggerRef}
                    type="button"
                    className="i2-tabs-paid-btn"
                    aria-haspopup="dialog"
                    aria-controls="inbound-payment-overview"
                    aria-expanded={paymentOverviewOpen}
                    onClick={() => setPaymentOverviewOpen((value) => !value)}
                  >
                    <span>当前已付</span>
                    <strong>
                      {isLoading
                        ? "—"
                        : __i2_money(filteredPaidSummary.totalCents)}
                    </strong>
                  </button>
                  {paymentOverviewOpen && (
                    <div
                      ref={paymentOverviewPopoverRef}
                      id="inbound-payment-overview"
                      className="inbound-overview-popover i2-tabs-paid-popover"
                      role="dialog"
                      aria-label="当前筛选已付款项明细"
                      tabIndex={-1}
                    >
                      <div>
                        <span>当前筛选</span>
                        <strong>{filteredPaidSummary.orderCount} 单</strong>
                      </div>
                      <div>
                        <span>在途已付</span>
                        <strong>
                          {__i2_money(filteredPaidSummary.inTransitCents)}
                        </strong>
                      </div>
                      <div>
                        <span>已入库已付</span>
                        <strong>
                          {__i2_money(filteredPaidSummary.receivedCents)}
                        </strong>
                      </div>
                      {filteredPaidSummary.cancelledCents > BigInt(0) && (
                        <div>
                          <span>作废待退款</span>
                          <strong>
                            {__i2_money(filteredPaidSummary.cancelledCents)}
                          </strong>
                        </div>
                      )}
                      <div className="i2-paid-pop-divider">
                        <span>全库累计已付</span>
                        <strong>
                          {overview
                            ? `¥${formatInboundMoney(overview.totalPaidAmount)}`
                            : "—"}
                        </strong>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 min-w-[100px] justify-between border-slate-300 bg-white px-3 text-xs text-slate-700 shadow-none hover:bg-slate-50 hover:text-slate-900"
                aria-expanded={showAdvancedFilters}
                data-testid="inbound-more-filters"
                onClick={() => setShowAdvancedFilters((value) => !value)}
              >
                更多筛选{hasAdvancedFilterInput ? " · 已选" : ""}
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${showAdvancedFilters ? "rotate-180" : ""}`}
                />
              </Button>
              <div className="inline-flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 min-w-[60px] border-slate-300 bg-white px-3 text-xs text-slate-700 shadow-none hover:bg-slate-50 hover:text-slate-900"
                  onClick={applyFilters}
                >
                  筛选
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 min-w-[60px] border-slate-300 bg-white px-3 text-xs text-slate-700 shadow-none hover:bg-slate-50 hover:text-slate-900"
                  disabled={!hasAnyFilterInput && !hasAppliedFilters}
                  onClick={resetFilters}
                >
                  重置
                </Button>
              </div>
            </div>
            <div className="inbound-toolbar-actions">
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-pressed={batchMode}
                className={
                  batchMode
                    ? "h-8 border-[#185FA5] bg-[#185FA5] px-3 text-xs text-white shadow-none hover:bg-[#0C447C] hover:text-white"
                    : "h-8 border-slate-300 bg-white px-3 text-xs text-slate-700 shadow-none hover:bg-slate-50 hover:text-slate-900"
                }
                onClick={toggleBatchMode}
              >
                {batchMode ? "退出批量" : "批量操作"}
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 bg-[#185FA5] px-3 text-xs hover:bg-[#0C447C]"
                onClick={openCreate}
              >
                <Plus className="h-3.5 w-3.5" />
                新建采购入库
              </Button>
            </div>
          </div>
          {showAdvancedFilters && (
            <div
              className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2"
              data-testid="inbound-advanced-filters"
            >
              <Input
                className="h-8 w-[140px] bg-white text-xs"
                placeholder="供应商名称"
                value={filterInput.supplierName}
                onChange={(event) =>
                  setFilterInput((value) => ({
                    ...value,
                    supplierName: event.target.value,
                  }))
                }
              />
              <Select
                value={filterInput.paymentCategory || "all_payment"}
                onValueChange={(paymentCategory) =>
                  setFilterInput((value) => ({
                    ...value,
                    paymentCategory:
                      paymentCategory === "all_payment" ? "" : paymentCategory,
                  }))
                }
              >
                <SelectTrigger size="sm" className="w-[132px] bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectItem value="all_payment">全部付款状态</SelectItem>
                  <SelectItem value="untracked">付款未登记</SelectItem>
                  <SelectItem value="unpaid">未付款</SelectItem>
                  <SelectItem value="partial">部分付款</SelectItem>
                  <SelectItem value="paid">已付全款</SelectItem>
                  <SelectItem value="overpaid">超付待处理</SelectItem>
                  <SelectItem value="refunded">已线下退款</SelectItem>
                  <SelectItem value="cancelled_pending">作废待退款</SelectItem>
                </SelectContent>
              </Select>
              <Input
                className="h-8 w-[120px] bg-white text-xs"
                placeholder="采购员"
                value={filterInput.operator}
                onChange={(event) =>
                  setFilterInput((value) => ({
                    ...value,
                    operator: event.target.value,
                  }))
                }
              />
              <Input
                className="h-8 w-[160px] bg-white text-xs"
                placeholder="入库单号"
                value={filterInput.slipNo}
                onChange={(event) =>
                  setFilterInput((value) => ({
                    ...value,
                    slipNo: event.target.value,
                  }))
                }
              />
              <div className="inline-flex items-center gap-1.5">
                <Input
                  type="date"
                  aria-label="开始日期"
                  className="h-8 w-[138px] bg-white text-xs"
                  value={filterInput.dateFrom}
                  onChange={(event) =>
                    setFilterInput((value) => ({
                      ...value,
                      dateFrom: event.target.value,
                    }))
                  }
                />
                <span className="text-[11px] text-muted-foreground">至</span>
                <Input
                  type="date"
                  aria-label="结束日期"
                  className="h-8 w-[138px] bg-white text-xs"
                  value={filterInput.dateTo}
                  onChange={(event) =>
                    setFilterInput((value) => ({
                      ...value,
                      dateTo: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
          )}
        </AdminFilterBar>

        {batchMode && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-[#b9d2e8] bg-[#f5f9fd] px-3 py-2 text-xs text-[#12324a]">
            <span className="font-medium">
              已选择 <b>{selectedIds.size}</b> 条
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-8 border-red-200 bg-white text-xs text-[#B42318] hover:bg-red-50 hover:text-[#B42318]"
              disabled={selectedIds.size === 0 || batchCancelLoading}
              onClick={() => {
                void requestBatchCancel({ ids: list.filter(row => selectedIds.has(row.id)).flatMap(documentMemberIds) });
              }}
            >
              {batchCancelLoading ? "预检中…" : "批量作废"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 bg-white text-xs"
              onClick={toggleBatchMode}
            >
              取消选择
            </Button>
          </div>
        )}

        <AdminDataPanel className="overflow-hidden">
          {isLoading ? (
            <div className="flex justify-center p-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : listQuery.isError ? (
            <div role="alert" className="p-6 text-center text-red-600">
              {listQuery.error?.message || "入库读取失败"}{" "}
              <Button
                variant="outline"
                onClick={() => {
                  void refetch();
                }}
              >
                重试
              </Button>
            </div>
          ) : pageRows.length === 0 ? (
            <div className="p-14 text-center">
              <div className="text-sm font-medium text-slate-800">
                {hasAppliedFilters
                  ? "无符合筛选条件的入库记录"
                  : "暂无入库记录"}
              </div>
              <div className="mt-1.5 text-xs text-muted-foreground">
                {hasAppliedFilters
                  ? "尝试调整筛选条件或点击「重置」"
                  : "点击右上角「新建采购入库」开始录入"}
              </div>
            </div>
          ) : (
            <div className="max-h-[calc(100vh-220px)] overflow-auto">
              <table ref={listTableRef} className="crm-table inbound-list-table min-w-[980px] table-fixed">
                <colgroup>
                  {batchMode && <col className="w-[4%]" />}
                  <col className={batchMode ? "w-[14%]" : "w-[15%]"} />
                  <col className={batchMode ? "w-[18%]" : "w-[19%]"} />
                  <col className="w-[10%]" />
                  <col className="w-[11%]" />
                  <col className="w-[9%]" />
                  <col className={batchMode ? "w-[12%]" : "w-[13%]"} />
                  <col className={batchMode ? "w-[15%]" : "w-[16%]"} />
                  <col className="w-[10%]" />
                  <col className="w-[6%]" />
                </colgroup>
                <thead>
                  <tr>
                    {batchMode && (
                      <th className="sticky left-0 z-30 w-9 bg-slate-50 shadow-[1px_0_0_#e2e8f0]">
                        <Checkbox
                          aria-label="选择本页全部未作废单"
                          checked={
                            allSelectablePageRowsSelected
                              ? true
                              : selectedIds.size > 0
                                ? "indeterminate"
                                : false
                          }
                          disabled={selectablePageIds.length === 0}
                          onCheckedChange={() => toggleSelectablePageRows()}
                        />
                      </th>
                    )}
                    <th
                      className={`sticky z-20 bg-slate-50 shadow-[1px_0_0_#e2e8f0] ${batchMode ? "left-9" : "left-0"}`}
                    >
                      入库单 / 日期
                    </th>
                    <th>料号 / 品牌</th>
                    <th className="inbound-numeric">数量 / 单价</th>
                    <th className="inbound-numeric">采购总成本</th>
                    <th>货物状态</th>
                    <th>付款情况</th>
                    <th>供应商</th>
                    <th>采购员 / 库房位置</th>
                    <th className="inbound-actions">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedPageRows.map((row) => (
                    <React.Fragment key={row.documentKey || row.id}><tr
                      key={row.documentKey || row.id}
                      ref={newInformationRows.getRow(`inbound:${row.id}`).ref}
                      tabIndex={0}
                      aria-label={`查看入库单 ${row.slipNo}`}
                      className={`h-14 cursor-pointer outline-none focus-visible:bg-[#f5f9fd] ${row.status === "cancelled" ? "opacity-60" : ""}`}
                      onClick={(event) => {
                        if (
                          !(event.target as HTMLElement).closest(
                            "button, input, a",
                          )
                        )
                          void openEdit(row);
                      }}
                      onKeyDown={(event) => {
                        if (
                          (event.target as HTMLElement).closest(
                            "button, input, a",
                          )
                        )
                          return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          void openDetail(row);
                        }
                      }}
                    >
                      {batchMode && (
                        <td className="sticky left-0 z-20 bg-white shadow-[1px_0_0_#e2e8f0]">
                          <Checkbox
                            aria-label={`选择 ${row.slipNo}`}
                            disabled={row.status === "cancelled"}
                            checked={selectedIds.has(row.id)}
                            onCheckedChange={() => toggleSelect(row.id)}
                          />
                        </td>
                      )}
                      <td
                        className={`sticky z-10 bg-white shadow-[1px_0_0_#e2e8f0] ${batchMode ? "left-9" : "left-0"}`}
                      >
                        <button
                          className="crm-link truncate font-medium"
                          onClick={() => void openDetail(row)}
                        >
                          {row.slipNo}
                        </button>
                        <AdminNewInformationRowBadge
                          isNew={
                            isRowNew(row)
                          }
                        />
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          {fmtDate(row.actualInboundDate || row.inboundDate)} ·{" "}
                          {row.status === "in_transit" ? "预计到货" : "入库"}
                        </div>
                      </td>
                      <td>
                        {(() => {
                          const members = documentMembers(row);
                          const activeMembers = documentActiveMembers(row);
                          const isMulti = members.length > 1;
                          const itemCount = activeMembers.length;
                          const unpricedCount =
                            row.status === "cancelled"
                              ? 0
                              : Number(
                                  row.documentUnpricedItemCount ??
                                    computeInboundDocumentProfit(row)
                                      .unpricedItemCount,
                                );
                          if (isMulti) {
                            return (
                              <div className="i2-multi-action-cell">
                                <button
                                  type="button"
                                  className="i2-multi-link"
                                  aria-label={`查看物料 ${row.slipNo}`}
                                  aria-haspopup="dialog"
                                  title={documentPartPreviewTitle(row)}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    acknowledgeDocumentMembers(row);
                                    setMembersModalDocId(row.id);
                                  }}
                                >
                                  查看物料 ({itemCount})
                                </button>
                                {unpricedCount > 0 && (
                                  <div
                                    className="mt-0.5 text-[11px] font-medium text-amber-700"
                                    title="该入库单还有未填写预计售价（拟定价）的余货物料"
                                  >
                                    待定价 {unpricedCount} 项
                                  </div>
                                )}
                                {Boolean(row.priceMissing) && (
                                  <div className="mt-0.5 text-[11px] text-amber-700">
                                    未录价格
                                  </div>
                                )}
                              </div>
                            );
                          }
                          return (
                            <>
                              <div className="truncate font-semibold text-slate-800" title={row.partNumber}>
                                {row.partNumber}
                              </div>
                              <div
                                className="mt-0.5 truncate text-[11px] text-muted-foreground"
                                title={row.brand || ""}
                              >
                                {row.brand || "—"}
                                {Boolean(row.priceMissing) && (
                                  <span className="ml-1 text-[11px] text-amber-700">
                                    未录价格
                                  </span>
                                )}
                              </div>
                            </>
                          );
                        })()}
                      </td>
                      <td className="inbound-numeric">
                        <div className="font-medium tabular-nums text-slate-800">
                          {fmtQty(Number(row.documentTotalQty ?? row.actualQty ?? row.qty))}
                        </div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          {row.packagePoolId != null ? "整单打包价" : row.priceMissing ? (
                            <span className="text-amber-700">未录价格</span>
                          ) : row.unitCostTaxIncluded == null ? (
                            "—"
                          ) : (
                            "¥" +
                            __i2_fmt(String(row.unitCostTaxIncluded), 4) +
                            " 含税"
                          )}
                        </div>
                        {documentMembers(row).length <= 1 && row.plannedSalePrice != null && (
                          <div
                            className="mt-0.5 text-[11px] tabular-nums text-[#185fa5]"
                            title="预计出货拟定价，不参与采购成本核算"
                          >
                            拟定 {formatInboundPriceDisplay(row.plannedSalePrice)}
                          </div>
                        )}
                      </td>
                      <td className="inbound-numeric">
                        {(() => {
                          if (row.documentKey) {
                            const profit = computeInboundDocumentProfit(row);
                            const feeCents = row.costs?.length
                              ? row.costs.reduce(
                                  (sum: bigint, cost: any) =>
                                    sum + (__i2_scaled(cost.amount, 2) ?? 0n),
                                  0n,
                                )
                              : 0n;
                            const showProfit = row.status !== "cancelled";
                            const realizedText =
                              profit.totalShippedQty > 0 && profit.realizedProfitCents != null
                                ? profit.isPackage &&
                                  profit.realizedProfitCents < 0n &&
                                  profit.paybackRatePct != null
                                  ? `回本 ${profit.paybackRatePct.toFixed(1)}%`
                                  : `实利 ${formatSignedYuanFromCents(profit.realizedProfitCents)}`
                                : null;
                            const realizedClass =
                              profit.realizedProfitCents != null &&
                              profit.realizedProfitCents >= 0n
                                ? "i2-list-profit-pos"
                                : "i2-list-profit-warn";
                            const expectedText =
                              profit.expectedProfitCents != null &&
                              (profit.pricedItemCount > 0 || profit.totalShippedQty > 0)
                                ? `预期 ${formatSignedYuanFromCents(profit.expectedProfitCents)}`
                                : null;
                            const expectedClass =
                              profit.expectedProfitCents != null &&
                              profit.expectedProfitCents >= 0n
                                ? "i2-list-profit-pos"
                                : "i2-list-profit-neg";
                            return (
                              <div>
                                <div className="font-semibold">
                                  {row.documentCostTotal == null
                                    ? "—"
                                    : "¥" + __i2_fmt(row.documentCostTotal)}
                                </div>
                                {feeCents > 0n ? (
                                  <small>含费用 {__i2_money(feeCents)}</small>
                                ) : null}
                                {showProfit && realizedText ? (
                                  <div
                                    className={`i2-list-profit-line ${realizedClass}`}
                                    title={
                                      profit.realizedProfitCents != null
                                        ? `已实出 ${profit.totalShippedQty} pcs · 实收 ¥${__i2_fmt(profit.realizedSales)} · 真实已实现利润 ${formatSignedYuanFromCents(profit.realizedProfitCents)}`
                                        : undefined
                                    }
                                  >
                                    {realizedText}
                                  </div>
                                ) : null}
                                {showProfit && expectedText ? (
                                  <div
                                    className={`i2-list-profit-line ${expectedClass}`}
                                    title={
                                      `综合预期收入 ¥${__i2_fmt(profit.totalExpectedSales)}（含已实出+余货拟定）`
                                    }
                                  >
                                    {expectedText}
                                  </div>
                                ) : null}
                              </div>
                            );
                          }
                          if (row.priceMissing) return "—";
                          const unitScaled =
                            row.unitCostTaxIncluded != null
                              ? __i2_scaled(row.unitCostTaxIncluded)
                              : null;
                          const baseCents =
                            unitScaled != null
                              ? __i2_round(
                                  unitScaled * BigInt(row.actualQty ?? row.qty),
                                  10000n,
                                )
                              : null;
                          const costCents =
                            row.costTotal != null &&
                            __i2_scaled(row.costTotal, 2) != null
                              ? __i2_scaled(row.costTotal, 2)
                              : baseCents;
                          if (costCents == null) return "—";
                          const feeCents =
                            baseCents != null && costCents > baseCents
                              ? costCents - baseCents
                              : 0n;
                          return (
                            <div>
                              <div className="font-semibold tabular-nums text-slate-800">
                                {__i2_money(costCents)}
                              </div>
                              {feeCents > 0n && (
                                <div className="mt-0.5 text-[11px] text-muted-foreground">
                                  {"含费用 " + __i2_money(feeCents)}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5 whitespace-nowrap text-[12px] text-slate-600">
                          <span
                            className={`text-[10px] ${inboundStatusDotClass[row.status]}`}
                            aria-hidden="true"
                          >
                            ●
                          </span>
                          <span className="font-medium text-slate-700">
                            {documentStatusLabel(row)}
                          </span>
                        </div>
                      </td>
                      {(() => {
                        const paymentTitle =
                          row.payableAmount == null &&
                          row.paidAmount == null &&
                          row.outstandingAmount == null
                            ? undefined
                            : `应付 ${row.payableAmount == null ? "—" : "¥" + __i2_fmt(row.payableAmount)} · 已付 ${row.paidAmount == null ? "—" : "¥" + __i2_fmt(row.paidAmount)} · 未付 ${row.outstandingAmount == null ? "—" : "¥" + __i2_fmt(row.outstandingAmount)}`;
                        const showSubAmount =
                          row.paymentCategory === "partial" ||
                          row.paymentCategory === "overpaid";
                        const outstandingCents =
                          row.outstandingAmount != null
                            ? __i2_scaled(row.outstandingAmount, 2)
                            : null;
                        const subLabel =
                          row.paymentCategory === "overpaid"
                            ? `超付 ${outstandingCents != null ? __i2_money(outstandingCents < 0n ? -outstandingCents : outstandingCents) : "—"}`
                            : `待付 ${row.outstandingAmount == null ? "—" : "¥" + __i2_fmt(row.outstandingAmount)}`;
                        return (
                          <td title={paymentTitle}>
                            <div className="flex items-center gap-1.5 whitespace-nowrap text-[12px] text-slate-600">
                              <span
                                className={`text-[10px] ${paymentStatusDotClass[row.paymentCategory]}`}
                                aria-hidden="true"
                              >
                                ●
                              </span>
                              <span className="font-medium text-slate-700">
                                {paymentMeta[row.paymentCategory].label}
                              </span>
                            </div>
                            {showSubAmount && (
                              <div className="mt-0.5 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">
                                {subLabel}
                              </div>
                            )}
                          </td>
                        );
                      })()}
                      <td>
                        <div
                          className="truncate text-[12px] text-slate-700"
                          title={row.supplierName || ""}
                        >
                          {row.supplierName || "—"}
                        </div>
                      </td>
                      <td>
                        <div
                          className="truncate text-[12px] text-slate-700"
                          title={row.operator || ""}
                        >
                          {row.operator || "—"}
                        </div>
                        <div
                          className="mt-0.5 truncate text-[11px] text-muted-foreground"
                          title={row.location || ""}
                        >
                          {row.location || "未填库房位置"}
                        </div>
                      </td>
                      <td className="inbound-actions">
                        <button
                          type="button"
                          className="inbound-row-menu"
                          aria-label={`操作 ${row.slipNo}`}
                          aria-haspopup="menu"
                          aria-expanded={actionMenu?.row.id === row.id}
                          onClick={(event) =>
                            toggleActionMenu(row, event.currentTarget)
                          }
                        >
                          …
                        </button>
                      </td>
                    </tr>
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminDataPanel>
        {list.length > 0 && (
          <div className="aui-pagination mb-8 mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              共 {list.length} 条 · 每页 {PAGE_SIZE} 条
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-8 bg-white text-xs"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
              >
                上一页
              </Button>
              <span className="min-w-[64px] text-center">
                第 {safePage} / {totalPages} 页
              </span>
              <Button
                size="sm"
                variant="outline"
                className="h-8 bg-white text-xs"
                disabled={safePage >= totalPages}
                onClick={() => setPage(safePage + 1)}
              >
                下一页
              </Button>
            </div>
          </div>
        )}

        {actionMenu && (
          <>
            <button
              type="button"
              aria-label="关闭操作菜单"
              className="fixed inset-0 z-40 cursor-default"
              onClick={() => setActionMenu(null)}
            />
            <div
              role="menu"
              aria-label={`${actionMenu.row.slipNo} 操作`}
              className="fixed z-50 w-40 rounded-lg border border-[#e3e3e3] bg-white p-1.5 shadow-xl"
              style={{ left: actionMenu.x, top: actionMenu.y }}
            >
              <button
                role="menuitem"
                className="erp-menu-item"
                onClick={() => {
                  void openDetail(actionMenu.row);
                  setActionMenu(null);
                }}
              >
                查看详情
              </button>
              <CompanyStockReconciliationAction
                key={reconciliationIdentity}
                row={actionMenu.row}
                enabled={
                  activeInboundIdentity && staffPrincipal.status === "ready"
                }
                onSelect={(candidate) => {
                  setReconciliation({
                    candidate,
                    identity: reconciliationIdentity,
                  });
                  setActionMenu(null);
                }}
              />
              {actionMenu.row.status === "in_transit" && (
                <button
                  role="menuitem"
                  className="erp-menu-item text-[#185FA5] hover:bg-[#f0f6fd]"
                  onClick={() => {
                    openReceive(actionMenu.row);
                    setActionMenu(null);
                  }}
                >
                  确认入库
                </button>
              )}
              {
                <button
                  role="menuitem"
                  className="erp-menu-item"
                  onClick={() => {
                    void openEdit(actionMenu.row);
                    setActionMenu(null);
                  }}
                >
                  编辑
                </button>
              }
              <button
                role="menuitem"
                className="erp-menu-item"
                onClick={() => {
                  openPayment(actionMenu.row);
                  setActionMenu(null);
                }}
              >
                登记付款
              </button>
              {actionMenu.row.status !== "cancelled" && (
                <button
                  role="menuitem"
                  className="erp-menu-item erp-menu-item-danger"
                  onClick={() => {
                    requestCancel(actionMenu.row);
                    setActionMenu(null);
                  }}
                >
                  作废
                </button>
              )}
            </div>
          </>
        )}

        {reconciliation &&
          reconciliation.identity === reconciliationIdentity &&
          activeInboundIdentity && (
            <Modal
              onClose={closeReconciliation}
              width="560px"
              label="核对公司库存"
              className="company-stock-reconciliation-modal"
            >
              <h3>核对公司库存</h3>
              <CompanyStockReconciliationForm
                key={`${reconciliationIdentity}:${reconciliation.candidate.id}`}
                candidate={reconciliation.candidate}
                enabled={
                  activeInboundIdentity && staffPrincipal.status === "ready"
                }
                onDirtyChange={setReconciliationDirty}
                onBusyChange={setReconciliationBusy}
                onCancel={closeReconciliation}
                onSaved={() => {
                  setReconciliation(null);
                  toast.success("公司库存批次已核对");
                  void Promise.allSettled([
                    refetch(),
                    inboundUtils.overview.invalidate(),
                  ]);
                }}
              />
            </Modal>
          )}

        {formOpen && (
          <InboundOrderEditor
            key={storageScope + ":" + (editingRow?.id ?? createRequestId)}
            form={form}
            setForm={setForm}
            row={editingRow}
            notificationScope={String(merchantId)}
            notifications={editorNotifications}
            draft={documentDraft}
            buyerScope={buyerScope}
            buyerError={buyerError}
            enabled={activeInboundIdentity}
            isCurrentScope={() => businessStorageScope() === storageScope}
            requestId={createRequestId}
            onAuthorizationError={onAuthorizationError}
            retryBuyers={() => buyersQuery.refetch()}
            photoRef={photoInputRef}
            uploadPhotos={uploadInboundPhotos}
            photoBusy={uploadPhotoMutation.isPending}
            onClose={closeCreate}
            onDone={() => {
              setBulkDirty(false);
              setBulkBusy(false);
              setFormOpen(false);
              setEditingRow(null);
              setDetailRow(null);
              refetch();
              inboundUtils.overview.invalidate();
            }}
            openPayment={(row: InboundRow) => {
              setFormOpen(false);
              openPayment(row);
            }}
            importer={
              <BulkInboundForm
                documentOwnerScope={storageScope + ":bulk:" + createRequestId}
                documentResponseFence={
                  storageScope + ":" + contextVerification.authorizationVersion
                }
                documentEnabled={activeInboundIdentity}
                uploadDocument={uploadDocument}
                accessDocument={accessDocument}
                onAuthorizationError={onAuthorizationError}
                isCurrentDocumentScope={() =>
                  businessStorageScope() === storageScope
                }
                buyerScope={buyerScope}
                defaultBuyerUserId={form.buyerUserId}
                buyerError={buyerError}
                onRetryBuyers={() => buyersQuery.refetch()}
                buyerRetrying={buyersQuery.isFetching}
                onCancel={closeCreate}
                onDirtyChange={setBulkDirty}
                onBusyChange={setBulkBusy}
                onSuccess={() => {
                  setBulkDirty(false);
                  setBulkBusy(false);
                  setFormOpen(false);
                  refetch();
                  inboundUtils.overview.invalidate();
                }}
              />
            }
          />
        )}
        {confirmBulkClose && (
          <ConfirmDialog
            title="放弃本次录入？"
            description="未录入内容将丢失。"
            confirmLabel="放弃录入"
            busy={bulkBusy}
            onCancel={() => setConfirmBulkClose(false)}
            onConfirm={() => {
              setConfirmBulkClose(false);
              setBulkDirty(false);
              setFormOpen(false);
            }}
          />
        )}

        {receiveRow && (
          <Modal
            onClose={() => setReceiveRow(null)}
            width="920px"
            label="确认入库"
          >
            <h3 className="text-[18px] font-semibold mb-4">确认入库</h3>
            <InboundReceiveMembers document={receiveRow} rows={receiveMembers} setRows={setReceiveMembers} disabled={receiveMutation.isPending || !activeInboundIdentity} />
            <div className="flex justify-end gap-2.5 mt-6">
              <button className="crm-btn" onClick={() => setReceiveRow(null)}>
                取消
              </button>
              <button
                className="crm-btn crm-btn-primary"
                disabled={receiveMutation.isPending}
                onClick={submitReceive}
              >
                确认入库
              </button>
            </div>
          </Modal>
        )}

        {cancelRow && (
          <Modal
            onClose={() => setCancelRow(null)}
            width="520px"
            label="作废入库单"
          >
            <h3 className="text-[18px] font-semibold">作废入库单</h3>
            <p className="mt-1 text-[12px] text-[#8A94A3]">
              {cancelRow.slipNo} · {cancelRow.partNumber}
            </p>
            {cancelRow.status === "received" && (
              <div className="mt-4 rounded-lg bg-[#fff4e5] px-4 py-3 text-[12px] text-[#8a4b08]">
                将冲销库存；有后续变动时无法作废。
              </div>
            )}
            {cancelHasPayment && (
              <div className="mt-4 rounded-lg border border-[#F1D6A8] bg-[#FFF9EF] px-4 py-3 text-[12px] text-[#8A4B08]">
                <div>
                  已付款 ¥{formatInboundMoney(cancelRow.paidAmount)}
                  ，退款在线下处理。
                </div>
                <label className="mt-2 flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={cancelRefundConfirmed}
                    onChange={(event) =>
                      setCancelRefundConfirmed(event.target.checked)
                    }
                  />
                  已确认线下退款
                </label>
              </div>
            )}
            <Field label="作废原因" required>
              <textarea
                className="crm-input h-[86px] w-full resize-none"
                maxLength={255}
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                placeholder="作废原因"
              />
            </Field>
            <div className="mt-6 flex justify-end gap-2.5">
              <button className="crm-btn" onClick={() => setCancelRow(null)}>
                取消
              </button>
              <button
                className="crm-btn crm-btn-primary"
                disabled={
                  cancelMutation.isPending ||
                  cancelReason.trim().length < 2 ||
                  (cancelHasPayment && !cancelRefundConfirmed)
                }
                onClick={submitCancel}
              >
                确认作废
              </button>
            </div>
          </Modal>
        )}

        {batchCancelScope && batchCancelPreview && (
          <Modal
            onClose={() => {
              if (!cancelManyMutation.isPending) {
                setBatchCancelScope(null);
                setBatchCancelPreview(null);
              }
            }}
            width="560px"
            label="批量作废"
          >
            <h3 className="text-[18px] font-semibold">
              批量作废
            </h3>
            <p className="mt-1 text-[12px] text-[#8A94A3]">
              共 {batchCancelPreview.count} 单
              {batchCancelPreview.ignoredCount
                ? `，忽略已作废 ${batchCancelPreview.ignoredCount} 单`
                : ""}
            </p>
            <div className="mt-4 rounded-lg bg-[#fff4e5] px-4 py-3 text-[12px] text-[#8a4b08]">
              将冲销库存；有后续变动时整批不作废。
            </div>
            {batchCancelPreview.paidCount > 0 && (
              <div className="mt-3 rounded-lg border border-[#F1D6A8] bg-[#FFF9EF] px-4 py-3 text-[12px] text-[#8A4B08]">
                <div>
                  已付款 {batchCancelPreview.paidCount} 单，共 ¥
                  {formatInboundMoney(batchCancelPreview.paidAmount)}。
                </div>
                <label className="mt-2 flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={batchRefundConfirmed}
                    onChange={(event) =>
                      setBatchRefundConfirmed(event.target.checked)
                    }
                  />
                  已确认线下退款
                </label>
              </div>
            )}
            <Field label="作废原因" required>
              <textarea
                className="crm-input h-[86px] w-full resize-none"
                maxLength={255}
                value={batchCancelReason}
                onChange={(event) => setBatchCancelReason(event.target.value)}
                placeholder="作废原因"
              />
            </Field>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                className="crm-btn"
                disabled={cancelManyMutation.isPending}
                onClick={() => {
                  setBatchCancelScope(null);
                  setBatchCancelPreview(null);
                }}
              >
                取消
              </button>
              <button
                className="crm-btn crm-btn-primary"
                disabled={
                  cancelManyMutation.isPending ||
                  batchCancelReason.trim().length < 2 ||
                  (batchCancelPreview.paidCount > 0 && !batchRefundConfirmed)
                }
                onClick={submitBatchCancel}
              >
                {cancelManyMutation.isPending ? "作废中…" : "确认作废"}
              </button>
            </div>
          </Modal>
        )}

        {membersModalDoc && (
          <Modal
            onClose={() => setMembersModalDocId(null)}
            width="min(1240px, 94vw)"
            label="物料明细"
            className="i2-members-modal"
          >
            <div className="i2-members-modal-header">
              <div className="i2-members-modal-title-group">
                <h3 className="i2-members-modal-title">
                  物料明细 · {membersModalDoc.slipNo}
                </h3>
                <span className="i2-members-modal-status">
                  <span
                    className={`mr-1 text-[10px] ${inboundStatusDotClass[membersModalDoc.status] || "text-slate-400"}`}
                    aria-hidden="true"
                  >
                    ●
                  </span>
                  {documentStatusLabel(membersModalDoc)}
                </span>
              </div>
              <button
                type="button"
                className="crm-btn i2-members-modal-close"
                aria-label="关闭物料明细弹窗"
                onClick={() => setMembersModalDocId(null)}
              >
                关闭
              </button>
            </div>
            <InboundLogicalDocumentMembers
              document={membersModalDoc}
              scope={merchantId}
              enabled={notificationListReady}
              modalMode
              inboundDateText={fmtDate(membersModalDoc.actualInboundDate || membersModalDoc.inboundDate)}
              costTotalText={
                membersModalDoc.documentCostTotal == null
                  ? "—"
                  : "¥" + __i2_fmt(membersModalDoc.documentCostTotal)
              }
              onSavePlannedSalePrice={handleSaveMemberPlannedSalePrice}
              onSaveNote={handleSaveMemberNote}
              onEditMember={handleOpenEditMember}
              onDeleteMember={handleOpenDeleteMember}
              onBatchDeleteMembers={handleOpenBatchDeleteMembers}
              onBundleMembers={handleOpenBundleMembers}
            />
          </Modal>
        )}

        {memberEditState && (
          <Modal
            onClose={() => {
              if (!memberEditSaving) setMemberEditState(null);
            }}
            width="560px"
            label="编辑物料明细"
            overlayClassName="z-[60]"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[18px] font-semibold">编辑物料明细</h3>
                <p className="mt-1 text-[12px] text-[#8A94A3]">
                  {memberEditState.member.slipNo} ·{" "}
                  {memberEditState.member.status === "received" ? "已入库" : "在途"}
                </p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Field label="料号 / 型号" required>
                  <input
                    className="crm-input w-full"
                    maxLength={128}
                    disabled={memberEditSaving || memberEditState.member.status === "received"}
                    value={memberEditState.partNumber}
                    onChange={(event) =>
                      setMemberEditState((prev) =>
                        prev ? { ...prev, partNumber: uppercasePartNumber(event.target.value) } : prev,
                      )
                    }
                  />
                </Field>
              </div>
              <Field label="品牌">
                <input
                  className="crm-input w-full"
                  maxLength={64}
                  disabled={memberEditSaving}
                  value={memberEditState.brand}
                  onChange={(event) =>
                    setMemberEditState((prev) =>
                      prev ? { ...prev, brand: event.target.value } : prev,
                    )
                  }
                />
              </Field>
              <Field label="年份 / DC" required>
                <input
                  className="crm-input w-full"
                  maxLength={16}
                  disabled={memberEditSaving}
                  value={memberEditState.prodYear}
                  onChange={(event) =>
                    setMemberEditState((prev) =>
                      prev ? { ...prev, prodYear: event.target.value } : prev,
                    )
                  }
                />
              </Field>
              <Field label="拟定价（元）">
                <input
                  className="crm-input w-full tabular-nums"
                  inputMode="decimal"
                  placeholder="预计出货价格，可留空"
                  disabled={memberEditSaving}
                  value={memberEditState.plannedSalePrice}
                  onChange={(event) =>
                    setMemberEditState((prev) =>
                      prev ? { ...prev, plannedSalePrice: event.target.value } : prev,
                    )
                  }
                />
              </Field>
              <Field label={memberEditState.member.status === "received" ? "实到数量" : "计划数量"} required>
                <input
                  className="crm-input w-full tabular-nums"
                  inputMode="numeric"
                  disabled={memberEditSaving}
                  value={memberEditState.qty}
                  onChange={(event) =>
                    setMemberEditState((prev) =>
                      prev ? { ...prev, qty: event.target.value } : prev,
                    )
                  }
                />
              </Field>
              <div className="col-span-2">
                <Field label="库房位置" required={memberEditState.member.status === "received"}>
                  <input
                    className="crm-input w-full"
                    maxLength={64}
                    disabled={memberEditSaving}
                    value={memberEditState.location}
                    onChange={(event) =>
                      setMemberEditState((prev) =>
                        prev ? { ...prev, location: event.target.value } : prev,
                      )
                    }
                  />
                </Field>
              </div>
              <div className="col-span-2">
                <Field label="备注">
                  <textarea
                    className="crm-input h-[68px] w-full resize-none"
                    maxLength={500}
                    disabled={memberEditSaving}
                    value={memberEditState.note}
                    onChange={(event) =>
                      setMemberEditState((prev) =>
                        prev ? { ...prev, note: event.target.value } : prev,
                      )
                    }
                  />
                </Field>
              </div>
              {memberEditState.member.status === "received" &&
                Number(memberEditState.qty) !==
                  Number(memberEditState.member.actualQty ?? memberEditState.member.qty) && (
                  <div className="col-span-2">
                    <div className="mb-2 rounded-lg bg-[#eff6ff] px-3 py-2 text-[12px] text-[#1e40af]">
                      已入库数量变动将自动联动库存批次与流水台账（不能低于已出库+已预留数量）。
                    </div>
                    <Field label="修改数量原因" required>
                      <input
                        className="crm-input w-full"
                        maxLength={200}
                        placeholder="请填写修改原因（至少 2 个字）"
                        disabled={memberEditSaving}
                        value={memberEditState.reason}
                        onChange={(event) =>
                          setMemberEditState((prev) =>
                            prev ? { ...prev, reason: event.target.value } : prev,
                          )
                        }
                      />
                    </Field>
                  </div>
                )}
            </div>
            {memberEditError && (
              <div role="alert" className="mt-3 rounded-md bg-[#FFF5F5] px-3 py-2 text-[12px] text-[#B42318]">
                {memberEditError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                className="crm-btn"
                disabled={memberEditSaving}
                onClick={() => setMemberEditState(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="crm-btn crm-btn-primary"
                disabled={memberEditSaving}
                onClick={() => void handleSubmitEditMember()}
              >
                {memberEditSaving ? "保存中…" : "保存修改"}
              </button>
            </div>
          </Modal>
        )}

        {memberDeleteState && (
          <Modal
            onClose={() => {
              if (!memberDeleteSaving) setMemberDeleteState(null);
            }}
            width="480px"
            label="删除物料明细"
            overlayClassName="z-[60]"
          >
            <h3 className="text-[18px] font-semibold">确认删除该物料？</h3>
            <p className="mt-1 text-[12px] text-[#64748b] break-all">
              {memberDeleteState.member.slipNo} · {memberDeleteState.member.partNumber}
            </p>
            <div className="mt-3 rounded-lg bg-[#fff4e5] px-3.5 py-2.5 text-[12px] text-[#8a4b08]">
              {memberDeleteState.member.status === "received"
                ? "该物料已入库，删除将自动扣回对应库存批次；若已有出库、预留或未退回的单独付款，系统会拦截并提示。"
                : "将删除该条在途物料明细，不影响本单其余物料。"}
              {isPackagePrimaryMember(memberDeleteState.member) && (
                <div className="mt-1.5 font-medium text-[#7c2d12]">
                  该条为整单打包主行，删除后系统将自动把打包总价、采购费用、付款记录与单据附件无损迁移至下一条有效物料，整单其他信息保持不变。
                </div>
              )}
            </div>
            <div className="mt-3">
              <Field label="删除原因" required>
                <input
                  className="crm-input w-full"
                  maxLength={255}
                  disabled={memberDeleteSaving}
                  value={memberDeleteState.reason}
                  onChange={(event) =>
                    setMemberDeleteState((prev) =>
                      prev ? { ...prev, reason: event.target.value } : prev,
                    )
                  }
                  placeholder="请输入删除原因"
                />
              </Field>
            </div>
            {memberDeleteError && (
              <div role="alert" className="mt-3 rounded-md bg-[#FFF5F5] px-3 py-2 text-[12px] text-[#B42318]">
                {memberDeleteError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                className="crm-btn"
                disabled={memberDeleteSaving}
                onClick={() => setMemberDeleteState(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="crm-btn bg-[#dc2626] text-white border-[#dc2626] hover:bg-[#b91c1c]"
                disabled={memberDeleteSaving || memberDeleteState.reason.trim().length < 2}
                onClick={() => void handleSubmitDeleteMember()}
              >
                {memberDeleteSaving ? "删除中…" : "确认删除"}
              </button>
            </div>
          </Modal>
        )}

        {memberBatchDeleteState && (
          <Modal
            onClose={() => {
              if (!memberBatchDeleteSaving) setMemberBatchDeleteState(null);
            }}
            width="520px"
            label="批量删除物料明细"
            overlayClassName="z-[60]"
          >
            <h3 className="text-[18px] font-semibold">
              确认批量删除 {memberBatchDeleteState.members.length} 条物料？
            </h3>
            <p className="mt-1 text-[12px] text-[#64748b] break-all">
              {memberBatchDeleteState.members
                .slice(0, 6)
                .map((m) => `${m.partNumber}(${fmtQty(Number(m.actualQty ?? m.qty))})`)
                .join("、")}
              {memberBatchDeleteState.members.length > 6
                ? ` 等共 ${memberBatchDeleteState.members.length} 项`
                : ""}
            </p>
            <div className="mt-3 rounded-lg bg-[#fff4e5] px-3.5 py-2.5 text-[12px] text-[#8a4b08]">
              删除后将自动扣回对应已入库库存批次；<strong>整单打包总价、采购费用、已付款记录以及未勾选的高价值物料均保持不变</strong>。
              {memberBatchDeleteState.members.some((m) =>
                isPackagePrimaryMember(m),
              ) && (
                <div className="mt-1.5 font-medium text-[#7c2d12]">
                  勾选明细中包含整单打包主行，系统将自动把打包总价与主单记录无损迁移至保留的下一条有效物料。
                </div>
              )}
            </div>
            <div className="mt-3">
              <Field label="批量删除原因" required>
                <input
                  className="crm-input w-full"
                  maxLength={255}
                  disabled={memberBatchDeleteSaving}
                  value={memberBatchDeleteState.reason}
                  onChange={(event) =>
                    setMemberBatchDeleteState((prev) =>
                      prev ? { ...prev, reason: event.target.value } : prev,
                    )
                  }
                  placeholder="例如：清理低价值阻容感明细"
                />
              </Field>
            </div>
            {memberBatchDeleteError && (
              <div
                role="alert"
                className="mt-3 rounded-md bg-[#FFF5F5] px-3 py-2 text-[12px] text-[#B42318]"
              >
                {memberBatchDeleteError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                className="crm-btn"
                disabled={memberBatchDeleteSaving}
                onClick={() => setMemberBatchDeleteState(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="crm-btn bg-[#dc2626] text-white border-[#dc2626] hover:bg-[#b91c1c]"
                disabled={
                  memberBatchDeleteSaving ||
                  memberBatchDeleteState.reason.trim().length < 2
                }
                onClick={() => void handleSubmitBatchDeleteMembers()}
              >
                {memberBatchDeleteSaving
                  ? "批量删除中…"
                  : `确认批量删除 (${memberBatchDeleteState.members.length})`}
              </button>
            </div>
          </Modal>
        )}

        {memberBundleState && (
          <Modal
            onClose={() => {
              if (!memberBundleSaving) setMemberBundleState(null);
            }}
            width="580px"
            label="一键打包归并清尾"
            overlayClassName="z-[60]"
          >
            <h3 className="text-[18px] font-semibold">
              将 {memberBundleState.members.length} 条物料归并为 1 条清尾包
            </h3>
            <p className="mt-1 text-[12px] text-[#64748b] break-all">
              将被归并：
              {memberBundleState.members
                .slice(0, 5)
                .map((m) => `${m.partNumber}×${fmtQty(Number(m.actualQty ?? m.qty))}`)
                .join("、")}
              {memberBundleState.members.length > 5
                ? ` 等 ${memberBundleState.members.length} 项`
                : ""}
            </p>
            <div className="mt-3 rounded-lg bg-[#eff6ff] px-3.5 py-2.5 text-[12px] text-[#1e40af]">
              归并后将在本单同一打包池内生成 1 条可出货清尾包，并自动作废原细碎明细；<strong>整单打包总价、采购费用、付款记录与其余高价值物料完全不受影响</strong>。后续可直接对清尾包建业务订单出货，成交额将自动计入整单回本与真实已实现利润。
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Field label="清尾包名称 / 料号" required>
                <input
                  className="crm-input w-full"
                  maxLength={128}
                  disabled={memberBundleSaving}
                  value={memberBundleState.partNumber}
                  onChange={(event) =>
                    setMemberBundleState((prev) =>
                      prev ? { ...prev, partNumber: event.target.value } : prev,
                    )
                  }
                  placeholder="如：阻容感清尾包"
                />
              </Field>
              <Field label="品牌">
                <input
                  className="crm-input w-full"
                  maxLength={64}
                  disabled={memberBundleSaving}
                  value={memberBundleState.brand}
                  onChange={(event) =>
                    setMemberBundleState((prev) =>
                      prev ? { ...prev, brand: event.target.value } : prev,
                    )
                  }
                  placeholder="如：混合/阻容感"
                />
              </Field>
              <Field label="清尾包数量（套/包/盘）" required>
                <input
                  className="crm-input w-full"
                  type="number"
                  min={1}
                  step={1}
                  disabled={memberBundleSaving}
                  value={memberBundleState.qty}
                  onChange={(event) =>
                    setMemberBundleState((prev) =>
                      prev ? { ...prev, qty: event.target.value } : prev,
                    )
                  }
                />
              </Field>
              <Field label="拟定预计清尾售价（元/包）">
                <input
                  className="crm-input w-full"
                  inputMode="decimal"
                  disabled={memberBundleSaving}
                  value={memberBundleState.plannedSalePrice}
                  onChange={(event) =>
                    setMemberBundleState((prev) =>
                      prev
                        ? { ...prev, plannedSalePrice: event.target.value }
                        : prev,
                    )
                  }
                  placeholder="如 150（选填）"
                />
              </Field>
              <Field label="库房位置">
                <input
                  className="crm-input w-full"
                  maxLength={128}
                  disabled={memberBundleSaving}
                  value={memberBundleState.location}
                  onChange={(event) =>
                    setMemberBundleState((prev) =>
                      prev ? { ...prev, location: event.target.value } : prev,
                    )
                  }
                  placeholder="如 A区清尾架"
                />
              </Field>
              <Field label="归并原因" required>
                <input
                  className="crm-input w-full"
                  maxLength={255}
                  disabled={memberBundleSaving}
                  value={memberBundleState.reason}
                  onChange={(event) =>
                    setMemberBundleState((prev) =>
                      prev ? { ...prev, reason: event.target.value } : prev,
                    )
                  }
                />
              </Field>
            </div>
            <div className="mt-3">
              <Field label="补充备注（系统会自动附带原始物料清单摘要）">
                <input
                  className="crm-input w-full"
                  maxLength={255}
                  disabled={memberBundleSaving}
                  value={memberBundleState.note}
                  onChange={(event) =>
                    setMemberBundleState((prev) =>
                      prev ? { ...prev, note: event.target.value } : prev,
                    )
                  }
                  placeholder="选填，例如：打包给华强北清尾商"
                />
              </Field>
            </div>
            {memberBundleError && (
              <div
                role="alert"
                className="mt-3 rounded-md bg-[#FFF5F5] px-3 py-2 text-[12px] text-[#B42318]"
              >
                {memberBundleError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                className="crm-btn"
                disabled={memberBundleSaving}
                onClick={() => setMemberBundleState(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="crm-btn crm-btn-primary"
                disabled={
                  memberBundleSaving ||
                  !memberBundleState.partNumber.trim() ||
                  memberBundleState.reason.trim().length < 2
                }
                onClick={() => void handleSubmitBundleMembers()}
              >
                {memberBundleSaving
                  ? "归并生成中…"
                  : `确认归并生成清尾包`}
              </button>
            </div>
          </Modal>
        )}

        {paymentRow && currentPaymentOrder && (
          <Modal
            onClose={closePayment}
            width="720px"
            label="采购付款"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-[18px] font-semibold">采购付款</h3>
                <p className="mt-1 text-[12px] text-[#8A94A3]">
                  {currentPaymentOrder.slipNo} ·{" "}
                  {currentPaymentOrder.partNumber}
                </p>
              </div>
              <span
                className={`inline-flex rounded px-2 py-1 text-[12px] ${paymentMeta[currentPaymentOrder.paymentCategory].className}`}
              >
                {paymentMeta[currentPaymentOrder.paymentCategory].label}
              </span>
            </div>
            {documentPaymentLoading ? (
              <div className="py-10 text-center text-[13px] text-[#8A94A3]">
                付款记录加载中…
              </div>
            ) : documentPaymentError || !documentPaymentData ? (
              <div role="alert" className="mt-5 text-red-700">
                付款资料加载失败：{documentPaymentError || "未返回完整付款资料"}。当前不能登记付款或修改供应商。
                <button className="crm-btn mt-3" onClick={() => void loadDocumentPayments(paymentRow)}>重新加载付款资料</button>
              </div>
            ) : (
              <>
                <div className="mt-5 grid grid-cols-3 gap-3">
                  <div className="rounded-lg border border-[#E3E8EF] p-3">
                    <div className="text-[12px] text-[#8A94A3]">整单应付（含供应商费用）</div>
                    <div className="inbound-payment-total mt-1 text-[15px] font-semibold tabular-nums">
                      {currentPaymentOrder.payableAmount != null
                        ? `¥${formatInboundMoney(currentPaymentOrder.payableAmount)}`
                        : "待补价格"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#E3E8EF] p-3">
                    <div className="text-[12px] text-[#8A94A3]">累计已付</div>
                    <div className="inbound-payment-total mt-1 text-[15px] font-semibold text-[#185FA5] tabular-nums">
                      {currentPaymentOrder.paidAmount == null
                        ? "—"
                        : `¥${formatInboundMoney(currentPaymentOrder.paidAmount)}`}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#E3E8EF] p-3">
                    <div className="text-[12px] text-[#8A94A3]">待付金额</div>
                    <div className="inbound-payment-total mt-1 text-[15px] font-semibold tabular-nums">
                      {currentPaymentOrder.outstandingAmount != null
                        ? `¥${formatInboundMoney(currentPaymentOrder.outstandingAmount)}`
                        : "-"}
                    </div>
                  </div>
                </div>
                {!hasSinglePaymentSupplier(currentPaymentOrder) && <div role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-800">
                  供应商字段不一致或未填写：{paymentSupplierNames(currentPaymentOrder).map(name => name || "（空）").join("、")}。若误把物料类别填为供应商，请先通过下方入口核对真实供应商并保留旧值；真实多供应商禁止混付，不会自动合并。
                </div>}
                {currentPaymentOrder.status !== "cancelled" && !supplierCorrectionOpen && <div className="mt-4 flex items-center justify-between gap-3 text-[13px]">
                  <span>供应商：{paymentSupplierNames(currentPaymentOrder).map(name => name || "（空）").join("、")}</span>
                  <button className="crm-btn" disabled={paymentWritesBusy || Boolean(voidPaymentEntry) || !activeInboundIdentity} onClick={openSupplierCorrection}>修改供应商</button>
                </div>}
                {supplierCorrectionOpen && <section aria-label="修改供应商" className="mt-4 rounded-lg border border-[#E3E8EF] bg-[#FAFBFC] p-4 text-[13px]">
                  <div className="erp-section-title">供应商信息校正 / 修改供应商</div>
                  <p className="mt-2 text-[#667085]">仅修改本单有效物料的供应商及备注，作废物料不改。原总价、费用、附件及每笔付款金额、ID、原RK归属均不变，不新增入库或付款。</p>
                  <Field label="真实供应商名称" required><input aria-label="真实供应商名称" className="crm-input w-full" maxLength={128} value={supplierNameDraft} disabled={supplierCorrectionLocked} onChange={event => setSupplierNameDraft(event.target.value)} /></Field>
                  <label className="mt-3 flex items-start gap-2"><input aria-label="确认本单实际同一供应商" type="checkbox" checked={sameSupplierConfirmed} disabled={supplierCorrectionLocked} onChange={event => setSameSupplierConfirmed(event.target.checked)} />我已核对，本单有效物料实际为同一供应商，确认使用上述真实名称；不是将真实多供应商合并。</label>
                  {supplierCategoryOptions(currentPaymentOrder).length > 0 && <fieldset className="mt-3 rounded border p-3"><legend>旧值是否为物料类别（逐项确认，不自动判断）</legend><p>勾选的旧值记为“物料类别”，未勾选仍按“原供应商字段”保留到各行备注。</p>{supplierCategoryOptions(currentPaymentOrder).map(name => <label key={name} className="mt-2 flex items-center gap-2"><input type="checkbox" aria-label={`确认物料类别 ${name}`} checked={supplierCategoryNames.includes(name)} disabled={supplierCorrectionLocked} onChange={event => setSupplierCategoryNames(current => event.target.checked ? [...current, name] : current.filter(value => value !== name))} />我确认“{name}”在本单中是物料类别</label>)}</fieldset>}
                  {supplierPaymentAcknowledgementRequired(currentPaymentOrder, currentPaymentEntries) && <label className="mt-3 flex items-start gap-2"><input aria-label="确认已有付款记录不变" type="checkbox" checked={paymentHistoryConfirmed} disabled={supplierCorrectionLocked} onChange={event => setPaymentHistoryConfirmed(event.target.checked)} />我已核对已有付款记录，确认本次仅修改供应商资料，每笔付款金额、ID及原RK归属不变。</label>}
                  {supplierCorrectionPreview && <div aria-label="供应商修改预览" className="mt-3 rounded border bg-white p-3">
                    <p>将修改 {supplierCorrectionPreview.affectedCount} 行有效物料，整单完整成员 {supplierCorrectionPreview.payload.rows.length} 行。供应商改为“{supplierCorrectionPreview.payload.rows.find(row => row.supplierName)?.supplierName}”。</p>
                    <p>整单打包货款 {currentPaymentOrder.packageTotalCostTaxIncluded == null ? "—" : "¥" + formatInboundMoney(currentPaymentOrder.packageTotalCostTaxIncluded)}、应付 {currentPaymentOrder.payableAmount == null ? "—" : "¥" + formatInboundMoney(currentPaymentOrder.payableAmount)} 不变；费用、附件及付款记录不变。</p>
                    <p>逐行保留旧值到各行备注：仅您明确勾选的旧值标为“物料类别”，其他名称标为“原供应商字段”。</p>
                    <ul className="mt-2 max-h-44 overflow-y-auto">{supplierCorrectionPreview.preserved.map(row => <li key={row.id} className="mt-1 whitespace-pre-wrap break-words">{row.slipNo}：{row.note}</li>)}</ul>
                  </div>}
                  {supplierCorrectionError && <p role="alert" className="mt-3 text-red-700">{supplierCorrectionError}</p>}
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    {supplierCorrectionStatus === "editing" && <><button className="crm-btn" onClick={() => { paymentDialogFlow.current = null; setSupplierCorrectionOpen(false); }}>取消修改</button><button className="crm-btn crm-btn-primary" disabled={paymentWritesBusy || !activeInboundIdentity} onClick={previewSupplierCorrection}>预览供应商修改</button></>}
                    {supplierCorrectionStatus === "preview" && <><button className="crm-btn" onClick={() => { setSupplierCorrectionStatus("editing"); setSupplierCorrectionPreview(null); }}>返回修改</button><button className="crm-btn crm-btn-primary" disabled={paymentWritesBusy || !activeInboundIdentity} onClick={() => void submitSupplierCorrection()}>确认修改供应商</button></>}
                    {supplierCorrectionStatus === "busy" && <button className="crm-btn" disabled>修改中…</button>}
                    {supplierCorrectionStatus === "unknown" && <button className="crm-btn crm-btn-primary" disabled={paymentWritesBusy || !activeInboundIdentity} onClick={() => void submitSupplierCorrection()}>重试原校正</button>}
                    {supplierCorrectionStatus === "conflict" && <span>请关闭付款弹窗后重新打开核对。</span>}
                  </div>
                </section>}

                {!currentPaymentOrder.paymentTracked && documentMembers(currentPaymentOrder).length === 1 && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#F1D6A8] bg-[#FFF9EF] px-4 py-3 text-[12px] text-[#8A4B08]">
                    <span>
                      这是历史单据，平台没有可靠付款资料，暂不推断为未付款。
                    </span>
                    {currentPaymentOrder.status !== "cancelled" && (
                      <button
                        className="crm-btn crm-btn-sm"
                        disabled={markPaymentUnpaidMutation.isPending || supplierCorrectionOpen || paymentModalLocked || !activeInboundIdentity}
                        onClick={() => void submitMarkPaymentUnpaid()}
                      >
                        确认当前未付款
                      </button>
                    )}
                  </div>
                )}
                {currentPaymentOrder.status !== "cancelled" &&
                  !supplierCorrectionOpen && hasSinglePaymentSupplier(currentPaymentOrder) && currentPaymentOrder.payableAmount != null &&
                  inboundMoneyCents(
                    currentPaymentOrder.outstandingAmount || "0",
                  ) > BigInt(0) && (
                    <div className="mt-4 rounded-lg border border-[#E3E8EF] bg-[#FAFBFC] p-4">
                      <div className="erp-section-title">登记付款</div>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <Field label="本次付款金额" required>
                          <div className="relative">
                            <input
                              type="number"
                              min={0.01}
                              max={
                                currentPaymentOrder.outstandingAmount ??
                                undefined
                              }
                              step="0.01"
                              className="crm-input w-full pl-7 pr-20"
                              value={paymentForm.amount}
                              onChange={(event) =>
                                setPaymentForm((value) => ({
                                  ...value,
                                  amount: event.target.value,
                                }))
                              }
                            />
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-[#8A94A3]">
                              ¥
                            </span>
                            <button
                              type="button"
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-[12px] text-[#185FA5]"
                              onClick={() =>
                                setPaymentForm((value) => ({
                                  ...value,
                                  amount: String(
                                    currentPaymentOrder.outstandingAmount ?? "",
                                  ),
                                }))
                              }
                            >
                              付清剩余
                            </button>
                          </div>
                        </Field>
                        <Field label="付款日期" required>
                          <input
                            type="date"
                            max={todayLocal()}
                            className="crm-input w-full"
                            value={paymentForm.paymentDate}
                            onChange={(event) =>
                              setPaymentForm((value) => ({
                                ...value,
                                paymentDate: event.target.value,
                              }))
                            }
                          />
                        </Field>
                      </div>
                      <input
                        className="crm-input mt-3 w-full"
                        maxLength={255}
                        placeholder="付款备注（选填）"
                        value={paymentForm.note}
                        onChange={(event) =>
                          setPaymentForm((value) => ({
                            ...value,
                            note: event.target.value,
                          }))
                        }
                      />
                      <div className="mt-3 flex justify-end">
                        <button
                          className="crm-btn crm-btn-primary"
                          disabled={paymentWritesBusy || Boolean(voidPaymentEntry) || documentPaymentLoading || !documentPaymentData || Boolean(documentPaymentError) || !activeInboundIdentity}
                          onClick={submitPayment}
                        >
                          {paymentSubmitting
                            ? "保存中…"
                            : "确认登记"}
                        </button>
                      </div>
                    </div>
                  )}
                <div className="mt-5">
                  <div className="erp-section-title">付款记录</div>
                  <div className="mt-2 overflow-x-auto rounded-lg border border-[#E3E8EF]">
                    <table className="crm-table">
                      <thead>
                        <tr>
                          <th>付款日期</th>
                          <th className="inbound-numeric">金额</th>
                          <th>登记人</th>
                          <th>备注</th>
                          <th>状态</th>
                          <th className="inbound-actions">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {!currentPaymentEntries.length ? (
                          <tr>
                            <td
                              colSpan={6}
                              className="py-8 text-center text-[#8A94A3]"
                            >
                              暂无付款记录
                            </td>
                          </tr>
                        ) : (
                          currentPaymentEntries.map((entry: any) => {
                            const refunded =
                              entry.voidReason?.startsWith("线下退款：");
                            return (
                              <tr
                                key={entry.id}
                                className={entry.voidedAt ? "opacity-55" : ""}
                              >
                                <td>{fmtDate(entry.paymentDate)}<small className="block">{entry.slipNo} · {entry.supplierName}</small></td>
                                <td className="inbound-numeric tabular-nums">
                                  ¥{formatInboundMoney(entry.amount)}
                                </td>
                                <td>{entry.actorName}</td>
                                <td
                                  className="max-w-[160px] truncate"
                                  title={entry.voidReason || entry.note || ""}
                                >
                                  {entry.voidReason || entry.note || "-"}
                                </td>
                                <td>
                                  {entry.voidedAt ? (
                                    <span
                                      className={
                                        refunded
                                          ? "text-[#666]"
                                          : "text-[#B42318]"
                                      }
                                    >
                                      {refunded ? "已线下退款" : "已作废"}
                                    </span>
                                  ) : (
                                    <span className="text-[#1B7F4B]">有效</span>
                                  )}
                                </td>
                                <td className="inbound-actions">
                                  {!entry.voidedAt && (
                                    <button
                                      className="text-[12px] text-[#B42318]"
                                      disabled={voidPaymentMutation.isPending || supplierCorrectionOpen || paymentModalLocked || !activeInboundIdentity}
                                      onClick={() =>
                                        requestVoidPayment(
                                          entry.id,
                                          entry.amount,
                                        )
                                      }
                                    >
                                      作废
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
            <div className="mt-5 flex justify-end">
              <button className="crm-btn" disabled={paymentModalLocked} onClick={closePayment}>
                关闭
              </button>
            </div>
          </Modal>
        )}
        {voidPaymentEntry && (
          <Modal
            onClose={closeVoidPayment}
            width="480px"
            label="作废付款记录"
          >
            <h3 className="text-[18px] font-semibold">作废付款记录</h3>
            <p className="mt-1 text-[12px] text-[#8A94A3]">
              金额 ¥{formatInboundMoney(voidPaymentEntry.amount)}
              。仅限录入错误。
            </p>
            <Field label="作废原因" required>
              <textarea
                className="crm-input h-[86px] w-full resize-none"
                maxLength={255}
                placeholder="如：金额录入错误"
                value={voidPaymentReason}
                disabled={paymentWritesBusy}
                onChange={(event) => setVoidPaymentReason(event.target.value)}
              />
            </Field>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                className="crm-btn"
                disabled={paymentWritesBusy}
                onClick={closeVoidPayment}
              >
                取消
              </button>
              <button
                className="crm-btn crm-btn-primary"
                disabled={paymentWritesBusy}
                onClick={submitVoidPayment}
              >
                确认作废
              </button>
            </div>
          </Modal>
        )}

        {detailRow && (
          <InboundOrderDetailModal
            detailRow={detailRow}
            merchantId={merchantId}
            storageScope={storageScope}
            authorizationVersion={contextVerification.authorizationVersion}
            enabled={activeInboundIdentity}
            inboundUtils={inboundUtils}
            onAuthorizationError={onAuthorizationError}
            detailPhotos={detailPhotos}
            detailPhotosLoading={detailPhotosLoading}
            onClose={() => setDetailRow(null)}
            onOpenMembers={
              documentMembers(detailRow).length > 1
                ? (row) => {
                    acknowledgeDocumentMembers(row);
                    setDetailRow(null);
                    setMembersModalDocId(row.id);
                  }
                : undefined
            }
            onOpenPayment={(row) => {
              setDetailRow(null);
              openPayment(row);
            }}
            onOpenReceive={(row) => {
              setDetailRow(null);
              openReceive(row);
            }}
            onRequestCancel={(row) => {
              setDetailRow(null);
              requestCancel(row);
            }}
          />
        )}

      </AdminPage>
    </PlatformLayout>
  );
}

function InboundOrderDetailModal({
  detailRow,
  merchantId,
  storageScope,
  authorizationVersion,
  enabled,
  inboundUtils,
  onAuthorizationError,
  detailPhotos,
  detailPhotosLoading,
  readOnly = false,
  onClose,
  onOpenPayment,
  onOpenReceive,
  onRequestCancel,
  onOpenMembers,
}: {
  detailRow: InboundRow;
  merchantId: number;
  storageScope: string;
  authorizationVersion: string;
  enabled: boolean;
  inboundUtils: any;
  onAuthorizationError: (error: unknown) => void;
  detailPhotos: InboundPhoto[];
  detailPhotosLoading: boolean;
  readOnly?: boolean;
  onClose: () => void;
  onOpenPayment?: (row: InboundRow) => void;
  onOpenReceive?: (row: InboundRow) => void;
  onRequestCancel?: (row: InboundRow) => void;
  onOpenMembers?: (row: InboundRow) => void;
}) {
  const statusStyle =
    statusMeta[detailRow.status] ?? {
      label: detailRow.status,
      className: "bg-[#F4F5F7] text-[#5F6B7A]",
    };
  const members = documentMembers(detailRow);
  const activeMembers = documentActiveMembers(detailRow);
  const isMultiDocument = members.length > 1;
  const totalPlannedQty = isMultiDocument
    ? activeMembers.reduce((sum, item) => sum + (Number(item.qty) || 0), 0)
    : detailRow.qty;
  const totalActualQty = isMultiDocument
    ? activeMembers.reduce(
        (sum, item) => sum + (Number(item.actualQty ?? (item.status === "received" ? item.qty : 0)) || 0),
        0,
      )
    : detailRow.actualQty;
  return (
    <Modal onClose={onClose} width="650px" label="入库单详情">
      <div className="flex justify-between">
        <h3 className="text-[18px] font-semibold">入库单详情</h3>
        <span
          className={`rounded px-2 py-1 text-[12px] ${statusStyle.className}`}
        >
          {documentStatusLabel(detailRow)}
        </span>
      </div>
      <table className="crm-detail-table mt-4">
        <tbody>
          <tr>
            <td className="label-cell">入库单号</td>
            <td className="text-[#185FA5]">{detailRow.slipNo}</td>
            <td className="label-cell">预计到货</td>
            <td>{fmtDate(detailRow.inboundDate)}</td>
          </tr>
          {!isMultiDocument && (
            <tr>
              <td className="label-cell">料号/型号</td>
              <td>{detailRow.partNumber}</td>
              <td className="label-cell">品牌</td>
              <td>{detailRow.brand || "-"}</td>
            </tr>
          )}
          <tr>
            <td className="label-cell">计划数量</td>
            <td className="inbound-numeric">{fmtQty(totalPlannedQty)}</td>
            <td className="label-cell">入库数量</td>
            <td className="inbound-numeric">
              {totalActualQty ? fmtQty(totalActualQty) : "-"}
            </td>
          </tr>
          <tr>
            <td className="label-cell">入库日期</td>
            <td colSpan={isMultiDocument ? 3 : 1}>{fmtDate(detailRow.actualInboundDate) || "-"}</td>
            {!isMultiDocument && (
              <>
                <td className="label-cell">年份/DC</td>
                <td>{detailRow.prodYear || "-"}</td>
              </>
            )}
          </tr>
          <InboundPricingRows row={detailRow} />
          <InboundPaymentRows row={detailRow} />
          <tr>
            <td className="label-cell">库房位置</td>
            <td>{detailRow.location || "-"}</td>
            <td className="label-cell">供应商</td>
            <td>{detailRow.supplierName || "-"}</td>
          </tr>
          <tr>
            <td className="label-cell">仓库地址</td>
            <td>{detailRow.warehouseAddress || "-"}</td>
            <td className="label-cell">采购地区</td>
            <td>{detailRow.procurementRegion || "-"}</td>
          </tr>
          <tr>
            <td className="label-cell">采购员</td>
            <td>{detailRow.operator || "-"}</td>
            <td className="label-cell">供应商联系人</td>
            <td>{detailRow.supplierContact || "-"}</td>
          </tr>
          {!isMultiDocument && (
            <tr>
              <td className="label-cell">封装</td>
              <td>{detailRow.packageType || "-"}</td>
              <td className="label-cell">批次/Lot</td>
              <td>{detailRow.lotNumber || "-"}</td>
            </tr>
          )}
          {!isMultiDocument && (
            <tr>
              <td className="label-cell">拟定价</td>
              <td colSpan={3}>{formatInboundPriceDisplay((detailRow as any).plannedSalePrice)}</td>
            </tr>
          )}
          <tr>
            <td className="label-cell">备注</td>
            <td colSpan={3}>{detailRow.note || "-"}</td>
          </tr>
          {detailRow.cancelReason && (
            <tr>
              <td className="label-cell">作废原因</td>
              <td colSpan={3}>{detailRow.cancelReason}</td>
            </tr>
          )}
        </tbody>
      </table>
      {isMultiDocument && (
        <div className="i2-detail-members-summary">
          <span>
            共 <strong>{detailRow.documentItemCount ?? activeMembers.length}</strong> 种物料 · 合计{" "}
            <strong>{fmtQty(detailRow.documentTotalQty ?? totalPlannedQty)}</strong> 件 · 采购总成本{" "}
            <strong>
              {detailRow.documentCostTotal == null
                ? "—"
                : "¥" + __i2_fmt(detailRow.documentCostTotal)}
            </strong>
          </span>
          {onOpenMembers && (
            <button
              type="button"
              className="crm-link text-[12px] font-medium shrink-0"
              onClick={() => onOpenMembers(detailRow)}
            >
              查看物料明细 →
            </button>
          )}
        </div>
      )}
      <InboundDocumentDetails
        key={`${storageScope}:${detailRow.id}`}
        id={detailRow.id}
        scope={`${storageScope}:${authorizationVersion}`}
        enabled={enabled}
        isCurrentScope={() => businessStorageScope() === storageScope}
        load={(id) => inboundUtils.documents.fetch({ id }, { staleTime: 0 })}
        access={(id, key, mode) =>
          inboundUtils.documentAccess.fetch({ id, key, mode }, { staleTime: 0 })
        }
        onAuthorizationError={onAuthorizationError}
      />
      {detailPhotosLoading ? (
        <div className="mt-4 text-[12px] text-[#999]">照片加载中…</div>
      ) : (
        detailPhotos.length > 0 && (
          <div className="mt-4">
            <div className="text-[12px] text-[#666] mb-2">入库实拍照片</div>
            <div className="grid grid-cols-5 gap-2">
              {detailPhotos.map((photo, index) => (
                <a
                  key={photo.key}
                  href={photo.url}
                  target="_blank"
                  rel="noreferrer"
                  className="aspect-square overflow-hidden rounded-md border bg-[#f7f7f7]"
                >
                  <img
                    src={photo.url}
                    alt={`入库实拍${index + 1}`}
                    className="h-full w-full object-cover"
                  />
                </a>
              ))}
            </div>
          </div>
        )
      )}
      <div className="flex flex-wrap items-center justify-between gap-2.5 mt-5">
        <span className="text-[12px] text-[#64748b]">
          {readOnly ? "只读查看" : ""}
        </span>
        <div className="flex flex-wrap justify-end gap-2.5">
          {!readOnly && onOpenPayment && (
            <button
              className="crm-btn"
              onClick={() => onOpenPayment(detailRow)}
            >
              登记付款
            </button>
          )}
          {!readOnly &&
            onOpenReceive &&
            detailRow.status === "in_transit" && (
              <button
                className="crm-btn crm-btn-primary"
                onClick={() => onOpenReceive(detailRow)}
              >
                确认入库
              </button>
            )}
          {!readOnly &&
            onRequestCancel &&
            detailRow.status !== "cancelled" && (
              <button
                className="crm-btn"
                onClick={() => onRequestCancel(detailRow)}
              >
                作废
              </button>
            )}
          <button type="button" className="crm-btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Read-only procurement inbound detail modal fetched by order id (used from Personal Center). */
export function InboundOrderDetailModalById({
  id,
  slipNo,
  onClose,
}: {
  id: number;
  slipNo?: string;
  onClose: () => void;
}) {
  const {
    merchantId,
    storageScope,
    frontUser,
    staffPrincipal,
    contextVerification,
    onAuthorizationError,
  } = useBusinessScope();
  const inboundApi = trpc.inbound as any;
  const inboundUtils = trpc.useUtils().inbound as any;
  const activeReadIdentity =
    contextVerification.state === "verified" &&
    contextVerification.identity === storageScope &&
    businessStorageScope() === storageScope &&
    staffPrincipal.frontendUserId === frontUser.id;

  const docQuery = inboundApi.getDocument.useQuery(
    { id },
    {
      enabled: activeReadIdentity && id > 0,
      retry: false,
      staleTime: 0,
      refetchOnMount: "always",
    },
  ) as {
    data?: any;
    isLoading: boolean;
    isFetching: boolean;
    isError: boolean;
    error?: { message?: string } | null;
    refetch: () => Promise<unknown>;
  };

  const detailRow = useMemo(
    () =>
      docQuery.data ? (presentInboundDocument(docQuery.data) as InboundRow) : null,
    [docQuery.data],
  );

  const { data: detailPhotos = [], isFetching: detailPhotosLoading } =
    inboundApi.photos.useQuery(
      { id: detailRow?.id ?? 0 },
      { enabled: activeReadIdentity && detailRow != null },
    ) as { data?: InboundPhoto[]; isFetching: boolean };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="business-native-content">
      <div className="aui-page erp-ui inbound-management-page">
        {detailRow ? (
          <InboundOrderDetailModal
            detailRow={detailRow}
            merchantId={merchantId}
            storageScope={storageScope}
            authorizationVersion={contextVerification.authorizationVersion}
            enabled={activeReadIdentity}
            inboundUtils={inboundUtils}
            onAuthorizationError={onAuthorizationError}
            detailPhotos={detailPhotos}
            detailPhotosLoading={detailPhotosLoading}
            readOnly
            onClose={onClose}
          />
        ) : docQuery.isError ? (
          <Modal onClose={onClose} width="520px" label="入库单详情">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[18px] font-semibold">
                {slipNo ? `入库单详情 · ${slipNo}` : "入库单详情"}
              </h3>
            </div>
            <p className="mt-4 text-[13px] text-[#b91c1c] leading-6">
              {docQuery.error?.message || "读取采购入库单详情失败，请稍后重试。"}
            </p>
            <div className="flex justify-end gap-2.5 mt-5">
              <button
                type="button"
                className="crm-btn"
                disabled={docQuery.isFetching}
                onClick={() => void docQuery.refetch()}
              >
                重新读取
              </button>
              <button type="button" className="crm-btn" onClick={onClose}>
                关闭
              </button>
            </div>
          </Modal>
        ) : (
          <Modal onClose={onClose} width="520px" label="入库单详情">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[18px] font-semibold">
                {slipNo ? `入库单详情 · ${slipNo}` : "入库单详情"}
              </h3>
            </div>
            <p className="mt-4 text-[13px] text-[#64748b]">
              正在读取采购入库单详情…
            </p>
            <div className="flex justify-end gap-2.5 mt-5">
              <button type="button" className="crm-btn" onClick={onClose}>
                关闭
              </button>
            </div>
          </Modal>
        )}
      </div>
    </div>
  );
}

function Modal({
  children,
  onClose,
  width,
  label,
  className = "",
  overlayClassName = "z-50",
}: {
  children: React.ReactNode;
  onClose: () => void;
  width: string;
  label?: string;
  className?: string;
  overlayClassName?: string;
}) {
  return (
    <div
      className={`fixed inset-0 ${overlayClassName} bg-black/45 flex items-center justify-center p-4`}
      onClick={onClose}
    >
      <div
        role={label ? "dialog" : undefined}
        aria-modal={label ? true : undefined}
        aria-label={label}
        className={`inbound-modal aui-dialog bg-white rounded-lg max-w-full max-h-[90vh] overflow-y-auto p-4 sm:p-7 ${className}`}
        style={{ width }}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="inbound-field mt-4">
      <label className="erp-field-label mb-1.5 block">
        {label}
        {required && <span className="ml-1 text-[#C63C3C]">*</span>}
      </label>
      {children}
    </div>
  );
}
function includedUnitCost(row: InboundRow) {
  if (row.unitCostTaxIncluded != null) return Number(row.unitCostTaxIncluded);
  return row.unitCost != null && row.unitCostBasis !== CNY_TAX_EXCLUDED
    ? Number(row.unitCost)
    : null;
}
function InboundPricingRows({ row }: { row: InboundRow }) {
  if (row.packagePoolId != null) return <><tr><td className="label-cell">整单打包货款</td><td>{row.packageTotalCostTaxIncluded == null ? "—" : "¥" + __i2_fmt(row.packageTotalCostTaxIncluded)}</td><td className="label-cell">采购总成本（含费用）</td><td>{row.documentCostTotal == null ? "—" : "¥" + __i2_fmt(row.documentCostTotal)}</td></tr><tr><td className="label-cell">整单应付</td><td>{row.documentPayableAmount == null ? "—" : "¥" + __i2_fmt(row.documentPayableAmount)}</td><td className="label-cell">计价方式</td><td>整单打包价，不按物料重复计价</td></tr></>;
  if (row.unitCost == null)
    return (
      <tr>
        <td className="label-cell">采购单价</td>
        <td>-</td>
        <td className="label-cell">税率</td>
        <td>-</td>
      </tr>
    );
  const qty = Number(row.actualQty ?? row.qty),
    included = includedUnitCost(row),
    excluded =
      row.unitCostTaxExcluded != null ? Number(row.unitCostTaxExcluded) : null,
    taxAmount =
      included != null && excluded != null ? (included - excluded) * qty : null;
  return (
    <>
      <tr>
        <td className="label-cell">录入单价</td>
        <td className="inbound-numeric">
          ¥{fmtUnitCost(Number(row.unitCost))}（
          {priceBasisLabel(row.unitCostBasis, true)}）
          {Boolean(row.priceMissing) && (
            <span className="ml-1 text-[11px] text-amber-700">未录价格</span>
          )}
        </td>
        <td className="label-cell">税率</td>
        <td className="inbound-numeric">
          {row.taxRate != null ? `${Number(row.taxRate)}%` : "历史数据未记录"}
        </td>
      </tr>
      <tr>
        <td className="label-cell">含税单价</td>
        <td className="inbound-numeric">
          {included != null ? `¥${fmtUnitCost(included)}` : "-"}
        </td>
        <td className="label-cell">未税单价</td>
        <td className="inbound-numeric">
          {excluded != null ? `¥${fmtUnitCost(excluded)}` : "-"}
        </td>
      </tr>
      <tr>
        <td className="label-cell">含税金额</td>
        <td className="inbound-numeric">
          {included != null ? `¥${fmtMoney(included * qty)}` : "-"}
        </td>
        <td className="label-cell">税额</td>
        <td className="inbound-numeric">
          {taxAmount != null ? `¥${fmtMoney(taxAmount)}` : "-"}
        </td>
      </tr>
    </>
  );
}
function InboundPaymentRows({ row }: { row: InboundRow }) {
  const meta = paymentMeta[row.paymentCategory] ?? {
    label: "—",
    className: "bg-[#F4F5F7] text-[#5F6B7A]",
  };
  return (
    <>
      <tr>
        <td className="label-cell">付款状态</td>
        <td>
          <span
            className={`inline-flex rounded px-2 py-0.5 text-[11px] ${meta.className}`}
          >
            {meta.label}
          </span>
        </td>
        <td className="label-cell">付款比例</td>
        <td className="inbound-numeric">
          {row.paymentPercentage != null ? `${row.paymentPercentage}%` : "-"}
        </td>
      </tr>
      <tr>
        <td className="label-cell">已付金额</td>
        <td className="inbound-numeric">
          {row.paidAmount == null ? "—" : `¥${formatInboundMoney(row.paidAmount)}`}
        </td>
        <td className="label-cell">待付金额</td>
        <td className="inbound-numeric">
          {row.outstandingAmount != null
            ? `¥${formatInboundMoney(row.outstandingAmount)}`
            : "-"}
        </td>
      </tr>
    </>
  );
}
