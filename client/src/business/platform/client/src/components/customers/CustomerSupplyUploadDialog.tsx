import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "../../../../../api/business-trpc";
import { businessIndustryCodeSchema, getBusinessIndustryLabel } from "../../../../shared/businessIndustry";
import { BatchUpload, batchUploadDialogStyle, type CustomerConfirmRows, type BatchUploadDialogControls } from "../channelInventory/BatchUpload";
import { Dialog, DialogContent, DialogHeader, DialogTitle, Button } from "../channelInventory/bridge";
import type { BatchEntry } from "../channelInventory/queue";
import { completedSupplyChannel, customerMaterialInput, customerSupplySessionSuffix, supplyLocation, supplyReceipt,
  type SourceProfile, type SupplyContext, type SupplyIdentity, type SupplyOutputs } from "./customerSupply";
import { normalizeDraft, validateDraft } from "../channelInventory/import";
import type { ConfirmationEntry } from "../../../../shared/customerUploadHistory";
import type { ManagedBatchEntry } from "../channelInventory/management";
import { CustomerParseUpload } from "./CustomerParseUpload";
import { canonicalConfirmationPayload, confirmationIssueResolutions, fileInput, historySession, isUUID, originalReview, recoveryEntries, resultReview, uuid, type History, type HistoryDetail, type HistorySession, type ReviewRow, type Confirmation } from "./customerUploadHistory";
import { CustomerSupplySingleEntry } from "./CustomerSupplySingleEntry";
import { __customerUploadRetry20261119_originalNotSavedAfterRelease, originalFileSelectionAfterIsolation } from "./customerUploadOriginalRetry";
import { createOriginalRecovery, type OriginalSnapshot } from "./customerUploadOriginalRecovery";
import "./CustomerSupplyUploadDialog.css";

type Channel = SupplyOutputs["getChannel"];
type SessionData = { customerId: number; customerVersion: SupplyContext["customer"]["version"]; sourceProfile?: SourceProfile; initialChannelId?: number; initialChannelRevision?: number; verifiedChannelRevision?: number; history?: HistorySession };
type Props = { initialFile?: File; initialHistory?: HistoryDetail; customerId: number; identity: SupplyIdentity; isCurrent: () => boolean; onClose: () => void;
  onComplete: () => void; onAuthorizationError: (error: unknown) => void };
const SOURCE_TYPES = ["factory", "agent", "trade", "other"] as const;

function validSession(value: unknown, customerId: number, version: SessionData["customerVersion"]): value is SessionData {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<SessionData>;
  const profile = data.sourceProfile;
  // Historical, explicitly confirmed source types remain valid recovery metadata.
  // Never rewrite them: the server checks the original request/type against binding.
  return data.customerId === customerId && data.customerVersion === version
    && (data.initialChannelId === undefined || (Number.isSafeInteger(data.initialChannelId) && data.initialChannelId > 0))
    && [data.initialChannelRevision, data.verifiedChannelRevision].every(value => value === undefined || (Number.isSafeInteger(value) && value > 0))
    && (!data.history || (isUUID(data.history.historyId) && isUUID(data.history.prepareRequestId) && Number.isSafeInteger(data.history.revision) && data.history.revision > 0))
    && (!profile || (SOURCE_TYPES.includes(profile.type)
      && (profile.existingChannelId === undefined || (Number.isSafeInteger(profile.existingChannelId) && profile.existingChannelId > 0))));
}
function initialSession(customerId: number, context: SupplyContext): SessionData {
  return { customerId, customerVersion: context.customer.version,
    ...(context.channel ? { initialChannelId: context.channel.id, initialChannelRevision: context.channel.revision } : {}) };
}

export function CustomerSupplyUploadDialog(props: Props) {
  return <CustomerSupplyUploadSession key={`${props.identity.enterpriseId}:${props.identity.actorUserId}:${props.identity.key}:${props.customerId}`} {...props} />;
}
function CustomerSupplyUploadSession(props: Props) {
  const utils = trpc.useUtils();
  const [, navigate] = useLocation();
  const uploadControls = useRef<BatchUploadDialogControls | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [context, setContext] = useState<SupplyContext | null>(null);
  const [message, setMessage] = useState("");
  const [invalidated, setInvalidated] = useState(false);
  const [contextRevision, setContextRevision] = useState(0);
  const [chooseExisting, setChooseExisting] = useState(false);
  const [existingId, setExistingId] = useState("");
  const [confirmedExisting, setConfirmedExisting] = useState(false);
  const [options, setOptions] = useState<Channel[]>([]);
  const [optionPage, setOptionPage] = useState(0);
  const [optionTotal, setOptionTotal] = useState(0);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [sourceLocked, setSourceLocked] = useState(false);
  const [sessionData, setSessionData] = useState<SessionData | null>(null);
  const [globalResolutions, setGlobalResolutions] = useState<Record<string, string>>({});
  const frozen = useRef<SessionData | null>(null);
  const receiptsChannel = useRef<number | null>(null);
  const uploadBatch = useRef<{ channelId: number; id: number } | null>(null);
  const mounted = useRef(true);
  const currentRef = useRef(false);
  currentRef.current = props.isCurrent() && !invalidated;
  const requests = useRef(new Set<AbortController>());
  const contextRef = useRef(context); contextRef.current = context;
  const current = () => mounted.current && currentRef.current && props.isCurrent();
  const [requestActivity, setRequestActivity] = useState<{ stage: string; started: number; token: object } | null>(null);
  const [requestClock, setRequestClock] = useState(0);
  useEffect(() => {
    if (!requestActivity) return;
    const timer = setInterval(() => setRequestClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [requestActivity]);
  // Native B3 leaf: no new module dependency for the live incremental transform.
  const request = <T,>(stage: string, abort: AbortController, action: () => Promise<T>, timeoutMs = 20_000): Promise<T> => {
    requests.current.add(abort);
    const activity = { stage, started: Date.now(), token: {} };
    if (current()) { setRequestClock(activity.started); setRequestActivity(activity); }
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const finish = (ok: boolean, value: unknown) => {
        if (settled) return;
        settled = true; clearTimeout(deadline); clearInterval(watch);
        abort.signal.removeEventListener("abort", cancelled);
        requests.current.delete(abort);
        if (current()) setRequestActivity(previous => previous?.token === activity.token ? null : previous);
        if (ok) resolve(value as T); else reject(value);
      };
      const cancelled = () => finish(false, new Error(`${stage}已停止，结果待原请求核实。`));
      const deadline = setTimeout(() => {
        finish(false, new Error(`${stage}等待超过${Math.ceil(timeoutMs / 1000)}秒，已停止等待；保留原UUID，请核验后继续原批次。`));
        abort.abort();
      }, timeoutMs);
      const watch = setInterval(() => { if (!current()) abort.abort(); }, 100);
      abort.signal.addEventListener("abort", cancelled, { once: true });
      if (!current() || abort.signal.aborted) { cancelled(); abort.abort(); return; }
      try { Promise.resolve(action()).then(value => finish(true, value), error => finish(false, error)); }
      catch (error) { finish(false, error); }
    });
  };
  const expected = { expectedEnterpriseId: props.identity.enterpriseId, expectedActorUserId: props.identity.actorUserId };
  const invalidate = () => {
    currentRef.current = false;
    setInvalidated(true);
    requests.current.forEach(controller => controller.abort());
    props.onClose();
  };
  const controller = () => { const next = new AbortController(); requests.current.add(next); return next; };
  const readContext = async () => {
    const abort = controller();
    try {
      return await request("核验上传权限", abort, () => utils.client.channelInventory.customerSupplyContext.query({ ...expected, customerId: props.customerId }, { signal: abort.signal }), 20_000);
    } finally { requests.current.delete(abort); }
  };
  const contextAllowed = (fresh: SupplyContext, checkReceipt = true) => fresh.customer.id === props.customerId
    && !fresh.customer.archivedAt && fresh.canUpload === true
    && businessIndustryCodeSchema.safeParse(fresh.customer.industryCode).success
    && (!fresh.channel || fresh.channel.active)
    && (!frozen.current || (fresh.customer.version === frozen.current.customerVersion
      && (!frozen.current.initialChannelId || (fresh.channel?.id === frozen.current.initialChannelId && fresh.channel.revision === frozen.current.initialChannelRevision))
      && (!frozen.current.verifiedChannelRevision || !fresh.channel || fresh.channel.revision === frozen.current.verifiedChannelRevision)))
    && (!checkReceipt || !receiptsChannel.current || fresh.channel?.id === receiptsChannel.current);

  useEffect(() => {
    mounted.current = true;
    let alive = true;
    const refresh = async () => {
      setMessage("");
      try {
        const fresh = await readContext();
        if (!alive || !current()) return;
        if (fresh.customer.id !== props.customerId) { invalidate(); return; }
        if (contextRef.current && (!contextAllowed(fresh)
          || fresh.customer.version !== contextRef.current.customer.version
          || (contextRef.current.channel && (fresh.channel?.id !== contextRef.current.channel.id
            || fresh.channel?.revision !== contextRef.current.channel.revision)))) { invalidate(); return; }
        setContext(fresh);
        if (contextAllowed(fresh) && !frozen.current) {
          const data = initialSession(props.customerId, fresh);
          if (props.initialHistory) {
            if (props.initialHistory.history.customerId !== props.customerId || !props.initialHistory.history.capabilities.canConfirm) throw new Error("服务端未允许本账号确认此任务；管理账号不能冒充原上传者。");
            data.history = historySession(props.initialHistory.history);
            data.history.sourceExclusions = props.initialHistory.selectedVersion?.rows.filter(row => row.disposition === "excluded").map(row => ({ logicalRowId: row.logicalRowId, reason: row.excludeReason ?? "", sourceRefs: row.sourceRefs })) ?? [];
            const confirmation = props.initialHistory.confirmation;
            if (confirmation?.entries[0]?.payload.expectedCustomerVersion !== undefined && confirmation.entries[0].payload.expectedCustomerVersion !== fresh.customer.version) throw new Error("原确认客户版本已变化，请核实原批次，不能重建。");
            if (confirmation?.entries[0]?.payload.sourceProfile) { data.sourceProfile = confirmation.entries[0].payload.sourceProfile; }
            if (confirmation) { recoveryEntries(confirmation); data.history.confirmationId = confirmation.confirmationId; }
          }
          frozen.current = data; setSessionData(data);
        }
      } catch (error) {
        if (!alive || !current()) return;
        props.onAuthorizationError(error);
        if (contextRef.current) { invalidate(); return; }
        setMessage(error instanceof Error ? error.message : "无法读取客户供应上传权限。");
      }
    };
    // Initial/identity read or explicit error retry only. Writes recheck below.
    void refresh();
    return () => {
      alive = false; mounted.current = false;
      requests.current.forEach(abort => abort.abort());
      requests.current.clear();
    };
  }, [props.customerId, props.identity.key, contextRevision]);

  const loadOptions = async () => {
    if (!current() || loadingOptions || sourceLocked) return;
    const abort = controller(); setLoadingOptions(true); setMessage("");
    try {
      const result = await request("读取可用渠道", abort, () => utils.client.channelInventory.listChannels.query({ ...expected, active: true, page: optionPage + 1, pageSize: 100 }, { signal: abort.signal }), 20_000);
      if (!current()) return;
      if (!result.canWrite) { invalidate(); return; }
      setOptions(previous => Array.from(new Map([...previous, ...result.items].filter(channel => channel.active && channel.canEdit && !channel.readOnly).map(channel => [channel.id, channel])).values()));
      setOptionPage(result.page); setOptionTotal(result.total);
    } catch (error) {
      if (current()) { props.onAuthorizationError(error); setMessage(error instanceof Error ? error.message : "现有渠道读取失败。"); }
    } finally { requests.current.delete(abort); if (current()) setLoadingOptions(false); }
  };
  const verifyExisting = async (id: number) => {
    const abort = controller();
    try {
      const result = await request("核验渠道", abort, () => utils.client.channelInventory.getChannel.query({ ...expected, id }, { signal: abort.signal }), 20_000);
      if (result.id !== id || result.enterpriseId !== props.identity.enterpriseId || !result.active || !result.canEdit || result.readOnly)
        throw new Error("人工选择的渠道不可写或已停用，请刷新后核实。");
      return result;
    } finally { requests.current.delete(abort); }
  };
  const confirmExisting = async () => {
    if (!context || !current() || settingUp || sourceLocked || !chooseExisting || !contextAllowed(context)) return;
    const id = Number(existingId);
    if (!Number.isSafeInteger(id) || id <= 0) { setMessage("请选择本人有权现有渠道，并人工确认关联。"); return; }
    setSettingUp(true); setMessage("");
    try {
      const fresh = await readContext();
      if (!current()) return;
      if (!contextAllowed(fresh) || fresh.customer.version !== context.customer.version || fresh.channel) { invalidate(); return; }
      const chosen = await verifyExisting(id);
      if (!current()) return;
      const type = SOURCE_TYPES.find(value => value === chosen.type);
      if (!type) throw new Error("现有渠道真实类型无效，请核实后重试。");
      const data: SessionData = { customerId: props.customerId, customerVersion: fresh.customer.version,
        sourceProfile: { type, existingChannelId: id }, verifiedChannelRevision: chosen.revision };
      frozen.current = data; setSessionData(data); setContext(fresh); setConfirmedExisting(true);
    } catch (error) {
      if (current()) { props.onAuthorizationError(error); setMessage(error instanceof Error ? error.message : "客户来源核验失败。"); }
    } finally { if (current()) setSettingUp(false); }
  };
  const resetSource = () => {
    if (!context || sourceLocked) return;
    const data = initialSession(props.customerId, context);
    frozen.current = data; setSessionData(data); setConfirmedExisting(false); setMessage("");
  };
  const standardAttachment = useRef<{ history: History; sessionData: SessionData; file: File; rows?: { row: number; metadata: ReviewRow }[] } | null>(null);
  const originalRecovery = useRef<ReturnType<typeof createOriginalRecovery> | null>(null);
  const originalOperation = useRef<{ requestId: string; mode: "standard" | "parse"; file: Awaited<ReturnType<typeof fileInput>>; snapshot: OriginalSnapshot } | null>(null);
  const originalInFlight = useRef<{ file: File; mode: "standard" | "parse"; promise: Promise<History> } | null>(null);
  const prepared = useRef<ManagedBatchEntry[] | undefined>(undefined);
  const canonicalEntries = useRef(new Map<string, ConfirmationEntry>(props.initialHistory?.confirmation?.entries.map(entry => [entry.rowRequestId, entry]) ?? []));
  const persistOriginal = (file: File, mode: "standard" | "parse"): Promise<History> => {
    const pending = originalInFlight.current;
    if (pending) return pending.file === file && pending.mode === mode ? pending.promise : Promise.reject(new Error("原文件提交尚在进行，请保留原文件和UUID，不能并发更换上传。"));
    const send = async (): Promise<History> => {
      const data = frozen.current;
      const attempt = async (): Promise<History> => {
        if (!current() || !data) throw new Error("客户上传会话已失效。");
        const encoded = await fileInput(file);
        if (!current()) throw new Error("当前身份已变化。");
        const legacyKey = `customer-upload-original:${customerSupplySessionSuffix(props.identity, props.customerId)}`;
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(encoded.base64)))).map(b => b.toString(16).padStart(2, "0")).join("");
        const ownsSession = () => current() && frozen.current?.customerVersion === data.customerVersion
          && contextRef.current?.customer.version === data.customerVersion;
        if (!ownsSession()) throw new Error("当前身份或客户版本已变化。");
        const recovery = originalRecovery.current ??= createOriginalRecovery(sessionStorage, legacyKey, uuid);
        // Originals are archival, not inventory writes. Each immutable file has
        // its own durable UUID, including after another file has been selected.
        const snapshot = recovery.acquire({ hash, mode, fileName: encoded.fileName, customerVersion: data.customerVersion }, ownsSession);
        const requestId = snapshot.lock.requestId;
        const operation = { requestId, mode, file: encoded, snapshot };
        originalOperation.current = operation;
        const ownsRequest = () => ownsSession() && originalOperation.current === operation && operation.requestId === requestId;
        const release = () => {
          if (!recovery.release(snapshot, ownsRequest)) return false;
          originalOperation.current = null;
          return true;
        };
        const fresh = await readContext();
        if (!ownsRequest() || !contextAllowed(fresh) || fresh.customer.version !== data.customerVersion) throw new Error("客户版本、渠道或上传权限已变化。");
        const abort = controller();
        try {
          let history: History;
          try {
            const result = await request("保存原文件", abort, () => utils.client.channelInventory.customerUploadOriginal.mutate({ ...expected, customerId: props.customerId, expectedCustomerVersion: data.customerVersion, mode, file: encoded, requestId }, { signal: abort.signal }), 45_000);
            history = result.history;
          } catch (error) {
            const response = error as { data?: { code?: unknown }; message?: unknown } | null;
            // This endpoint's BAD_REQUEST is a definite rejection (transaction
            // rollback), including the historical long XLSX external-link text.
            // Do not infer persistence from a human-readable message prefix.
            if (response && typeof response === "object" && response.data?.code === "BAD_REQUEST" && release()) {
              throw __customerUploadRetry20261119_originalNotSavedAfterRelease({ message: typeof response.message === "string" && response.message.trim() ? response.message : "原文件未保存：服务端拒绝此文件。" });
            }
            // Unknown/unowned failures retain this file's lock and UUID.
            throw error;
          }
          if (!ownsRequest()) throw new Error("提交结果待原身份核实，请保留原请求。");
          if (!history || history.customerId !== props.customerId || history.mode !== mode || !isUUID(history.historyId)) throw new Error("原文件任务回执身份不匹配。");
          if (!release()) throw new Error("原文件恢复锁未能安全清理，提交结果待核实，请保留原文件和UUID，不能重建上传。");
          if (mode === "standard") { const next = { ...data, history: historySession(history) }; frozen.current = next; setSessionData(next); }
          return history;
        } catch (error) { if (current()) props.onAuthorizationError(error); throw error; }
        finally { requests.current.delete(abort); }
      };
      try { return await attempt(); } catch (error) {
        const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
        if (!current() || !data || frozen.current?.customerVersion !== data.customerVersion
          || contextRef.current?.customer.version !== data.customerVersion || ["UNAUTHORIZED", "FORBIDDEN", "PRECONDITION_FAILED"].includes(String(code))) throw error;
        // Compatibility brand unlocks the existing parse file chooser, without
        // claiming the old archival request failed or discarding its recovery.
        throw originalFileSelectionAfterIsolation(error);
      }
    };
    const slot = { file, mode, promise: undefined as unknown as Promise<History> };
    slot.promise = send().finally(() => { if (originalInFlight.current === slot) originalInFlight.current = null; });
    originalInFlight.current = slot;
    return slot.promise;
  };
  const reconcileQueue = async (entries: ManagedBatchEntry[]): Promise<ManagedBatchEntry[]> => {
    const data = frozen.current;
    const history = data?.history;
    const confirmationId = history?.confirmationId;
    if (!history || !confirmationId) return entries;
    if (!current()) throw new Error("上传会话已变化。");
    const abort = controller();
    try {
      const detail = await request("读取原批次记录", abort, () => utils.client.channelInventory.customerUploadHistoryGet.query({ ...expected, historyId: history.historyId }, { signal: abort.signal }), 20_000);
      if (!current() || detail.confirmation?.confirmationId !== confirmationId) throw new Error("服务端原确认映射不匹配。");
      canonicalEntries.current = new Map(detail.confirmation.entries.map(entry => [entry.rowRequestId, entry]));
      const result = await request("核验原批次结果", abort, () => utils.client.channelInventory.customerUploadReconcileBatch.mutate({ ...expected, historyId: history.historyId, confirmationId: confirmationId, requestId: uuid() }, { signal: abort.signal }), 30_000);
      if (!current()) throw new Error("结果待原身份核实。");
      if (result.history.historyId !== history.historyId || result.batch.id !== uploadBatch.current?.id) throw new Error("核实结果与原批次不一致。");
      if (result.batch.batchCode !== detail.confirmation.batch.batchCode || result.batch.channelId !== detail.confirmation.batch.channelId) throw new Error("核实结果批次身份与原持久确认不一致。");
      const confirmed = recoveryEntries({ confirmationId: confirmationId, batchRequestId: detail.confirmation.batchRequestId, batch: result.batch, entries: entries.map((entry, i) => {
        const actual = result.entries.find(row => row.rowRequestId === entry.requestId);
        if (!actual) throw new Error("服务端缺少原UUID核实结果，不能自报成功。");
        const canonical = canonicalEntries.current.get(entry.requestId);
        if (!canonical || canonical.logicalRowId !== actual.logicalRowId || canonical.payload.channelId !== entry.payload.channelId) throw new Error("缺少完整原服务payload映射，不能补造CAS。");
        return { ...canonical, ...actual };
      }) });
      history.revision = result.history.revision;
      return confirmed.map((entry, i) => ({ ...entry, row: entries[i].row, ...(entry.status !== "success" && entries[i].error ? { error: entries[i].error } : {}) }));
    } finally { requests.current.delete(abort); }
  };
  const initialRecovery = (() => {
    if (!props.initialHistory?.confirmation || !sessionData) return undefined;
    const confirmation = props.initialHistory.confirmation;
    try { return { channelId: confirmation.batch.channelId, entries: recoveryEntries(confirmation), name: props.initialHistory.history.originalFile.fileName, sessionData,
      skippedRows: confirmation.excludedRows.filter(row => props.initialHistory?.selectedVersion?.rows.some(candidate => candidate.logicalRowId === row.logicalRowId)
        || row.sourceRefs?.some(ref => ref.sheetIndex === 0 && ref.rowNumber > 1)).length,
      uploadBatch: { requestId: confirmation.batchRequestId, id: confirmation.batch.id, batchCode: confirmation.batch.batchCode } }; }
    catch { return undefined; }
  })();
  const complete = () => {
    if (!current()) return;
    // One identity-isolated QueryClient covers global/channel/page inventory keys.
    // Cache refresh failures must never turn an acknowledged receipt into a retry.
    void Promise.allSettled([
      utils.channelInventory.listTeamMaterials.invalidate(),
      utils.channelInventory.listChannels.invalidate(),
      utils.channelInventory.listUploadBatches.invalidate(),
    ]);
    props.onComplete();
  };
  const viewResults = (entries: BatchEntry[]) => {
    if (!current()) return;
    if (!entries.length || entries.some(entry => entry.status !== "success")) { setMessage("仍有结果待确认，请继续原批次。"); return; }
    const channelId = completedSupplyChannel(entries, props.customerId);
    if (!channelId) { setMessage("成功回执渠道不一致，已阻止跳转，请核实原批次。"); return; }
    let location = supplyLocation(channelId, "materials");
    const batchId = (entries[0] as ManagedBatchEntry).uploadBatchId;
    if (Number.isSafeInteger(batchId) && batchId! > 0 && entries.every(entry => {
      if ((entry as ManagedBatchEntry).uploadBatchId !== batchId || entry.payload.channelId !== channelId || entry.receipt?.uploadBatchId !== batchId) return false;
      try { supplyReceipt(entry.receipt, props.customerId, channelId, batchId); return true; }
      catch { return false; }
    })) {
      const [path, search] = location.split("?");
      const params = new URLSearchParams(search); params.set("uploadBatchId", String(batchId));
      location = `${path}?${params.toString()}`;
    }
    // Close the real portal before navigating, never on the first successful row.
    complete(); props.onClose(); navigate(location);
  };
  if (!currentRef.current || invalidated) return null;
  const globalIssuesReady = Boolean(props.initialHistory?.confirmation) || (props.initialHistory?.selectedVersion?.issues ?? []).filter(issue => issue.rowId === null).every(issue => issue.resolved || Boolean(globalResolutions[issue.issueId]?.trim()));
  const customerSourceDisabledReason = context?.customer.archivedAt ? "该客户已归档，不能上传物料表。"
    : context && !businessIndustryCodeSchema.safeParse(context.customer.industryCode).success ? "客户缺少合法所属行业，请先在客户档案补全资料。"
    : context && !context.canUpload ? context.disabledReason || "当前账号没有客户供应上传权限。"
    : context?.channel && !context.channel.active ? "关联渠道已停用，请核实后再上传。"
    : context && !contextAllowed(context, false) ? "客户版本或关联渠道版本已变化，请核实原批次。"
    : chooseExisting && !confirmedExisting ? "请先明确确认所选渠道真实身份。"
    : settingUp ? "正在核验所选渠道，请稍候。"
    : sessionData?.history?.otherSheetCount && !sessionData.history.sourceScopeConfirmed ? "请先选择并确认本次导入的工作表范围。"
    : !globalIssuesReady ? `请解决全局问题：${(props.initialHistory?.selectedVersion?.issues ?? []).filter(issue => issue.rowId === null && !issue.resolved && !globalResolutions[issue.issueId]?.trim()).map(issue => issue.message).join("；")}` : "";
  const upload = context && sessionData ? <BatchUpload
    key={`${props.identity.key}:${props.customerId}`}
    dialogMode="content" dialogControlsRef={uploadControls}
    skipIssueRows
    initialExcludedRowCount={sessionData.history?.versionId ? sessionData.history.sourceExclusions?.length ?? 0 : 0}
    channels={context.channel ? [{ id: context.channel.id, name: context.customer.name,
      active: contextAllowed(context, false) && (!chooseExisting || confirmedExisting) && !settingUp && globalIssuesReady }] : []}
    channelTotal={context.channel ? 1 : 0} initialChannelId={context.channel?.id}
    customerSourceReady={contextAllowed(context, false) && (!chooseExisting || confirmedExisting) && !settingUp && (!sessionData.history?.otherSheetCount || sessionData.history.sourceScopeConfirmed) && globalIssuesReady}
    customerSourceDisabledReason={customerSourceDisabledReason}
    enterpriseId={props.identity.enterpriseId} actorUserId={props.identity.actorUserId}
    sourceLabel={context.customer.name} fixedSource
    renderParseEntry={controls => <CustomerParseUpload {...controls} persistOriginal={persistOriginal} isCurrent={current} />}
    onOriginalFilePersist={async file => {
      if (!current() || !frozen.current) throw new Error("客户上传会话已失效。");
      const attachment = standardAttachment.current;
      if (attachment?.file === file && attachment.sessionData.customerVersion !== frozen.current.customerVersion) throw new Error("客户版本已变化，不能复用原上传任务。");
      if (attachment?.file === file && attachment.rows) return { sessionData: frozen.current, rows: attachment.rows };
      const history = props.initialHistory && props.initialFile === file ? props.initialHistory.history : attachment && attachment.file === file ? attachment.history : await persistOriginal(file, "standard");
      if (!attachment || attachment.history.historyId !== history.historyId) standardAttachment.current = { history, sessionData: frozen.current!, file };
      const abort = controller();
      try {
        const detail = await request("读取原批次记录", abort, () => utils.client.channelInventory.customerUploadHistoryGet.query({ ...expected, historyId: history.historyId }, { signal: abort.signal }), 20_000);
        if (!current()) throw new Error("上传会话已变化。");
        const data = frozen.current!;
        if (!data.history || data.history.historyId !== history.historyId || detail.history.historyId !== history.historyId) throw new Error("原文件留档任务不匹配，不能猜测工作表来源。");
        // Archival is not a first-sheet selection. Exclusions are established
        // only by the explicit scope callback below, never by a default guess.
        data.history.sourceExclusions = [];
        data.history.otherSheetCount = Math.max(0, detail.originalSheets.length - 1);
        data.history.sourceScopeConfirmed = false;
        frozen.current = data; setSessionData({ ...data });
        standardAttachment.current = { history, sessionData: data, file };
        return { sessionData: data, rows: [] };
      } finally { requests.current.delete(abort); }
    }}
    multiSheet
    onSheetScopeSelected={async scope => {
      const attachment = standardAttachment.current, data = frozen.current;
      if (!current() || !attachment || !data?.history || attachment.history.historyId !== data.history.historyId
        || attachment.sessionData.customerVersion !== data.customerVersion) throw new Error("原文件会话已变化，不能复用其他文件的工作表范围。");
      const abort = controller();
      try {
        const detail = await request("读取原批次记录", abort, () => utils.client.channelInventory.customerUploadHistoryGet.query({ ...expected, historyId: attachment.history.historyId }, { signal: abort.signal }), 20_000);
        if (!current() || frozen.current !== data || standardAttachment.current !== attachment
          || detail.history.historyId !== data.history.historyId) throw new Error("原文件范围核验期间会话已变化。");
        const selected = new Set(scope.sheets.map(sheet => sheet.sheetIndex));
        if (!selected.size || selected.size !== scope.sheets.length || scope.sheets.some(sheet => !detail.originalSheets.some(original => original.sheetIndex === sheet.sheetIndex && original.sheetName === sheet.sheetName))) throw new Error("所选工作表与服务端原件证据不一致，不能猜测来源。");
        const selectedSheets = detail.originalSheets.filter(sheet => selected.has(sheet.sheetIndex));
        const scopeLabel = selectedSheets.map(sheet => sheet.sheetName).join("、");
        data.history.sourceExclusions = detail.originalSheets.flatMap(sheet => sheet.rows.filter(row => !selected.has(sheet.sheetIndex) || row.rowNumber === 1).map(row => ({
          logicalRowId: uuid(), reason: selected.has(sheet.sheetIndex) ? "所选工作表第1行为表头，不作为库存入库" : `员工明确选择导入范围【${scopeLabel}】：此工作表未选；完整原文件与原行证据仍保留`,
          sourceRefs: [{ sheetIndex: sheet.sheetIndex, sheetName: sheet.sheetName, rowNumber: row.rowNumber, originalRowHash: row.originalRowHash }],
        })));
        data.history.sourceScopeConfirmed = true;
        // Display rows are flattened; immutable metadata keeps actual sheet/row.
        let offset = 0;
        const rows = selectedSheets.flatMap(sheet => {
          const reviews = originalReview([sheet], "all").map(row => ({ row: row.row + offset, metadata: row }));
          offset += Math.max(1, ...sheet.rows.map(row => row.rowNumber)) - 1;
          return reviews;
        });
        frozen.current = data; setSessionData({ ...data });
        standardAttachment.current = { ...attachment, sessionData: data, rows };
        return { sessionData: data, rows };
      } finally { requests.current.delete(abort); }
    }}
    initialFile={props.initialFile}
    initialRows={!props.initialHistory?.confirmation && props.initialHistory?.selectedVersion ? resultReview(props.initialHistory.selectedVersion).filter(row => !sessionData.history?.sourceExclusions?.some(excluded => excluded.logicalRowId === row.logicalRowId)).map(row => ({ row: row.row, draft: row.draft, metadata: row })) : undefined}
    initialRecovery={initialRecovery}
    preparedEntries={() => prepared.current}
    reconcileQueue={reconcileQueue}
    cancelPendingRequests={() => requests.current.forEach(abort => abort.abort())}
    renderSingleEntry={controls => <CustomerSupplySingleEntry {...controls} isCurrent={current} />}
    renderConfirmationDetails={() => <>
      {sessionData.history?.sourceExclusions?.length && sessionData.history.versionId ? <details className="ci-dialog-note"><summary>已排除 {sessionData.history.sourceExclusions.length} 条</summary>{sessionData.history.sourceExclusions.map(row => <p key={row.logicalRowId}>{row.sourceRefs.map(ref => `${ref.sheetName} #${ref.rowNumber}`).join("；")}：{row.reason}</p>)}</details> : null}
      {props.initialHistory?.selectedVersion?.issues.filter(issue => issue.rowId === null).map(issue => <label className="ci-field" key={issue.issueId}><span>全局问题：{issue.message}</span><input aria-label={`核对全局问题${issue.issueId}`} maxLength={1000} disabled={sourceLocked || issue.resolved} value={issue.resolved ? issue.resolution ?? "" : globalResolutions[issue.issueId] ?? ""} placeholder="须明确填写人工解决说明；排除行不能代替" onChange={e => { const values = { ...globalResolutions, [issue.issueId]: e.target.value }; const data = { ...frozen.current!, history: { ...frozen.current!.history!, globalResolutions: Object.entries(values).filter(([, resolution]) => resolution.trim()).map(([issueId, resolution]) => ({ issueId, resolution })) } }; frozen.current = data; setSessionData(data); setGlobalResolutions(values); }} /></label>)}
      {sessionData.history?.sourceScopeConfirmed && !sessionData.history.versionId ? <p className="ci-dialog-note">已按明确选择的工作表范围核对；未选工作表及表头仅排除本次导入，完整原件仍保留。</p> : null}
    </>}
    sourceDetails={message || requestActivity ? <div className="customer-supply-details">
      {message ? <p className="ci-error" role="alert">{message}</p> : null}
      {requestActivity ? <p role="status">{requestActivity.stage} · 请求等待 {Math.max(0, Math.floor((requestClock - requestActivity.started) / 1000))} 秒</p> : null}
    </div> : null}
    storageKeySuffix={customerSupplySessionSuffix(props.identity, props.customerId)} sessionData={sessionData}
    validateSavedSession={(data, entries) => validSession(data, props.customerId, context.customer.version)
      && (!(data as SessionData).initialChannelId || ((data as SessionData).initialChannelId === context.channel?.id
        && (data as SessionData).initialChannelRevision === context.channel?.revision))
      && (!(data as SessionData).verifiedChannelRevision || !context.channel || (data as SessionData).verifiedChannelRevision === context.channel.revision)
      // Historical virtual queues have no proven batch association: never backfill them.
      && (!entries.length || entries.every(entry => Number.isSafeInteger((entry as BatchEntry & { uploadBatchId?: number }).uploadBatchId)
        && (entry as BatchEntry & { uploadBatchId?: number }).uploadBatchId! > 0 && entry.payload.channelId === context.channel?.id))
      && (!props.initialHistory || (data as SessionData).history?.historyId === props.initialHistory.history.historyId)
      && (!entries.some(entry => entry.status === "success") || (completedSupplyChannel(entries, props.customerId) !== null
        && context.channel?.id === completedSupplyChannel(entries, props.customerId)))}
    onRestoreSession={(data, entries, batch) => {
      if (!validSession(data, props.customerId, context.customer.version)) return;
      frozen.current = data; setSessionData(data); setSourceLocked(true);
      setGlobalResolutions(Object.fromEntries((data.history?.globalResolutions ?? []).map(issue => [issue.issueId, issue.resolution])));
      if (data.history && entries.length) {
        canonicalEntries.current = new Map(entries.map(entry => {
          const payload = canonicalConfirmationPayload(entry.payload);
          const existing = canonicalEntries.current.get(entry.requestId);
          if (existing) return [entry.requestId, existing];
          // Session queue supplements server persistence, never supplies a new UUID/CAS.
          return [entry.requestId, { rowRequestId: entry.requestId, rowId: "", logicalRowId: "", uploadBatchId: entry.uploadBatchId!, status: entry.status, payload }];
        }));
      }
      if (entries.length && batch?.id) uploadBatch.current = { channelId: entries[0].payload.channelId, id: batch.id };
      setChooseExisting(false); setConfirmedExisting(false);
    }}
    onClose={props.onClose} onDirtyChange={() => undefined}
    onBusyChange={busy => { if (busy) setSourceLocked(true); }}
    onLoadMoreChannels={() => undefined} loadingMoreChannels={false} isCurrent={current}
    receiptFromResult={response => supplyReceipt(response, props.customerId, uploadBatch.current?.channelId, uploadBatch.current?.id)}
    onCreateCustomerBatch={async (input, confirmation) => {
      try {
        const data = frozen.current;
        if (!Number.isSafeInteger(input.totalRows) || input.totalRows < 1 || input.totalRows > 1000
          || (confirmation && (confirmation.confirmedDrafts.length !== input.totalRows || !confirmation.confirmedDrafts.length)))
          throw new Error("没有有效行或导入数量无效，不能准备批次。");
        if (!current() || !data) throw new Error("客户或授权已变化，已停止上传。");
        if (chooseExisting && !confirmedExisting) throw new Error("请先明确确认所选渠道真实身份。");
        const fresh = await readContext();
        if (!current()) throw new Error("上传会话已变化。");
        if (!contextAllowed(fresh) || (data.initialChannelId && fresh.channel?.id !== data.initialChannelId)) {
          invalidate(); throw new Error("客户版本、渠道或上传权限已变化，已停止上传。");
        }
        if (data.sourceProfile?.existingChannelId) {
          const chosen = await verifyExisting(data.sourceProfile.existingChannelId);
          if (chosen.type !== data.sourceProfile.type || (data.verifiedChannelRevision !== undefined && chosen.revision !== data.verifiedChannelRevision)) throw new Error("所选渠道真实类型已变化，请核实原批次。");
        }
        if (!current()) throw new Error("上传会话已变化。");
        const abort = controller();
        try {
          let batch;
          const history = data.history;
          if (history && confirmation) {
            if (history.otherSheetCount && !history.sourceScopeConfirmed) throw new Error("请先明确选择本次导入的工作表范围，不能隐藏其他工作表。");
            if (confirmation.batchRequestId !== input.requestId) throw new Error("确认批次必须沿用原UUID。");
            const detail = await request("读取原批次记录", abort, () => utils.client.channelInventory.customerUploadHistoryGet.query({ ...expected, historyId: history.historyId }, { signal: abort.signal }), 20_000);
            if (!current() || !detail.history.capabilities.canConfirm) throw new Error("当前账号不能确认此任务，管理权限不代表可冒充上传者。");
            const toConfirmed = (row: CustomerConfirmRows["confirmedDrafts"][number]) => {
              const metadata = row.metadata as ReviewRow | undefined;
              if (!metadata?.sourceRefs.length || !isUUID(metadata.logicalRowId) || !isUUID(metadata.rowId)) throw new Error("缺少真实来源证据，不能按索引猜测。");
              const draft = normalizeDraft(row.draft);
              if (row.draft.currency !== "CNY" || validateDraft(draft).length) throw new Error("确认字段仍有错误或币种未明确为CNY。");
              return { logicalRowId: metadata.logicalRowId, rowId: metadata.rowId, rowRequestId: row.rowRequestId, sourceRefs: metadata.sourceRefs,
                fields: { partNumber: draft.partNumber, brand: draft.brand, qty: draft.qty === "" ? null : Number(draft.qty), price: draft.price || null, currency: "CNY", taxIncluded: draft.taxIncluded === "true" ? true : draft.taxIncluded === "false" ? false : null, dateCode: draft.dateCode || null, leadTime: draft.leadTime || null, note: draft.note || null } };
            };
            const profile = data.sourceProfile;
            if (profile && !SOURCE_TYPES.includes(profile.type)) throw new Error("客户来源真实类型无效。");
            // These reasons are operation facts, not invented human issue verification.
            const excludedRows = [...(history.sourceExclusions ?? []), ...confirmation.excludedRows.map(row => {
              const metadata = row.metadata as ReviewRow;
              if (!isUUID(metadata?.logicalRowId) || !metadata.sourceRefs?.length || !row.reason.trim() || row.reason.length > 1000)
                throw new Error("排除行缺少真实来源证据或操作记录。");
              return { logicalRowId: metadata.logicalRowId, reason: row.reason, sourceRefs: metadata.sourceRefs };
            })];
            const resolvedIssues = confirmationIssueResolutions(detail.selectedVersion, [...confirmation.confirmedDrafts, ...confirmation.excludedRows].map(row => row.metadata as ReviewRow), excludedRows, history.globalResolutions);
            const result = await request("确认原批次", abort, () => utils.client.channelInventory.customerUploadPrepareConfirmation.mutate({ ...expected, historyId: history.historyId, ...(history.versionId ? { versionId: history.versionId } : {}), expectedRevision: history.revision,
              requestId: history.prepareRequestId, batchRequestId: confirmation.batchRequestId, expectedCustomerVersion: data.customerVersion,
              ...(data.initialChannelId ? { expectedChannelId: data.initialChannelId } : {}), ...((data.initialChannelRevision ?? data.verifiedChannelRevision) ? { expectedChannelRevision: data.initialChannelRevision ?? data.verifiedChannelRevision } : {}), ...(profile ? { sourceProfile: profile } : {}),
              resolvedIssues, confirmedRows: confirmation.confirmedDrafts.map(toConfirmed), excludedRows }, { signal: abort.signal }), 45_000);
            if (!current()) throw new Error("确认结果待原身份核实，不会更换UUID。");
            // Display code is generated by the old batch service independently from its idempotency UUID.
            if (result.historyId !== history.historyId || !isUUID(result.batch.batchCode)) throw new Error("服务端批次任务身份或展示码无效。");
            canonicalEntries.current = new Map(result.entries.map(entry => [entry.rowRequestId, entry]));
            prepared.current = recoveryEntries({ confirmationId: result.confirmationId, batchRequestId: confirmation.batchRequestId, batch: result.batch, entries: result.entries });
            history.confirmationId = result.confirmationId; history.revision = result.revision;
            frozen.current = data; setSessionData({ ...data }); batch = result.batch;
          } else if (data.history && confirmation === undefined && input.fileName !== "单条手工录入") throw new Error("历史确认缺少冻结原UUID和候选行，不能另建正式批次。");
          else batch = await request("准备原批次", abort, () => utils.client.channelInventory.createCustomerUploadBatch.mutate({ ...expected,
            customerId: props.customerId, expectedCustomerVersion: data.customerVersion,
            ...(data.initialChannelId ? { expectedChannelId: data.initialChannelId } : {}),
            ...((data.initialChannelRevision ?? data.verifiedChannelRevision) === undefined ? {} : { expectedChannelRevision: data.initialChannelRevision ?? data.verifiedChannelRevision }),
            ...(data.sourceProfile ? { sourceProfile: data.sourceProfile } : {}), ...input }, { signal: abort.signal }), 45_000);
          if (!current()) throw new Error("上传会话已变化，批次待原请求确认。");
          if (batch.customerId !== props.customerId || !Number.isSafeInteger(batch.channelId) || batch.channelId <= 0
            || !Number.isSafeInteger(batch.id) || batch.id <= 0
            || (fresh.channel && batch.channelId !== fresh.channel.id)
            || (data.sourceProfile?.existingChannelId && batch.channelId !== data.sourceProfile.existingChannelId)
            || (uploadBatch.current && (uploadBatch.current.id !== batch.id || uploadBatch.current.channelId !== batch.channelId)))
            throw new Error("客户批次回执身份不匹配，请按原请求确认，不会新建批次。");
          uploadBatch.current = { channelId: batch.channelId, id: batch.id };
          return batch;
        } finally { requests.current.delete(abort); }
      } catch (error) { if (current()) props.onAuthorizationError(error); throw error; }
    }}
    onCreate={async (payload, requestId, uploadBatchId) => {
      try {
        const data = frozen.current;
        if (!current() || !data) throw new Error("客户或授权已变化，已停止上传。");
        if (uploadBatchId === undefined || uploadBatch.current?.id !== uploadBatchId || uploadBatch.current.channelId !== payload.channelId)
          throw new Error("真实上传批次尚未核验，已阻止无批次提交。");
        if (chooseExisting && !confirmedExisting) throw new Error("请先明确确认所选渠道真实身份。");
        const fresh = await readContext();
        if (!current()) throw new Error("上传会话已变化。");
        if (!contextAllowed(fresh) || fresh.channel?.id !== uploadBatch.current.channelId
          || (context.channel && fresh.channel?.id !== context.channel.id)) {
          invalidate(); throw new Error("客户版本、归档状态、渠道或上传权限已变化，已停止上传。");
        }
        if (data.sourceProfile?.existingChannelId) {
          const chosen = await verifyExisting(data.sourceProfile.existingChannelId);
          if (chosen.type !== data.sourceProfile.type || (data.verifiedChannelRevision !== undefined && chosen.revision !== data.verifiedChannelRevision)) throw new Error("所选渠道真实类型已变化，请核实原批次。");
        }
        if (!current()) throw new Error("上传会话已变化。");
        const abort = controller();
        try {
          const receipt = await request("保存当前物料", abort, () => utils.client.channelInventory.createCustomerMaterial.mutate(
            (() => {
              if (!data.history?.confirmationId) return customerMaterialInput(payload, requestId, props.identity, props.customerId, data.customerVersion, data.sourceProfile, uploadBatchId);
              const entry = canonicalEntries.current.get(requestId);
              if (!entry) throw new Error("原确认完整payload尚未核实，不能构造新CAS。");
              const canonical = canonicalConfirmationPayload(entry.payload);
              if (canonical.requestId !== requestId || canonical.customerId !== props.customerId || canonical.expectedCustomerVersion !== data.customerVersion || canonical.expectedEnterpriseId !== expected.expectedEnterpriseId || canonical.expectedActorUserId !== expected.expectedActorUserId || canonical.uploadBatchId !== uploadBatchId || canonical.channelId !== payload.channelId) throw new Error("服务端冻结payload/CAS身份不一致，已阻止重建。");
              const keys = ["partNumber", "brand", "qty", "price", "currency", "taxIncluded", "leadTime", "dateCode", "note"] as const;
              if (keys.some(key => canonical[key] !== payload[key])) throw new Error("队列字段与原服务payload不同，不允许unknown改写。");
              const { channelId, ...originalPayload } = canonical;
              return originalPayload;
            })(), { signal: abort.signal }), 45_000);
          if (!current()) throw new Error("上传会话已变化，结果待原请求确认。");
          const checked = supplyReceipt(receipt, props.customerId, uploadBatch.current.channelId, uploadBatchId);
          if (receiptsChannel.current && receiptsChannel.current !== checked.channelId) throw new Error("回执渠道身份不一致，请核实原请求。");
          receiptsChannel.current = checked.channelId;
          return receipt;
        } finally { requests.current.delete(abort); }
      } catch (error) { if (current()) props.onAuthorizationError(error); throw error; }
    }}
    onComplete={complete}
    onViewResults={viewResults}
  /> : null;
  const missingIndustry = context && !businessIndustryCodeSchema.safeParse(context.customer.industryCode).success;
  const disabledReason = context?.customer.archivedAt ? "该客户已归档，不能上传物料表。"
    : missingIndustry ? "客户缺少合法所属行业，请先在客户档案补全资料。"
    : context && !context.canUpload ? context.disabledReason || "当前账号没有客户供应上传权限。"
    : context?.channel && !context.channel.active ? "关联渠道已停用，请核实后再上传。" : "";
  const close = () => { if (uploadControls.current) uploadControls.current.close(); else props.onClose(); };
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="ci-dialog ci-batch-dialog customer-supply-dialog" style={{ ...batchUploadDialogStyle,
      width: fullscreen ? "100vw" : "min(90vw, calc(100vw - 24px))", maxWidth: fullscreen ? "100vw" : "90vw",
      height: fullscreen ? "100dvh" : "85dvh", maxHeight: fullscreen ? "100dvh" : "85dvh", borderRadius: fullscreen ? 0 : undefined }}
      data-testid={upload ? "channel-inventory-batch-dialog" : "customer-supply-loading-dialog"}
      aria-describedby={undefined} onEscapeKeyDown={event => uploadControls.current?.onEscapeKeyDown(event)}
      onPointerDownOutside={event => event.preventDefault()}>
      <DialogHeader style={{ flex: "0 0 auto", display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingRight: 28 }}><DialogTitle>上传客户物料</DialogTitle><button type="button" className="ci-inline-link" onClick={() => setFullscreen(value => !value)}>{fullscreen ? "退出全屏" : "全屏"}</button></DialogHeader>
      {upload ?? <>
        <div className="customer-supply-loading-body">
          {!context && !message ? <p role="status">正在核验上传权限…{requestActivity ? ` 请求等待 ${Math.max(0, Math.floor((requestClock - requestActivity.started) / 1000))} 秒` : ""}</p> : null}
          {context ? <p className="customer-supply-profile">{context.customer.name} · {getBusinessIndustryLabel(context.customer.industryCode)}</p> : null}
          {disabledReason ? <p className="ci-error" role="alert">{disabledReason}{missingIndustry ? <button type="button" className="ci-inline-link" onClick={() => { props.onClose(); navigate(`/customers/${props.customerId}`); }}>补全客户档案</button> : null}</p> : null}
          {message ? <p className="ci-error" role="alert">{message}</p> : null}
        </div>
        <div className="ci-dialog-footer ci-batch-footer"><Button type="button" variant="outline" className="ci-button" onClick={props.onClose}>取消</Button>
          {message || disabledReason ? <Button type="button" className="ci-button" onClick={() => setContextRevision(value => value + 1)}>重试核验</Button> : null}
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
