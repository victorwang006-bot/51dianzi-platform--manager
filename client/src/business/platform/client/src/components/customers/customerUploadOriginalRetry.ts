// Keep the native factory/WeakSet and both historical functions unchanged.
// Its UI consumer uses this brand to allow choosing another original; it must
// not be used as proof of inventory state or of a file's server persistence.
const releasedOriginalRejections = new WeakSet<object>();

export function __customerUploadRetry20261119_originalNotSavedAfterRelease(error: { message: string }): Error {
  const released = new Error(error.message);
  releasedOriginalRejections.add(released);
  return released;
}

export function __customerUploadRetry20261119_isReleasedOriginalRejection(error: unknown): boolean {
  return typeof error === "object" && error !== null && releasedOriginalRejections.has(error);
}

// Unknown archival outcomes remain recoverable per file, so file selection is
// safe without asserting that the old request was rejected or releasing its
// lock. Delegate branding to the native factory for leaf-bundle compatibility.
const isolatedOriginalFailures = new WeakSet<object>();
export function originalFileSelectionAfterIsolation(error: unknown): Error {
  if (__customerUploadRetry20261119_isReleasedOriginalRejection(error)) return error as Error;
  const message = error instanceof Error ? error.message : "原文件留档结果待确认。";
  const isolated = __customerUploadRetry20261119_originalNotSavedAfterRelease({ message: `${message}\n此步骤仅保存原文件，不是正式确认入库。已存在的恢复记录与UUID保留；可选不同文件另行留档。回选原文件须核验原记录，并沿用原UUID恢复。` });
  isolatedOriginalFailures.add(isolated);
  return isolated;
}
export function originalFileRetryState(error: unknown): "not-saved" | "isolated" | null {
  if (!__customerUploadRetry20261119_isReleasedOriginalRejection(error)) return null;
  return isolatedOriginalFailures.has(error as object) ? "isolated" : "not-saved";
}
