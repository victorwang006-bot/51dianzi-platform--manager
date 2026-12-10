/* Inject this file inside the existing inbound native factory, BEFORE __i2_Dialog.
 * Required existing bindings: d (React), __i2_scaled/round/decimal/figures/money.
 * No transport, credentials, global DOM patching or release logic is included.
 */
function __ip_totalError(value) {
  const amount = __i2_scaled(value);
  return amount == null || amount <= 0n || amount > 999999999000000n
    ? "打包总价须大于 0，最大 999,999,999，最多 6 位小数" : "";
}
function __ip_convert(value, basis, rate, places = 6) {
  const amount = __i2_scaled(value, places), tax = __i2_scaled(rate, 1);
  if (amount == null || tax == null || tax > 130n) return null;
  return __i2_decimal(basis === "CNY_TAX_EXCLUDED"
    ? __i2_round(amount * 1000n, 1000n + tax)
    : __i2_round(amount * (1000n + tax), 1000n), places);
}
function __ip_figures(items, basis, rate, fees, mode = "unit", total = "", primary = true) {
  const regular = __i2_figures(items, basis, rate, fees);
  if (mode !== "package") return { ...regular, pricingMode: "unit", itemCount: items.length };
  const amount = __i2_scaled(total), tax = __i2_scaled(rate, 1);
  const totalValid = !__ip_totalError(total) && tax != null && tax <= 130n;
  const included = totalValid ? basis === "CNY_TAX_EXCLUDED" ? __i2_round(amount * (1000n + tax), 1000n) : amount : 0n;
  const goods = __i2_round(included, 10000n);
  return { ...regular, pricingMode: "package", itemCount: items.length,
    valid: !!totalValid && fees.every(f => __i2_scaled(f.amount, 2) != null),
    parts: regular.parts.map(p => ({ ...p, inc: null, amount: null })), goods,
    total: goods + regular.all, payable: (primary ? goods : 0n) + regular.supplier, unit: null };
}
function __ip_formValues(row) {
  const pack = row.packagePoolId != null;
  const basis = (pack ? row.packagePricingBasis : row.unitCostBasis) === "CNY_TAX_EXCLUDED" ? "CNY_TAX_EXCLUDED" : "CNY_TAX_INCLUDED";
  return { pricingMode: pack ? "package" : "unit", packageTotalCost: String((basis === "CNY_TAX_EXCLUDED" ? row.packageTotalCostTaxExcluded : row.packageTotalCostTaxIncluded) ?? ""),
    unitCostBasis: basis, taxRate: (pack ? row.packageTaxRate : row.taxRate) == null ? (pack ? "13" : "") : String(Number(pack ? row.packageTaxRate : row.taxRate)) };
}
function __ip_isPrimary(row) {
  return row.packagePoolId == null || row.isPackagePrimaryRow !== false && (row.packagePrimaryInboundOrderId == null || Number(row.packagePrimaryInboundOrderId) === Number(row.id));
}
/* Use BEFORE the original shared row validator. Hidden imported unit prices never block package submission. */
function __ip_bulkDrafts(drafts, mode, supplierName, supplierContact = "") {
  return drafts.map(row => ({ ...row, unitCost: mode === "package" ? "" : row.unitCost,
    supplierName: row.supplierName.trim() || supplierName.trim(), supplierContact: row.supplierContact.trim() || supplierContact.trim() }));
}
/* Spread ONCE at the top of create/bulkCreate, never on each row. */
function __ip_pricePayload(form, mode) {
  return mode === "package" ? { pricingMode: "package", packageTotalCost: Number(form.packageTotalCost), unitCostBasis: form.unitCostBasis, taxRate: Number(form.taxRate) }
    : { pricingMode: "unit" };
}
function __ip_revisionPayload(row, form, reason, requestId) {
  return { inboundOrderId: row.id, packageTotalCost: Number(form.packageTotalCost), unitCostBasis: form.unitCostBasis, taxRate: Number(form.taxRate), ...(row.packagePoolVersion > 0 ? { version: Number(row.packagePoolVersion) } : {}), reason: reason.trim(), requestId };
}
/* p: mode,total,basis,taxRate,onMode,onTotal,onBasis,onRate,disabled,modeLocked,batch.
 * onBasis must call __ip_convert(total,nextBasis,taxRate), then update total and basis together.
 * onRate changes ONLY rate; __ip_figures recomputes payable for the currently entered basis.
 */
function __ip_Controls(p) {
  const h = d.createElement;
  const segmented = (value, options, change, disabled) => h("span", { className: "i2-seg" }, options.map(([v, label]) => h("button", { key: v, type: "button", className: value === v ? "on" : "", "aria-pressed": value === v, disabled, onClick: () => change(v) }, label)));
  return h("div", { className: "i2-package-controls", "data-package-controls": p.batch ? "bulk" : "manual" },
    h("label", { className: "i2-field" }, h("span", null, "计价方式"), segmented(p.mode, [["unit", "按单价"], ["package", p.batch ? "整批打包价" : "整单打包价"]], p.onMode, p.disabled || p.modeLocked)),
    p.mode === "package" && h("label", { className: "i2-field" }, h("span", null, "打包总价（", p.basis === "CNY_TAX_EXCLUDED" ? "未税" : "含税", "）", h("em", null, "*")), h("input", { className: "crm-input i2-input", "aria-label": p.batch ? "整批打包总价" : "整单打包总价", inputMode: "decimal", value: p.total, disabled: p.disabled, placeholder: "本批全部物料货款总额", onChange: ev => p.onTotal(ev.target.value) })),
    h("label", { className: "i2-field" }, h("span", null, "价格类型"), segmented(p.basis, [["CNY_TAX_INCLUDED", "含税"], ["CNY_TAX_EXCLUDED", "未税"]], p.onBasis, p.disabled)),
    h("label", { className: "i2-field" }, h("span", null, "税率 %"), h("input", { className: "crm-input i2-input", "aria-label": "税率", inputMode: "decimal", value: p.taxRate, disabled: p.disabled, onChange: ev => p.onRate(ev.target.value) })),
    p.mode === "package" && h("p", { className: "i2-note" }, "整批货款只计一次，其他行不重复应付。"));
}
const __ip_CSS = ".inb2 .i2-package-controls{display:flex;flex-wrap:wrap;align-items:end;gap:8px 16px;padding-bottom:10px}.inb2 .i2-package-controls .i2-field{min-width:160px}.inb2 .i2-package-controls .i2-note{flex-basis:100%;margin-top:0}.inb2 .i2-package-items .i2-part .i2-input{min-width:180px}.inbound-bulk-package-table th:nth-child(2),.inbound-bulk-package-table td:nth-child(2){min-width:280px}.inbound-bulk-package-table td:nth-child(2) input{min-width:268px}";
