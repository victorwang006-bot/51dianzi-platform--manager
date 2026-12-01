import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { inflateRawSync } from "node:zlib";
import * as XLSX from "xlsx";

export type OriginalWorkbookManifest = {
  sheets: Array<{
    sheetIndex: number;
    sheetName: string;
    rows: Array<{
      rowNumber: number;
      originalRowHash: string;
      originalContent: string;
      cells: (string | number | null)[];
    }>;
  }>;
};
export type FileInput = { fileName: string; mimeType: string; base64: string };
export type PrivateStoredFile = {
  locator: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  manifest: OriginalWorkbookManifest | null;
};

const ROOT = "/opt/apps/dianzi51-shared/private/customer-inventory-history";
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_INFLATED = 64 * 1024 * 1024;
const MAX_ENTRIES = 2048;
const MAX_RATIO = 200;
const MAX_SHEETS = 64;
const MAX_ROWS = 10000;
const MAX_TOTAL_ROWS = 50000;
const MAX_COLS = 256;
const MAX_CELLS = 250000;
const MAX_TEXT = 16384;
const MAX_MANIFEST = 8 * 1024 * 1024;
const LOCATOR =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MIME = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
} as const;
const CFB_MAGIC = Buffer.from("d0cf11e0a1b11ae1", "hex");
/** Only these deterministic preflight failures may be reported as definitely unsaved. */
export class CustomerUploadFileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CustomerUploadFileValidationError";
  }
}
function reject(message: string): never {
  throw new CustomerUploadFileValidationError(message);
}
function hash(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}
function utf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return reject("文件必须是有效 UTF-8 文本");
  }
}
function filename(value: string): { name: string; ext: keyof typeof MIME } {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    !value ||
    value.length > 255 ||
    Buffer.byteLength(value) > 768 ||
    /[\x00-\x1f\x7f/\\:]/.test(value) ||
    value === "." ||
    value.includes("..")
  )
    reject("文件名无效");
  const ext = /\.([^.]+)$/.exec(value)?.[1].toLowerCase();
  if (ext !== "xlsx" && ext !== "xls" && ext !== "csv")
    reject("仅支持 xlsx、xls、csv 文件");
  return { name: value, ext };
}
function decodeBase64(value: string): Buffer {
  // Avoid repeated capture groups: V8 can overflow its regexp stack on a valid 10MiB file.
  if (
    typeof value !== "string" ||
    !value.length ||
    value.length > Math.ceil(MAX_BYTES / 3) * 4 ||
    value.length % 4 !== 0 ||
    /[^A-Za-z0-9+/=]/.test(value)
  )
    reject("文件编码无效或文件超过 10MiB");
  const padding = value.indexOf("=");
  if (
    padding !== -1 &&
    (padding < value.length - 2 || !/^={1,2}$/.test(value.slice(padding)))
  )
    reject("文件编码无效或文件超过 10MiB");
  const bytes = Buffer.from(value, "base64");
  if (
    !bytes.length ||
    bytes.length > MAX_BYTES ||
    bytes.toString("base64") !== value
  )
    reject("文件编码无效或文件超过 10MiB");
  return bytes;
}
const CRC_TABLE = Array.from({ length: 256 }, (_, i) => {
  let n = i;
  for (let bit = 0; bit < 8; bit++)
    n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let n = 0xffffffff;
  for (let __cuhIterator1 = (bytes)[Symbol.iterator](), __cuhStep1 = __cuhIterator1.next(); !__cuhStep1.done; __cuhStep1 = __cuhIterator1.next()) { const b = __cuhStep1.value; n = CRC_TABLE[(n ^ b) & 255] ^ (n >>> 8); }
  return (n ^ 0xffffffff) >>> 0;
}
function extraFields(bytes: Buffer): void {
  for (let p = 0; p < bytes.length; ) {
    if (p + 4 > bytes.length) reject("ZIP 结构无效");
    const id = bytes.readUInt16LE(p),
      size = bytes.readUInt16LE(p + 2);
    if (id === 1 || p + 4 + size > bytes.length)
      reject("不支持 Zip64 或无效 ZIP 结构");
    p += 4 + size;
  }
}
type ZipEntry = {
  name: string;
  start: number;
  end: number;
  packed: number;
  size: number;
  crc: number;
  method: number;
};
/** Read every central/local header and enforce limits BEFORE any decompression. */
function checkedZip(bytes: Buffer): Map<string, Buffer> {
  let end = -1;
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--) {
    if (
      bytes.readUInt32LE(p) === 0x06054b50 &&
      p + 22 + bytes.readUInt16LE(p + 20) === bytes.length
    ) {
      end = p;
      break;
    }
  }
  if (end < 0 || bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6))
    reject("ZIP 结构无效");
  const count = bytes.readUInt16LE(end + 10),
    cdSize = bytes.readUInt32LE(end + 12),
    cdStart = bytes.readUInt32LE(end + 16);
  if (
    !count ||
    count > MAX_ENTRIES ||
    count === 0xffff ||
    cdSize === 0xffffffff ||
    cdStart === 0xffffffff ||
    bytes.readUInt16LE(end + 8) !== count ||
    cdStart + cdSize !== end
  )
    reject("ZIP 结构无效或资源超限");
  const entries: ZipEntry[] = [],
    names = new Set<string>();
  let p = cdStart,
    expanded = 0,
    compressed = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > end || bytes.readUInt32LE(p) !== 0x02014b50)
      reject("ZIP 结构无效");
    const flags = bytes.readUInt16LE(p + 8),
      method = bytes.readUInt16LE(p + 10),
      crc = bytes.readUInt32LE(p + 16),
      packed = bytes.readUInt32LE(p + 20),
      size = bytes.readUInt32LE(p + 24);
    const nlen = bytes.readUInt16LE(p + 28),
      xlen = bytes.readUInt16LE(p + 30),
      clen = bytes.readUInt16LE(p + 32),
      start = bytes.readUInt32LE(p + 42);
    // ZIP APPNOTE 4.4.4: bits 1/2 are compression options for Deflate,
    // not encryption. Other methods must not acquire these allowed bits.
    if (
      bytes.readUInt16LE(p + 6) > 20 ||
      flags & ~(0x0808 | (method === 8 ? 0x0006 : 0)) ||
      (method !== 0 && method !== 8) ||
      bytes.readUInt16LE(p + 34) ||
      p + 46 + nlen + xlen + clen > end ||
      !nlen ||
      nlen > 512 ||
      packed === 0xffffffff ||
      size === 0xffffffff ||
      start === 0xffffffff ||
      ((bytes.readUInt32LE(p + 38) >>> 16) & 0xf000) === 0xa000
    )
      reject("拒绝加密、Zip64 或不支持的 ZIP 条目");
    const name = utf8(bytes.subarray(p + 46, p + 46 + nlen));
    const parts = name.endsWith("/")
      ? name.slice(0, -1).split("/")
      : name.split("/");
    if (
      /^[\/\\]|[\\:%\x00-\x1f\x7f]/.test(name) ||
      parts.some(
        v =>
          !v ||
          v === "." ||
          v === ".." ||
          /^(?:__proto__|constructor|prototype)$/i.test(v)
      ) ||
      names.has(name.toLowerCase())
    )
      reject("ZIP 路径或重复条目无效");
    names.add(name.toLowerCase());
    extraFields(bytes.subarray(p + 46 + nlen, p + 46 + nlen + xlen));
    expanded += size;
    compressed += packed;
    if (
      expanded > MAX_INFLATED ||
      size > MAX_INFLATED ||
      size > Math.max(1, packed) * MAX_RATIO ||
      (method === 0 && packed !== size) ||
      (name.endsWith("/") && size)
    )
      reject("ZIP 解压资源超限");
    if (
      start + 30 > cdStart ||
      bytes.readUInt32LE(start) !== 0x04034b50 ||
      bytes.readUInt16LE(start + 4) !== bytes.readUInt16LE(p + 6) ||
      bytes.readUInt16LE(start + 6) !== flags ||
      bytes.readUInt16LE(start + 8) !== method
    )
      reject("ZIP 本地头不一致");
    const ln = bytes.readUInt16LE(start + 26),
      lx = bytes.readUInt16LE(start + 28),
      dataStart = start + 30 + ln + lx;
    if (
      ln !== nlen ||
      dataStart + packed > cdStart ||
      !bytes
        .subarray(start + 30, start + 30 + ln)
        .equals(bytes.subarray(p + 46, p + 46 + nlen))
    )
      reject("ZIP 本地头不一致");
    extraFields(bytes.subarray(start + 30 + ln, dataStart));
    const lc = bytes.readUInt32LE(start + 14),
      lp = bytes.readUInt32LE(start + 18),
      ls = bytes.readUInt32LE(start + 22);
    let entryEnd = dataStart + packed;
    if (flags & 8) {
      if ((lc && lc !== crc) || (lp && lp !== packed) || (ls && ls !== size))
        reject("ZIP 本地头不一致");
      if (entryEnd + 12 > cdStart) reject("ZIP 数据描述符无效");
      if (bytes.readUInt32LE(entryEnd) === 0x08074b50) entryEnd += 4;
      if (
        entryEnd + 12 > cdStart ||
        bytes.readUInt32LE(entryEnd) !== crc ||
        bytes.readUInt32LE(entryEnd + 4) !== packed ||
        bytes.readUInt32LE(entryEnd + 8) !== size
      )
        reject("ZIP 数据描述符无效");
      entryEnd += 12;
    } else if (lc !== crc || lp !== packed || ls !== size)
      reject("ZIP 本地头不一致");
    entries.push({ name, start, end: entryEnd, packed, size, crc, method });
    p += 46 + nlen + xlen + clen;
  }
  if (p !== end || expanded > Math.max(1, compressed) * MAX_RATIO)
    reject("ZIP 结构无效或资源超限");
  const sorted = [...entries].sort((a, b) => a.start - b.start);
  let previous = 0;
  for (const e of sorted) {
    if (e.start !== previous) reject("ZIP 越界、重叠或伪装文件");
    previous = e.end;
  }
  if (previous !== cdStart) reject("ZIP 结构无效");
  const output = new Map<string, Buffer>();
  for (const e of entries) {
    const dataStart =
      e.start +
      30 +
      bytes.readUInt16LE(e.start + 26) +
      bytes.readUInt16LE(e.start + 28);
    const packed = bytes.subarray(dataStart, dataStart + e.packed);
    let unpacked: Buffer;
    if (e.method === 0) unpacked = packed;
    else {
      try {
        const result = inflateRawSync(packed, {
          maxOutputLength: Math.max(1, e.size + 1),
          info: true,
        }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
        if (result.engine.bytesWritten !== e.packed) reject("ZIP 压缩数据无效");
        unpacked = result.buffer;
      } catch {
        return reject("ZIP 压缩数据无效或资源超限");
      }
    }
    if (unpacked.length !== e.size || crc32(unpacked) !== e.crc)
      reject("ZIP 大小或校验不一致");
    output.set(e.name, unpacked);
  }
  return output;
}
function xml(bytes: Buffer): string {
  const value = utf8(bytes);
  if (
    /<!DOCTYPE|<!ENTITY|<\?|xmlns[^=]*=["'](?:https?:\/\/)?[^"']*(?:xinclude)/i.test(
      value.replace(/^\uFEFF?<\?xml[^?]*\?>/, "")
    ) ||
    /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-f]+;)/i.test(value)
  )
    reject("不支持的 XML 内容");
  return value;
}
function unescapeXml(value: string): string {
  return value.replace(
    /&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi,
    (_, e: string) => {
      const basic: Record<string, string> = {
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
      };
      if (basic[e]) return basic[e];
      const code = e.startsWith("#x")
        ? parseInt(e.slice(2), 16)
        : Number(e.slice(1));
      if (
        !Number.isSafeInteger(code) ||
        code <= 0 ||
        code > 0x10ffff ||
        (code >= 0xd800 && code <= 0xdfff)
      )
        reject("XML 字符无效");
      return String.fromCodePoint(code);
    }
  );
}
function attrs(tag: string): Record<string, string> {
  const output: Record<string, string> = Object.create(null);
  for (let __cuhIterator2 = (tag.matchAll(/([\w:.-]+)\s*=\s*(["'])([\s\S]*?)\2/g))[Symbol.iterator](), __cuhStep2 = __cuhIterator2.next(); !__cuhStep2.done; __cuhStep2 = __cuhIterator2.next()) {
      const m = __cuhStep2.value;
    if (Object.hasOwn(output, m[1])) reject("XML 属性重复");
    output[m[1]] = unescapeXml(m[3]);
  }
  return output;
}
function address(value: string): { r: number; c: number } {
  if (!/^[A-Z]{1,3}[1-9]\d*$/.test(value)) reject("单元格地址无效");
  const a = XLSX.utils.decode_cell(value);
  if (a.r >= MAX_ROWS || a.c >= MAX_COLS) reject("工作表行列资源超限");
  return a;
}
function checkRange(value: string): void {
  const parts = value.split(":");
  if (parts.length > 2) reject("工作表范围无效");
  const a = address(parts[0]),
    b = address(parts.at(-1)!);
  if (a.r > b.r || a.c > b.c) reject("工作表范围无效");
}
type RawSheet = {
  name: string;
  cells: Map<string, string>;
  rows: Set<number>;
  byRow: Map<number, Array<[string, string]>>;
};
function checkedXlsx(bytes: Buffer): { sheets: RawSheet[]; parsingBytes: Buffer } {
  const DOCUMENT_RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const PACKAGE_RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
  const SPREADSHEET_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const EXTERNAL_LINK_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.externalLink+xml";
  const EXTERNAL_PART = /^xl\/externalLinks\/externalLink[1-9]\d*\.xml$/;
  const EXTERNAL_RELS = /^xl\/externalLinks\/_rels\/externalLink[1-9]\d*\.xml\.rels$/;
  const PRINTER_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.printerSettings";
  const DRAWING_TYPE = "application/vnd.openxmlformats-officedocument.drawing+xml";
  const RELS_TYPE = "application/vnd.openxmlformats-package.relationships+xml";
  const VML_TYPE = "application/vnd.openxmlformats-officedocument.vmlDrawing";
  const VML_PART = /^xl\/drawings\/vmlDrawing[1-9]\d*\.vml$/;
  const OFFICE_NS = "urn:schemas-microsoft-com:office:office";
  const PRINTER_PART = /^xl\/printerSettings\/printerSettings[1-9]\d*\.bin$/;
  const IMAGE_TYPES: Record<string, string[]> = {
    "image/png": ["png"], "image/jpeg": ["jpg", "jpeg"],
    "image/gif": ["gif"], "image/bmp": ["bmp"],
  };
  function inPart<T>(part: string, run: () => T): T {
    try { return run(); } catch (error) {
      if (error instanceof CustomerUploadFileValidationError && !error.message.startsWith("xlsx 部件 "))
        reject(`xlsx 部件 ${part}: ${error.message}`);
      throw error;
    }
  }
  function fail(part: string, reason: string): never { return reject(`xlsx 部件 ${part}: ${reason}`); }
  type MetadataTag = { name: string; attributes: Record<string, string>; namespaces: Record<string, string> };
  /** Structural reader only: entities/DTD/PI are rejected by xml(); never resolves anything.
   * Validate every XML part, including text-bearing cells, without keyword-scanning its text.
   */
  function readXml(value: string, visit: (tag: MetadataTag, parent: MetadataTag | undefined, text: string) => void,
    textVisit: (text: string, parent: MetadataTag | undefined) => void = () => {},
    inherited: Record<string, string> = {}): void {
    const source = value.replace(/^\uFEFF?<\?xml[^?]*\?>/, "");
    const stack: Array<MetadataTag & { qualified: string }> = [];
    let roots = 0;
    for (const token of source.matchAll(/<!--[\s\S]*?-->|<[^>]*>|[^<]+|</g)) {
      const text = token[0];
      if (text.startsWith("<!--")) {
        if (text.slice(4, -3).includes("--")) reject("XML 注释结构无效");
        continue;
      }
      if (!text.startsWith("<")) {
        if (!stack.length && text.trim()) reject("XML 根节点外存在文本");
        if (/\]\]>|[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) reject("XML 文本无效");
        textVisit(unescapeXml(text), stack.at(-1)); continue;
      }
      const closing = /^<\/([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)\s*>$/.exec(text);
      if (closing) {
        if (stack.pop()?.qualified !== closing[1]) reject("XML 闭合结构无效");
        continue;
      }
      const opening = /^<([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)(\s[\s\S]*?)?\s*(\/?)>$/.exec(text);
      if (!opening || (opening[2] ?? "").replace(/\s+[\w:.-]+\s*=\s*(["'])[^<>]*?\1/g, "").trim())
        reject("XML 标签或属性结构无效");
      const attributes = attrs(text), parent = stack.at(-1);
      const namespaces: Record<string, string> = { xml: "http://www.w3.org/XML/1998/namespace", ...(parent?.namespaces ?? inherited) };
      for (const [key, val] of Object.entries(attributes)) {
        if (key === "xmlns") namespaces[""] = val;
        else if (key.startsWith("xmlns:")) namespaces[key.slice(6)] = val;
      }
      const qualified = opening[1], prefix = qualified.includes(":") ? qualified.split(":")[0] : "";
      if ((prefix && !namespaces[prefix]) || Object.keys(attributes).some(key =>
        key.includes(":") && !key.startsWith("xmlns:") && !namespaces[key.split(":")[0]])) reject("XML 命名空间无效");
      if ((!parent && ++roots !== 1) || stack.length >= 128) reject("XML 结构或深度资源超限");
      const tag = { name: qualified.split(":").at(-1)!, attributes, namespaces, qualified };
      visit(tag, parent, text);
      if (!opening[3]) stack.push(tag);
    }
    if (stack.length || roots !== 1) reject("XML 根节点或闭合结构无效");
  }
  /** Only inert, recognizable document locations. Validation is string-only; URL is
   * used for syntax checking, never fetch/read/refresh. Decode only to detect disguises.
   */
  function inertTarget(target: string, workbookOnly: boolean): boolean {
    if (!target || target.length > MAX_TEXT) return false;
    let decoded = target;
    try {
      for (let n = 0; n < 3; n++) {
        if (/[\x00-\x1f\x7f]/.test(decoded) || /^\s|\s$/.test(decoded)) return false;
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
      }
    } catch { return false; }
    if (/[\x00-\x1f\x7f]/.test(decoded) || /^\s|\s$/.test(decoded) || /%[0-9a-f]{2}/i.test(decoded)) return false;
    const executable = /\.(?:exe|dll|com|scr|msi|msp|cpl|hta|js|jse|vbs|vbe|wsf|wsh|bat|cmd|ps1|sh|jar|lnk|url|xlsm|xlsb|xlam|xla)(?:[?#]|$)/i;
    if (executable.test(decoded)) return false;
    if (/^https?:\/\//i.test(decoded)) {
      try {
        const u = new URL(decoded);
        return !!u.hostname && !u.username && !u.password && !decoded.includes("\\") &&
          (!workbookOnly || /\.(?:xlsx|xls)$/i.test(u.pathname));
      } catch { return false; }
    }
    if (!workbookOnly && /^mailto:[^\s?#]+@[^\s?#]+(?:\?[^#]*)?$/i.test(decoded)) return true;
    let location = decoded;
    if (/^file:\/\//i.test(location)) location = location.slice(7);
    else if (/^[a-z][a-z0-9+.-]*:/i.test(location) && !/^[a-z]:[\\/]/i.test(location)) return false;
    if (/[?#<>"|]/.test(location) || !location || location.endsWith("/")) return false;
    return workbookOnly ? /\.(?:xlsx|xls)$/i.test(location) : /\.(?:xlsx|xls|docx|pptx|pdf|txt|csv|png|jpe?g|gif|bmp)$/i.test(location);
  }
  /** Small, non-resolving XML reader for the narrowly allowed metadata grammar.
   * No DOM/entity loader, network, local path reads, or formula evaluator is involved.
   */
  function checkedMetadataXml(
    value: string,
    namespace: string,
    parents: Record<string, string | null>,
    visit: (tag: MetadataTag) => void,
    inherited: Record<string, string> = {}
  ): void {
    readXml(value, (tag, parent, text) => {
      const prefix = /^<([\w.-]+):/.exec(text)?.[1] ?? "";
      if (
        !Object.hasOwn(parents, tag.name) ||
        parents[tag.name] !== (parent?.name ?? null) ||
        tag.namespaces[prefix] !== namespace
      ) reject("外部工作簿 XML 结构或命名空间无效");
      visit(tag);
    }, (text, parent) => {
      if (text.trim() && !["v", "definedName"].includes(parent?.name ?? "")) reject("元数据 XML 文本结构无效");
    }, inherited);
  }
  function metadataRelationships(value: string): Record<string, string>[] {
    const relationships: Record<string, string>[] = [], ids = new Set<string>();
    checkedMetadataXml(value, PACKAGE_RELS, { Relationships: null, Relationship: "Relationships" }, tag => {
      if (tag.name !== "Relationship") return;
      const a = tag.attributes;
      if (!a.Id || !a.Target || !a.Type || ids.has(a.Id)) reject("工作簿关系无效");
      if (Object.keys(a).some(key => !["Id", "Target", "Type", "TargetMode", "xmlns"].includes(key) && !key.startsWith("xmlns:")) ||
        (a.TargetMode && !["Internal", "External"].includes(a.TargetMode))) reject("工作簿关系属性或 TargetMode 无效");
      ids.add(a.Id); relationships.push(a);
    });
    return relationships;
  }
  function executableMagic(content: Buffer): boolean {
    return content.subarray(0, 2).toString("ascii") === "MZ" ||
      content.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) ||
      content.subarray(0, 8).equals(CFB_MAGIC) ||
      content.subarray(0, 4).equals(Buffer.from("504b0304", "hex")) ||
      /^\s*(?:#!|<script\b|<\?php|@echo\s+off\b)/i.test(content.subarray(0, 256).toString("ascii"));
  }
  function printerSettings(content: Buffer): void {
    // DEVMODEW (188/220 bytes) or DEVMODEA (124/148/156 bytes). The driver
    // private tail is bounded opaque data, never loaded into a printer/driver/API.
    let headerSize = 0;
    for (const [offset, sizes, wide] of [[64, [188, 220], true], [32, [124, 148, 156], false]] as const) {
      if (content.length < offset + 12) continue;
      const size = content.readUInt16LE(offset + 4), extra = content.readUInt16LE(offset + 6);
      if (!sizes.includes(size as never) || size + extra !== content.length ||
        ![0x0400, 0x0401].includes(content.readUInt16LE(offset)) ||
        (content.readUInt32LE(offset + 8) & 0xc0000000)) continue;
      const name = content.subarray(0, offset).toString(wide ? "utf16le" : "latin1");
      if (!name.includes("\0") || !name.split("\0")[0] || /[\x01-\x1f\x7f]/.test(name)) continue;
      headerSize = size; break;
    }
    if (!headerSize || content.length > 65535 + 220) reject("打印设置不是受支持且长度一致的 DEVMODE 结构");
    const tail = content.subarray(headerSize);
    if (executableMagic(tail)) reject("打印设置私有数据包含伪装可执行/容器载荷");
    for (const signature of [CFB_MAGIC, Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.from("504b0304", "hex")])
      if (tail.includes(signature)) reject("打印设置私有数据包含嵌入二进制容器");
    // Detect a real nested PE, not the letters MZ occurring in a printer string.
    for (let p = tail.indexOf("MZ"); p !== -1; p = tail.indexOf("MZ", p + 2)) {
      if (p + 64 <= tail.length) {
        const pe = p + tail.readUInt32LE(p + 60);
        if (pe >= p + 64 && pe + 4 <= tail.length && tail.subarray(pe, pe + 4).equals(Buffer.from("PE\0\0")))
          reject("打印设置私有数据包含嵌入可执行 PE");
      }
    }
  }
  function dimensions(width: number, height: number): void {
    if (!width || !height || width > 32768 || height > 32768 || width * height > 64000000)
      reject("静态图片尺寸资源超限");
  }
  function staticImage(content: Buffer, type: string): void {
    if (type === "image/png") {
      if (!content.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) reject("PNG 内容签名不匹配（伪装二进制）");
      let p = 8, chunks = 0, data = false, end = false;
      const allowed = new Set(["IHDR", "PLTE", "IDAT", "IEND", "cHRM", "gAMA", "sRGB", "pHYs", "sBIT", "bKGD", "tRNS", "tIME", "tEXt", "iTXt", "zTXt", "iCCP", "hIST"]);
      while (p + 12 <= content.length) {
        const size = content.readUInt32BE(p), name = content.subarray(p + 4, p + 8).toString("ascii");
        if (++chunks > 4096 || size > content.length - p - 12 || !allowed.has(name) ||
          crc32(content.subarray(p + 4, p + 8 + size)) !== content.readUInt32BE(p + 8 + size)) reject("PNG 分块结构、CRC 或静态类型无效");
        if (chunks === 1) {
          if (name !== "IHDR" || size !== 13) reject("PNG 头结构无效");
          dimensions(content.readUInt32BE(p + 8), content.readUInt32BE(p + 12));
          const depth = content[p + 16], color = content[p + 17];
          if (!({ 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] } as Record<number, number[]>)[color]?.includes(depth) ||
            content[p + 18] || content[p + 19] || content[p + 20] > 1) reject("PNG 图像头参数无效");
        } else if (name === "IHDR") reject("PNG 重复图像头");
        if (name === "IDAT") data = true;
        p += size + 12;
        if (name === "IEND") { if (size || !data || p !== content.length) reject("PNG 尾部或附加二进制无效"); end = true; break; }
      }
      if (!end) reject("PNG 缺少完整结束标记");
    } else if (type === "image/jpeg") {
      if (content.length < 4 || content.readUInt16BE(0) !== 0xffd8) reject("JPEG 内容签名不匹配（伪装二进制）");
      let p = 2, frame = false, scan = false, end = false, segments = 0;
      while (p < content.length) {
        if (content[p++] !== 0xff) reject("JPEG 标记结构无效");
        while (content[p] === 0xff) p++;
        const marker = content[p++];
        if (++segments > 4096) reject("JPEG 结构资源超限");
        if (marker === 0xd9) { if (!frame || !scan || p !== content.length) reject("JPEG 尾部或附加二进制无效"); end = true; break; }
        if (![0xc0, 0xc1, 0xc2, 0xc4, 0xdb, 0xdd, 0xda, 0xfe].includes(marker) && !(marker >= 0xe0 && marker <= 0xef)) reject("JPEG 包含不支持的标记");
        if (p + 2 > content.length) reject("JPEG 长度无效");
        const size = content.readUInt16BE(p);
        if (size < 2 || p + size > content.length) reject("JPEG 分段长度无效");
        if ([0xc0, 0xc1, 0xc2].includes(marker)) {
          if (frame || size < 8) reject("JPEG 图像头无效");
          dimensions(content.readUInt16BE(p + 5), content.readUInt16BE(p + 3)); frame = true;
        }
        p += size;
        if (marker === 0xda) {
          if (!frame) reject("JPEG 扫描头无效"); scan = true;
          while (p < content.length) {
            if (content[p] !== 0xff) { p++; continue; }
            if (content[p + 1] === 0 || (content[p + 1] >= 0xd0 && content[p + 1] <= 0xd7)) { p += 2; continue; }
            break;
          }
        }
      }
      if (!end) reject("JPEG 缺少完整结束标记");
    } else if (type === "image/gif") {
      if (content.length < 14 || !/^GIF8[79]a$/.test(content.subarray(0, 6).toString())) reject("GIF 内容签名不匹配（伪装二进制）");
      dimensions(content.readUInt16LE(6), content.readUInt16LE(8));
      let p = 13 + (content[10] & 0x80 ? 3 * (1 << ((content[10] & 7) + 1)) : 0), images = 0, blocks = 0, end = false;
      const subBlocks = () => {
        while (p < content.length) { const size = content[p++]; if (!size) return; p += size; if (++blocks > 65536 || p > content.length) reject("GIF 分块结构无效"); }
        reject("GIF 分块未结束");
      };
      while (p < content.length) {
        const marker = content[p++];
        if (marker === 0x3b) { if (images !== 1 || p !== content.length) reject("GIF 动画或附加二进制不支持"); end = true; break; }
        if (marker === 0x21) {
          if (![0xf9, 0xfe].includes(content[p++])) reject("GIF 非静态扩展不支持"); subBlocks();
        } else if (marker === 0x2c) {
          if (++images !== 1 || p + 9 > content.length) reject("GIF 图像结构无效或包含动画");
          dimensions(content.readUInt16LE(p + 4), content.readUInt16LE(p + 6));
          const flags = content[p + 8]; p += 9 + (flags & 0x80 ? 3 * (1 << ((flags & 7) + 1)) : 0);
          if (p >= content.length || content[p] < 2 || content[p] > 8) reject("GIF 图像编码无效"); p++; subBlocks();
        } else reject("GIF 未知二进制分块");
      }
      if (!end) reject("GIF 缺少完整结束标记");
    } else if (type === "image/bmp") {
      if (content.length < 54 || content.subarray(0, 2).toString() !== "BM" || content.readUInt32LE(2) !== content.length || content.readUInt32LE(6)) reject("BMP 内容签名或文件长度不匹配（伪装二进制）");
      const header = content.readUInt32LE(14), offset = content.readUInt32LE(10), bits = content.readUInt16LE(28), compression = content.readUInt32LE(30);
      const width = content.readInt32LE(18), height = Math.abs(content.readInt32LE(22));
      dimensions(width, height);
      if (![40, 108, 124].includes(header) || offset < 14 + header || offset > content.length || content.readUInt16LE(26) !== 1 ||
        ![1, 4, 8, 16, 24, 32].includes(bits) || ![0, 3, 6].includes(compression) ||
        (compression !== 0 && ![16, 32].includes(bits)) ||
        offset + Math.ceil(width * bits / 32) * 4 * height !== content.length) reject("BMP 静态像素结构或长度无效");
      if (header === 124 && (content.readUInt32LE(126) || content.readUInt32LE(130))) reject("BMP 外部/嵌入配置文件不支持");
    } else reject("不支持的静态图片类型");
  }
  function staticVml(value: string): void {
    // Legacy header/footer picture markup only. Not a VML renderer, CSS engine,
    // formula evaluator or control loader. Reject every unknown element/attribute.
    const parents: Record<string, string[]> = {
      xml: [""], shapelayout: ["xml"], idmap: ["shapelayout"], shapetype: ["xml"], stroke: ["shapetype"],
      formulas: ["shapetype"], f: ["formulas"], path: ["shapetype"], lock: ["shapetype", "shape"], shape: ["xml"], imagedata: ["shape"],
    };
    const attributes: Record<string, string[]> = {
      xml: [], shapelayout: ["ext"], idmap: ["ext", "data"],
      shapetype: ["id", "coordsize", "spt", "preferrelative", "path", "filled", "stroked"], stroke: ["joinstyle"],
      formulas: [], f: ["eqn"], path: ["extrusionok", "gradientshapeok", "connecttype"],
      lock: ["ext", "aspectratio", "rotation"], shape: ["id", "spid", "type", "alt", "style"], imagedata: ["relid", "id", "title"],
    };
    let shapes = 0, images = 0;
    readXml(value, (tag, parent, text) => {
      const prefix = /^<([\w.-]+):/.exec(text)?.[1] ?? "";
      const expected = tag.name === "xml" ? undefined : ["shapelayout", "idmap", "lock"].includes(tag.name) ? OFFICE_NS : "urn:schemas-microsoft-com:vml";
      if (!parents[tag.name]?.includes(parent?.name ?? "") || tag.namespaces[prefix] !== expected ||
        Object.keys(tag.attributes).some(key => key !== "xmlns" && !key.startsWith("xmlns:") &&
          (!attributes[tag.name].includes(key.split(":").at(-1)!) ||
            (key.includes(":") && ![OFFICE_NS, "urn:schemas-microsoft-com:vml", DOCUMENT_RELS].includes(tag.namespaces[key.split(":")[0]])))))
        reject(`VML 静态图片不支持 ${tag.name} 的结构、命名空间或属性`);
      if (tag.name === "shapetype" && Object.entries(tag.attributes).find(([key]) => key.split(":").at(-1) === "spt")?.[1] !== "75") reject("VML 仅支持静态图片形状类型 75");
      if (tag.name === "shape") {
        shapes++; if (tag.attributes.type !== "#_x0000_t75" || /url\s*\(|expression\s*\(|javascript:|behavior\s*:/i.test(tag.attributes.style ?? "")) reject("VML 仅支持惰性静态图片形状");
      }
      if (tag.name === "imagedata") images++;
      if (tag.name === "f" && !/^(?:if|sum|prod|mid|abs|min|max|sqrt|mod|ellipse|atan2|sin|cos|cosatan2|sinatan2|sumangle|tan)\s+(?:[@#]?\d+|lineDrawn|pixelLineWidth|pixelWidth|pixelHeight|width|height)(?:\s+(?:[@#]?-?\d+|lineDrawn|pixelLineWidth|pixelWidth|pixelHeight|width|height))*$/.test(tag.attributes.eqn ?? "")) reject("VML 包含未知或执行型几何表达式");
    }, text => { if (text.trim()) reject("VML 静态图片不能含脚本或未知文本载荷"); });
    if (!shapes || images !== shapes) reject("VML 静态图片形状与图像引用数量无效");
  }
  function externalPartTarget(a: Record<string, string>): string {
    const target = a.Target.startsWith("/") ? a.Target.slice(1) : `xl/${a.Target}`;
    if (!EXTERNAL_PART.test(target)) reject("外部工作簿部件关系无效");
    return target;
  }
  function checkedExternalBooks(
    docs: Map<string, string>,
    overrides: Map<string, string>,
    defaults: Map<string, string>,
    relationships: Map<string, Record<string, string>[]>
  ): Set<string> {
    const parts = new Set<string>(), ids = new Set<string>();
    for (const a of relationships.get("xl/_rels/workbook.xml.rels") ?? []) {
      if (a.Type !== `${DOCUMENT_RELS}/externalLink`) continue;
      const part = externalPartTarget(a);
      if (parts.has(part) || !docs.has(part) || overrides.get(`/${part}`) !== EXTERNAL_LINK_TYPE)
        reject("外部工作簿部件或内容类型无效");
      parts.add(part); ids.add(a.Id);
      const relPart = part.replace("externalLinks/", "externalLinks/_rels/") + ".rels";
      const links = relationships.get(relPart);
      if (!links || links.length !== 1 ||
        (overrides.get(`/${relPart}`) ?? defaults.get("rels")) !== "application/vnd.openxmlformats-package.relationships+xml")
        reject("外部工作簿文件链关系或内容类型无效");
      let bookId: string | undefined;
      inPart(part, () => checkedMetadataXml(docs.get(part)!, SPREADSHEET_NS, {
        externalLink: null, externalBook: "externalLink", sheetNames: "externalBook",
        sheetName: "sheetNames", definedNames: "externalBook", definedName: "definedNames",
        sheetDataSet: "externalBook", sheetData: "sheetDataSet", row: "sheetData", cell: "row", v: "cell",
      }, tag => {
        const allowed: Record<string, string[]> = {
          externalLink: [], externalBook: ["r:id"], sheetNames: [], sheetName: ["val"], definedNames: [],
          definedName: ["name", "refersTo", "sheetId"], sheetDataSet: [], sheetData: ["sheetId", "refreshError"], row: ["r"], cell: ["r", "t"], v: [],
        };
        if (Object.keys(tag.attributes).some(key => {
          if (key === "xmlns" || key.startsWith("xmlns:") || allowed[tag.name].includes(key)) return false;
          const [prefix, local] = key.split(":");
          return !(local === "Ignorable" && tag.namespaces[prefix] === "http://schemas.openxmlformats.org/markup-compatibility/2006" &&
            tag.attributes[key].trim().split(/\s+/).every(p => !!tag.namespaces[p]));
        }))
          fail(part, `外部工作簿 ${tag.name} 包含不支持的属性`);
        if (tag.attributes.refersTo && /\b(?:EXEC|CALL|REGISTER|RUN)\s*\(|\|[^!]*!/.test(tag.attributes.refersTo)) fail(part, "外部工作簿名称包含 DDE/执行引用");
        if (tag.name !== "externalBook") return;
        if (bookId || !tag.attributes["r:id"] || tag.namespaces.r !== DOCUMENT_RELS)
          reject("外部工作簿 externalBook 关系无效");
        bookId = tag.attributes["r:id"];
      }));
      if (!bookId || links[0].Id !== bookId) reject("外部工作簿文件链关系无效");
    }
    const workbook = docs.get("xl/workbook.xml")!;
    const groups = [...workbook.matchAll(/<externalReferences\b[^>]*(?:\/>|>[\s\S]*?<\/externalReferences\s*>)/g)];
    if (groups.length > 1) reject("外部工作簿引用清单无效");
    const refs = new Set<string>();
    if (groups.length) {
      const workbookAttrs = attrs(/<workbook\b[^>]*>/.exec(workbook)?.[0] ?? "");
      checkedMetadataXml(groups[0][0], SPREADSHEET_NS, { externalReferences: null, externalReference: "externalReferences" }, tag => {
        if (tag.name !== "externalReference") return;
        const id = tag.attributes["r:id"];
        if (!id || refs.has(id) || !ids.has(id) || tag.namespaces.r !== DOCUMENT_RELS)
          reject("外部工作簿引用清单无效");
        refs.add(id);
      }, { "": workbookAttrs.xmlns, r: workbookAttrs["xmlns:r"] });
    }
    if (refs.size !== ids.size || [...workbook.matchAll(/<(?:[\w.-]+:)?externalReference\b/g)].length !== refs.size)
      reject("外部工作簿引用清单无效");
    for (const name of docs.keys()) {
      if (EXTERNAL_PART.test(name) && !parts.has(name)) reject("外部工作簿部件不能遗漏");
      if (EXTERNAL_RELS.test(name) && !parts.has(name.replace("externalLinks/_rels/", "externalLinks/").slice(0, -5)))
        reject("外部工作簿文件链不能遗漏");
    }
    return parts;
  }
  /** Emit a stored (uncompressed) ZIP in memory from the already bounded entries.
   * Reuses the preflight CRC routine; no new package or filesystem capability.
   */
  function parsingZip(entries: Record<string, Uint8Array>): Buffer {
    const local: Buffer[] = [], central: Buffer[] = [];
    let offset = 0;
    for (const [name, data] of Object.entries(entries)) {
      const n = Buffer.from(name), content = Buffer.from(data), crc = crc32(content);
      const header = Buffer.alloc(30), directory = Buffer.alloc(46);
      header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x0800, 6);
      header.writeUInt32LE(crc, 14); header.writeUInt32LE(content.length, 18);
      header.writeUInt32LE(content.length, 22); header.writeUInt16LE(n.length, 26);
      directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6);
      directory.writeUInt16LE(0x0800, 8); directory.writeUInt32LE(crc, 16);
      directory.writeUInt32LE(content.length, 20); directory.writeUInt32LE(content.length, 24);
      directory.writeUInt16LE(n.length, 28); directory.writeUInt32LE(offset, 42);
      local.push(header, n, content); central.push(directory, n);
      offset += header.length + n.length + content.length;
    }
    const directory = Buffer.concat(central), end = Buffer.alloc(22), count = Object.keys(entries).length;
    end.writeUInt32LE(0x06054b50); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
    end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...local, directory, end]);
  }
  const zip = checkedZip(bytes),
    docs = new Map<string, string>(),
    relationships = new Map<string, Record<string, string>[]>();
  const binaryParts = new Set<string>(), inertParts = new Set<string>();
  const relationshipUses = new Map<string, Map<string, Set<string>>>();
  const vmlParts = new Set<string>();
  let xmlTags = 0;
  for (let __cuhIterator3 = (zip)[Symbol.iterator](), __cuhStep3 = __cuhIterator3.next(); !__cuhStep3.done; __cuhStep3 = __cuhIterator3.next()) {
      const [name, content] = __cuhStep3.value;
    if (name.endsWith("/")) continue;
    const forbiddenPath = /(?:^|\/)(vbaProject[^/]*|activeX|embeddings|macrosheets?|dialogsheets?|EncryptedPackage|EncryptionInfo)(?:\/|\.|$)/i.exec(name)?.[1];
    if (forbiddenPath) {
      const reason = /^vba|^macrosheet/i.test(forbiddenPath) ? "宏部件" : /^activeX/i.test(forbiddenPath) ? "ActiveX 控件" :
        /^embeddings/i.test(forbiddenPath) ? "OLE 或未知嵌入部件" : /^dialogsheet/i.test(forbiddenPath) ? "对话工作表部件" : "加密部件";
      fail(name, `禁止${reason}`);
    }
    if (/externallinks/i.test(name) && !EXTERNAL_PART.test(name) && !EXTERNAL_RELS.test(name)) fail(name, "外部工作簿部件路径不受支持");
    if (/\.(?:exe|dll|com|scr|js|vbs|bat|cmd|ps1|hta|msi|jar)$/i.test(name)) fail(name, "禁止可执行文件扩展名");
    if (executableMagic(content)) fail(name, "拒绝伪装的二进制或可执行/嵌入容器内容");
    if (/\.(?:xml|rels)$/i.test(name) || VML_PART.test(name)) {
      const value = inPart(name, () => xml(content));
      if (VML_PART.test(name)) { inPart(name, () => staticVml(value)); vmlParts.add(name); inertParts.add(name); }
      inPart(name, () => readXml(value, tag => {
        if (++xmlTags > 1000000) reject("XML 结构资源超限");
        if (/^(?:vbaProject|activeX|ocx|oleObjects?|oleLink|ddeLink|ddeItems?|controls?|macroSheet|dialogSheet|script|object|embed|customUI)$/i.test(tag.name))
          reject(`禁止 ${tag.name} 执行/嵌入元素`);
        if (tag.name === "externalLink" && !EXTERNAL_PART.test(name)) reject("外部工作簿部件路径无效");
        if (tag.name === "definedName" && /^_xlnm\.(?:Auto_Open|Auto_Close)$/i.test(tag.attributes.name ?? "")) reject("禁止自动执行名称");
        const uses = relationshipUses.get(name) ?? new Map<string, Set<string>>();
        for (const [key, id] of Object.entries(tag.attributes)) {
          const [prefix, local] = key.split(":");
          if (!((tag.namespaces[prefix] === DOCUMENT_RELS && ["id", "embed", "link"].includes(local)) ||
            (VML_PART.test(name) && tag.namespaces[prefix] === OFFICE_NS && local === "relid"))) continue;
          const kinds = uses.get(id) ?? new Set<string>(); kinds.add(tag.name); uses.set(id, kinds);
        }
        relationshipUses.set(name, uses);
      }));
      // Examine only actual formula/defined-name content, never inventory text,
      // descriptions, comments or harmless names containing words such as DDE/OLE.
      for (const m of value.matchAll(/<(?:[\w.-]+:)?(f|definedName)\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?\1\s*>/g)) {
        const formula = inPart(name, () => unescapeXml(m[2].replace(/<!--[\s\S]*?-->/g, "")));
        const noStrings = formula.replace(/"(?:[^"]|"")*"/g, text => " ".repeat(text.length));
        const functionTokens = noStrings.replace(/'(?:[^']|'')*'/g, text => " ".repeat(text.length));
        if (/\b(?:EXEC(?:UTE)?|CALL|REGISTER(?:\.ID)?|RUN|EVALUATE|FORMULA(?:\.FILL)?|SET\.NAME|ON\.(?:TIME|ENTRY|KEY|SHEET))\s*\(/i.test(functionTokens) || /(?:^|[=(,+\-])\s*[^!|]*\|[^!]*!/.test(noStrings.replace(/'[^']*\[[^\]]+\][^']*'/g, "")))
          fail(name, "禁止 DDE 或执行型公式");
        const hyperlink = /\bHYPERLINK\s*\(\s*"((?:[^"]|"")*)"/i.exec(formula);
        if (hyperlink && noStrings.slice(hyperlink.index, hyperlink.index + 9).toUpperCase() === "HYPERLINK" &&
          !inertTarget(hyperlink[1].replace(/""/g, '"'), false) && !hyperlink[1].startsWith("#")) fail(name, "公式包含不支持或危险的超链接目标");
      }
      if (name.endsWith(".rels")) {
        const entries = inPart(name, () => metadataRelationships(value));
        relationships.set(name, entries);
      }
      docs.set(name, value);
    }
  }
  const types = docs.get("[Content_Types].xml"),
    workbook = docs.get("xl/workbook.xml"),
    rels = docs.get("xl/_rels/workbook.xml.rels");
  if (
    !types?.includes(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"
    ) ||
    !workbook ||
    !rels
  )
    reject("不是受支持的 xlsx 工作簿");
  const overrides = new Map<string, string>(),
    defaults = new Map<string, string>();
  inPart("[Content_Types].xml", () => checkedMetadataXml(types!, "http://schemas.openxmlformats.org/package/2006/content-types",
    { Types: null, Override: "Types", Default: "Types" }, tag => {
    if (tag.name === "Types") return;
    const a = tag.attributes,
      key = tag.name === "Override" ? a.PartName : a.Extension,
      destination = tag.name === "Override" ? overrides : defaults;
    if (!key || !a.ContentType || destination.has(tag.name === "Default" ? key.toLowerCase() : key))
      reject("工作簿内容类型无效");
    if ((tag.name === "Override" && (!key.startsWith("/") || !zip.has(key.slice(1)))) ||
      (tag.name === "Default" && !/^[a-z0-9]+$/i.test(key))) reject("内容类型路径或扩展名无效");
    if (tag.name === "Override" && /(?:macroEnabled|vbaProject|activeX|oleObject|oleLink|ddeLink)/i.test(a.ContentType)) reject(`禁止 ${key} 的执行/嵌入内容类型`);
    if (/externalLink/i.test(a.ContentType) &&
      (tag.name !== "Override" || a.ContentType !== EXTERNAL_LINK_TYPE ||
        !key.startsWith("/") || !EXTERNAL_PART.test(key.slice(1)) || !docs.has(key.slice(1))))
      reject("外部工作簿内容类型或路径无效");
    if (tag.name === "Override" && EXTERNAL_PART.test(key.slice(1)) && a.ContentType !== EXTERNAL_LINK_TYPE)
      reject("外部工作簿内容类型无效");
    destination.set(tag.name === "Default" ? key.toLowerCase() : key, a.ContentType);
  }));
  const contentTypeOf = (name: string) => overrides.get(`/${name}`) ?? defaults.get(name.split(".").at(-1)!.toLowerCase());
  for (let __cuhIterator7 = (zip.keys())[Symbol.iterator](), __cuhStep7 = __cuhIterator7.next(); !__cuhStep7.done; __cuhStep7 = __cuhIterator7.next()) {
      const name = __cuhStep7.value;
    if (name.endsWith("/") || name === "[Content_Types].xml") continue;
    const contentType = contentTypeOf(name);
    if (!contentType) fail(name, "缺少实际内容类型声明");
    if (
      !(EXTERNAL_PART.test(name) && contentType === EXTERNAL_LINK_TYPE) &&
      /(?:macroEnabled|vbaProject|activeX|externalLink|oleObject|oleLink|ddeLink)/i.test(
        contentType
      )
    )
      fail(name, `禁止内容类型 ${contentType}`);
    if (docs.has(name)) {
      if ((name.endsWith(".rels") && contentType !== RELS_TYPE) ||
        (VML_PART.test(name) && contentType !== VML_TYPE) ||
        (!name.endsWith(".rels") && !VML_PART.test(name) && contentType !== "application/xml" && !contentType.endsWith("+xml")))
        fail(name, `XML 部件与内容类型 ${contentType} 不匹配`);
    } else {
      inPart(name, () => {
        if (PRINTER_PART.test(name) && contentType === PRINTER_TYPE) printerSettings(zip.get(name)!);
        else if (/^xl\/media\/[^/]+$/.test(name) && IMAGE_TYPES[contentType]?.includes(name.split(".").at(-1)!.toLowerCase())) staticImage(zip.get(name)!, contentType);
        else reject(`不支持的二进制部件/内容类型 ${contentType}；仅允许已验证静态光栅图片或打印设置`);
      });
      binaryParts.add(name); inertParts.add(name);
    }
  }
  if (
    overrides.get("/xl/workbook.xml") !==
    MIME.xlsx.replace(".sheet", ".sheet.main+xml")
  )
    reject("不是标准 xlsx 工作簿内容类型");
  const referencedBinary = new Set<string>();
  const referencedVml = new Set<string>();
  function ownerOf(name: string): string {
    if (name === "_rels/.rels") return "";
    const match = /^(.*\/)?_rels\/([^/]+)\.rels$/.exec(name);
    if (!match || !docs.has(`${match[1] ?? ""}${match[2]}`)) return fail(name, "关系来源部件不存在或路径无效");
    return `${match[1] ?? ""}${match[2]}`;
  }
  function internalTarget(owner: string, target: string, relPart: string): string {
    if (!target || target.length > 512 || /[\\:%?#\x00-\x1f\x7f]/.test(target) || target.startsWith("//"))
      return fail(relPart, "内部关系目标无效或伪装为外部地址");
    const resolved = target.startsWith("/") ? target.slice(1) : path.posix.normalize(`${owner ? path.posix.dirname(owner) + "/" : ""}${target}`);
    if (resolved.startsWith("../") || !zip.has(resolved) || resolved.endsWith("/")) return fail(relPart, `内部关系目标部件不存在或越界: ${target}`);
    return resolved;
  }
  const byOwner = new Map<string, Map<string, Record<string, string>>>();
  for (const [name, entries] of relationships) byOwner.set(ownerOf(name), new Map(entries.map(a => [a.Id, a])));
  const requiredType: Record<string, string> = {
    pageSetup: "printerSettings", blip: "image", picture: "image", imagedata: "image", drawing: "drawing",
    legacyDrawing: "vmlDrawing", legacyDrawingHF: "vmlDrawing", hyperlink: "hyperlink", hlinkClick: "hyperlink", hlinkHover: "hyperlink",
    externalBook: "externalLinkPath", externalReference: "externalLink",
  };
  for (const [source, ids] of relationshipUses) for (const [id, kinds] of ids) {
    const relation = byOwner.get(source)?.get(id);
    if (!relation) fail(source, `XML 引用 ${id} 缺少来源部件的对应关系`);
    for (const kind of kinds) if (requiredType[kind] && relation.Type !== `${DOCUMENT_RELS}/${requiredType[kind]}`)
      fail(source, `${kind} 引用 ${id} 的关系类型不匹配`);
  }
  for (const [name, entries] of relationships) {
    const owner = ownerOf(name), uses = relationshipUses.get(owner);
    for (const a of entries) {
      if (/(?:vba|activeX|oleObject|oleLink|ddeLink|macrosheet|dialogsheet|attachedToolbars|control)/i.test(a.Type)) fail(name, `禁止执行/嵌入关系 ${a.Id}: ${a.Type}`);
      if (a.Type === `${DOCUMENT_RELS}/externalLinkPath`) {
        if (!EXTERNAL_RELS.test(name) || a.TargetMode !== "External" || !inertTarget(a.Target, true)) fail(name, `外部工作簿文件链 ${a.Id} 不是受支持的惰性 xlsx/xls 目标`);
        continue;
      }
      if (a.Type === `${DOCUMENT_RELS}/hyperlink` && a.TargetMode === "External") {
        if (!/^xl\/(?:worksheets|drawings)\/[^/]+\.xml$/.test(owner) ||
          ![...(uses?.get(a.Id) ?? [])].some(kind => ["hyperlink", "hlinkClick", "hlinkHover"].includes(kind)) || !inertTarget(a.Target, false))
          fail(name, `超链接 ${a.Id} 来源/引用无效或目标协议及内容不安全`);
        continue;
      }
      if (a.TargetMode === "External" || EXTERNAL_RELS.test(name)) fail(name, `不支持的外部关系 ${a.Id}: ${a.Type}`);
      if (a.Type === `${DOCUMENT_RELS}/externalLink`) {
        if (name !== "xl/_rels/workbook.xml.rels") fail(name, "外部工作簿部件关系来源无效");
        inPart(name, () => externalPartTarget(a));
      } else if (/externalLink/i.test(a.Type)) fail(name, `不支持的外部工作簿关系类型 ${a.Type}`);
      const target = internalTarget(owner, a.Target, name), type = contentTypeOf(target);
      if (a.Type === `${DOCUMENT_RELS}/printerSettings`) {
        if (!/^xl\/worksheets\/[^/]+\.xml$/.test(owner) || !uses?.get(a.Id)?.has("pageSetup") ||
          !PRINTER_PART.test(target) || type !== PRINTER_TYPE) fail(name, `打印设置关系 ${a.Id} 的来源、pageSetup 引用或目标内容类型无效`);
        referencedBinary.add(target);
      } else if (a.Type === `${DOCUMENT_RELS}/image`) {
        if ((!/^xl\/(?:drawings|worksheets)\/[^/]+\.xml$/.test(owner) && !vmlParts.has(owner)) ||
          ![...(uses?.get(a.Id) ?? [])].some(kind => ["blip", "picture", "imagedata"].includes(kind)) || !IMAGE_TYPES[type ?? ""] || !binaryParts.has(target))
          fail(name, `图片关系 ${a.Id} 的来源、引用或目标内容类型无效`);
        referencedBinary.add(target);
      } else if (binaryParts.has(target)) fail(name, `二进制 ${target} 不能通过 ${a.Type} 关系伪装`);
      if (a.Type === `${DOCUMENT_RELS}/vmlDrawing`) {
        if (!/^xl\/worksheets\/[^/]+\.xml$/.test(owner) ||
          ![...(uses?.get(a.Id) ?? [])].some(kind => ["legacyDrawing", "legacyDrawingHF"].includes(kind)) || !vmlParts.has(target) || type !== VML_TYPE)
          fail(name, `VML 页眉静态图片关系 ${a.Id} 的来源、引用或类型无效`);
        referencedVml.add(target);
      } else if (vmlParts.has(target)) fail(name, "VML 静态图片不能通过未知关系引用");
      if (a.Type === `${DOCUMENT_RELS}/drawing`) {
        if (!/^xl\/worksheets\/[^/]+\.xml$/.test(owner) || !uses?.get(a.Id)?.has("drawing") ||
          !/^xl\/drawings\/[^/]+\.xml$/.test(target) || type !== DRAWING_TYPE) fail(name, `drawing 关系 ${a.Id} 来源、引用或类型无效`);
        inertParts.add(target);
      }
    }
  }
  for (const part of binaryParts) if (!referencedBinary.has(part)) fail(part, "静态二进制缺少合法来源关系与引用，不能接受未知嵌入");
  for (const part of vmlParts) if (!referencedVml.has(part)) fail(part, "VML 静态图片缺少合法工作表来源引用");
  const externalParts = inPart("xl/workbook.xml", () => checkedExternalBooks(docs, overrides, defaults, relationships));
  for (const part of externalParts) inertParts.add(part);
  for (const name of relationships.keys()) if (inertParts.has(ownerOf(name))) inertParts.add(name);
  const targets = new Map<string, string>();
  for (let __cuhIterator8 = (rels.matchAll(/<Relationship\b[^>]*\/?\s*>/g))[Symbol.iterator](), __cuhStep8 = __cuhIterator8.next(); !__cuhStep8.done; __cuhStep8 = __cuhIterator8.next()) {
      const m = __cuhStep8.value;
    const a = attrs(m[0]);
    if (!a.Id || !a.Target || targets.has(a.Id)) reject("工作表关系无效");
    if (a.Type?.endsWith("/worksheet")) {
      if (/[\\:#?]/.test(a.Target)) reject("工作表关系无效");
      const target = a.Target.startsWith("/")
        ? a.Target.slice(1)
        : path.posix.normalize(`xl/${a.Target}`);
      if (!/^xl\/worksheets\/[^/]+\.xml$/.test(target))
        reject("工作表关系无效");
      targets.set(a.Id, target);
    }
  }
  const sheets: RawSheet[] = [],
    used = new Set<string>(),
    names = new Set<string>();
  let totalCells = 0,
    totalRows = 0;
  for (let __cuhIterator9 = (workbook.matchAll(/<sheet\b[^>]*\/?\s*>/g))[Symbol.iterator](), __cuhStep9 = __cuhIterator9.next(); !__cuhStep9.done; __cuhStep9 = __cuhIterator9.next()) {
      const m = __cuhStep9.value;
    const a = attrs(m[0]),
      target = targets.get(a["r:id"]),
      name = a.name;
    if (
      !target ||
      used.has(target) ||
      !name ||
      name.length > 128 ||
      /^(?:__proto__|constructor|prototype)$/i.test(name) ||
      names.has(name) ||
      sheets.length >= MAX_SHEETS
    )
      reject("工作表清单无效或超过 64 张");
    used.add(target);
    names.add(name);
    const sheet = docs.get(target);
    if (!sheet || !/<worksheet\b/.test(sheet) || !/<sheetData\b/.test(sheet))
      reject("工作表无法完整提取");
    if (
      overrides.get(`/${target}`) !==
      "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"
    )
      reject("工作表内容类型无效");
    for (let __cuhIterator10 = (sheet.matchAll(/<dimension\b[^>]*>/g))[Symbol.iterator](), __cuhStep10 = __cuhIterator10.next(); !__cuhStep10.done; __cuhStep10 = __cuhIterator10.next()) {
      const d = __cuhStep10.value;
      const ref = attrs(d[0]).ref;
      if (!ref) reject("工作表范围无效");
      checkRange(ref);
    }
    const cells = new Map<string, string>(),
      rows = new Set<number>(),
      byRow = new Map<number, Array<[string, string]>>();
    for (let __cuhIterator11 = (sheet.matchAll(
      /<row\b[^>]*(?:\/>|>[\s\S]*?<\/row\s*>)/g
    ))[Symbol.iterator](), __cuhStep11 = __cuhIterator11.next(); !__cuhStep11.done; __cuhStep11 = __cuhIterator11.next()) {
      const row = __cuhStep11.value;
      const n = Number(attrs(row[0].slice(0, row[0].indexOf(">") + 1)).r);
      if (!Number.isInteger(n) || n < 1 || n > MAX_ROWS || rows.has(n))
        reject("工作表行号无效或资源超限");
      rows.add(n);
      const rowCells: Array<[string, string]> = [];
      byRow.set(n, rowCells);
      for (let __cuhIterator12 = (row[0].matchAll(
        /<c\b[^>]*(?:\/>|>[\s\S]*?<\/c\s*>)/g
      ))[Symbol.iterator](), __cuhStep12 = __cuhIterator12.next(); !__cuhStep12.done; __cuhStep12 = __cuhIterator12.next()) {
      const cell = __cuhStep12.value;
        const ref = attrs(cell[0].slice(0, cell[0].indexOf(">") + 1)).r;
        if (
          !ref ||
          address(ref).r + 1 !== n ||
          cells.has(ref) ||
          cell[0].length > MAX_TEXT * 4 ||
          ++totalCells > MAX_CELLS
        )
          reject("工作表单元格无效或资源超限");
        cells.set(ref, cell[0]);
        rowCells.push([ref, cell[0]]);
      }
    }
    const declaredCells = [...Array.from(sheet.matchAll(/<c\b/g))].length,
      declaredRows = [...Array.from(sheet.matchAll(/<row\b/g))].length;
    if (
      cells.size !== declaredCells ||
      rows.size !== declaredRows ||
      (totalRows += rows.size) > MAX_TOTAL_ROWS
    )
      reject("工作表无法完整提取或资源超限");
    sheets.push({ name, cells, rows, byRow });
  }
  if (
    !sheets.length ||
    used.size !== targets.size ||
    [...Array.from(docs.keys())]
      .filter(n => /^xl\/worksheets\/[^/]+\.xml$/.test(n))
      .some(n => !used.has(n))
  )
    reject("不能遗漏工作表");
  const sst = docs.get("xl/sharedStrings.xml");
  if (sst) {
    let count = 0;
    for (let __cuhIterator13 = (sst.matchAll(/<si\b[^>]*>[\s\S]*?<\/si\s*>/g))[Symbol.iterator](), __cuhStep13 = __cuhIterator13.next(); !__cuhStep13.done; __cuhStep13 = __cuhIterator13.next()) { const s = __cuhStep13.value; if (++count > MAX_CELLS || s[0].length > MAX_TEXT * 4)
        reject("共享字符串资源超限"); }
    if (count !== [...Array.from(sst.matchAll(/<si\b/g))].length)
      reject("共享字符串无法完整提取");
  }
  const isolatedTypes = new Set(["externalLink", "printerSettings", "image", "drawing", "vmlDrawing", "hyperlink"].map(kind => `${DOCUMENT_RELS}/${kind}`));
  if (!inertParts.size && ![...relationships.values()].some(entries => entries.some(a => isolatedTypes.has(a.Type))))
    return { sheets, parsingBytes: bytes };
  // Parsing-only archive AFTER validating the entire ORIGINAL package. No static
  // binary, driver data, hyperlink or externalBook entry point reaches SheetJS.
  // Formula/cache/cell rawXml are unchanged; the original bytes are hashed/stored.
  const parsingEntries: Record<string, Uint8Array> = Object.create(null);
  for (const [name, content] of zip) {
    if (inertParts.has(name) || name.startsWith("xl/externalLinks/")) continue;
    let value = docs.get(name);
    if (name === "xl/workbook.xml")
      value = value!.replace(/<externalReferences\b[^>]*(?:\/>|>[\s\S]*?<\/externalReferences\s*>)/g, "");
    else if (name.endsWith(".rels"))
      value = value!.replace(/<(?:[\w.-]+:)?Relationship\b[^>]*\/?\s*>/g, tag =>
        isolatedTypes.has(attrs(tag).Type) ? "" : tag);
    else if (name === "[Content_Types].xml")
      value = value!.replace(/<(?:[\w.-]+:)?Override\b[^>]*\/?\s*>/g, tag =>
        inertParts.has((attrs(tag).PartName ?? "").slice(1)) ? "" : tag)
        .replace(/<(?:[\w.-]+:)?Default\b[^>]*\/?\s*>/g, tag => {
          const a = attrs(tag); return a.Extension?.toLowerCase() === "bin" || !!IMAGE_TYPES[a.ContentType] ? "" : tag;
        });
    else if (value && /^xl\/worksheets\/[^/]+\.xml$/.test(name)) {
      value = value.replace(/<(?:[\w.-]+:)?(?:hyperlinks|drawing|picture|legacyDrawing|legacyDrawingHF)\b[^>]*(?:\/>|>[\s\S]*?<\/(?:[\w.-]+:)?(?:hyperlinks|drawing|picture|legacyDrawing|legacyDrawingHF)\s*>)/g, "")
        .replace(/<(?:[\w.-]+:)?pageSetup\b[^>]*>/g, tag => tag.replace(/\s+[\w.-]+:id\s*=\s*(["'])[^"']*\1/g, ""));
    }
    parsingEntries[name] = value !== docs.get(name) ? Buffer.from(value!) : content;
  }
  return { sheets, parsingBytes: parsingZip(parsingEntries) };
}

type XlsEvidence = {
  sheetNames: string[];
  rows: Array<Map<number, string[]>>;
  formulas: Array<Set<string>>;
};
/** Strict CFB v3 structural preflight, including FAT/miniFAT cycles and overlapping allocations. */
function checkedXls(bytes: Buffer): XlsEvidence {
  const END = 0xfffffffe,
    FREE = 0xffffffff;
  if (
    bytes.length < 512 ||
    bytes.length % 512 ||
    bytes.readUInt16LE(26) !== 3 ||
    bytes.readUInt16LE(28) !== 0xfffe ||
    bytes.readUInt16LE(30) !== 9 ||
    bytes.readUInt16LE(32) !== 6 ||
    bytes.readUInt32LE(40) !== 0 ||
    bytes.readUInt32LE(56) !== 4096
  )
    reject("不支持或无效的 xls CFB 结构");
  const sectors = bytes.length / 512 - 1;
  const sector = (id: number): Buffer => {
    if (id >= sectors) reject("CFB 扇区越界");
    return bytes.subarray((id + 1) * 512, (id + 2) * 512);
  };
  const fatCount = bytes.readUInt32LE(44),
    difCount = bytes.readUInt32LE(72),
    miniCount = bytes.readUInt32LE(64);
  if (
    !fatCount ||
    fatCount > sectors ||
    difCount > sectors ||
    miniCount > sectors
  )
    reject("CFB 资源超限");
  const fatIds: number[] = [],
    reserved = new Set<number>();
  const addFat = (id: number) => {
    if (id === FREE) return;
    if (id >= sectors || reserved.has(id)) reject("CFB FAT 无效");
    reserved.add(id);
    fatIds.push(id);
  };
  for (let i = 0; i < 109; i++) addFat(bytes.readUInt32LE(76 + i * 4));
  let dif = bytes.readUInt32LE(68);
  for (let i = 0; i < difCount; i++) {
    if (dif >= sectors || reserved.has(dif)) reject("CFB DIFAT 无效");
    reserved.add(dif);
    const data = sector(dif);
    for (let k = 0; k < 127; k++) addFat(data.readUInt32LE(k * 4));
    dif = data.readUInt32LE(508);
  }
  if (difCount ? dif !== END : dif !== END && dif !== FREE)
    reject("CFB DIFAT 无效");
  if (fatIds.length !== fatCount || fatCount * 128 < sectors)
    reject("CFB FAT 不一致");
  const fat = fatIds.flatMap(id =>
    Array.from({ length: 128 }, (_, i) => sector(id).readUInt32LE(i * 4))
  );
  for (let __cuhIterator14 = (reserved)[Symbol.iterator](), __cuhStep14 = __cuhIterator14.next(); !__cuhStep14.done; __cuhStep14 = __cuhIterator14.next()) { const id = __cuhStep14.value; if (fat[id] !== (fatIds.includes(id) ? 0xfffffffd : 0xfffffffc))
      reject("CFB FAT 标记无效"); }
  function chain(
    start: number,
    table: number[],
    limit: number,
    allocations: Set<number>
  ): number[] {
    const output: number[] = [];
    let id = start;
    while (id !== END) {
      if (
        id >= table.length ||
        id >= limit ||
        allocations.has(id) ||
        output.length >= limit
      )
        reject("CFB 链越界、重叠或循环");
      allocations.add(id);
      output.push(id);
      id = table[id];
    }
    return output;
  }
  const dirIds = chain(bytes.readUInt32LE(48), fat, sectors, reserved);
  if (!dirIds.length || dirIds.length > 128) reject("CFB 目录资源超限");
  const dir = Buffer.concat(dirIds.map(sector));
  type Stream = { name: string; start: number; size: number; type: number };
  const streams: Stream[] = [];
  let root: Stream | undefined,
    aggregate = 0;
  for (let p = 0; p < dir.length; p += 128) {
    const type = dir[p + 66];
    if (!type) continue;
    const length = dir.readUInt16LE(p + 64);
    if (
      ![1, 2, 5].includes(type) ||
      length < 2 ||
      length > 64 ||
      length % 2 ||
      dir.readUInt32LE(p + 124)
    )
      reject("CFB 目录无效");
    const name = dir.subarray(p, p + length - 2).toString("utf16le");
    const stream = {
      name,
      type,
      start: dir.readUInt32LE(p + 116),
      size: dir.readUInt32LE(p + 120),
    };
    if (/(?:vba|macro|activex|objectpool|encrypted|encryption)/i.test(name))
      reject("拒绝宏、加密或嵌入内容");
    if (dir.readUInt16LE(p + length - 2) !== 0 || name.includes("\0"))
      reject("CFB 目录名称无效");
    if (stream.size > MAX_BYTES || (aggregate += stream.size) > MAX_INFLATED)
      reject("CFB 资源超限");
    if (type === 5) {
      if (root || p !== 0) reject("CFB 根目录无效");
      root = stream;
    } else {
      if (
        type !== 2 ||
        !/^(?:Workbook|Book|\x05SummaryInformation|\x05DocumentSummaryInformation|\x01CompObj|\x01Sh33tJ5)$/i.test(
          name
        ) ||
        streams.some(s => s.name.toLowerCase() === name.toLowerCase())
      )
        reject("不支持的 CFB 内容");
      streams.push(stream);
    }
  }
  const visited = new Set<number>([0]),
    pending = [dir.readUInt32LE(76)];
  if (dir.readUInt32LE(68) !== FREE || dir.readUInt32LE(72) !== FREE)
    reject("CFB 根目录指针无效");
  while (pending.length) {
    const index = pending.pop()!;
    if (index === FREE) continue;
    if (
      index >= dir.length / 128 ||
      visited.has(index) ||
      dir[index * 128 + 66] !== 2
    )
      reject("CFB 目录树越界或循环");
    visited.add(index);
    const p = index * 128;
    if (dir.readUInt32LE(p + 76) !== FREE) reject("CFB 流目录指针无效");
    pending.push(dir.readUInt32LE(p + 68), dir.readUInt32LE(p + 72));
  }
  if (visited.size !== streams.length + 1) reject("CFB 目录不能遗漏流");
  if (
    !root ||
    streams.filter(s => /^(Workbook|Book)$/i.test(s.name)).length !== 1
  )
    reject("没有唯一 xls 工作簿");
  const rootIds = root.size ? chain(root.start, fat, sectors, reserved) : [];
  if (rootIds.length !== Math.ceil(root.size / 512)) reject("CFB 根流大小无效");
  const miniIds = miniCount
    ? chain(bytes.readUInt32LE(60), fat, sectors, reserved)
    : [];
  if (miniIds.length !== miniCount) reject("CFB miniFAT 大小无效");
  const miniFat = miniIds.flatMap(id =>
    Array.from({ length: 128 }, (_, i) => sector(id).readUInt32LE(i * 4))
  );
  const rootBytes = Buffer.concat(rootIds.map(sector)).subarray(0, root.size),
    usedMini = new Set<number>();
  let workbook: Buffer | undefined;
  for (const s of streams) {
    const mini = s.size < 4096,
      ids = s.size
        ? chain(
            s.start,
            mini ? miniFat : fat,
            mini ? Math.floor(root.size / 64) : sectors,
            mini ? usedMini : reserved
          )
        : [];
    if (ids.length !== Math.ceil(s.size / (mini ? 64 : 512)))
      reject("CFB 流大小无效");
    const content = Buffer.concat(
      ids.map(id =>
        mini ? rootBytes.subarray(id * 64, (id + 1) * 64) : sector(id)
      )
    ).subarray(0, s.size);
    if (/^(Workbook|Book)$/i.test(s.name)) workbook = content;
  }
  if (
    !workbook ||
    workbook.length < 8 ||
    workbook.readUInt16LE(0) !== 0x0809 ||
    workbook.readUInt16LE(6) !== 0x0005
  )
    reject("仅支持标准 BIFF8 xls 工作簿");
  let sheets = 0,
    records = 0,
    cells = 0;
  const offsets: number[] = [],
    sheetNames: string[] = [];
  const recordList: Array<{
    p: number;
    id: number;
    data: Buffer;
    raw: string;
  }> = [];
  for (let p = 0; p < workbook.length; ) {
    if (p + 4 > workbook.length) reject("xls 记录无效");
    const id = workbook.readUInt16LE(p),
      length = workbook.readUInt16LE(p + 2),
      data = workbook.subarray(p + 4, p + 4 + length);
    if (p + 4 + length > workbook.length || ++records > 1000000)
      reject("xls 记录无效或资源超限");
    if (
      id === 0x002f ||
      id === 0x00d3 ||
      id === 0x005d ||
      id === 0x0023 ||
      id === 0x01b8
    )
      reject("拒绝 xls 加密、宏、外链或嵌入内容");
    if (id === 0x01ae && (length !== 4 || data.readUInt16LE(2) !== 0x0401))
      reject("拒绝 xls 外部链接");
    if (id === 0x0085) {
      if (
        length < 8 ||
        data[5] !== 0 ||
        ++sheets > MAX_SHEETS ||
        !data[6] ||
        data[7] > 1 ||
        length !== 8 + data[6] * (data[7] ? 2 : 1)
      )
        reject("xls 非标准工作表或工作表过多");
      const name = data[7]
          ? data.subarray(8).toString("utf16le")
          : data.subarray(8).toString("latin1"),
        offset = data.readUInt32LE(0);
      if (
        name.length > 128 ||
        /^(?:__proto__|constructor|prototype)$/i.test(name) ||
        sheetNames.includes(name) ||
        offsets.includes(offset) ||
        offset + 8 > workbook.length ||
        workbook.readUInt16LE(offset) !== 0x0809 ||
        workbook.readUInt16LE(offset + 6) !== 0x0010
      )
        reject("xls 工作表地址或名称无效");
      sheetNames.push(name);
      offsets.push(offset);
    }
    if (
      [
        0x0006, 0x0203, 0x027e, 0x0204, 0x00fd, 0x0205, 0x0201, 0x00bd, 0x00be,
      ].includes(id)
    ) {
      if (
        length < 6 ||
        data.readUInt16LE(0) >= MAX_ROWS ||
        data.readUInt16LE(2) >= MAX_COLS
      )
        reject("xls 单元格资源超限");
      const multi = id === 0x00bd || id === 0x00be;
      if (
        multi &&
        (data.readUInt16LE(length - 2) >= MAX_COLS ||
          data.readUInt16LE(length - 2) < data.readUInt16LE(2))
      )
        reject("xls 单元格资源超限");
      cells += multi
        ? data.readUInt16LE(length - 2) - data.readUInt16LE(2) + 1
        : 1;
      if (cells > MAX_CELLS) reject("xls 单元格资源超限");
    }
    if (
      id === 0x0200 &&
      (length < 14 ||
        data.readUInt32LE(4) > MAX_ROWS ||
        data.readUInt16LE(10) > MAX_COLS)
    )
      reject("xls 行列资源超限");
    if (
      id === 0x0208 &&
      (length < 16 ||
        data.readUInt16LE(0) >= MAX_ROWS ||
        data.readUInt16LE(4) > MAX_COLS)
    )
      reject("xls 原行资源超限");
    if (
      id === 0x00fc &&
      (length < 8 ||
        data.readUInt32LE(0) > MAX_CELLS ||
        data.readUInt32LE(4) > MAX_CELLS ||
        data.readUInt32LE(4) > data.readUInt32LE(0))
    )
      reject("xls 共享字符串资源超限");
    recordList.push({
      p,
      id,
      data,
      raw: workbook.subarray(p, p + 4 + length).toString("hex"),
    });
    p += 4 + length;
  }
  if (!sheets) reject("xls 没有工作表");
  const rows = offsets.map(() => new Map<number, string[]>()),
    formulas = offsets.map(() => new Set<string>());
  let currentSheet = -1,
    worksheetBofs = 0;
  for (const record of recordList) {
    if (record.id === 0x0809) {
      currentSheet = offsets.indexOf(record.p);
      if (
        record.data.length < 4 ||
        record.data.readUInt16LE(2) !== (record.p === 0 ? 0x0005 : 0x0010) ||
        (record.p !== 0 && currentSheet < 0)
      )
        reject("xls 非标准或遗漏工作表");
      if (currentSheet >= 0) worksheetBofs++;
    }
    if (
      [
        0x0208, 0x0006, 0x0203, 0x027e, 0x0204, 0x00fd, 0x0205, 0x0201, 0x00bd,
        0x00be,
      ].includes(record.id)
    ) {
      if (currentSheet < 0) reject("xls 原行位置无效");
      const n = record.data.readUInt16LE(0) + 1,
        list = rows[currentSheet].get(n) ?? [];
      list.push(record.raw);
      rows[currentSheet].set(n, list);
      if (record.id === 0x0006)
        formulas[currentSheet].add(
          XLSX.utils.encode_cell({ r: n - 1, c: record.data.readUInt16LE(2) })
        );
    }
    if (record.id === 0x000a) currentSheet = -1;
  }
  if (
    worksheetBofs !== sheets ||
    rows.reduce((n, row) => n + row.size, 0) > MAX_TOTAL_ROWS
  )
    reject("xls 工作表或原行不能完整提取");
  return { sheetNames, rows, formulas };
}
function rowEvidence(
  sheetIndex: number,
  sheetName: string,
  rowNumber: number,
  cells: (string | number | null)[],
  evidence: unknown
): OriginalWorkbookManifest["sheets"][number]["rows"][number] {
  const originalContent = JSON.stringify({
    sheetIndex,
    sheetName,
    rowNumber,
    evidence,
  });
  return {
    rowNumber,
    originalRowHash: hash(originalContent),
    originalContent,
    cells,
  };
}
function workbookManifest(
  bytes: Buffer,
  raw?: RawSheet[],
  xls?: XlsEvidence
): OriginalWorkbookManifest {
  let wb: XLSX.WorkBook;
  try {
    // SheetJS is a pure reader, not a calculation/refresh engine. For externalBook
    // xlsx files it receives only the preflighted, link-free in-memory derivative.
    wb = XLSX.read(bytes, {
      type: "buffer",
      cellFormula: true,
      cellText: true,
      cellNF: true,
      cellDates: false,
      sheetStubs: true,
      bookVBA: false,
      WTF: true,
    });
  } catch {
    return reject("工作簿无法完整提取，请提供未加密的标准文件");
  }
  if (
    !wb.SheetNames?.length ||
    wb.SheetNames.length > MAX_SHEETS ||
    new Set(wb.SheetNames).size !== wb.SheetNames.length ||
    (raw &&
      (raw.length !== wb.SheetNames.length ||
        raw.some((s, i) => s.name !== wb.SheetNames[i])))
  )
    reject("工作表无法完整提取");
  if (
    xls &&
    (xls.sheetNames.length !== wb.SheetNames.length ||
      xls.sheetNames.some((name, i) => name !== wb.SheetNames[i]))
  )
    reject("xls 工作表不能遗漏");
  const manifest: OriginalWorkbookManifest = { sheets: [] };
  let totalRows = 0,
    totalCells = 0,
    totalContent = 0;
  wb.SheetNames.forEach((sheetName, sheetIndex) => {
    if (sheetName.length > 128) reject("工作表名称过长");
    const ws = wb.Sheets[sheetName];
    if (!ws) reject("工作表无法提取");
    if (ws["!ref"]) checkRange(ws["!ref"]);
    const map = new Map<
      number,
      Array<{ ref: string; c: number; cell: XLSX.CellObject }>
    >();
    for (const ref of Object.keys(ws)) {
      if (ref.startsWith("!")) continue;
      const a = address(ref),
        cell = ws[ref] as XLSX.CellObject;
      if (
        ++totalCells > MAX_CELLS ||
        !cell ||
        (raw && !raw[sheetIndex].cells.has(ref))
      )
        reject("单元格无法完整提取或资源超限");
      if (xls && !xls.rows[sheetIndex].has(a.r + 1))
        reject("xls 单元格不能完整映射到原行");
      const row = map.get(a.r + 1) ?? [];
      row.push({ ref, c: a.c, cell });
      map.set(a.r + 1, row);
    }
    if (raw)
      for (let __cuhIterator15 = (raw[sheetIndex].rows)[Symbol.iterator](), __cuhStep15 = __cuhIterator15.next(); !__cuhStep15.done; __cuhStep15 = __cuhIterator15.next()) { const row = __cuhStep15.value; if (!map.has(row)) map.set(row, []); }
    if (xls)
      for (let __cuhIterator16 = (xls.rows[sheetIndex].keys())[Symbol.iterator](), __cuhStep16 = __cuhIterator16.next(); !__cuhStep16.done; __cuhStep16 = __cuhIterator16.next()) { const row = __cuhStep16.value; if (!map.has(row)) map.set(row, []); }
    const rows: OriginalWorkbookManifest["sheets"][number]["rows"] = [];
    for (const [rowNumber, entries] of [...Array.from(map)].sort((a, b) => a[0] - b[0])) {
      if (++totalRows > MAX_TOTAL_ROWS) reject("原行清单资源超限");
      const cells: (string | number | null)[] = [],
        evidence: unknown[] = [];
      for (let __cuhIterator17 = (entries.sort((a, b) => a.c - b.c))[Symbol.iterator](), __cuhStep17 = __cuhIterator17.next(); !__cuhStep17.done; __cuhStep17 = __cuhIterator17.next()) {
      const { ref, c, cell } = __cuhStep17.value;
        while (cells.length <= c) cells.push(null);
        if (
          (typeof cell.v === "string" && cell.v.length > MAX_TEXT) ||
          (cell.f && cell.f.length > MAX_TEXT)
        )
          reject("单元格文本资源超限");
        if (
          cell.t === "n" &&
          (typeof cell.v !== "number" || !Number.isFinite(cell.v))
        )
          reject("数字单元格无效");
        if (!["n", "s", "str", "b", "e", "z"].includes(cell.t))
          reject("不支持的单元格类型");
        // Formula caches are evidence only, never importable numbers. Do not reconstruct lost numeric digits.
        const formulaPresent = Boolean(
          cell.f ||
            cell.F ||
            /<f\b/.test(raw?.[sheetIndex].cells.get(ref) ?? "") ||
            xls?.formulas[sheetIndex].has(ref)
        );
        cells[c] = formulaPresent
          ? null
          : cell.t === "n"
            ? (cell.v as number)
            : cell.t === "b"
              ? String(cell.v)
              : cell.t === "e"
                ? (cell.w ?? `#ERROR:${cell.v}`)
                : typeof cell.v === "string"
                  ? cell.v
                  : null;
        const numericPrecisionWarning =
          cell.t === "n" &&
          typeof cell.v === "number" &&
          ((Number.isInteger(cell.v) && Math.abs(cell.v) >= 1e15) ||
            (!Number.isSafeInteger(cell.v) && Number.isInteger(cell.v)));
        evidence.push({
          cell: ref,
          type: cell.t,
          value: cell.v ?? null,
          formulaPresent,
          formula: cell.f ?? null,
          arrayFormula: cell.F ?? null,
          formattedText: cell.w ?? null,
          numberFormat: cell.z ?? null,
          numericPrecisionWarning,
          rawXml: raw?.[sheetIndex].cells.get(ref) ?? null,
        });
      }
      const extractedRefs = new Set(entries.map(e => e.ref));
      if (raw)
        for (const [ref, rawXml] of raw[sheetIndex].byRow.get(rowNumber) ?? [])
          if (!extractedRefs.has(ref)) {
            if (!/^<c\b[^>]*\/>$/.test(rawXml) && /<(?:v|f|is)\b/.test(rawXml))
              reject("单元格未被完整提取");
            evidence.push({ cell: ref, type: "empty", rawXml });
          }
      if (xls)
        evidence.push({
          kind: "biff8-row-records",
          recordsHex: xls.rows[sheetIndex].get(rowNumber) ?? [],
        });
      const row = rowEvidence(
        sheetIndex,
        sheetName,
        rowNumber,
        cells,
        evidence
      );
      if (
        (totalContent += Buffer.byteLength(JSON.stringify(row)) + 1) >
        MAX_MANIFEST
      )
        reject("原行清单超过 8MiB，请拆分文件");
      rows.push(row);
    }
    manifest.sheets.push({ sheetIndex, sheetName, rows });
  });
  if (Buffer.byteLength(JSON.stringify(manifest)) > MAX_MANIFEST)
    reject("原行清单超过 8MiB，请拆分文件");
  return manifest;
}
function csvManifest(bytes: Buffer): OriginalWorkbookManifest {
  const text = utf8(bytes);
  if (
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text) ||
    /^\s*(?:MZ|#!|<\?xml|<!doctype|<html\b|<svg\b|%PDF-|PK\x03\x04)/i.test(text)
  )
    reject("csv 包含二进制或伪装内容");
  const rows: OriginalWorkbookManifest["sheets"][number]["rows"] = [];
  let fields: string[] = [],
    value = "",
    quoted = false,
    closed = false,
    start = 0,
    totalCells = 0,
    contentSize = 0;
  const field = () => {
    if (
      value.length > MAX_TEXT ||
      fields.length >= MAX_COLS ||
      ++totalCells > MAX_CELLS
    )
      reject("csv 单元格资源超限");
    fields.push(value);
    value = "";
    closed = false;
  };
  const row = (end: number) => {
    field();
    if (rows.length >= MAX_ROWS) reject("csv 行数资源超限");
    const record = text.slice(start, end),
      cells = fields;
    const evidence = {
      rawRecord: record,
      cells,
      formulaLikeColumns: cells.flatMap((v, i) =>
        /^[\s]*[=+@-]/.test(v) ? [i] : []
      ),
    };
    const output = rowEvidence(0, "CSV", rows.length + 1, cells, evidence);
    if (
      (contentSize += Buffer.byteLength(JSON.stringify(output)) + 1) >
      MAX_MANIFEST
    )
      reject("原行清单超过 8MiB，请拆分文件");
    rows.push(output);
    fields = [];
  };
  for (let p = 0; p < text.length; p++) {
    const ch = text[p];
    if (quoted) {
      if (ch === '"') {
        if (text[p + 1] === '"') {
          value += '"';
          p++;
        } else {
          quoted = false;
          closed = true;
        }
      } else value += ch;
    } else if (ch === '"') {
      if (value.length || closed) reject("csv 引号无效");
      quoted = true;
    } else if (ch === ",") field();
    else if (ch === "\r" || ch === "\n") {
      row(p);
      if (ch === "\r" && text[p + 1] === "\n") p++;
      start = p + 1;
    } else {
      if (closed) reject("csv 引号后内容无效");
      value += ch;
    }
    if (value.length > MAX_TEXT) reject("csv 单元格资源超限");
  }
  if (quoted) reject("csv 引号未闭合");
  if (start < text.length) row(text.length);
  if (!rows.length) reject("csv 没有原行");
  const manifest = { sheets: [{ sheetIndex: 0, sheetName: "CSV", rows }] };
  if (Buffer.byteLength(JSON.stringify(manifest)) > MAX_MANIFEST)
    reject("原行清单超过 8MiB，请拆分文件");
  return manifest;
}

export function inspectCustomerUploadFile(file: FileInput): {
  bytes: Buffer;
  fileName: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  manifest: OriginalWorkbookManifest | null;
} {
  if (!file || typeof file !== "object") reject("上传文件无效");
  const { name, ext } = filename(file.fileName),
    bytes = decodeBase64(file.base64);
  if (typeof file.mimeType !== "string" || file.mimeType !== MIME[ext])
    reject("文件 MIME 与格式不匹配");
  let manifest: OriginalWorkbookManifest;
  if (ext === "xlsx") {
    if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50)
      reject("xlsx 魔术字节不匹配");
    const checked = checkedXlsx(bytes);
    manifest = workbookManifest(checked.parsingBytes, checked.sheets);
  } else if (ext === "xls") {
    if (!bytes.subarray(0, 8).equals(CFB_MAGIC)) reject("xls 魔术字节不匹配");
    manifest = workbookManifest(bytes, undefined, checkedXls(bytes));
  } else manifest = csvManifest(bytes);
  return {
    bytes,
    fileName: name,
    mimeType: MIME[ext],
    byteSize: bytes.length,
    sha256: hash(bytes),
    manifest,
  };
}

function checkedRoot(root: string): { root: string; testing: boolean } {
  if (
    typeof root !== "string" ||
    !path.isAbsolute(root) ||
    root !== path.normalize(root) ||
    root.includes("\0") ||
    root.split(path.sep).some(p => /^(public|uploads)$/i.test(p)) ||
    root === "/opt/releases" ||
    root.startsWith("/opt/releases/")
  )
    reject("私有存储配置无效");
  const testing =
    process.env.NODE_ENV === "test" &&
    path.dirname(root) === os.tmpdir() &&
    /^[\w.-]+[A-Za-z0-9]{6}$/.test(path.basename(root));
  if (root !== ROOT && !testing) reject("私有存储必须使用固定共享目录");
  return { root, testing };
}
async function openRoot(
  root: string,
  testing: boolean,
  allowCreate: boolean
): Promise<FileHandle> {
  let current = path.parse(root).root;
  const segments = root.slice(current.length).split(path.sep);
  const uid = process.getuid?.();
  for (let i = -1; i < segments.length; i++) {
    if (i >= 0) current = path.join(current, segments[i]);
    const last = i === segments.length - 1;
    let stat;
    try {
      stat = await fs.lstat(current);
    } catch (error) {
      if (
        allowCreate &&
        !testing &&
        (error as NodeJS.ErrnoException).code === "ENOENT" &&
        i >= 0
      ) {
        await fs.mkdir(current, { mode: 0o700 });
        stat = await fs.lstat(current);
      } else throw error;
    }
    const stickyTestTmp =
      testing &&
      current === os.tmpdir() &&
      stat.uid === 0 &&
      (stat.mode & 0o1000) !== 0;
    if (
      stat.isSymbolicLink() ||
      !stat.isDirectory() ||
      (stat.uid !== 0 && stat.uid !== uid) ||
      (last && ((stat.mode & 0o7777) !== 0o700 || stat.uid !== uid)) ||
      (!last && !stickyTestTmp && (stat.mode & 0o022) !== 0)
    )
      reject("私有存储目录不安全");
  }
  // Pin the directory inode; all child operations use the kernel's fd path (Linux deployment).
  const handle = await fs.open(
    root,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
  );
  const pinned = await handle.stat(),
    checked = await fs.lstat(root);
  if (
    pinned.dev !== checked.dev ||
    pinned.ino !== checked.ino ||
    (pinned.mode & 0o7777) !== 0o700 ||
    pinned.uid !== uid
  ) {
    await handle.close();
    reject("私有存储目录不安全");
  }
  return handle;
}
/** Only inject into an ACL-enforcing service. Locators are selectors, not authorization or URLs. */
export function createCustomerUploadPrivateStorage(options: { root: string }): {
  put(file: FileInput): Promise<PrivateStoredFile>;
  read(locator: string): Promise<Buffer>;
} {
  const { root, testing } = checkedRoot(options.root);
  return {
    async put(file) {
      const inspected = inspectCustomerUploadFile(file);
      let directory: FileHandle | undefined,
        temporary: string | undefined,
        handle: FileHandle | undefined;
      let temporaryOwned = false;
      try {
        directory = await openRoot(root, testing, true);
        const dir = `/proc/self/fd/${directory.fd}`;
        const locator = randomUUID();
        if (!LOCATOR.test(locator)) reject("存储标识生成失败");
        temporary = `${dir}/.${randomUUID()}.tmp`;
        handle = await fs.open(
          temporary,
          constants.O_WRONLY |
            constants.O_CREAT |
            constants.O_EXCL |
            constants.O_NOFOLLOW,
          0o600
        );
        temporaryOwned = true;
        await handle.chmod(0o600);
        await handle.writeFile(inspected.bytes);
        await handle.sync();
        await handle.close();
        handle = undefined;
        // rename() overwrites on POSIX. link()+unlink() is atomic no-clobber publication instead.
        await fs.link(temporary, `${dir}/${locator}`);
        await fs.unlink(temporary);
        temporary = undefined;
        await directory.sync();
        const { bytes: _bytes, ...metadata } = inspected;
        return { locator, ...metadata };
      } catch {
        throw new Error("私有文件保存失败");
      } finally {
        if (handle) await handle.close().catch(() => undefined);
        if (temporaryOwned && temporary)
          await fs.unlink(temporary).catch(() => undefined);
        // A published object, including a DB orphan or fsync/ack failure, is retained privately.
        if (directory) await directory.close().catch(() => undefined);
      }
    },
    async read(locator) {
      if (typeof locator !== "string" || !LOCATOR.test(locator))
        reject("私有文件不可读取");
      let directory: FileHandle | undefined, handle: FileHandle | undefined;
      try {
        directory = await openRoot(root, testing, false);
        handle = await fs.open(
          `/proc/self/fd/${directory.fd}/${locator}`,
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
        );
        const before = await handle.stat();
        if (
          !before.isFile() ||
          before.nlink !== 1 ||
          (before.mode & 0o7777) !== 0o600 ||
          before.uid !== process.getuid?.() ||
          before.size < 1 ||
          before.size > MAX_BYTES
        )
          reject("私有文件不可读取");
        const bytes = Buffer.alloc(before.size);
        let offset = 0;
        while (offset < bytes.length) {
          const result = await handle.read(
            bytes,
            offset,
            bytes.length - offset,
            offset
          );
          if (!result.bytesRead) reject("私有文件不可读取");
          offset += result.bytesRead;
        }
        const after = await handle.stat();
        if (
          after.size !== before.size ||
          after.mtimeMs !== before.mtimeMs ||
          after.ctimeMs !== before.ctimeMs ||
          after.nlink !== 1
        )
          reject("私有文件不可读取");
        // The authorized caller must compare these original bytes with its persisted byteSize/sha256.
        return bytes;
      } catch {
        throw new Error("私有文件不可读取");
      } finally {
        if (handle) await handle.close().catch(() => undefined);
        if (directory) await directory.close().catch(() => undefined);
      }
    },
  };
}
