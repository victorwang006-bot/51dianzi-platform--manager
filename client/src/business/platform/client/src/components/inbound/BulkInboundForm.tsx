import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { ErpHelperText, ErpSegmentedControl } from "../erp/ErpFormControls";
import { trpc } from "../../../../../api/business-trpc";
import { InboundDocuments } from "./InboundDocuments";
import { stableInboundDocuments, useInboundDocumentDraft, type AccessInboundDocument, type InboundDocumentReference, type UploadInboundDocument } from "./inboundDocumentDraft";
import { toast } from "sonner";
import { inboundEntryFigures, packageTotalError, type InboundEntrySummary, type InboundPricingMode } from "../../lib/inboundPackagePricing";
import { inboundEntryTaxBasis, inboundGoodsLabel, inboundIncludedTaxRate } from "../../lib/inboundEntryTax";
import { __i2_money } from "../../lib/inboundOrderMoney";
import "./BulkInboundForm.css";
import { attachImportedProcurementBuyer, defaultProcurementBuyer, procurementBuyerDraftError, procurementBuyerOptionLabel, selectedProcurementBuyer, type ProcurementBuyerScope, type ProcurementBuyerDraftRow, type ProcurementBuyerInboundRow } from "./procurementBuyerSelection";
import {
  INBOUND_BULK_FIELDS,
  INBOUND_BULK_FILE_MAX_BYTES,
  INBOUND_BULK_MAX_ROWS,
  validInboundDate,
  type InboundBulkCreateInput,
  type InboundBulkDraftRow,
  type InboundBulkField,
  type InboundBulkMapping,
  type InboundBulkRow,
} from "../../../../shared/inboundBulk";
import {
  emptyInboundBulkRow,
  mapInboundBulkRows,
  parseInboundPaste,
  suggestInboundBulkMapping,
  validateInboundBulkDraft,
  validateInboundBulkMapping,
} from "../../../../shared/inboundBulkImport";
import {
  CNY_TAX_EXCLUDED,
  CNY_TAX_INCLUDED,
  DEFAULT_INBOUND_TAX_RATE,
  type InboundPriceBasis,
} from "../../../../shared/inboundPricing";

type InboundStatus = "in_transit" | "received";
type ImportSource = {
  headers: string[];
  rows: unknown[][];
  name: string;
  sheetName?: string;
};
type MissingPriceConfirmation = {
  fingerprint: string;
  rows: ProcurementBuyerInboundRow[];
  missingRows: ProcurementBuyerDraftRow[];
};
type ProcurementBulkCreateInput = Omit<InboundBulkCreateInput, "rows"> & { rows: ProcurementBuyerInboundRow[]; documents?: InboundDocumentReference[] };
type RequestState = "idle" | "saving" | "uncertain";

export type InboundSharedSettings = {
  pricingMode: InboundPricingMode;
  packageTotalCost: string;
  supplierName: string;
  supplierContact: string;
  status: InboundStatus;
  inboundDate: string;
  unitCostBasis: InboundPriceBasis;
  taxRate: string;
  fees: { title: string; payee: string; amount: string; note: string }[];
};

type BulkInboundFormProps = {
  sharedSettings?: InboundSharedSettings;
  sharedRevision?: string;
  draftRows?: ProcurementBuyerDraftRow[];
  onDraftRowsChange?: (rows: ProcurementBuyerDraftRow[]) => void;
  sharedDocuments?: ReturnType<typeof useInboundDocumentDraft>;
  externalLocked?: boolean;
  submitRef?: { current: (() => void) | null };
  onValidateShared?: () => boolean;
  onSubmitShared?: (acceptMissingPrices: boolean) => void;
  defaultSupplierName?: string;
  defaultSupplierContact?: string;
  onSummaryChange?: (summary: InboundEntrySummary) => void;
  embeddedSummary?: boolean;
  documentOwnerScope?: string;
  documentResponseFence?: string;
  documentEnabled?: boolean;
  uploadDocument?: UploadInboundDocument;
  accessDocument?: AccessInboundDocument;
  onAuthorizationError?: (error: unknown) => void;
  isCurrentDocumentScope?: () => boolean;
  buyerScope: ProcurementBuyerScope | null;
  defaultBuyerUserId?: string;
  buyerError?: string;
  onRetryBuyers?: () => void;
  buyerRetrying?: boolean;
  onSuccess: () => void;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
};

const PRIORITY_FIELDS = new Set<InboundBulkField>([
  "partNumber", "qty", "prodYear", "unitCost", "plannedSalePrice", "operator", "supplierName", "location",
]);
const DETERMINISTIC_TRPC_CODES = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "FORBIDDEN",
  "UNAUTHORIZED",
  "NOT_FOUND",
  "TOO_MANY_REQUESTS",
  "UNPROCESSABLE_CONTENT",
]);

function newClientRequestId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `bulk-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
}

function beijingToday() {
  const values = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: Intl.DateTimeFormatPartTypes) => values.find(part => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function isNonBlankRow(row: unknown[]) {
  return row.some(value => value != null && String(value).trim() !== "");
}

function errorCode(error: unknown) {
  if (!error || typeof error !== "object") return undefined;
  const data = (error as { data?: unknown }).data;
  if (!data || typeof data !== "object") return undefined;
  const code = (data as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

function errorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return "保存失败，请检查后重试";
}

function fieldErrorKey(rowKey: string, field: string) {
  return `${rowKey}:${field}`;
}

/**
 * Batch inbound entry content only. It is intentionally rendered inside the
 * existing inbound modal, rather than opening a second page-level dialog.
 */
export function BulkInboundForm({ sharedSettings, sharedRevision, draftRows, onDraftRowsChange, sharedDocuments, externalLocked = false, submitRef, onValidateShared, onSubmitShared, defaultSupplierName = "", defaultSupplierContact = "", onSummaryChange, embeddedSummary = false, documentOwnerScope = "local-bulk-draft", documentResponseFence = "", documentEnabled = true, uploadDocument, accessDocument, onAuthorizationError, isCurrentDocumentScope, buyerScope, defaultBuyerUserId = "", buyerError = "", onRetryBuyers, buyerRetrying = false, onSuccess, onCancel, onDirtyChange, onBusyChange }: BulkInboundFormProps) {
  const [localPricingMode, setPricingMode] = useState<InboundPricingMode>("unit");
  const [localPackageTotalCost, setPackageTotalCost] = useState("");
  const [supplierOverride, setSupplierName] = useState<string | null>(null);
  const pricingMode = sharedSettings?.pricingMode ?? localPricingMode;
  const packageTotalCost = sharedSettings?.packageTotalCost ?? localPackageTotalCost;
  const supplierName = sharedSettings?.supplierName ?? supplierOverride ?? defaultSupplierName;
  const [localStatus, setStatus] = useState<InboundStatus>("in_transit");
  const [localInboundDate, setInboundDate] = useState(beijingToday);
  const [localUnitCostBasis, setUnitCostBasis] = useState<InboundPriceBasis>(CNY_TAX_INCLUDED);
  const [localTaxRate, setTaxRate] = useState(String(DEFAULT_INBOUND_TAX_RATE));
  const status = sharedSettings?.status ?? localStatus;
  const inboundDate = sharedSettings?.inboundDate ?? localInboundDate;
  const unitCostBasis = sharedSettings?.unitCostBasis ?? localUnitCostBasis;
  const taxRate = sharedSettings?.taxRate ?? localTaxRate;
  const lastIncludedTaxRate = useRef(String(DEFAULT_INBOUND_TAX_RATE));
  const [showOptionalColumns, setShowOptionalColumns] = useState(false);
  const [mappingOpen, setMappingOpen] = useState(true);
  const [readingFile, setReadingFile] = useState(false);
  const importGeneration = useRef(0);
  const everUncertain = useRef(false);
  const [source, setSource] = useState<ImportSource | null>(null);
  const [mapping, setMapping] = useState<InboundBulkMapping>(() => suggestInboundBulkMapping([]));
  const [localDrafts, setLocalDrafts] = useState<ProcurementBuyerDraftRow[]>([]);
  const drafts = draftRows ?? localDrafts;
  const setDrafts = (next: ProcurementBuyerDraftRow[] | ((rows: ProcurementBuyerDraftRow[]) => ProcurementBuyerDraftRow[])) => {
    const rows = typeof next === "function" ? next(drafts) : next;
    if (onDraftRowsChange) onDraftRowsChange(rows);
    else setLocalDrafts(rows);
  };
  const [sourceImported, setSourceImported] = useState(false);
  const importedSources = useRef(new Set<string>());
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
  const [batchLocation, setBatchLocation] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteValue, setPasteValue] = useState("");
  const [fileError, setFileError] = useState("");
  const [formError, setFormError] = useState("");
  const [cellErrors, setCellErrors] = useState<Record<string, string>>({});
  const [confirmation, setConfirmation] = useState<MissingPriceConfirmation | null>(null);
  const [showMissingPriceFocus, setShowMissingPriceFocus] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [clientRequestId, setClientRequestId] = useState(newClientRequestId);
  const [requestState, setRequestState] = useState<RequestState>("idle");
  const [uncertainPayload, setUncertainPayload] = useState<ProcurementBulkCreateInput | null>(null);
  const [saveError, setSaveError] = useState("");
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const workbookRef = useRef<import("xlsx").WorkBook | null>(null);
  const missingPriceFocusRef = useRef<HTMLInputElement | null>(null);

  const utils = trpc.useUtils();
  const bulkCreateMutation = trpc.inbound.bulkCreate.useMutation();
  const batchBuyer = useMemo(
    () => selectedProcurementBuyer(buyerScope, defaultBuyerUserId) ?? defaultProcurementBuyer(buyerScope),
    [buyerScope, defaultBuyerUserId],
  );
  const baseLocked = externalLocked || requestState !== "idle" || readingFile;
  const localDocumentDraft = useInboundDocumentDraft({
    ownerScope: documentOwnerScope,
    responseFence: `${documentResponseFence}:${clientRequestId}:${JSON.stringify(buyerScope)}:${batchBuyer?.userId ?? ""}`,
    clientRequestId,
    enabled: !sharedDocuments && documentEnabled && !!uploadDocument,
    upload: uploadDocument ?? (() => Promise.reject(new Error("附件上传服务暂不可用，请稍后重试"))),
    access: accessDocument,
    onAuthorizationError,
    isCurrentScope: isCurrentDocumentScope,
  });
  const documentDraft = sharedDocuments ?? localDocumentDraft;
  const locked = baseLocked || documentDraft.busy || !documentEnabled;
  useEffect(() => {
    if (documentDraft.documents.length || documentDraft.uploads?.length) setIsDirty(true);
  }, [documentDraft.documents, documentDraft.uploads]);
  const nonBlankSourceRows = source?.rows.filter(isNonBlankRow).length ?? 0;
  const priceHeader = `采购单价（${unitCostBasis === CNY_TAX_INCLUDED ? "含税" : "未税"}）`;
  const mappingErrors = useMemo(
    () => source ? validateInboundBulkMapping(source.headers, mapping) : [],
    [mapping, source],
  );

  const callbacks = useRef({ onDirtyChange, onBusyChange });
  callbacks.current = { onDirtyChange, onBusyChange };
  useEffect(() => { callbacks.current.onDirtyChange?.(isDirty); }, [isDirty]);
  const reportedBusy = requestState !== "idle" || readingFile || documentDraft.busy || !documentEnabled;
  useEffect(() => { callbacks.current.onBusyChange?.(reportedBusy); }, [reportedBusy]);
  const previousSettings = useRef(JSON.stringify({ sharedSettings, sharedRevision }));
  const settingsSnapshot = JSON.stringify({ sharedSettings, sharedRevision });
  useEffect(() => {
    if (previousSettings.current !== settingsSnapshot) {
      previousSettings.current = settingsSnapshot;
      setIsDirty(true);
      setConfirmation(null);
    }
  }, [settingsSnapshot]);

  useEffect(() => () => {
    importGeneration.current += 1;
    callbacks.current.onDirtyChange?.(false);
    callbacks.current.onBusyChange?.(false);
  }, []);

  const snapshot = () => JSON.stringify({ sharedSettings, sharedRevision, pricingMode, packageTotalCost, supplierName, status, inboundDate, unitCostBasis, taxRate, drafts, buyerScope, batchBuyerId: batchBuyer?.userId ?? null, documents: stableInboundDocuments(documentDraft.documents) });

  const markChanged = () => {
    if (locked) return false;
    setIsDirty(true);
    // Uploaded references are bound to this exact bulk request UUID.
    if (!sharedDocuments && !documentDraft.documents.length && !documentDraft.uploads?.length) setClientRequestId(newClientRequestId());
    setConfirmation(null);
    setShowMissingPriceFocus(false);
    setSaveError("");
    setFormError("");
    return true;
  };

  const setImportSource = (next: ImportSource) => {
    if (!markChanged()) return;
    setSource(next);
    setSourceImported(false);
    setMappingOpen(true);
    setMapping(suggestInboundBulkMapping(next.headers));
    setCellErrors({});
    setFileError(next.rows.filter(isNonBlankRow).length > INBOUND_BULK_MAX_ROWS ? `导入内容有 ${next.rows.filter(isNonBlankRow).length} 行，单批最多 ${INBOUND_BULK_MAX_ROWS} 行；请拆分后再预览。` : "");
  };

  const readWorkbookSheet = async (sheetName: string, workbook = workbookRef.current, generation = importGeneration.current) => {
    if (!workbook) return;
    const XLSX = await import("xlsx");
    if (generation !== importGeneration.current) return;
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return;
    const declared = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"] || "A1");
    if (declared.e.r >= 1002 || declared.e.c >= 128) throw new Error("工作表范围过大，请仅保留表头及数据，每批最多200行");
    const values = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header:1, raw:false, defval:"", blankrows:true });
    const [headerRow = [], ...rawRows] = values;
    const headers = headerRow.map((value,index)=>String(value??"").trim() || `第${index+1}列`);
    if (!headers.length || !rawRows.some(isNonBlankRow)) throw new Error("请上传含表头和数据的工作表");
      // Import commits once after parsing, while all editable controls are locked.
      setIsDirty(true); setConfirmation(null); setSaveError(""); setSourceImported(false);
      setSource({headers,rows:rawRows,name:"Excel",sheetName}); setMappingOpen(true);
    setMapping(suggestInboundBulkMapping(headers));setCellErrors({});
    setFileError(rawRows.filter(isNonBlankRow).length > INBOUND_BULK_MAX_ROWS ? "每批最多200行，请拆分后上传" : "");
  };
  const selectFile = async (file: File | undefined) => {
    if (!file || locked) return;
    setFileError("");
    if (!/\.(xlsx|xls)$/i.test(file.name)) {setFileError("仅支持 .xlsx 或 .xls");return;}
    if (file.size <= 0 || file.size > INBOUND_BULK_FILE_MAX_BYTES) {setFileError("文件不能超过5MB");return;}
    const generation=++importGeneration.current;setReadingFile(true);
    try {
      const XLSX=await import("xlsx");
      const workbook=XLSX.read(await file.arrayBuffer(),{type:"array",cellText:false,cellFormula:false,sheetRows:1002});
      if(generation!==importGeneration.current)return;
      if(!workbook.SheetNames.length)throw new Error("文件中没有工作表");
      workbookRef.current=workbook;setSheetNames(workbook.SheetNames);
      await readWorkbookSheet(workbook.SheetNames[0],workbook,generation);
      if(generation===importGeneration.current)setSource(current=>current?{...current,name:file.name}:current);
    } catch(error) {if(generation===importGeneration.current)setFileError(error instanceof Error?error.message:"读取失败");}
    finally {if(generation===importGeneration.current)setReadingFile(false);}
  };
  const handleFileDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    if (locked) return;
    void selectFile(event.dataTransfer.files?.[0]);
  };
  const changeSheet=async(name:string)=>{
    if(locked)return;setReadingFile(true);
    try{await readWorkbookSheet(name);}catch(error){setFileError(error instanceof Error?error.message:"读取失败");}
    finally{setReadingFile(false);}
  };

  const importPaste = () => {
    if (!markChanged()) return;
    try {
      const parsed = parseInboundPaste(pasteValue);
      if (!parsed.headers.length || !parsed.rows.length) {
        setFileError("请粘贴含表头和至少一行数据的 Excel 区域");
        return;
      }
      setImportSource({ headers: parsed.headers, rows: parsed.rows, name: "Excel 粘贴" });
      setCellErrors({});
      setFileError(parsed.rows.filter(isNonBlankRow).length > INBOUND_BULK_MAX_ROWS ? `粘贴内容有 ${parsed.rows.filter(isNonBlankRow).length} 行，单批最多 ${INBOUND_BULK_MAX_ROWS} 行；请拆分后再预览。` : "");
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "粘贴内容无法解析");
    }
  };

  const changeMapping = (field: InboundBulkField, selected: string) => {
    if (sourceImported) return;
    if (!markChanged()) return;
    setMapping(current => ({ ...current, [field]: selected === "" ? null : Number(selected) }));
    setCellErrors({});
  };

  const buildPreview = () => {
    if (locked || !source || sourceImported) return;
    if (nonBlankSourceRows > INBOUND_BULK_MAX_ROWS) {
      setFileError(`导入内容有 ${nonBlankSourceRows} 行，单批最多 ${INBOUND_BULK_MAX_ROWS} 行；没有跳过任何行。`);
      return;
    }
    if (mappingErrors.length) {
      setFileError("请先修正表头对应关系");
      return;
    }
    const next = mapInboundBulkRows(source.rows, mapping);
    if (!next.length) {
      setFileError("未读取到有效数据行");
      return;
    }
    const sourceFingerprint = JSON.stringify({ headers: source.headers, rows: source.rows, mapping });
    if (importedSources.current.has(sourceFingerprint)) {
      setFileError("这份导入内容已追加到明细，未重复导入；请直接编辑下方明细。");
      return;
    }
    // Remove only a completely untouched placeholder, never a row with a location or other input.
    const retained = drafts.filter(row => !(row as any).pristinePlaceholder || [row.partNumber, row.qty, row.unitCost, row.location, row.brand, row.supplierName, row.supplierContact, row.note, row.procurementRegion, (row as any).packageType, (row as any).lotNumber].some(value => value?.trim()));
    if (retained.length + next.length > INBOUND_BULK_MAX_ROWS) {
      setFileError(`追加后超过 ${INBOUND_BULK_MAX_ROWS} 行；原明细未改动，请拆分导入。`);
      return;
    }
    if (!markChanged()) return;
    const start = Math.max(1, ...drafts.map(row => row.sourceRow)) + 1;
    const attributed = next.map((row, index) => {
      const numbered = { ...row, sourceRow: start + index, rowKey: `row-${start + index}-${newClientRequestId()}` };
      return mapping.operator != null ? attachImportedProcurementBuyer(numbered, buyerScope) : {
        ...numbered, buyerUserId: batchBuyer ? String(batchBuyer.userId) : "", operator: batchBuyer?.name ?? "", buyerInherited: true,
      };
    });
    setDrafts([...retained, ...attributed]);
    importedSources.current.add(sourceFingerprint);
    setSourceImported(true);
    setMappingOpen(false);
    setCellErrors({});
    setFileError("");
  };

  const addManualRow = () => {
    if (locked) return;
    if (drafts.length >= INBOUND_BULK_MAX_ROWS) {
      setFormError(`单批最多 ${INBOUND_BULK_MAX_ROWS} 行`);
      return;
    }
    if (!markChanged()) return;
    const sourceRow = Math.max(1, ...drafts.map(row => row.sourceRow), ...(source?.rows.map((_, index) => index + 2) ?? [1])) + 1;
    const buyer = batchBuyer;
    const nextRow = { ...emptyInboundBulkRow(sourceRow), rowKey: `row-${sourceRow}-${newClientRequestId()}`, buyerUserId: buyer ? String(buyer.userId) : "", operator: buyer?.name ?? "", buyerInherited: true };
    setDrafts(current => [...current, nextRow]);
    setCellErrors({});
  };

  const updateDraft = (rowKey: string, field: InboundBulkField | "packageType" | "lotNumber", value: string) => {
    if (!markChanged()) return;
    setDrafts(current => current.map(row => row.rowKey === rowKey ? { ...row, [field]: value, pristinePlaceholder: false } : row));
    setCellErrors(current => {
      const next = { ...current };
      delete next[fieldErrorKey(rowKey, field)];
      return next;
    });
  };

  const updateBuyer = (rowKey: string, userId: string) => {
    const buyer = selectedProcurementBuyer(buyerScope, userId);
    if (!buyer || !buyerScope?.canChooseBuyer || !markChanged()) return;
    setDrafts(current => current.map(row => row.rowKey === rowKey ? { ...row, buyerUserId: String(buyer.userId), operator: buyer.name, buyerImportError: undefined, buyerInherited: false, pristinePlaceholder: false } : row));
    setCellErrors(current => { const next = { ...current }; delete next[fieldErrorKey(rowKey, "operator")]; return next; });
  };

  const removeDraft = (rowKey: string) => {
    if (!markChanged()) return;
    setDrafts(current => current.filter(row => row.rowKey !== rowKey));
    setSelectedRows(current => { const next = new Set(current); next.delete(rowKey); return next; });
    setCellErrors(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(`${rowKey}:`))));
  };

  const applyLocation = (onlySelected: boolean, overwrite = false) => {
    if (locked || !batchLocation.trim()) return;
    const targets = drafts.filter(row => !onlySelected || selectedRows.has(row.rowKey));
    if (!targets.length) { setFormError("请先选择需要应用库位的明细行"); return; }
    if (overwrite && targets.some(row => row.location.trim()) && !window.confirm(`将覆盖 ${targets.filter(row => row.location.trim()).length} 行已有库房位置，确认继续？`)) return;
    if (!markChanged()) return;
    const keys = new Set(targets.map(row => row.rowKey));
    setDrafts(current => current.map(row => keys.has(row.rowKey) && (overwrite || !row.location.trim()) ? { ...row, location: batchLocation.trim(), pristinePlaceholder: false } : row));
    setCellErrors(current => Object.fromEntries(Object.entries(current).filter(([key]) => !targets.some(row => key === fieldErrorKey(row.rowKey, "location")))));
  };

  const validateBatchValues = () => {
    if (!buyerScope) return buyerError || "采购员候选尚未核验，请重新获取";
    if (!validInboundDate(inboundDate)) return "请选择有效的北京日期";
    const numericTaxRate = Number(taxRate);
    if (!/^\d+(?:\.\d+)?$/.test(taxRate.trim()) || !Number.isFinite(numericTaxRate) || numericTaxRate < 0 || numericTaxRate > 13 || Math.round(numericTaxRate * 10) !== numericTaxRate * 10) {
      return "税率须为 0%–13%，最多 1 位小数";
    }
    if (pricingMode === "package" && packageTotalError(packageTotalCost)) return packageTotalError(packageTotalCost);
    if (supplierName.length > 128) return "供应商名称不能超过 128 字";
    if (!drafts.length) return "请先导入数据或新增一行";
    return "";
  };

  const validateDrafts = () => {
    const batchError = validateBatchValues();
    if (batchError) {
      setFormError(batchError);
      return null;
    }
    if (!batchBuyer) {
      setFormError(buyerError || "请先在上方选择有效采购员");
      return null;
    }
    // The shared schema may strip unknown fields during a rolling release;
    // validate all existing fields, then explicitly attach trusted numeric IDs.
    const normalized = drafts.map(row => ({ ...row, buyerUserId: selectedProcurementBuyer(buyerScope, row.buyerUserId)?.userId, unitCost: pricingMode === "package" ? "" : row.unitCost, supplierName: row.supplierName.trim() || supplierName.trim(), supplierContact: row.supplierContact.trim() || sharedSettings?.supplierContact || defaultSupplierContact }));
    const result = validateInboundBulkDraft(normalized as unknown as InboundBulkDraftRow[], status);
    const nextErrors: Record<string, string> = {};
    for (const error of result.errors) nextErrors[fieldErrorKey(error.rowKey, error.field)] = error.message;
    for (const row of drafts) {
      const error = procurementBuyerDraftError(row, buyerScope);
      if (error) nextErrors[fieldErrorKey(row.rowKey, "operator")] = error;
    }
    setCellErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setFormError(`请修正 ${Object.keys(nextErrors).length} 处数据后再确认录入`);
      return null;
    }
    return { ...result, missingPriceRows: pricingMode === "package" ? [] : drafts.filter(row => !row.unitCost.trim()), rows: result.rows.map(row => {
      const original = drafts.find(item => item.sourceRow === row.sourceRow)!;
      const buyer = selectedProcurementBuyer(buyerScope, original.buyerUserId)!;
      return { ...row, buyerUserId: buyer.userId, operator: buyer.name };
    }) };
  };

  const completeSuccess = async (count: number) => {
    everUncertain.current = false;
    toast.success(`已录入 ${count} 条`, { position: "bottom-right", duration: 2000 });
    // Cache refresh is best effort. A successful mutation must not be presented
    // as failed merely because a refetch/invalidation is interrupted.
    try {
      await Promise.all([
        utils.inbound.list.invalidate(),
        (utils.inbound as any).listDocuments?.invalidate?.(),
        utils.inbound.overview.invalidate(),
      ]);
    } catch {
      // Parent refreshes the list as well; preserve the successful result.
    }
    setRequestState("idle");
    setUncertainPayload(null);
    setConfirmation(null);
    setIsDirty(false);
    setSaveError("");
    onSuccess();
  };

  const submitPayload = (payload: ProcurementBulkCreateInput) => {
    if (onSubmitShared) { setConfirmation(null); onSubmitShared(payload.acceptMissingPrices); return; }
    setRequestState("saving");
    setSaveError("");
    bulkCreateMutation.mutate(payload as InboundBulkCreateInput, {
      onSuccess: result => { void completeSuccess(result.count); },
      onError: error => {
        const code = errorCode(error);
        if (everUncertain.current || !code || !DETERMINISTIC_TRPC_CODES.has(code)) {
          everUncertain.current = true;
          setRequestState("uncertain");
          setUncertainPayload(payload);
          setSaveError("结果未确认，请重试原请求，勿重复录入。");
          return;
        }
        setRequestState("idle");
        setUncertainPayload(null);
        setSaveError(errorMessage(error));
      },
    });
  };

  const requestSubmit = () => {
    if (locked || documentDraft.isBlocked() || !(isCurrentDocumentScope?.() ?? true)) return;
    const result = validateDrafts();
    if (!result || onValidateShared?.() === false) return;
    const fingerprint = snapshot();
    if (result.missingPriceRows.length) {
      setConfirmation({ fingerprint, rows: result.rows, missingRows: result.missingPriceRows });
      setShowMissingPriceFocus(false);
      return;
    }
    submitPayload({
      clientRequestId,
      status,
      inboundDate,
      unitCostBasis,
      taxRate: unitCostBasis === CNY_TAX_EXCLUDED ? 0 : Number(taxRate),
      acceptMissingPrices: false,
      pricingMode,
      ...(pricingMode === "package" ? { packageTotalCost: Number(packageTotalCost) } : {}),
      documents: stableInboundDocuments(documentDraft.documents),
      rows: result.rows,
    });
  };

  const acceptMissingPrices = () => {
    if (!confirmation || locked || documentDraft.isBlocked() || !(isCurrentDocumentScope?.() ?? true)) return;
    if (confirmation.fingerprint !== snapshot()) {
      setConfirmation(null);
      setFormError("录入内容已变化，请重新确认未填写价格的行");
      return;
    }
    if (!validateDrafts() || onValidateShared?.() === false) { setConfirmation(null); return; }
    submitPayload({
      clientRequestId,
      status,
      inboundDate,
      unitCostBasis,
      taxRate: unitCostBasis === CNY_TAX_EXCLUDED ? 0 : Number(taxRate),
      acceptMissingPrices: true,
      pricingMode: "unit",
      documents: stableInboundDocuments(documentDraft.documents),
      rows: confirmation.rows,
    });
  };

  const returnToMissingPrices = () => {
    setConfirmation(null);
    setShowMissingPriceFocus(true);
    requestAnimationFrame(() => missingPriceFocusRef.current?.focus());
  };

  const downloadTemplate = async () => {
    try {
      const XLSX = await import("xlsx");
      const worksheet = XLSX.utils.aoa_to_sheet([INBOUND_BULK_FIELDS.filter(field => field.key !== "operator").map(field => String(field.label))], { cellDates: false });
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "批量入库");
      XLSX.writeFile(workbook, "入库批量导入模板.xlsx", { cellDates: false });
    } catch {
      setFileError("模板下载失败，请稍后重试");
    }
  };

  const setBatchField = <T,>(setter: (value: T) => void, value: T) => {
    if (!markChanged()) return;
    setter(value);
  };

  const visibleFields = [
    ...INBOUND_BULK_FIELDS.filter(field => !(pricingMode === "package" && field.key === "unitCost") && (showOptionalColumns || PRIORITY_FIELDS.has(field.key))),
    ...(sharedSettings && showOptionalColumns ? [{ key: "packageType" as const, label: "封装", required: false, maxLength: 64 }, { key: "lotNumber" as const, label: "批次 / Lot No.", required: false, maxLength: 64 }] : []),
  ];
  if (submitRef) submitRef.current = requestSubmit;
  const summary = useMemo(() => inboundEntryFigures(drafts.map(row => ({ ...row, qty: row.qty.replace(/,/g, ""), unitCost: row.unitCost.replace(/,/g, "") })), unitCostBasis, taxRate, sharedSettings?.fees ?? [], pricingMode, packageTotalCost), [drafts, unitCostBasis, taxRate, pricingMode, packageTotalCost, sharedSettings?.fees]);
  useEffect(() => { onSummaryChange?.(summary); }, [summary, onSummaryChange]);
  const switchBasis = (value: InboundPriceBasis) => {
    if (value === unitCostBasis || !markChanged()) return;
    if (unitCostBasis === CNY_TAX_INCLUDED) {
      lastIncludedTaxRate.current = inboundIncludedTaxRate(taxRate);
    }
    const nextTax = inboundEntryTaxBasis(value, lastIncludedTaxRate.current);
    setUnitCostBasis(nextTax.unitCostBasis);
    setTaxRate(nextTax.taxRate);
  };

  return (
    <section className="erp-ui inbound-bulk-layout" data-testid="inbound-bulk-form" aria-label="批量入库">
      <div className="inbound-bulk-main space-y-3">
      {buyerError && <ErpHelperText tone="danger">{buyerError}{onRetryBuyers && <> <button type="button" className="text-[#185FA5]" disabled={locked || buyerRetrying} onClick={onRetryBuyers}>重新获取</button></>}</ErpHelperText>}
      <div data-bulk-step="导入明细" className="inbound-entry-card">
        <div className="inbound-entry-card-title">{sharedSettings ? "导入与追加明细" : "1. 导入明细"}</div>
        <div className="grid gap-3 px-3 pb-3 lg:grid-cols-[minmax(360px,1fr)_auto] lg:items-stretch">
          <label
            data-testid="inbound-bulk-dropzone"
            className={`flex min-h-[88px] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-5 py-3 text-center transition-colors ${locked ? "cursor-not-allowed border-[#D8DEE7] bg-[#F7F8FA] opacity-60" : "border-[#8DB7DE] bg-[#F7FBFF] hover:border-[#185FA5] hover:bg-[#F0F7FD]"}`}
            onDragOver={event => event.preventDefault()}
            onDrop={handleFileDrop}
          >
            <span className="text-[14px] font-semibold text-[#185FA5]">{readingFile ? "正在读取…" : "上传 Excel"}</span>
            <span className="mt-1 text-[12px] text-[#5F6B7A]">点击选择或拖拽文件到这里</span>
            <span className="mt-1 text-[11px] text-[#8A94A3]">自动匹配表头，也可手动调整 · .xlsx/.xls · ≤5MB · 最多 {INBOUND_BULK_MAX_ROWS} 行</span>
            <input aria-label="选择 Excel" type="file" accept=".xlsx,.xls" className="sr-only" disabled={locked} onChange={event => { void selectFile(event.target.files?.[0]); event.currentTarget.value = ""; }} />
          </label>
          <div className="flex min-w-[136px] flex-row gap-2 lg:flex-col lg:justify-center">
            <button type="button" className="crm-btn crm-btn-sm" disabled={locked} onClick={() => setPasteOpen(value => !value)}>{pasteOpen ? "收起粘贴" : "粘贴表格"}</button>
            <button type="button" className="crm-btn crm-btn-sm" disabled={locked} onClick={() => { void downloadTemplate(); }}>示例模板（可选）</button>
          </div>
        </div>
        {source && <div className="mx-3 mb-3 text-[12px] text-[#47637D]">已读取：{source.name}{source.sheetName ? ` · ${source.sheetName}` : ""} · {nonBlankSourceRows} 行</div>}
      </div>

      {!sharedSettings && <div data-bulk-step="本批设置" className="inbound-entry-card">
        <div className="inbound-entry-card-title">2. 本批设置</div>
        <div className="inbound-form-controls grid gap-3 px-3 pb-3 md:grid-cols-4">
          <div className="md:col-span-2">
            <label className="erp-field-label mb-1.5 block">计价方式</label>
            <ErpSegmentedControl ariaLabel="本批计价方式" value={pricingMode} disabled={locked} options={[{ value: "unit", label: "按单价" }, { value: "package", label: "整批打包价" }]} onChange={value => setBatchField(setPricingMode, value)} variant="buttons" />
          </div>
          <label className="erp-field-label block md:col-span-2">本批默认供应商
            <input aria-label="本批默认供应商" className="crm-input mt-1.5 w-full" disabled={locked} maxLength={128} value={supplierName} placeholder="继承顶部供应商，可在个别行覆盖" onChange={event => setBatchField(setSupplierName, event.target.value)} />
          </label>
          {pricingMode === "package" && <label className="erp-field-label block md:col-span-2">打包总价（{unitCostBasis === CNY_TAX_INCLUDED ? "含税" : "未税"}） <span className="text-[#C63C3C]">*</span>
            <input aria-label="整批打包总价" inputMode="decimal" className="crm-input mt-1.5 w-full" disabled={locked} value={packageTotalCost} placeholder="输入本批货款总额，不按行重复" onChange={event => setBatchField(setPackageTotalCost, event.target.value)} />
          </label>}
          <div>
            <label className="erp-field-label mb-1.5 block">批量状态 <span className="text-[#C63C3C]">*</span></label>
            <ErpSegmentedControl
              ariaLabel="批量状态"
              value={status}
              disabled={locked}
              options={[{ value: "in_transit", label: "在途" }, { value: "received", label: "直接入库" }]}
              onChange={value => setBatchField(setStatus, value)}
              variant="buttons"
              className="inbound-status-choice"
            />
          </div>
          <label className="erp-field-label block">{status === "in_transit" ? "预计到货" : "入库日期"} <span className="text-[#C63C3C]">*</span>
            <input aria-label="北京日期" type="date" className="crm-input mt-1.5 w-full" disabled={locked} value={inboundDate} onChange={event => setBatchField(setInboundDate, event.target.value)} />
          </label>
          <div>
            <label className="erp-field-label mb-1.5 block">价格类型</label>
            <ErpSegmentedControl
              ariaLabel="价格类型"
              value={unitCostBasis}
              disabled={locked}
              options={[{ value: CNY_TAX_INCLUDED, label: "含税" }, { value: CNY_TAX_EXCLUDED, label: "未税" }]}
              onChange={switchBasis}
              variant="buttons"
              className="inbound-price-choice"
            />
          </div>
          <label className="erp-field-label block">税率 %
            <input
              aria-label="税率"
              inputMode="decimal"
              className="crm-input mt-1.5 w-full"
              disabled={locked || unitCostBasis === CNY_TAX_EXCLUDED}
              value={taxRate}
              onChange={event => {
                const nextValue = event.target.value;
                if (
                  unitCostBasis === CNY_TAX_INCLUDED &&
                  /^\d+(?:\.\d)?$/.test(nextValue.trim()) &&
                  Number(nextValue) >= 0 &&
                  Number(nextValue) <= 13
                ) {
                  lastIncludedTaxRate.current = nextValue.trim();
                }
                setBatchField(setTaxRate, nextValue);
              }}
            />
          </label>
        </div>
      </div>}

      {pasteOpen && <div className="inbound-entry-card inbound-form-controls p-3">
        <label className="erp-field-label mb-1.5 block">粘贴内容</label>
        <textarea aria-label="Excel TSV" className="crm-input h-24 w-full resize-y" disabled={locked} placeholder="从 Excel 复制含表头的区域后粘贴到此处" value={pasteValue} onChange={event => setPasteValue(event.target.value)} />
        <div className="mt-2 flex justify-end"><button type="button" className="crm-btn crm-btn-sm crm-btn-primary" disabled={locked} onClick={importPaste}>读取粘贴</button></div>
      </div>}

      {source && <div className="inbound-entry-card p-3" data-testid="inbound-bulk-mapping">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13px] font-medium text-[#303642]">表头对应 <span className="font-normal text-[#8A94A3]">{source.name}{source.sheetName ? ` · ${source.sheetName}` : ""} · {nonBlankSourceRows} 行</span></div>
          <div className="flex gap-2">{drafts.length > 0 && <button type="button" className="crm-btn crm-btn-sm" disabled={locked} onClick={() => setMappingOpen(value => !value)}>{mappingOpen ? "收起对应" : sourceImported ? "查看对应" : "修改对应"}</button>}{mappingOpen && <button type="button" className="crm-btn crm-btn-sm crm-btn-primary" disabled={locked || sourceImported || !buyerScope || nonBlankSourceRows > INBOUND_BULK_MAX_ROWS} onClick={buildPreview}>{sourceImported ? "已追加到明细" : "预览"}</button>}</div>
        </div>
        <div hidden={!mappingOpen} className={mappingOpen ? "grid gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-3" : "hidden"}>
          {INBOUND_BULK_FIELDS.filter(field => !(pricingMode === "package" && field.key === "unitCost")).map(field => <label key={field.key} className="flex items-center gap-2 text-[12px] text-slate-600">
            <span className="w-24 shrink-0 truncate">{field.label}{field.required ? " *" : ""}</span>
            <select aria-label={`${field.label}对应列`} className={`crm-input h-8 min-w-0 flex-1 text-[12px] ${mappingErrors.some(error => error.includes(field.label)) ? "border-[#C63C3C]" : ""}`} disabled={locked || sourceImported} value={mapping[field.key] ?? ""} onChange={event => changeMapping(field.key, event.target.value)}>
              <option value="">不导入</option>
              {source.headers.map((header, index) => <option key={`${header}-${index}`} value={index}>第{index + 1}列 · {header}</option>)}
            </select>
          </label>)}
        </div>
        {mappingErrors.length > 0 && <div className="mt-2 space-y-1" role="alert">{mappingErrors.map(error => <ErpHelperText key={error} tone="danger">{error}</ErpHelperText>)}</div>}
      </div>}

      <div data-testid="inbound-bulk-preview" data-bulk-step="明细预览" className="inbound-entry-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E3E8EF] px-3 py-2">
          <div className="text-[13px] font-semibold text-[#303642]">{sharedSettings ? "采购明细" : "3. 明细预览"} <span className="font-normal text-[#8A94A3]">{drafts.length} / {INBOUND_BULK_MAX_ROWS} 行</span></div>
          <div className="flex gap-2">
            <button type="button" className="crm-btn crm-btn-sm" aria-pressed={showOptionalColumns} onClick={() => setShowOptionalColumns(value => !value)}>{showOptionalColumns ? "收起更多字段" : "显示更多字段"}</button>
            <button type="button" className="crm-btn crm-btn-sm" disabled={locked || !buyerScope || drafts.length >= INBOUND_BULK_MAX_ROWS} onClick={addManualRow}>新增行</button>
          </div>
        </div>
        <div className="inbound-bulk-location-tools">
          <label>批量库房位置 <input className="crm-input" aria-label="批量库房位置" maxLength={64} value={batchLocation} disabled={locked} onChange={event => setBatchLocation(event.target.value)} placeholder="填写库位后选择应用范围" /></label>
          <button type="button" className="crm-btn crm-btn-sm" disabled={locked || !batchLocation.trim()} onClick={() => applyLocation(false)}>填充空白库位</button>
          <button type="button" className="crm-btn crm-btn-sm" disabled={locked || !batchLocation.trim() || !selectedRows.size} onClick={() => applyLocation(true)}>应用选中行（仅空白）</button>
          <button type="button" className="crm-btn crm-btn-sm" disabled={locked || !batchLocation.trim() || !selectedRows.size} onClick={() => applyLocation(true, true)}>覆盖选中行库位…</button>
          <small>默认保留已有库位；覆盖需再次确认。{status === "received" ? "直接入库每行必填。" : "在途可暂不填写。"}</small>
        </div>
        <div className="inbound-bulk-table-scroll overflow-auto">
          <table className={`crm-table text-[12px] ${pricingMode === "package" ? "inbound-bulk-package-table" : ""} ${showOptionalColumns ? "min-w-[1480px]" : pricingMode === "package" ? "min-w-[880px]" : "min-w-[960px]"}`}>
            <thead><tr>
              <th className="sticky left-0 z-30 w-[72px] min-w-[72px] bg-[#FAFAFA]"><input type="checkbox" aria-label="选择全部明细" disabled={locked || !drafts.length} checked={!!drafts.length && drafts.every(row => selectedRows.has(row.rowKey))} onChange={event => setSelectedRows(event.target.checked ? new Set(drafts.map(row => row.rowKey)) : new Set())} /> 行</th>
              {visibleFields.map(field => <th key={field.key} className={field.key === "partNumber" ? "sticky left-[72px] z-20 min-w-[180px] bg-[#FAFAFA]" : undefined}>{field.key === "unitCost" ? priceHeader : field.label}{field.required || (field.key === "location" && status === "received") ? " *" : ""}</th>)}
              <th className="sticky right-0 z-20 bg-[#FAFAFA]">操作</th>
            </tr></thead>
            <tbody>
              {!drafts.length && <tr><td colSpan={visibleFields.length + 2} className="py-8 text-center text-[#8A94A3]">上传文件或新增行</td></tr>}
              {drafts.map(row => <tr key={row.rowKey}>
                <td className="sticky left-0 z-20 w-[72px] min-w-[72px] whitespace-nowrap bg-white text-[12px] text-[#6B7280]"><input type="checkbox" aria-label={`选择第${row.sourceRow}行`} disabled={locked} checked={selectedRows.has(row.rowKey)} onChange={event => setSelectedRows(current => { const next = new Set(current); if (event.target.checked) next.add(row.rowKey); else next.delete(row.rowKey); return next; })} /> 第{row.sourceRow}行</td>
                {visibleFields.map(field => {
                  const error = field.key === "operator" ? procurementBuyerDraftError(row, buyerScope) || cellErrors[fieldErrorKey(row.rowKey, field.key)] : cellErrors[fieldErrorKey(row.rowKey, field.key)];
                  const missingPrice = field.key === "unitCost" && showMissingPriceFocus && !row.unitCost.trim();
                  return <td key={field.key} className={`${field.key === "partNumber" ? "sticky left-[72px] z-10 min-w-[180px] bg-white" : "min-w-[122px]"} p-1.5 align-top`}>
                    {field.key === "operator" ? <>
                      <select aria-label={`第${row.sourceRow}行采购员`} className={`crm-input h-8 w-full min-w-[110px] px-2 text-[12px] ${error ? "border-[#C63C3C] bg-[#FFF8F8]" : ""}`} disabled={locked || !buyerScope || !buyerScope.canChooseBuyer} value={selectedProcurementBuyer(buyerScope, row.buyerUserId) ? row.buyerUserId : ""} onChange={event => updateBuyer(row.rowKey, event.target.value)}>
                        <option value="">请选择有效采购员</option>
                        {(buyerScope?.options ?? []).filter(option => buyerScope?.canChooseBuyer || option.userId === buyerScope?.actorUserId).map(option => <option key={option.userId} value={option.userId}>{procurementBuyerOptionLabel(option)}</option>)}
                      </select>
                      {row.buyerImportError && <div className="mt-1 text-[11px] text-[#6B7280]">导入采购员：{row.operator || "未填"}</div>}
                    </> : <input
                      ref={missingPrice && row.rowKey === drafts.find(item => !item.unitCost.trim())?.rowKey ? missingPriceFocusRef : undefined}
                      aria-label={`第${row.sourceRow}行${field.label}`}
                      className={`crm-input h-8 w-full px-2 text-[12px] ${field.key === "partNumber" ? "min-w-[168px]" : "min-w-[110px]"} ${error || missingPrice ? "border-[#C63C3C] bg-[#FFF8F8]" : ""}`}
                      data-missing-price={missingPrice || undefined}
                      disabled={locked}
                      maxLength={field.maxLength}
                      value={field.key === "supplierName" ? row.supplierName || supplierName : (row as unknown as Record<string, string>)[field.key] ?? ""}
                      placeholder={field.key === "supplierName" ? "继承本批供应商；可单独覆盖" : undefined}
                      onChange={event => updateDraft(row.rowKey, field.key, event.target.value)}
                    />}
                    {error && <div className="mt-1 max-w-[140px] text-[11px] leading-4 text-[#C63C3C]">{error}</div>}
                  </td>;
                })}
                <td className="sticky right-0 z-10 bg-white p-1.5"><button type="button" className="text-[12px] text-[#B42318] disabled:opacity-50" disabled={locked} aria-label={`删除第${row.sourceRow}行`} onClick={() => removeDraft(row.rowKey)}>删除</button></td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </div>

      {!sharedDocuments && <InboundDocuments draft={documentDraft} bulk disabled={baseLocked || !documentEnabled || !uploadDocument} />}

      {(fileError || formError || saveError) && <div role="alert" className="rounded-md border border-[#F1C7C7] bg-[#FFF8F8] px-3 py-2 text-[12px] text-[#B42318]">{saveError || formError || fileError}</div>}

      {confirmation && <div role="alertdialog" aria-modal="false" aria-labelledby="inbound-missing-price-title" className="rounded-lg border border-[#E7C78C] bg-[#FFF9EF] p-3 shadow-sm">
        <h3 id="inbound-missing-price-title" className="text-[14px] font-semibold text-[#704D00]">价格未填写</h3>
        <p className="mt-1 text-[12px] text-[#704D00]">有 {confirmation.missingRows.length} 条物料未填写价格，将按 0 元录入。</p>
        <ul className="mt-2 max-h-24 space-y-1 overflow-y-auto text-[12px] text-[#704D00]">
          {confirmation.missingRows.map(row => <li key={row.rowKey}>第{row.sourceRow}行 · {row.partNumber || "未填料号"} · 数量 {row.qty || "未填"}</li>)}
        </ul>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" className="crm-btn crm-btn-sm" disabled={locked} onClick={returnToMissingPrices}>返回编辑</button>
          <button type="button" className="crm-btn crm-btn-sm crm-btn-primary" disabled={locked || documentDraft.blocked} onClick={acceptMissingPrices}>按 0 元录入</button>
        </div>
      </div>}

      {requestState === "uncertain" && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E7C78C] bg-[#FFF9EF] px-3 py-2">
        <span className="text-[12px] text-[#704D00]">已保留原请求，暂不可编辑。</span>
        <button type="button" className="crm-btn crm-btn-sm crm-btn-primary" disabled={!documentEnabled} onClick={() => documentEnabled && (isCurrentDocumentScope?.() ?? true) && uncertainPayload && submitPayload(uncertainPayload)}>重试原请求</button>
      </div>}

      {!onSubmitShared && <div className="inbound-entry-actions">
        {onCancel && <button type="button" className="crm-btn" disabled={locked} onClick={onCancel}>取消</button>}
        <button type="button" className="crm-btn crm-btn-primary" disabled={locked || documentDraft.blocked || !drafts.length || !buyerScope} onClick={requestSubmit}>{requestState === "saving" ? "录入中…" : "确认录入"}</button>
      </div>}
      </div>
      {!embeddedSummary && <aside className="inbound-bulk-summary inbound-entry-card" aria-label="本批成本与付款汇总">
        <div className="inbound-entry-card-title">本批成本与付款</div>
        <div className="p-3 space-y-3 text-[13px]">
          <div className="flex justify-between gap-2"><span>{inboundGoodsLabel(unitCostBasis, pricingMode === "package")}</span><b>{summary.valid ? __i2_money(summary.goods) : "—"}</b></div>
          <div className="flex justify-between gap-2 border-t pt-3"><span>应付供应商</span><b className="text-[#185FA5]">{summary.valid ? __i2_money(summary.payable) : "—"}</b></div>
          <div className="flex justify-between gap-2"><span>已付</span><b>¥0.00</b></div>
          <div className="flex justify-between gap-2"><span>待付</span><b>{summary.valid ? __i2_money(summary.payable) : "—"}</b></div>
          {pricingMode !== "package" && <p className="text-[12px] text-[#64748B]">{drafts.length} 行物料，保存后可登记付款。</p>}
        </div>
      </aside>}
    </section>
  );
}

export default BulkInboundForm;
