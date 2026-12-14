import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const directory = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(directory, "manifest.json"), "utf8"));
const oldBytes = fs.readFileSync(manifest.oldRuntimePath);
const candidatePath = process.env.RUNTIME_FILE ?? path.join(directory, manifest.candidateFile);
const candidateBytes = fs.readFileSync(candidatePath);
const sha256 = value => createHash("sha256").update(value).digest("hex");

// Extract only the real function body; never import or execute the runtime module,
// which could initialize service clients. fail2 is the sole external dependency.
function extractUnionItems(text) {
  const marker = "function unionItems(proven) {\n";
  assert.equal(text.split(marker).length - 1, 1, "Exactly one unionItems declaration required");
  const start = text.indexOf(marker);
  const end = text.indexOf("\nasync function prove(entries, inputFor) {", start);
  assert.ok(end > start, "Expected exact prove boundary");
  const body = text.slice(start, end);
  assert.ok(body.endsWith("\n}"));
  return { start, end, body };
}
const oldText = oldBytes.toString("utf8");
const candidateText = candidateBytes.toString("utf8");
const before = extractUnionItems(oldText);
const after = extractUnionItems(candidateText);
function evaluate(body) {
  return vm.runInNewContext(`${body}\nunionItems;`, {
    fail2() { throw new Error("ADMIN_NEW_INFORMATION_SOURCE_UNAVAILABLE"); },
  }, { timeout: 1000 });
}
const originalUnionItems = evaluate(before.body);
const unionItems = evaluate(after.body);
const run = (fn, proven) => structuredClone(fn(proven));
const fact = (id = "order:90185", extra = {}) => ({
  id, version: "cancel:2026-12-13T01:00:00.000Z", occurredAt: "2026-12-13T01:00:00.000Z",
  actorKey: "front:458902", historical: false, countKey: id, children: ["mall"], ...extra,
});
const proven = (sourceKind, rows) => ({ entry: { sourceKind }, facts: { items: rows } });
const withoutChildren = rows => rows.map(({ children, ...metadata }) => metadata);
const freeze = value => {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

// These tests evaluate extracted candidate code, not a handwritten helper clone.
test("local old runtime and candidate full-file hashes match recorded provenance", () => {
  assert.equal(sha256(oldBytes), manifest.oldRuntimeSha256);
  assert.equal(sha256(candidateBytes), manifest.candidateSha256);
  assert.equal(candidateBytes.length, manifest.candidateBytes);
  assert.equal(sha256(before.body), manifest.oldFunction.sha256);
  assert.equal(sha256(after.body), manifest.newFunction.sha256);
});

test("only the exact three unionItems edits exist; all other runtime bytes are identical", () => {
  assert.equal(candidateText.slice(0, after.start), oldText.slice(0, before.start));
  assert.equal(candidateText.slice(after.end), oldText.slice(before.end));
  const expected = before.body
    .replace("for (const { facts } of proven) {", "for (const { entry, facts } of proven) {")
    .replace("      union.set(key, {", "      const children = (row.children ?? []).map((child) =>\n        entry.sourceKind === \"nativeOrders\" && child === \"mall\" ? \"platform\" : child);\n      union.set(key, {")
    .replace("...row.children ?? []", "...children");
  assert.equal(after.body, expected);
});

test("native-only cancellation routes to platform with physical metadata unchanged", () => {
  const row = fact();
  const input = [proven("nativeOrders", [row])];
  const actual = run(unionItems, input);
  assert.deepEqual(actual, [{ ...row, children: ["platform"] }]);
  assert.deepEqual(withoutChildren(actual), withoutChildren(run(originalUnionItems, input)));
});

test("seller-only cancellation stays mall", () => {
  const row = fact();
  const input = [proven("sellerOrders", [row])];
  assert.deepEqual(run(unionItems, input), [row]);
  assert.deepEqual(run(unionItems, input), run(originalUnionItems, input));
});

test("common native/seller order merges to both labels once in either source order", () => {
  const row = fact();
  const input = [proven("nativeOrders", [row, row]), proven("sellerOrders", [row]), proven("sellerOrders", [row])];
  const expected = [{ ...row, children: ["mall", "platform"] }];
  assert.deepEqual(run(unionItems, input), expected);
  assert.deepEqual(run(unionItems, [...input].reverse()), expected);
});

test("business CRM sales stays business and non-native mall labels are untouched", () => {
  const sale = fact("crm-sales:90185", { children: ["business"] });
  assert.deepEqual(run(unionItems, [proven("crmSales", [sale])]), [sale]);
  for (const sourceKind of ["crmSales", "business", "nativeMall", "sellerOrders"]) {
    const input = [proven(sourceKind, [fact()])];
    assert.deepEqual(run(unionItems, input), run(originalUnionItems, input));
  }
});

test("other children survive; absent mall does not invent platform", () => {
  const rows = [
    fact("order:1", { children: ["mall", "business", "outbound", "platform"] }),
    fact("order:2", { children: ["outbound"] }),
    fact("order:3", { children: undefined }),
  ];
  assert.deepEqual(run(unionItems, [proven("nativeOrders", rows)]).map(row => row.children), [
    ["business", "outbound", "platform"], ["outbound"], [],
  ]);
});

test("physical id/version dedup, ordering, and physical/snapshot item hashes are unchanged", () => {
  const row = fact();
  const input = [
    proven("nativeOrders", [row, fact("order:2"), row, { ...row, version: "created:earlier" }]),
    proven("sellerOrders", [row]),
    proven("crmSales", [fact("crm-sales:90185", { children: ["business"] })]),
  ];
  const oldRows = run(originalUnionItems, input);
  const newRows = run(unionItems, input);
  assert.equal(newRows.length, 4);
  assert.deepEqual(withoutChildren(newRows), withoutChildren(oldRows));
  // This is the exact runtime list snapshot's items projection. Its surrounding
  // scope/generation/source-snapshot hashing code is byte-identical (test above).
  assert.equal(sha256(JSON.stringify(newRows.map(row => [row.id, row.version]))),
    sha256(JSON.stringify(oldRows.map(row => [row.id, row.version]))));
  assert.equal(sha256(JSON.stringify(withoutChildren(newRows))), sha256(JSON.stringify(withoutChildren(oldRows))));
});

test("immutable alias conflicts still fail closed for every protected metadata field", () => {
  const row = fact();
  for (const [field, value] of [["occurredAt", "2026-12-13T02:00:00.000Z"], ["actorKey", "admin:7"], ["historical", true], ["countKey", "order:other"]]) {
    const input = [proven("nativeOrders", [row]), proven("sellerOrders", [{ ...row, [field]: value }])];
    assert.throws(() => unionItems(input), /ADMIN_NEW_INFORMATION_SOURCE_UNAVAILABLE/);
    assert.throws(() => originalUnionItems(input), /ADMIN_NEW_INFORMATION_SOURCE_UNAVAILABLE/);
  }
});

test("frozen source entries/facts are never mutated", () => {
  const row = fact();
  const input = freeze([proven("nativeOrders", [row]), proven("sellerOrders", [row])]);
  const snapshot = JSON.stringify(input);
  assert.deepEqual(run(unionItems, input)[0].children, ["mall", "platform"]);
  assert.equal(JSON.stringify(input), snapshot);
});

test("candidate adds no credential literals", () => {
  const patterns = [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /(?:AKIA|ASIA)[A-Z0-9]{16}/,
    /\b(?:sk_live_|sk_test_|ghp_|github_pat_)[A-Za-z0-9_]{12,}/,
    /(?:mysql|postgres(?:ql)?|mongodb(?:\+srv)?):\/\/[^\s'"`]*:[^\s'"`]*@/,
    /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/,
  ];
  for (const pattern of patterns) assert.equal(pattern.test(candidateText), false, "Credential-pattern review required");
});
