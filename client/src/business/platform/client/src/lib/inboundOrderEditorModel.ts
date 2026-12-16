import {
  CNY_TAX_INCLUDED,
  DEFAULT_INBOUND_TAX_RATE,
  type InboundPriceBasis,
} from "../../../shared/inboundPricing";
import {
  INBOUND_PAYMENT_UNPAID,
  type InboundPaymentMode,
} from "../../../shared/inboundPayment";
export const currentYear = new Date().getFullYear();
export const todayLocal = () => {
  const now = new Date();
  const local = new Date(
    now.getTime() - now.getTimezoneOffset() * 60_000,
  );
  return local.toISOString().slice(0, 10);
};
export const newRequestId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
export const uppercasePartNumber = (value: string) =>
  value.normalize("NFKC").toUpperCase().slice(0, 128);
export function formatInboundPricePlain(value: unknown): string {
  if (value == null || value === "") return "";
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return "";
  return num.toFixed(6).replace(/\.?0+$/, "");
}
export function formatInboundPriceDisplay(value: unknown): string {
  if (value == null || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return "—";
  const trimmed = num.toFixed(6).replace(/0+$/, "");
  const [intPart, fracPart = ""] = trimmed.split(".");
  const paddedFrac = fracPart.length < 2 ? fracPart.padEnd(2, "0") : fracPart;
  return `¥${Number(intPart).toLocaleString("zh-CN")}.${paddedFrac}`;
}
export function parsePlannedSalePriceInput(raw: unknown): { ok: true; value: number | null } | { ok: false; message: string } {
  const text = String(raw ?? "").normalize("NFKC").trim();
  if (!text) return { ok: true, value: null };
  if (!/^\d{1,12}(?:\.\d{1,6})?$/.test(text)) {
    return { ok: false, message: "拟定价须为非负数字，最多6位小数" };
  }
  const num = Number(text);
  if (!Number.isFinite(num) || num < 0 || num > 999_999_999.999999) {
    return { ok: false, message: "拟定价须为 0 – 999,999,999.999999 之间的数字" };
  }
  return { ok: true, value: num };
}
export type InboundPhoto = {
  key: string;
  url: string;
  name: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  size: number;
};
export const emptyForm = () => ({
  status: "in_transit" as "in_transit" | "received",
  partNumber: "",
  brand: "",
  qty: "",
  unitCost: "",
  plannedSalePrice: "",
  pricingMode: "unit" as "unit" | "package",
  packageTotalCost: "",
  unitCostBasis: CNY_TAX_INCLUDED as InboundPriceBasis,
  taxRate: String(DEFAULT_INBOUND_TAX_RATE),
  prodYear: String(currentYear),
  supplierName: "",
  supplierContact: "",
  supplierPhone: "",
  packageType: "",
  lotNumber: "",
  supplierOrderNo: "",
  inboundDate: todayLocal(),
  operator: "",
  buyerUserId: "",
  location: "",
  note: "",
  photos: [] as InboundPhoto[],
  paymentMode: INBOUND_PAYMENT_UNPAID as InboundPaymentMode,
  paymentPercent: "50" as "30" | "50" | "custom",
  paymentAmount: "",
  paymentDate: todayLocal(),
  paymentNote: "",
});
