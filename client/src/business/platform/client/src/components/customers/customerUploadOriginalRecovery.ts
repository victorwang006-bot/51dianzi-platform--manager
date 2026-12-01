export type OriginalFileIdentity = { hash: string; mode: "standard" | "parse"; fileName: string; customerVersion: number };
export type OriginalLock = OriginalFileIdentity & { requestId: string };
export type OriginalSnapshot = { key: string; raw: string; lock: OriginalLock };

// Filename is also immutable server payload. Renaming identical bytes is a
// different request; coming back to the same bytes/name/mode/version is not.
export function originalRecoveryKey(legacyKey: string, file: OriginalFileIdentity): string {
  return `${legacyKey}:file:${file.customerVersion}:${file.mode}:${file.hash}:${encodeURIComponent(file.fileName)}`;
}
function decode(raw: string): OriginalLock {
  const lock = JSON.parse(raw) as OriginalLock;
  if (!lock || typeof lock !== "object" || typeof lock.requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(lock.requestId) || typeof lock.hash !== "string" || !/^[0-9a-f]{64}$/.test(lock.hash)
    || !["standard", "parse"].includes(lock.mode) || typeof lock.fileName !== "string" || !lock.fileName.trim()
    || !Number.isSafeInteger(lock.customerVersion) || lock.customerVersion < 0) throw new Error("原文件恢复记录无效，请保留记录并核实原请求；此文件不能重建上传。");
  return lock;
}
function sameFile(a: OriginalFileIdentity, b: OriginalFileIdentity): boolean {
  return a.hash === b.hash && a.mode === b.mode && a.fileName === b.fileName && a.customerVersion === b.customerVersion;
}
function sameSnapshot(a: OriginalSnapshot, b: OriginalSnapshot): boolean {
  return a.key === b.key && a.raw === b.raw && a.lock.requestId === b.lock.requestId && sameFile(a.lock, b.lock);
}

// This store protects ORIGINAL ARCHIVAL ONLY. It never owns inventory queues,
// confirmation/batch locks or their UUID/CAS. A bad/foreign record blocks its
// own file, not every future original uploaded by this customer.
export function createOriginalRecovery(storage: Storage, legacyKey: string, newRequestId: () => string) {
  const held = new Map<string, OriginalSnapshot>();
  const read = (key: string): OriginalSnapshot | null => {
    const raw = storage.getItem(key);
    return raw === null ? null : { key, raw, lock: decode(raw) };
  };
  const assertCurrent = (current: () => boolean) => {
    if (!current()) throw new Error("当前身份或客户版本已变化。");
  };
  const migrate = (targetKey: string, current: () => boolean) => {
    const raw = storage.getItem(legacyKey);
    if (raw === null) return;
    let lock: OriginalLock;
    let key: string;
    // A malformed global record has no proven file identity. Keep it verbatim
    // for investigation, but do not promote it to a permanent all-file lock.
    try { lock = decode(raw); key = originalRecoveryKey(legacyKey, lock); } catch { return; }
    try {
      assertCurrent(current);
      const local = storage.getItem(key);
      // Conflicting local/global UUIDs must both survive. Only that file is
      // blocked; unrelated originals remain independently recoverable.
      if (local !== null && local !== raw) throw new Error("原文件局部与旧恢复记录冲突，请核实原UUID，不能重建此文件上传。");
      if (local === null) {
        if (storage.getItem(legacyKey) !== raw) throw new Error("旧原文件恢复记录已变化。");
        assertCurrent(current);
        storage.setItem(key, raw);
      }
      if (storage.getItem(key) !== raw) throw new Error("无法确认旧原文件恢复记录已迁移保存。");
      assertCurrent(current);
      // Never delete first. Exact local read-back AND exact legacy CAS are
      // required. If legacy removal fails, keeping both copies is safe.
      if (storage.getItem(legacyKey) === raw && storage.getItem(key) === raw && current()) {
        storage.removeItem(legacyKey);
      }
      const remaining = storage.getItem(legacyKey);
      if (remaining !== null && key === targetKey) throw new Error("旧原文件恢复记录未能安全迁移，请保留原UUID并核实。");
    } catch (error) {
      // Migration failure must not destroy the global record nor block a
      // different file. That different file still needs its own verified write.
      if (key === targetKey || !current()) throw error;
    }
  };
  return {
    acquire(file: OriginalFileIdentity, current: () => boolean): OriginalSnapshot {
      const key = originalRecoveryKey(legacyKey, file);
      assertCurrent(current);
      migrate(key, current);
      assertCurrent(current);
      const previous = held.get(key);
      const stored = read(key);
      if (stored) {
        if (!sameFile(stored.lock, file) || (previous && !sameSnapshot(previous, stored))) throw new Error("原文件恢复锁已变化，不能重建此文件上传。");
        held.set(key, stored);
        return stored;
      }
      if (previous) throw new Error("原文件恢复锁无法确认，请保留原UUID并核实服务端历史，不能重建此文件上传。");
      const lock = { ...file, requestId: newRequestId() };
      const snapshot = { key, lock, raw: JSON.stringify(lock) };
      // Even a denied, dropped or foreign-replaced write cannot make us mint
      // another UUID for this file during the same session.
      held.set(key, snapshot);
      assertCurrent(current);
      storage.setItem(key, snapshot.raw);
      const saved = read(key);
      if (!saved || !sameSnapshot(snapshot, saved)) throw new Error("无法确认原文件恢复记录已保存，已阻止提交。");
      assertCurrent(current);
      return snapshot;
    },
    release(snapshot: OriginalSnapshot, ownsRequest: () => boolean): boolean {
      try {
        if (!ownsRequest()) return false;
        const stored = read(snapshot.key);
        if (!stored || !sameSnapshot(snapshot, stored) || !ownsRequest()) return false;
        storage.removeItem(snapshot.key);
        if (storage.getItem(snapshot.key) !== null || !ownsRequest()) return false;
        // A late operation cannot clear another operation's in-memory UUID.
        if (held.get(snapshot.key) === snapshot) held.delete(snapshot.key);
        return true;
      } catch { return false; }
    },
  };
}
