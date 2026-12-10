#!/usr/bin/env node
/**
 * Release: inbound-bulk-cleanup-20261210
 * Strictly builds on top of live sales-orders-cancel-any-20261210 baseline:
 *   - Passes top-level modal buyer (`form.buyerUserId`) into BulkInboundForm (`go`)
 *   - Removes per-row `采购员` column, mapping field, and buyer import error in BulkInboundForm;
 *     every imported/manual row automatically inherits the top-level selected buyer (or default buyer)
 *   - Removes the `工作表` dropdown row below `2. 本批设置` (continues auto-reading first sheet)
 *   - Leaves BusinessSalesOrdersPage and front/dist/index.js 100% untouched
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const BASELINE_DIR = process.env.R7_BASELINE_DIR || "/tmp/r7-live-baseline";
const OUT_DIR = process.env.R7_OUT_DIR || "/tmp/inbound-bulk-cleanup-20261210";
const RELEASE_DIR = path.dirname(new URL(import.meta.url).pathname);

const EXPECTED_BASE_BWP_NAME = "BusinessWorkbenchPage-sales-cancel-20261210-5e71006c6dcb59f41fc6a2e8.js";
const EXPECTED_BASE_BWP_SHA = "5e71006c6dcb59f41fc6a2e8fcf309fd42364970c25202bd06805e84f4b73a6e";
const EXPECTED_BASE_HTML_SHA = "7edc85fe966ba4e07489279519648dd1addb87dc482670d3c5cec2ccad1901f4";

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function replaceExactOnce(src, needle, replacement, label) {
  const parts = src.split(needle);
  if (parts.length !== 2) {
    throw new Error(`Anchor [${label}] expected 1 occurrence, found ${parts.length - 1}`);
  }
  return parts[0] + replacement + parts[1];
}

const baseBwpBuf = fs.readFileSync(path.join(BASELINE_DIR, EXPECTED_BASE_BWP_NAME));
const baseHtmlBuf = fs.readFileSync(path.join(BASELINE_DIR, "admin-index.html"));

if (sha256(baseBwpBuf) !== EXPECTED_BASE_BWP_SHA) {
  throw new Error(`Baseline BWP SHA mismatch: got ${sha256(baseBwpBuf)}`);
}
if (sha256(baseHtmlBuf) !== EXPECTED_BASE_HTML_SHA) {
  throw new Error(`Baseline HTML SHA mismatch: got ${sha256(baseHtmlBuf)}`);
}

let bwp = baseBwpBuf.toString("utf8");

// 1. Pass defaultBuyerUserId: form.buyerUserId from InboundManagement into BulkInboundForm (`go`)
bwp = replaceExactOnce(
  bwp,
  `                        buyerScope, buyerError, onRetryBuyers: () => buyersQuery.refetch(), buyerRetrying: buyersQuery.isFetching,`,
  `                        buyerScope, defaultBuyerUserId: form.buyerUserId, buyerError, onRetryBuyers: () => buyersQuery.refetch(), buyerRetrying: buyersQuery.isFetching,`,
  "pass-default-buyer-user-id",
);

// 2. Accept defaultBuyerUserId in function go(...)
bwp = replaceExactOnce(
  bwp,
  `              buyerScope: y,
              buyerError: S = "",`,
  `              buyerScope: y,
              defaultBuyerUserId: __r7BuyerId = "",
              buyerError: S = "",`,
  "go-prop-default-buyer",
);

// 3. Initial mapping state clears operator so Excel column never collides with hidden operator field
bwp = replaceExactOnce(
  bwp,
  `                [O, ge] = (0, F.useState)(() => Zt([])),`,
  `                [O, ge] = (0, F.useState)(() => ({ ...Zt([]), operator: null })),`,
  "go-init-mapping",
);

// 4. Resolve batchBuyer from top-level selected buyer (or default buyer) and bind responseFence
bwp = replaceExactOnce(
  bwp,
  `                cn = Kn.inbound.bulkCreate.useMutation(),
                i = pt !== "idle" || P,
                B = Qn({
                  ownerScope: n,
                  responseFence: \`\${s}:\${et}:\${JSON.stringify(y)}:\${JSON.stringify(q.map((o) => o.buyerUserId))}\`,`,
  `                cn = Kn.inbound.bulkCreate.useMutation(),
                __r7BatchBuyer = (0, F.useMemo)(() => Gt(y, __r7BuyerId) ?? Xr(y), [y, __r7BuyerId]),
                i = pt !== "idle" || P,
                B = Qn({
                  ownerScope: n,
                  responseFence: \`\${s}:\${et}:\${JSON.stringify(y)}:\${__r7BatchBuyer?.userId ?? ""}\`,`,
  "go-batch-buyer-and-fence",
);

// 5. Include __r7BatchBuyer in snapshot (`ce`)
bwp = replaceExactOnce(
  bwp,
  `                    drafts: q,
                    buyerScope: y,
                    documents: Oe(B.documents),`,
  `                    drafts: q,
                    buyerScope: y,
                    batchBuyerId: __r7BatchBuyer?.userId ?? null,
                    documents: Oe(B.documents),`,
  "go-snapshot-buyer",
);

// 6. Clear operator in all three suggestInboundBulkMapping (`Zt(...)`) calls inside `go`
bwp = replaceExactOnce(
  bwp,
  `                    Ee(!0),
                    ge(Zt(o.headers)),
                    Y([]),`,
  `                    Ee(!0),
                    ge({ ...Zt(o.headers), operator: null }),
                    Y([]),`,
  "go-mapping-mn",
);
bwp = replaceExactOnce(
  bwp,
  `                    Ee(!0),
                    ge(Zt(gt)),
                    Y([]),`,
  `                    Ee(!0),
                    ge({ ...Zt(gt), operator: null }),
                    Y([]),`,
  "go-mapping-pn",
);
bwp = replaceExactOnce(
  bwp,
  `                        ge(Zt(o.headers)),
                        Y([]),
                        ye({}),`,
  `                        ge({ ...Zt(o.headers), operator: null }),
                        Y([]),
                        ye({}),`,
  "go-mapping-kt",
);

// 7. In buildPreview (`qe`), assign every row the top-level batch buyer with zero per-row buyer errors
bwp = replaceExactOnce(
  bwp,
  `                  let c = o.map((k) => qr(k, y));
                  (Y(c),
                    Ee(!1),
                    ye(
                      Object.fromEntries(
                        c
                          .filter((k) => k.buyerImportError)
                          .map((k) => [
                            $t(k.rowKey, "operator"),
                            k.buyerImportError,
                          ]),
                      ),
                    ),
                    ne(""));`,
  `                  let c = o.map((k) => ({
                    ...k,
                    buyerUserId: __r7BatchBuyer ? String(__r7BatchBuyer.userId) : "",
                    operator: __r7BatchBuyer?.name ?? "",
                    buyerImportError: void 0,
                  }));
                  (Y(c), Ee(!1), ye({}), ne(""));`,
  "go-build-preview-buyer",
);

// 8. In addManualRow (`nt`), inherit __r7BatchBuyer
bwp = replaceExactOnce(
  bwp,
  `                        ...(h?.rows.map((k, z) => z + 2) ?? [1]),
                      ) + 1,
                    c = Xr(y);`,
  `                        ...(h?.rows.map((k, z) => z + 2) ?? [1]),
                      ) + 1,
                    c = __r7BatchBuyer;`,
  "go-manual-row-buyer",
);

// 9. In validateDrafts (`Pt`), validate __r7BatchBuyer once and attach to all rows
bwp = replaceExactOnce(
  bwp,
  `                Pt = () => {
                  let o = Qt();
                  if (o) return (Ge(o), null);
                  let c = q.map((N) => ({
                      ...N,
                      buyerUserId: Number(N.buyerUserId),
                      operator: Gt(y, N.buyerUserId)?.name ?? N.operator,
                    })),
                    k = Jr(c, J),
                    z = {};
                  for (let N of k.errors) z[$t(N.rowKey, N.field)] = N.message;
                  for (let N of q) {
                    let Ye = Vn(N, y);
                    Ye && (z[$t(N.rowKey, "operator")] = Ye);
                  }
                  return (
                    ye(z),
                    Object.keys(z).length
                      ? (Ge(
                          \`\\u8BF7\\u4FEE\\u6B63 \${Object.keys(z).length} \\u5904\\u6570\\u636E\\u540E\\u518D\\u786E\\u8BA4\\u5F55\\u5165\`,
                        ),
                        null)
                      : {
                          ...k,
                          missingPriceRows: q.filter((N) => !N.unitCost.trim()),
                          rows: k.rows.map((N) => {
                            let Ye = q.find(
                                (Vt) => Vt.sourceRow === N.sourceRow,
                              ),
                              St = Gt(y, Ye.buyerUserId);
                            return {
                              ...N,
                              buyerUserId: St.userId,
                              operator: St.name,
                            };
                          }),
                        }
                  );
                },`,
  `                Pt = () => {
                  let o = Qt();
                  if (o) return (Ge(o), null);
                  if (!__r7BatchBuyer) return (Ge(S || "\\u8BF7\\u5148\\u5728\\u4E0A\\u65B9\\u9009\\u62E9\\u6709\\u6548\\u91C7\\u8D2D\\u5458"), null);
                  let c = q.map((N) => ({
                      ...N,
                      buyerUserId: __r7BatchBuyer.userId,
                      operator: __r7BatchBuyer.name,
                    })),
                    k = Jr(c, J),
                    z = {};
                  for (let N of k.errors) z[$t(N.rowKey, N.field)] = N.message;
                  return (
                    ye(z),
                    Object.keys(z).length
                      ? (Ge(
                          \`\\u8BF7\\u4FEE\\u6B63 \${Object.keys(z).length} \\u5904\\u6570\\u636E\\u540E\\u518D\\u786E\\u8BA4\\u5F55\\u5165\`,
                        ),
                        null)
                      : {
                          ...k,
                          missingPriceRows: q.filter((N) => !N.unitCost.trim()),
                          rows: k.rows.map((N) => ({
                            ...N,
                            buyerUserId: __r7BatchBuyer.userId,
                            operator: __r7BatchBuyer.name,
                          })),
                        }
                  );
                },`,
  "go-validate-drafts",
);

// 10. Exclude operator from downloadable template headers
bwp = replaceExactOnce(
  bwp,
  `                      c = o.utils.aoa_to_sheet(
                        [Ot.map((z) => String(z.label))],
                        { cellDates: !1 },
                      ),`,
  `                      c = o.utils.aoa_to_sheet(
                        [Ot.filter((z) => z.key !== "operator").map((z) => String(z.label))],
                        { cellDates: !1 },
                      ),`,
  "go-template-headers",
);

// 11. Remove the `工作表` selector block below `2. 本批设置`
bwp = replaceExactOnce(
  bwp,
  `                  ln.length > 1 &&
                    _("label", {
                      className: "erp-field-label block",
                      children: [
                        "\\u5DE5\\u4F5C\\u8868",
                        I("select", {
                          "aria-label": "\\u5DE5\\u4F5C\\u8868",
                          className: "crm-input ml-2 min-w-40",
                          disabled: R,
                          value: h?.sheetName ?? ln[0],
                          onChange: (o) => {
                            ft(o.target.value);
                          },
                          children: ln.map((o) =>
                            I("option", { value: o, children: o }, o),
                          ),
                        }),
                      ],
                    }),`,
  ``,
  "go-remove-sheet-selector",
);

// 12. Hide `采购员` from `表头对应` mapping grid
bwp = replaceExactOnce(
  bwp,
  `                          className: dt
                            ? "grid gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-3"
                            : "hidden",
                          children: Ot.map((o) =>`,
  `                          className: dt
                            ? "grid gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-3"
                            : "hidden",
                          children: Ot.filter((o) => o.key !== "operator").map((o) =>`,
  "go-hide-operator-mapping",
);

// 13. Hide `采购员` column from `3. 明细预览` table (thead, empty colSpan, tbody) & tighten min-width
bwp = replaceExactOnce(
  bwp,
  `                        children: _("table", {
                          className: \`crm-table text-[12px] \${A ? "min-w-[1620px]" : "min-w-[1120px]"}\`,
                          children: [
                            I("thead", {
                              children: _("tr", {
                                children: [
                                  I("th", {
                                    className:
                                      "sticky left-0 z-30 w-[72px] min-w-[72px] bg-[#FAFAFA]",
                                    children: "\\u884C",
                                  }),
                                  Ot.filter((o) => A || ta.has(o.key)).map(`,
  `                        children: _("table", {
                          className: \`crm-table text-[12px] \${A ? "min-w-[1480px]" : "min-w-[960px]"}\`,
                          children: [
                            I("thead", {
                              children: _("tr", {
                                children: [
                                  I("th", {
                                    className:
                                      "sticky left-0 z-30 w-[72px] min-w-[72px] bg-[#FAFAFA]",
                                    children: "\\u884C",
                                  }),
                                  Ot.filter((o) => o.key !== "operator" && (A || ta.has(o.key))).map(`,
  "go-hide-operator-thead",
);
bwp = replaceExactOnce(
  bwp,
  `                                !q.length &&
                                  I("tr", {
                                    children: I("td", {
                                      colSpan: (A ? Ot.length : ta.size) + 2,`,
  `                                !q.length &&
                                  I("tr", {
                                    children: I("td", {
                                      colSpan: Ot.filter((o) => o.key !== "operator" && (A || ta.has(o.key))).length + 2,`,
  "go-empty-colspan",
);
bwp = replaceExactOnce(
  bwp,
  `                                        Ot.filter(
                                          (c) => A || ta.has(c.key),
                                        ).map((c) => {`,
  `                                        Ot.filter(
                                          (c) => c.key !== "operator" && (A || ta.has(c.key)),
                                        ).map((c) => {`,
  "go-hide-operator-tbody",
);

const newBwpBuf = Buffer.from(bwp, "utf8");
const newBwpSha = sha256(newBwpBuf);
const newBwpName = `BusinessWorkbenchPage-inbound-bulk-20261210-${newBwpSha.slice(0, 24)}.js`;

let html = baseHtmlBuf.toString("utf8");
const htmlCount = html.split(EXPECTED_BASE_BWP_NAME).length - 1;
if (htmlCount !== 68) {
  throw new Error(`Expected 68 occurrences of ${EXPECTED_BASE_BWP_NAME} in index.html, found ${htmlCount}`);
}
html = html.replaceAll(EXPECTED_BASE_BWP_NAME, newBwpName);
const newHtmlBuf = Buffer.from(html, "utf8");
const newHtmlSha = sha256(newHtmlBuf);

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, newBwpName), newBwpBuf);
fs.writeFileSync(path.join(OUT_DIR, "admin-index.html"), newHtmlBuf);

const manifest = {
  releaseId: "inbound-bulk-cleanup-20261210",
  builtAt: new Date().toISOString(),
  baseline: {
    adminHtmlSha256: EXPECTED_BASE_HTML_SHA,
    adminBwpFile: EXPECTED_BASE_BWP_NAME,
    adminBwpSha256: EXPECTED_BASE_BWP_SHA,
  },
  artifacts: {
    adminBwpFile: newBwpName,
    adminBwpSha256: newBwpSha,
    adminBwpBytes: newBwpBuf.length,
    adminHtmlSha256: newHtmlSha,
    adminHtmlBytes: newHtmlBuf.length,
  },
};

fs.writeFileSync(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
fs.writeFileSync(path.join(RELEASE_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

console.log("BUILD_OK:", JSON.stringify(manifest, null, 2));
