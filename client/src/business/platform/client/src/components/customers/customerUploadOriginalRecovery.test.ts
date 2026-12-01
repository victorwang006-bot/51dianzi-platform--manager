// @vitest-environment jsdom
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOriginalRecovery, originalRecoveryKey, type OriginalLock } from "./customerUploadOriginalRecovery";

const globalKey = "customer-upload-original:enterprise:actor:customer";
const oldFile = { hash: "a".repeat(64), mode: "parse" as const, fileName: "old.xlsx", customerVersion: 4 };
const newFile = { ...oldFile, hash: "b".repeat(64), fileName: "clean.xlsx" };
const record = (): OriginalLock => ({ ...oldFile, requestId: randomUUID() });
const store = () => createOriginalRecovery(sessionStorage, globalKey, randomUUID);
beforeEach(() => sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("original archival recovery migration", () => {
  it("copies legacy bytes and verifies the local write before removing global, reusing UUID", () => {
    const lock = record(); const raw = ` ${JSON.stringify(lock)}`; const localKey = originalRecoveryKey(globalKey, lock);
    sessionStorage.setItem(globalKey, raw);
    const nativeRemove = Storage.prototype.removeItem;
    const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function(this: Storage, key) {
      expect(key).toBe(globalKey); expect(this.getItem(localKey)).toBe(raw);
      nativeRemove.call(this, key);
    });
    const snapshot = store().acquire(oldFile, () => true);
    expect(snapshot.key).toBe(localKey); expect(snapshot.raw).toBe(raw); expect(snapshot.lock.requestId).toBe(lock.requestId);
    expect(remove).toHaveBeenCalledOnce(); expect(sessionStorage.getItem(globalKey)).toBeNull();
  });
  it.each(["silent", "throws", "foreign"])("does not delete legacy after %s migration write, but permits another file", kind => {
    const lock = record(); const raw = JSON.stringify(lock); const localKey = originalRecoveryKey(globalKey, lock);
    sessionStorage.setItem(globalKey, raw); const nativeSet = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function(this: Storage, key, value) {
      if (key !== localKey) { nativeSet.call(this, key, value); return; }
      if (kind === "throws") throw new Error("migration denied");
      if (kind === "foreign") nativeSet.call(this, key, JSON.stringify({ ...lock, requestId: randomUUID() }));
    });
    const remove = vi.spyOn(Storage.prototype, "removeItem"); const recovery = store();
    expect(() => recovery.acquire(oldFile, () => true)).toThrow(); expect(remove).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(globalKey)).toBe(raw);
    const next = recovery.acquire(newFile, () => true);
    expect(next.lock.requestId).not.toBe(lock.requestId); expect(sessionStorage.getItem(next.key)).toBe(next.raw);
    expect(sessionStorage.getItem(globalKey)).toBe(raw); expect(remove).not.toHaveBeenCalled();
  });
  it.each(["silent", "throws", "replacement"])("retains durable legacy/local copies after %s global cleanup, without blocking other files", kind => {
    const lock = record(); const raw = JSON.stringify(lock); const foreign = JSON.stringify({ ...lock, requestId: randomUUID() });
    const localKey = originalRecoveryKey(globalKey, lock); sessionStorage.setItem(globalKey, raw);
    const nativeRemove = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function(this: Storage, key) {
      if (key !== globalKey) { nativeRemove.call(this, key); return; }
      if (kind === "throws") throw new Error("cleanup denied");
      if (kind === "replacement") this.setItem(key, foreign);
    });
    const recovery = store(); const next = recovery.acquire(newFile, () => true);
    expect(sessionStorage.getItem(localKey)).toBe(raw); expect(sessionStorage.getItem(globalKey)).toBe(kind === "replacement" ? foreign : raw);
    expect(sessionStorage.getItem(next.key)).toBe(next.raw);
    expect(() => recovery.acquire(oldFile, () => true)).toThrow();
  });
  it("never overwrites conflicting local/global UUIDs for the old file", () => {
    const lock = record(); const raw = JSON.stringify(lock); const foreign = JSON.stringify({ ...lock, requestId: randomUUID() });
    const localKey = originalRecoveryKey(globalKey, lock); sessionStorage.setItem(globalKey, raw); sessionStorage.setItem(localKey, foreign);
    const recovery = store(); const set = vi.spyOn(Storage.prototype, "setItem"); const remove = vi.spyOn(Storage.prototype, "removeItem");
    expect(() => recovery.acquire(oldFile, () => true)).toThrow("冲突"); expect(set).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
    const next = recovery.acquire(newFile, () => true); expect(next.lock.requestId).not.toBe(lock.requestId);
    expect(sessionStorage.getItem(globalKey)).toBe(raw); expect(sessionStorage.getItem(localKey)).toBe(foreign);
  });
  it("does not remove a changed global record after the local write", () => {
    const lock = record(); const raw = JSON.stringify(lock); const changed = "{foreign-global"; const localKey = originalRecoveryKey(globalKey, lock);
    sessionStorage.setItem(globalKey, raw); const nativeSet = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function(this: Storage, key, value) {
      nativeSet.call(this, key, value); if (key === localKey) nativeSet.call(this, globalKey, changed);
    });
    const remove = vi.spyOn(Storage.prototype, "removeItem"); const recovery = store();
    expect(() => recovery.acquire(oldFile, () => true)).toThrow(); expect(remove).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(globalKey)).toBe(changed); expect(sessionStorage.getItem(localKey)).toBe(raw);
    recovery.acquire(newFile, () => true); expect(sessionStorage.getItem(globalKey)).toBe(changed);
    expect(recovery.acquire(oldFile, () => true).lock.requestId).toBe(lock.requestId);
  });
  it("does not remove legacy if local read-back changes before the CAS", () => {
    const lock = record(); const raw = JSON.stringify(lock); const localKey = originalRecoveryKey(globalKey, lock);
    sessionStorage.setItem(globalKey, raw); const nativeGet = Storage.prototype.getItem; const nativeSet = Storage.prototype.setItem;
    let localReads = 0;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function(this: Storage, key) {
      const value = nativeGet.call(this, key);
      if (key === localKey && ++localReads === 3) { nativeSet.call(this, key, "{foreign-local"); return "{foreign-local"; }
      return value;
    });
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    expect(() => store().acquire(oldFile, () => true)).toThrow(); expect(remove).not.toHaveBeenCalled(); expect(sessionStorage.getItem(globalKey)).toBe(raw);
  });
  it("identity loss during migration prevents deletion and API-ready acquisition", () => {
    const lock = record(); const raw = JSON.stringify(lock); const localKey = originalRecoveryKey(globalKey, lock);
    sessionStorage.setItem(globalKey, raw); const nativeSet = Storage.prototype.setItem; let current = true;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function(this: Storage, key, value) {
      nativeSet.call(this, key, value); if (key === localKey) current = false;
    });
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    expect(() => store().acquire(newFile, () => current)).toThrow("身份"); expect(remove).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(globalKey)).toBe(raw); expect(sessionStorage.getItem(localKey)).toBe(raw);
  });
  it.each(["{", JSON.stringify({ ...oldFile, requestId: "invalid" }), JSON.stringify({ ...record(), fileName: "\ud800" })])("preserves malformed global %s but never treats it as an all-file lock", raw => {
    sessionStorage.setItem(globalKey, raw); const remove = vi.spyOn(Storage.prototype, "removeItem");
    const next = store().acquire(newFile, () => true); expect(sessionStorage.getItem(next.key)).toBe(next.raw);
    expect(sessionStorage.getItem(globalKey)).toBe(raw); expect(remove).not.toHaveBeenCalled();
  });
  it("partitions keys by customer version while preserving both recovery UUIDs", () => {
    const recovery = store(); const first = recovery.acquire(oldFile, () => true); const later = recovery.acquire({ ...oldFile, customerVersion: 5 }, () => true);
    expect(first.key).not.toBe(later.key); expect(first.lock.requestId).not.toBe(later.lock.requestId);
    expect(recovery.acquire(oldFile, () => true).lock.requestId).toBe(first.lock.requestId);
    expect(sessionStorage.getItem(first.key)).toBe(first.raw); expect(sessionStorage.getItem(later.key)).toBe(later.raw);
  });
});
