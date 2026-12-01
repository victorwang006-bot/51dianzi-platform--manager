import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import * as XLSX from "xlsx";
import { zipSync, unzipSync } from "fflate";
import { inflateRawSync } from "node:zlib";
import { createRequire } from "node:module";
import {
  createCustomerUploadPrivateStorage,
  inspectCustomerUploadFile,
  type FileInput,
} from "../client/src/business/platform/front-router-types/server/services/customerUploadPrivateStorage";

const controls = vi.hoisted(() => ({ uuid: undefined as string | undefined }));
vi.mock("node:crypto", async importOriginal => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return { ...actual, randomUUID: () => controls.uuid ?? actual.randomUUID() };
});
vi.mock("xlsx", async importOriginal => {
  const actual = await importOriginal<typeof import("xlsx")>();
  const cjs = (actual as typeof actual & { default?: typeof actual }).default ?? actual;
  return { ...actual, ...cjs, read: vi.fn(actual.read ?? cjs.read) };
});
vi.mock("node:zlib", async importOriginal => {
  const actual = await importOriginal<typeof import("node:zlib")>();
  return { ...actual, inflateRawSync: vi.fn(actual.inflateRawSync) };
});

const MIME = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
};
const roots: string[] = [];
async function root(): Promise<string> {
  const r = await fs.mkdtemp(path.join(os.tmpdir(), "customer-private-storage-"));
  roots.push(r); return r;
}
function file(bytes: Buffer | string, ext: keyof typeof MIME = "csv"): FileInput {
  return { fileName: `原库存.${ext}`, mimeType: MIME[ext], base64: Buffer.from(bytes).toString("base64") };
}
function workbook(ext: "xlsx" | "xls" = "xlsx"): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["型号", "数量"], ["12345678901234567", 12], [12345678901234568, 3], ["formula", { t: "n", v: 42, f: "40+2" }]]), "第一张");
  const second = XLSX.utils.aoa_to_sheet([["第二张型号", 8]]); second["A4"] = { t: "s", v: "保留原行号" }; second["!ref"] = "A1:B4";
  XLSX.utils.book_append_sheet(wb, second, "第二张");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([]), "空表");
  return XLSX.write(wb, { type: "buffer", bookType: ext });
}
function alteredZip(change: (entries: Record<string, Uint8Array>) => void): Buffer {
  const entries = unzipSync(workbook()); change(entries);
  return Buffer.from(zipSync(entries, { level: 6 }));
}
const DOCUMENT_RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const EXTERNAL_PART = "xl/externalLinks/externalLink1.xml";
const EXTERNAL_RELS = "xl/externalLinks/_rels/externalLink1.xml.rels";
function externalWorkbook(change: (entries: Record<string, Uint8Array>) => void = () => {}, target = "file:///E:\\不存在的目录\\品牌原表.xlsx"): Buffer {
  return alteredZip(entries => {
    const replace = (name: string, from: string, to: string) => {
      entries[name] = Buffer.from(Buffer.from(entries[name]).toString().replace(from, to));
    };
    replace("xl/workbook.xml", "</workbook>", '<externalReferences><externalReference r:id="external1"/></externalReferences></workbook>');
    replace("xl/_rels/workbook.xml.rels", "</Relationships>", `<Relationship Id="external1" Type="${DOCUMENT_RELS}/externalLink" Target="externalLinks/externalLink1.xml"/></Relationships>`);
    replace("[Content_Types].xml", "</Types>", `<Override PartName="/${EXTERNAL_PART}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.externalLink+xml"/></Types>`);
    replace("xl/worksheets/sheet1.xml", '<c r="B4"><f>40+2</f><v>42</v></c>', '<c r="B4" t="str"><f>VLOOKUP(A4,[1]Sheet1!$A:$B,2,0)</f><v>TI</v></c>');
    entries[EXTERNAL_PART] = Buffer.from(`<externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><externalBook xmlns:r="${DOCUMENT_RELS}" r:id="rId1"><sheetNames><sheetName val="Sheet1"/></sheetNames><sheetDataSet><sheetData sheetId="0"><row r="1"><cell r="A1" t="str"><v>DO NOT USE EXTERNAL BOOK CACHE</v></cell></row></sheetData></sheetDataSet></externalBook></externalLink>`);
    entries[EXTERNAL_RELS] = Buffer.from(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${DOCUMENT_RELS}/externalLinkPath" Target="${xmlAttribute(target)}" TargetMode="External"/></Relationships>`);
    change(entries);
  });
}
function xmlAttribute(value: string): string { return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function replaceEntry(entries: Record<string, Uint8Array>, name: string, from: string | RegExp, to: string): void {
  entries[name] = Buffer.from(Buffer.from(entries[name]).toString().replace(from, to));
}
const SHEET_RELS = "xl/worksheets/_rels/sheet1.xml.rels";
const PRINTER_PART = "xl/printerSettings/printerSettings1.bin";
const PRINTER_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.printerSettings";
function devmode(wide = true, extra = Buffer.from([1, 2, 3, 4])): Buffer {
  const offset = wide ? 64 : 32, size = wide ? 220 : 156, bytes = Buffer.alloc(size + extra.length);
  Buffer.from("Office printer\0", wide ? "utf16le" : "latin1").copy(bytes);
  bytes.writeUInt16LE(0x0401, offset); bytes.writeUInt16LE(0x0603, offset + 2);
  bytes.writeUInt16LE(size, offset + 4); bytes.writeUInt16LE(extra.length, offset + 6); extra.copy(bytes, size);
  return bytes;
}
function printerWorkbook(change: (entries: Record<string, Uint8Array>) => void = () => {}, wide = true): Buffer {
  return alteredZip(entries => {
    entries[PRINTER_PART] = devmode(wide);
    replaceEntry(entries, "[Content_Types].xml", /<Default Extension="bin"[^>]*\/>/, `<Default Extension="bin" ContentType="${PRINTER_TYPE}"/>`);
    replaceEntry(entries, "xl/worksheets/sheet1.xml", "</worksheet>", '<pageSetup paperSize="9" r:id="printer1"/></worksheet>');
    entries[SHEET_RELS] = Buffer.from(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="printer1" Type="${DOCUMENT_RELS}/printerSettings" Target="../printerSettings/printerSettings1.bin"/></Relationships>`);
    change(entries);
  });
}
function hyperlinkWorkbook(target: string, change: (entries: Record<string, Uint8Array>) => void = () => {}): Buffer {
  return alteredZip(entries => {
    replaceEntry(entries, "xl/worksheets/sheet1.xml", "</worksheet>", '<hyperlinks><hyperlink ref="A2" r:id="hyperlink1" display="品牌信息"/></hyperlinks></worksheet>');
    entries[SHEET_RELS] = Buffer.from(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="hyperlink1" Type="${DOCUMENT_RELS}/hyperlink" Target="${xmlAttribute(target)}" TargetMode="External"/></Relationships>`);
    change(entries);
  });
}
// Small actual raster containers generated offline; no customer/image fixture files.
const RASTERS = {
  png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQUDAAAACkAGE0Zn1yAAAAAElFTkSuQmCC",
  jpg: "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDxyiiiuo5z/9k=",
  gif: "R0lGODdhAQABAIEAABAgMAAAAAAAAAAAACwAAAAAAQABAAAIBAABBAQAOw==",
  bmp: "Qk06AAAAAAAAADYAAAAoAAAAAQAAAAEAAAABABgAAAAAAAQAAADEDgAAxA4AAAAAAAAAAAAAMCAQAA==",
};
function imageWorkbook(ext: keyof typeof RASTERS, change: (entries: Record<string, Uint8Array>) => void = () => {}): Buffer {
  return alteredZip(entries => {
    const type = ext === "jpg" ? "image/jpeg" : `image/${ext}`;
    entries[`xl/media/image1.${ext}`] = Buffer.from(RASTERS[ext], "base64");
    replaceEntry(entries, "[Content_Types].xml", new RegExp(`<Default Extension="${ext}"[^>]*\\/>`), "");
    replaceEntry(entries, "[Content_Types].xml", "</Types>", `<Default Extension="${ext}" ContentType="${type}"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
    replaceEntry(entries, "xl/worksheets/sheet1.xml", "</worksheet>", '<drawing r:id="drawing1"/></worksheet>');
    entries[SHEET_RELS] = Buffer.from(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="drawing1" Type="${DOCUMENT_RELS}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`);
    entries["xl/drawings/drawing1.xml"] = Buffer.from(`<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${DOCUMENT_RELS}"><xdr:twoCellAnchor><xdr:pic><xdr:blipFill><a:blip r:embed="image1"/></xdr:blipFill></xdr:pic><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`);
    entries["xl/drawings/_rels/drawing1.xml.rels"] = Buffer.from(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="image1" Type="${DOCUMENT_RELS}/image" Target="../media/image1.${ext}"/></Relationships>`);
    change(entries);
  });
}
const VML_PART = "xl/drawings/vmlDrawing1.vml";
function vmlWorkbook(change: (entries: Record<string, Uint8Array>) => void = () => {}): Buffer {
  return imageWorkbook("png", entries => {
    entries["xl/drawings/_rels/vmlDrawing1.vml.rels"] = entries["xl/drawings/_rels/drawing1.xml.rels"];
    delete entries["xl/drawings/drawing1.xml"]; delete entries["xl/drawings/_rels/drawing1.xml.rels"];
    entries[VML_PART] = Buffer.from('<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shapetype id="_x0000_t75" o:spt="75"/><v:shape id="LH" type="#_x0000_t75" style="position:absolute;width:20pt;height:20pt"><v:imagedata o:relid="image1" o:title="logo"/></v:shape></xml>');
    replaceEntry(entries, "[Content_Types].xml", '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>', '<Override PartName="/xl/drawings/vmlDrawing1.vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>');
    replaceEntry(entries, SHEET_RELS, "relationships/drawing", "relationships/vmlDrawing");
    replaceEntry(entries, SHEET_RELS, "../drawings/drawing1.xml", "../drawings/vmlDrawing1.vml");
    replaceEntry(entries, "xl/worksheets/sheet1.xml", '<drawing r:id="drawing1"/>', '<legacyDrawingHF r:id="drawing1"/>');
    change(entries);
  });
}
/** Install fail-closed guards only around the synchronous inspection, after reading
 * fixtures/importing dependencies. Tests never open an external workbook target.
 */
function withoutExternalAccess<T>(run: () => T): T {
  const require = createRequire(import.meta.url), spies: ReturnType<typeof vi.spyOn>[] = [];
  const block = (object: object, key: string) => {
    spies.push(vi.spyOn(object as Record<string, (...args: unknown[]) => unknown>, key).mockImplementation(() => {
      throw new Error(`EXTERNAL_ACCESS_FORBIDDEN:${key}`);
    }));
  };
  for (const [module, methods] of [
    ["node:fs", ["readFileSync", "readFile", "openSync", "open", "readSync", "createReadStream"]],
    ["node:fs/promises", ["readFile", "open"]],
    ["node:http", ["request", "get"]], ["node:https", ["request", "get"]],
    ["node:dns", ["lookup", "resolve"]],
    ["node:child_process", ["exec", "execSync", "execFile", "execFileSync", "spawn", "spawnSync"]],
  ] as const) for (const method of methods) block(require(module), method);
  block(require("node:net").Socket.prototype, "connect");
  block(require("node:tls"), "connect");
  block(globalThis, "fetch");
  try {
    const result = run();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    return result;
  } finally { for (const spy of spies) spy.mockRestore(); }
}
function zipWithFlags(flags: number, level: 0 | 6 = 6): Buffer {
  const bytes = Buffer.from(zipSync(unzipSync(workbook()), { level }));
  let p = central(bytes);
  while (p >= 0 && bytes.readUInt32LE(p) === 0x02014b50) {
    const local = bytes.readUInt32LE(p + 42);
    bytes.writeUInt16LE(flags, p + 8); bytes.writeUInt16LE(flags, local + 6);
    p += 46 + bytes.readUInt16LE(p + 28) + bytes.readUInt16LE(p + 30) + bytes.readUInt16LE(p + 32);
  }
  return bytes;
}
function central(bytes: Buffer): number { return bytes.indexOf(Buffer.from("504b0102", "hex")); }
function xlsWithRecord(id: number, payload: Buffer): Buffer {
  const cfb = XLSX.CFB.read(workbook("xls"), { type: "buffer" });
  const entry = XLSX.CFB.find(cfb, "Workbook")!;
  const original = Buffer.from(entry.content as Uint8Array);
  const len = original.readUInt16LE(2) + 4;
  const record = Buffer.alloc(payload.length + 4); record.writeUInt16LE(id); record.writeUInt16LE(payload.length, 2); payload.copy(record, 4);
  XLSX.CFB.utils.cfb_add(cfb, "Workbook", Buffer.concat([original.subarray(0, len), record, original.subarray(len)]));
  return Buffer.from(XLSX.CFB.write(cfb, { type: "buffer" }));
}
afterEach(async () => { controls.uuid = undefined; vi.clearAllMocks(); vi.restoreAllMocks(); for (const r of roots.splice(0)) await fs.rm(r, { recursive: true, force: true }); });

describe("strict customer workbook inspection", () => {
  it.each([0x0000, 0x0002, 0x0004, 0x0006, 0x0806])("accepts legal Deflate compression options 0x%s without changing original bytes", flags => {
    const bytes = zipWithFlags(flags), inspected = inspectCustomerUploadFile(file(bytes, "xlsx"));
    expect(inspected.bytes.equals(bytes)).toBe(true);
    expect(inspected.sha256).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
    expect(inspected.manifest).toEqual(inspectCustomerUploadFile(file(zipWithFlags(0), "xlsx")).manifest);
  });
  it.each([0x0007, 0x0046, 0x2006, 0x0016])("still rejects encryption and unsupported flags 0x%s before workbook parsing", flags => {
    vi.mocked(XLSX.read).mockClear();
    expect(() => inspectCustomerUploadFile(file(zipWithFlags(flags), "xlsx"))).toThrow(/拒绝加密、Zip64/);
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it("does not allow Deflate option bits for stored entries and still checks header consistency", () => {
    expect(() => inspectCustomerUploadFile(file(zipWithFlags(0x0006, 0), "xlsx"))).toThrow(/拒绝加密、Zip64/);
    const bytes = zipWithFlags(0x0006); bytes.writeUInt16LE(0, 6);
    expect(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).toThrow(/本地头不一致/);
  });
  it("returns the unmodified bytes and deterministic sha256/row evidence from ALL sheets", () => {
    const bytes = workbook(); const result = inspectCustomerUploadFile(file(bytes, "xlsx"));
    expect(result.bytes.equals(bytes)).toBe(true);
    expect(result.sha256).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
    expect(result.manifest!.sheets.map(s => s.sheetName)).toEqual(["第一张", "第二张", "空表"]);
    expect(result.manifest!.sheets[1].rows.map(r => r.rowNumber)).toEqual([1, 4]);
    expect(result.manifest!.sheets[2].rows).toEqual([]);
    for (const sheet of result.manifest!.sheets) for (const row of sheet.rows) expect(row.originalRowHash).toBe(crypto.createHash("sha256").update(row.originalContent).digest("hex"));
    expect(inspectCustomerUploadFile(file(bytes, "xlsx")).manifest).toEqual(result.manifest);
  });
  it.each([true, false])("accepts inert DEVMODE printer settings (wide=%s), stripping parser-only binary and pageSetup relationship", wide => {
    const bytes = printerWorkbook(() => {}, wide);
    vi.mocked(XLSX.read).mockClear();
    const result = withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")));
    expect(result.bytes.equals(bytes)).toBe(true);
    expect(result.sha256).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
    expect(result.manifest).toEqual(inspectCustomerUploadFile(file(workbook(), "xlsx")).manifest);
    const parsed = unzipSync(vi.mocked(XLSX.read).mock.calls[0][0] as Buffer);
    expect(parsed[PRINTER_PART]).toBeUndefined();
    expect(Buffer.from(parsed[SHEET_RELS]).toString()).not.toContain("printerSettings");
    expect(Buffer.from(parsed["xl/worksheets/sheet1.xml"]).toString()).toContain('<pageSetup paperSize="9"/>');
  });
  it("accepts a printerSettings Override even with SheetJS's unused macro-enabled bin Default", () => {
    const bytes = printerWorkbook(entries => {
      replaceEntry(entries, "[Content_Types].xml", `<Default Extension="bin" ContentType="${PRINTER_TYPE}"/>`, '<Default Extension="bin" ContentType="application/vnd.ms-excel.sheet.binary.macroEnabled.main"/>');
      replaceEntry(entries, "[Content_Types].xml", "</Types>", `<Override PartName="/${PRINTER_PART}" ContentType="${PRINTER_TYPE}"/></Types>`);
    });
    expect(withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).bytes.equals(bytes)).toBe(true);
  });
  it.each(Object.keys(RASTERS) as Array<keyof typeof RASTERS>)("accepts only structurally valid static %s images linked through a drawing and isolates them from parsing", ext => {
    const bytes = imageWorkbook(ext);
    vi.mocked(XLSX.read).mockClear();
    const result = withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")));
    expect(result.bytes.equals(bytes)).toBe(true);
    expect(result.sha256).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
    const parsed = unzipSync(vi.mocked(XLSX.read).mock.calls[0][0] as Buffer);
    expect(Object.keys(parsed).some(name => /\/media\/|\/drawings\//.test(name))).toBe(false);
    expect(Buffer.from(parsed["xl/worksheets/sheet1.xml"]).toString()).not.toContain('<drawing');
    expect(result.manifest).toEqual(inspectCustomerUploadFile(file(workbook(), "xlsx")).manifest);
  });
  it("accepts WPS-style image content type Override, not merely its filename", () => {
    const bytes = imageWorkbook("png", entries => {
      replaceEntry(entries, "[Content_Types].xml", '<Default Extension="png" ContentType="image/png"/>', '<Override PartName="/xl/media/image1.png" ContentType="image/png"/>');
    });
    expect(withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).bytes.equals(bytes)).toBe(true);
  });
  it("validates and isolates legacy VML header/footer static pictures as XML, never as arbitrary binary", () => {
    const bytes = vmlWorkbook(); vi.mocked(XLSX.read).mockClear();
    const result = withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")));
    expect(result.bytes.equals(bytes)).toBe(true);
    const parsed = unzipSync(vi.mocked(XLSX.read).mock.calls[0][0] as Buffer);
    expect(Object.keys(parsed).some(name => /\/media\/|\/drawings\//.test(name))).toBe(false);
    expect(Buffer.from(parsed["xl/worksheets/sheet1.xml"]).toString()).not.toContain("legacyDrawingHF");
    expect(result.manifest).toEqual(inspectCustomerUploadFile(file(workbook(), "xlsx")).manifest);
  });
  it.each([
    ["VML form control", (e: Record<string, Uint8Array>) => { replaceEntry(e, VML_PART, "</v:shape>", '<x:ClientData ObjectType="Button"><x:FmlaMacro>EXEC(&quot;calc&quot;)</x:FmlaMacro></x:ClientData></v:shape>'); }],
    ["VML OLE embedding", (e: Record<string, Uint8Array>) => { replaceEntry(e, VML_PART, "</xml>", '<o:OLEObject/></xml>'); }],
    ["VML script element", (e: Record<string, Uint8Array>) => { replaceEntry(e, VML_PART, "</xml>", '<script>execute()</script></xml>'); }],
    ["VML script CSS", (e: Record<string, Uint8Array>) => { replaceEntry(e, VML_PART, 'style="position:absolute;', 'style="behavior:url(javascript:calc);position:absolute;'); }],
    ["VML external image URL", (e: Record<string, Uint8Array>) => { replaceEntry(e, VML_PART, 'o:relid="image1"', 'o:relid="image1" src="https://example.invalid/never-fetch.png"'); }],
    ["VML unknown attribute", (e: Record<string, Uint8Array>) => { replaceEntry(e, VML_PART, 'o:title="logo"', 'o:title="logo" onload="exec()"'); }],
    ["VML malformed XML", (e: Record<string, Uint8Array>) => { replaceEntry(e, VML_PART, "</xml>", "</wrong>"); }],
    ["VML wrong content type", (e: Record<string, Uint8Array>) => { replaceEntry(e, "[Content_Types].xml", '<Override PartName="/xl/drawings/vmlDrawing1.vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>', '<Override PartName="/xl/drawings/vmlDrawing1.vml" ContentType="application/octet-stream"/>'); }],
    ["VML orphan source", (e: Record<string, Uint8Array>) => { delete e[SHEET_RELS]; }],
  ] as const)("rejects unsafe legacy VML metadata: %s with part/reason before SheetJS", (_name, change) => {
    const bytes = vmlWorkbook(change); vi.mocked(XLSX.read).mockClear();
    expect(() => withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")))).toThrow(/xlsx 部件 xl\/(?:drawings\/vmlDrawing1.vml|worksheets\/sheet1.xml):/);
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it.each(["xl/media/unknown.data", "xl/media/unknown.pdf"])("does not blanket-allow unknown non-XML %s even with a content type", part => {
    const bytes = alteredZip(entries => { entries[part] = Buffer.from("unknown executable or arbitrary data without a recognizable signature"); });
    vi.mocked(XLSX.read).mockClear();
    expect(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).toThrow(/不支持的二进制部件\/内容类型/);
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it.each([
    ["malformed DEVMODE", (e: Record<string, Uint8Array>) => { e[PRINTER_PART] = Buffer.from("ordinary unknown binary"); }],
    ["truncated private tail", (e: Record<string, Uint8Array>) => { e[PRINTER_PART] = Buffer.from(e[PRINTER_PART]).subarray(0, 220); }],
    ["wrong content type", (e: Record<string, Uint8Array>) => { replaceEntry(e, "[Content_Types].xml", PRINTER_TYPE, "application/octet-stream"); }],
    ["orphan binary", (e: Record<string, Uint8Array>) => { delete e[SHEET_RELS]; }],
    ["missing pageSetup reference", (e: Record<string, Uint8Array>) => { replaceEntry(e, "xl/worksheets/sheet1.xml", ' r:id="printer1"', ""); }],
    ["wrong relationship", (e: Record<string, Uint8Array>) => { replaceEntry(e, SHEET_RELS, "relationships/printerSettings", "relationships/worksheet"); }],
    ["external printer relationship", (e: Record<string, Uint8Array>) => { replaceEntry(e, SHEET_RELS, 'Id="printer1"', 'TargetMode="External" Id="printer1"'); }],
    ["embedded PE", (e: Record<string, Uint8Array>) => { const pe = Buffer.alloc(100); pe.write("MZ", 0); pe.writeUInt32LE(64, 60); pe.write("PE\0\0", 64); e[PRINTER_PART] = devmode(true, pe); }],
    ["embedded OLE", (e: Record<string, Uint8Array>) => { e[PRINTER_PART] = devmode(true, Buffer.from("d0cf11e0a1b11ae1", "hex")); }],
    ["embedded executable script", (e: Record<string, Uint8Array>) => { e[PRINTER_PART] = devmode(true, Buffer.from("#! /bin/sh\nexec id")); }],
    ["unknown .bin masquerade", (e: Record<string, Uint8Array>) => { e["xl/printerSettings/unknown.bin"] = devmode(); }],
  ] as const)("rejects unsafe printer settings: %s with a concrete part/reason before SheetJS", (_name, change) => {
    const bytes = printerWorkbook(change); vi.mocked(XLSX.read).mockClear();
    expect(() => withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")))).toThrow(/xlsx 部件 .*?(?:printerSettings|sheet1\.xml)/);
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it.each(Object.keys(RASTERS) as Array<keyof typeof RASTERS>)("rejects %s raster containers with appended executable bytes", ext => {
    const bytes = imageWorkbook(ext, entries => { const part = `xl/media/image1.${ext}`; entries[part] = Buffer.concat([entries[part], Buffer.from("MZ executable")]); });
    vi.mocked(XLSX.read).mockClear();
    expect(() => withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")))).toThrow(new RegExp(`xlsx 部件 xl/media/image1\\.${ext}:`));
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it.each([
    ["image without relationship", (e: Record<string, Uint8Array>) => { delete e["xl/drawings/_rels/drawing1.xml.rels"]; }],
    ["image missing embed reference", (e: Record<string, Uint8Array>) => { replaceEntry(e, "xl/drawings/drawing1.xml", ' r:embed="image1"', ""); }],
    ["image wrong content type", (e: Record<string, Uint8Array>) => { replaceEntry(e, "[Content_Types].xml", 'ContentType="image/png"', 'ContentType="image/jpeg"'); }],
    ["image signature only", (e: Record<string, Uint8Array>) => { e["xl/media/image1.png"] = Buffer.from("89504e470d0a1a0a", "hex"); }],
    ["image CRC mismatch", (e: Record<string, Uint8Array>) => { const b = Buffer.from(e["xl/media/image1.png"]); b[29] ^= 1; e["xl/media/image1.png"] = b; }],
    ["external image fetch", (e: Record<string, Uint8Array>) => { replaceEntry(e, "xl/drawings/_rels/drawing1.xml.rels", 'Target="../media/image1.png"', 'TargetMode="External" Target="https://example.invalid/image.png"'); }],
    ["unknown binary typed as image", (e: Record<string, Uint8Array>) => { e["xl/media/image1.png"] = Buffer.from("not a png and not an executable signature"); }],
    ["unknown SVG binary", (e: Record<string, Uint8Array>) => { e["xl/media/unknown.svg"] = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>exec()</script></svg>'); replaceEntry(e, "[Content_Types].xml", "</Types>", '<Default Extension="svg" ContentType="image/svg+xml"/></Types>'); }],
  ] as const)("rejects unsafe/static-image impostors: %s before SheetJS", (_name, change) => {
    const bytes = imageWorkbook("png", change); vi.mocked(XLSX.read).mockClear();
    expect(() => withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")))).toThrow(/xlsx 部件/);
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it.each(["https://example.invalid/brands?view=1&name=原件", "http://127.0.0.1/never-read", "mailto:info@example.invalid?subject=库存", "file:///C:/库存/清单.xlsx", "../参考文件.pdf"])("accepts ordinary inert hyperlink %s, strips metadata, and does not read its target", target => {
    const bytes = hyperlinkWorkbook(target); vi.mocked(XLSX.read).mockClear();
    const result = withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")));
    expect(result.bytes.equals(bytes)).toBe(true);
    const parsed = unzipSync(vi.mocked(XLSX.read).mock.calls[0][0] as Buffer);
    expect(Buffer.from(parsed[SHEET_RELS]).toString()).not.toContain("hyperlink");
    expect(Buffer.from(parsed["xl/worksheets/sheet1.xml"]).toString()).not.toContain("<hyperlinks");
    expect(result.manifest).toEqual(inspectCustomerUploadFile(file(workbook(), "xlsx")).manifest);
  });
  it.each(["javascript:alert(1)", "data:text/html,<script>exec()</script>", "file:///C:/payload.exe", "../payload.ps1", "https://user:password@example.invalid/file.xlsx", "https://example.invalid/payload%2eexe", "https://example.invalid/%0d%0aevil", "javascript%253Aalert(1)", "javascript%2525253Aevil.xlsx", "shell:calc", "ms-excel:ofe|u|https://example.invalid/book.xlsx"])("rejects dangerous hyperlink %s with relationship-specific reason before SheetJS", target => {
    const bytes = hyperlinkWorkbook(target); vi.mocked(XLSX.read).mockClear();
    expect(() => withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")))).toThrow(/xlsx 部件 xl\/worksheets\/_rels\/sheet1.xml.rels: 超链接/);
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it("does not keyword-reject ordinary inventory text, sheet names or style names containing macro/OLE/DDE words", () => {
    const words = "macroEnabled vbaProject ActiveX oleObject oleLink ddeLink";
    const bytes = alteredZip(entries => {
      replaceEntry(entries, "xl/worksheets/sheet1.xml", "formula", words);
      replaceEntry(entries, "xl/workbook.xml", "第二张", "OLE_DDE库存");
      replaceEntry(entries, "xl/styles.xml", 'name="Normal"', `name="${words}"`);
    });
    const result = withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")));
    expect(result.manifest!.sheets[0].rows[3].cells[0]).toBe(words);
    expect(result.manifest!.sheets[1].sheetName).toBe("OLE_DDE库存");
  });
  it.each(["EXEC(\"cmd /c calc\")", "CALL(\"kernel32\",\"WinExec\",\"JC\",\"calc\")", 'EVALUATE("EXEC(""calc"")")', 'ON.TIME(0,"launch")', "cmd|' /c calc'!A1", "HYPERLINK(\"javascript:alert(1)\",\"click\")"])("rejects actual executing/DDE formula %s while preserving non-executing cached formulas", formula => {
    const bytes = alteredZip(entries => { replaceEntry(entries, "xl/worksheets/sheet1.xml", "<f>40+2</f>", `<f>${formula.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</f>`); });
    vi.mocked(XLSX.read).mockClear();
    expect(() => withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")))).toThrow(/xlsx 部件 xl\/worksheets\/sheet1.xml:.*(?:公式|超链接)/);
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it.each(['IF(A1="EXEC(",1,0)', 'IF(A1="cmd|calc!A1",1,0)', 'HYPERLINK("https://example.invalid/info","查看")'])("keeps safe formula %s inert and never evaluates the supplied cache", formula => {
    const bytes = alteredZip(entries => { replaceEntry(entries, "xl/worksheets/sheet1.xml", "<f>40+2</f>", `<f>${formula}</f>`); });
    const row = withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).manifest!.sheets[0].rows[3];
    expect(row.cells[1]).toBeNull();
    expect(JSON.parse(row.originalContent).evidence[1]).toMatchObject({ formulaPresent: true, formula, value: 42 });
  });
  it("rejects malformed non-metadata XML structure without feeding it to SheetJS", () => {
    const bytes = alteredZip(entries => { replaceEntry(entries, "xl/workbook.xml", "</workbook>", "</wrong>"); });
    vi.mocked(XLSX.read).mockClear();
    expect(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).toThrow(/xlsx 部件 .*XML/);
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it("retains numeric/text evidence without reconstructing >15-digit models; formula caches are not model values", () => {
    const rows = inspectCustomerUploadFile(file(workbook(), "xlsx")).manifest!.sheets[0].rows;
    expect(rows[1].cells[0]).toBe("12345678901234567");
    expect(rows[2].cells[0]).toBe(12345678901234568);
    expect(JSON.parse(rows[2].originalContent).evidence[0]).toMatchObject({ type: "n", numericPrecisionWarning: true });
    expect(rows[2].originalContent).toContain("<v>12345678901234568</v>");
    expect(rows[3].cells[1]).toBeNull();
    expect(JSON.parse(rows[3].originalContent).evidence[1]).toMatchObject({ value: 42, formula: "40+2" });
  });
  it("keeps original xlsx lexical numeric evidence even when JavaScript has rounded it", () => {
    const bytes = alteredZip(e => { const n = "xl/worksheets/sheet1.xml"; e[n] = Buffer.from(Buffer.from(e[n]).toString().replace("<v>12345678901234568</v>", "<v>12345678901234567</v>")); });
    const row = inspectCustomerUploadFile(file(bytes, "xlsx")).manifest!.sheets[0].rows[2];
    expect(row.cells[0]).toBe(12345678901234568);
    expect(row.originalContent).toContain("<v>12345678901234567</v>");
  });
  it("does not treat an empty/shared-formula cached number as an ordinary number", () => {
    const bytes = alteredZip(e => { const n = "xl/worksheets/sheet1.xml"; e[n] = Buffer.from(Buffer.from(e[n]).toString().replace("<f>40+2</f>", '<f t="shared" si="9"/>')); });
    const row = inspectCustomerUploadFile(file(bytes, "xlsx")).manifest!.sheets[0].rows[3];
    expect(row.cells[1]).toBeNull();
    expect(JSON.parse(row.originalContent).evidence[1]).toMatchObject({ value: 42, formulaPresent: true });
  });
  it("allows inert externalBook file links, strips parsing-only entry points and keeps original formula/cache evidence", () => {
    const bytes = externalWorkbook(), original = unzipSync(bytes);
    vi.mocked(XLSX.read).mockClear();
    const result = withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")));
    expect(result.bytes.equals(bytes)).toBe(true);
    expect(result.sha256).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
    const row = result.manifest!.sheets[0].rows[3];
    expect(row.cells[1]).toBeNull();
    const evidence = JSON.parse(row.originalContent).evidence[1];
    expect(evidence).toMatchObject({ value: "TI", formulaPresent: true, formula: "VLOOKUP(A4,[1]Sheet1!$A:$B,2,0)" });
    expect(evidence.rawXml).toBe('<c r="B4" t="str"><f>VLOOKUP(A4,[1]Sheet1!$A:$B,2,0)</f><v>TI</v></c>');
    expect(row.originalContent).not.toContain("DO NOT USE EXTERNAL BOOK CACHE");
    expect(XLSX.read).toHaveBeenCalledTimes(1);
    const [parsingBytes, options] = vi.mocked(XLSX.read).mock.calls[0];
    expect(options).toMatchObject({ type: "buffer", cellFormula: true, bookVBA: false, WTF: true });
    expect(Buffer.from(parsingBytes as Buffer).equals(bytes)).toBe(false);
    const sanitized = unzipSync(parsingBytes as Buffer);
    expect(Object.keys(sanitized).some(name => /externalLinks/i.test(name))).toBe(false);
    for (const name of ["xl/workbook.xml", "xl/_rels/workbook.xml.rels", "[Content_Types].xml"])
      expect(Buffer.from(sanitized[name]).toString()).not.toMatch(/externalLink|externalReference|file:\/\/\//);
    for (const name of Object.keys(original).filter(name => name.startsWith("xl/worksheets/")))
      expect(Buffer.from(sanitized[name]).equals(Buffer.from(original[name]))).toBe(true);
  });
  it("reads saved numeric caches without evaluating formulas or refreshing an external workbook", () => {
    const bytes = externalWorkbook(entries => {
      const n = "xl/worksheets/sheet1.xml";
      entries[n] = Buffer.from(Buffer.from(entries[n]).toString().replace('<c r="B4" t="str"><f>VLOOKUP(A4,[1]Sheet1!$A:$B,2,0)</f><v>TI</v></c>', '<c r="B4"><f>40+2</f><v>999</v></c>'));
    }, "file:///tmp/never-open-this-workbook.xlsx");
    const row = withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).manifest!.sheets[0].rows[3];
    expect(row.cells[1]).toBeNull();
    expect(JSON.parse(row.originalContent).evidence[1]).toMatchObject({ formula: "40+2", value: 999 });
  });
  it.each(["ddeLink", "oleLink", "oleObject"])("rejects %s externalLink payloads before SheetJS even with a legitimate externalBook chain", payload => {
    const bytes = externalWorkbook(entries => {
      entries[EXTERNAL_PART] = Buffer.from(Buffer.from(entries[EXTERNAL_PART]).toString().replace("</externalLink>", `<${payload} ddeService="cmd" ddeTopic="/c calc"/></externalLink>`));
    });
    vi.mocked(XLSX.read).mockClear();
    expect(() => withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")))).toThrow(new RegExp(`xlsx 部件 xl/externalLinks/externalLink1.xml: 禁止 ${payload}`));
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it.each([
    ["missing content type", (e: Record<string, Uint8Array>) => { e["[Content_Types].xml"] = Buffer.from(Buffer.from(e["[Content_Types].xml"]).toString().replace(/<Override PartName="\/xl\/externalLinks\/externalLink1.xml"[^>]*\/>/, "")); }],
    ["wrong content type path", (e: Record<string, Uint8Array>) => { e["[Content_Types].xml"] = Buffer.from(Buffer.from(e["[Content_Types].xml"]).toString().replace('/xl/externalLinks/externalLink1.xml', '/xl/styles.xml')); }],
    ["nonstandard content type", (e: Record<string, Uint8Array>) => { e["[Content_Types].xml"] = Buffer.from(Buffer.from(e["[Content_Types].xml"]).toString().replace('spreadsheetml.externalLink+xml', 'spreadsheetml.externalLinkFake+xml')); }],
    ["wrong workbook relationship target", (e: Record<string, Uint8Array>) => { e["xl/_rels/workbook.xml.rels"] = Buffer.from(Buffer.from(e["xl/_rels/workbook.xml.rels"]).toString().replace('Target="externalLinks/externalLink1.xml"', 'Target="../xl/externalLinks/externalLink1.xml"')); }],
    ["orphan reference", (e: Record<string, Uint8Array>) => { e["xl/workbook.xml"] = Buffer.from(Buffer.from(e["xl/workbook.xml"]).toString().replace('r:id="external1"', 'r:id="missing"')); }],
    ["missing workbook reference", (e: Record<string, Uint8Array>) => { e["xl/workbook.xml"] = Buffer.from(Buffer.from(e["xl/workbook.xml"]).toString().replace(/<externalReferences>[\s\S]*?<\/externalReferences>/, "")); }],
    ["missing file link", (e: Record<string, Uint8Array>) => { delete e[EXTERNAL_RELS]; }],
    ["wrong externalBook r:id", (e: Record<string, Uint8Array>) => { e[EXTERNAL_PART] = Buffer.from(Buffer.from(e[EXTERNAL_PART]).toString().replace('r:id="rId1"', 'r:id="rId2"')); }],
    ["wrong file link type", (e: Record<string, Uint8Array>) => { e[EXTERNAL_RELS] = Buffer.from(Buffer.from(e[EXTERNAL_RELS]).toString().replace('relationships/externalLinkPath', 'relationships/hyperlink')); }],
    ["wrong namespace", (e: Record<string, Uint8Array>) => { e[EXTERNAL_PART] = Buffer.from(Buffer.from(e[EXTERNAL_PART]).toString().replace('xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', 'xmlns:r="urn:wrong"')); }],
    ["malformed XML", (e: Record<string, Uint8Array>) => { e[EXTERNAL_PART] = Buffer.from(Buffer.from(e[EXTERNAL_PART]).toString().replace('</externalBook>', '</sheetNames>')); }],
    ["duplicate externalBook", (e: Record<string, Uint8Array>) => { e[EXTERNAL_PART] = Buffer.from(Buffer.from(e[EXTERNAL_PART]).toString().replace('</externalLink>', `<externalBook xmlns:r="${DOCUMENT_RELS}" r:id="rId1"/></externalLink>`)); }],
    ["unexpected executable extension", (e: Record<string, Uint8Array>) => { e[EXTERNAL_PART] = Buffer.from(Buffer.from(e[EXTERNAL_PART]).toString().replace('</externalBook>', '<extLst><payload/></extLst></externalBook>')); }],
    ["DDE via defined-name reference", (e: Record<string, Uint8Array>) => { replaceEntry(e, EXTERNAL_PART, "</externalBook>", '<definedNames><definedName name="launch" refersTo="cmd|calc!A1"/></definedNames></externalBook>'); }],
    ["macro alongside valid externalBook", (e: Record<string, Uint8Array>) => { e["xl/vbaProject.bin"] = Buffer.from("macro"); }],
    ["ActiveX alongside valid externalBook", (e: Record<string, Uint8Array>) => { e["xl/activeX/activeX1.xml"] = Buffer.from("<activeX/>"); }],
    ["OLE alongside valid externalBook", (e: Record<string, Uint8Array>) => { e["xl/embeddings/oleObject1.bin"] = Buffer.from("ole"); }],
  ] as const)("rejects unsafe external workbook metadata: %s before SheetJS", (_name, change) => {
    const bytes = externalWorkbook(change);
    vi.mocked(XLSX.read).mockClear();
    expect(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).toThrow();
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it.each(["https://example.invalid/brands.xlsx", "https://example.invalid/brands.xlsx?download=1&view=static", "http://127.0.0.1/brands.xlsx", "file://server/share/原件.xlsx", "\\\\server\\share\\原件.xls", "C:\\Users\\owner\\品牌.xlsx", "../品牌.xlsx", "参考品牌.xls"])("accepts common externalBook location %s only as stripped inert metadata", target => {
    const bytes = externalWorkbook(() => {}, target); vi.mocked(XLSX.read).mockClear();
    const result = withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")));
    expect(result.bytes.equals(bytes)).toBe(true);
    expect(result.sha256).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
    expect(JSON.parse(result.manifest!.sheets[0].rows[3].originalContent).evidence[1]).toMatchObject({ formulaPresent: true, value: "TI" });
    const parsed = unzipSync(vi.mocked(XLSX.read).mock.calls[0][0] as Buffer);
    expect(Object.keys(parsed).some(name => name.startsWith("xl/externalLinks/"))).toBe(false);
  });
  it.each(["file:///tmp/payload.xlsm", "file:///tmp/payload.exe", "file:///tmp/brands.xlsx?refresh=1", "javascript:evil.xlsx", "data:evil.xlsx", "https://user:pass@example.invalid/brands.xlsx", "https://example.invalid/evil%2eexe", "file:///tmp/brands%00.xlsx"])("rejects unsupported external link target %s without following it", target => {
    const bytes = externalWorkbook(() => {}, target);
    vi.mocked(XLSX.read).mockClear();
    expect(() => withoutExternalAccess(() => inspectCustomerUploadFile(file(bytes, "xlsx")))).toThrow(/文件链/);
    expect(XLSX.read).not.toHaveBeenCalled();
  });
  it.skipIf(!process.env.CUSTOMER_UPLOAD_PRINTER_WORKBOOK_FILE)("inspects the user's original 磐鸿 printer-settings workbook offline and retains exact original bytes/sourceXml", async () => {
    // Opt-in absolute local path; customer workbooks are never checked into fixtures.
    const fixture = process.env.CUSTOMER_UPLOAD_PRINTER_WORKBOOK_FILE!;
    const bytes = await fs.readFile(fixture), original = unzipSync(bytes);
    expect(bytes.length).toBe(18632);
    const sha = "f9d39f68962d40dd2004370e1b7e4d12dd8f0e834c97edec4393013c41965fec";
    expect(crypto.createHash("sha256").update(bytes).digest("hex")).toBe(sha);
    expect(original[PRINTER_PART].length).toBe(11400);
    expect(Buffer.from(original[PRINTER_PART]).readUInt16LE(68)).toBe(220);
    expect(Buffer.from(original[PRINTER_PART]).readUInt16LE(70)).toBe(11180);
    vi.mocked(XLSX.read).mockClear();
    const input = { ...file(bytes, "xlsx"), fileName: "磐鸿科技（深圳）有限公司.xlsx" };
    const result = withoutExternalAccess(() => inspectCustomerUploadFile(input));
    expect(result.bytes.equals(bytes)).toBe(true); expect(result.sha256).toBe(sha);
    expect(result.manifest!.sheets.map(s => [s.sheetName, s.rows.length])).toEqual([["转卖明细", 78]]);
    const sheetXml = Buffer.from(original["xl/worksheets/sheet1.xml"]).toString();
    for (const row of result.manifest!.sheets[0].rows) {
      expect(row.originalRowHash).toBe(crypto.createHash("sha256").update(row.originalContent).digest("hex"));
      for (const evidence of JSON.parse(row.originalContent).evidence) expect(sheetXml).toContain(evidence.rawXml);
    }
    const parsed = unzipSync(vi.mocked(XLSX.read).mock.calls[0][0] as Buffer);
    expect(parsed[PRINTER_PART]).toBeUndefined();
    expect(Buffer.from(parsed[SHEET_RELS]).toString()).not.toContain("printerSettings");
    expect(Buffer.from(parsed["xl/worksheets/sheet1.xml"]).toString()).not.toMatch(/pageSetup[^>]*r:id/);
    const r = await root(), storage = createCustomerUploadPrivateStorage({ root: r });
    const saved = await storage.put(input);
    expect(saved.sha256).toBe(sha); expect(saved.manifest).toEqual(result.manifest);
    expect((await storage.read(saved.locator)).equals(bytes)).toBe(true);
    expect((await fs.readFile(fixture)).equals(bytes)).toBe(true);
  });
  it.skipIf(!process.env.CUSTOMER_UPLOAD_EXTERNAL_WORKBOOK_FILE)("inspects the user's original externalBook workbook offline with all 954 brand caches retained only as evidence", async () => {
    // Opt-in path only: customer data is never included in Git or any fixture/package.
    const bytes = await fs.readFile(process.env.CUSTOMER_UPLOAD_EXTERNAL_WORKBOOK_FILE!);
    expect(bytes.length).toBe(118276);
    expect(crypto.createHash("sha256").update(bytes).digest("hex")).toBe("511b36479cd4ee4d9ab328d8ed3a5a94b5c71e3d7310e5d42f20157c2ca926fa");
    const result = withoutExternalAccess(() => inspectCustomerUploadFile({ ...file(bytes, "xlsx"), fileName: "外部工作簿原件.xlsx" }));
    expect(result.bytes.equals(bytes)).toBe(true);
    expect(result.manifest!.sheets.map(s => s.sheetName)).toEqual(["芯片", "阻容感", "管子", "连接器"]);
    expect(result.manifest!.sheets.map(s => s.rows.length)).toEqual([105, 270, 62, 44]);
    let formulas = 0;
    for (const sheet of result.manifest!.sheets) for (const row of sheet.rows) {
      expect(row.originalRowHash).toBe(crypto.createHash("sha256").update(row.originalContent).digest("hex"));
      for (const evidence of JSON.parse(row.originalContent).evidence) if (evidence.formulaPresent) {
        formulas++;
        expect(row.cells[XLSX.utils.decode_cell(evidence.cell).c]).toBeNull();
        expect(evidence.rawXml).toContain("<f>");
        expect(evidence.formula).toMatch(/^VLOOKUP\(/);
        expect(evidence.value).not.toBeNull();
      }
    }
    expect(formulas).toBe(954);
    expect(JSON.parse(result.manifest!.sheets[0].rows[1].originalContent).evidence.find((e: { cell: string }) => e.cell === "E2")).toMatchObject({ value: "LEN", formulaPresent: true });
    const r = await root(), storage = createCustomerUploadPrivateStorage({ root: r });
    const saved = await storage.put({ ...file(bytes, "xlsx"), fileName: "外部工作簿原件.xlsx" });
    expect(saved.manifest).toEqual(result.manifest);
    expect((await storage.read(saved.locator)).equals(bytes)).toBe(true);
    expect((await fs.readFile(process.env.CUSTOMER_UPLOAD_EXTERNAL_WORKBOOK_FILE!)).equals(bytes)).toBe(true);
  });
  it("supports UTF8/BOM CSV, quoted multiline records, text models, and inert formula text", () => {
    const input = file(Buffer.from('\uFEFF型号,数量\r\n12345678901234567,12\r\n"a\nb",=HYPERLINK(""https://example.invalid"")\r\n'));
    // Formula strings with embedded quotes must themselves be CSV quoted.
    input.base64 = Buffer.from('\uFEFF型号,数量\r\n12345678901234567,12\r\n"a\nb","=HYPERLINK(""https://example.invalid"")"\r\n').toString("base64");
    const result = inspectCustomerUploadFile(input);
    expect(result.manifest!.sheets[0].rows).toHaveLength(3);
    expect(result.manifest!.sheets[0].rows[1].cells).toEqual(["12345678901234567", "12"]);
    expect(result.manifest!.sheets[0].rows[2].cells).toEqual(["a\nb", '=HYPERLINK("https://example.invalid")']);
    expect(JSON.parse(result.manifest!.sheets[0].rows[2].originalContent).evidence.formulaLikeColumns).toEqual([1]);
    expect(result.bytes.equals(Buffer.from(input.base64, "base64"))).toBe(true);
  });
  it.each(["../a.csv", "a/b.csv", "a\\b.csv", "a\r\nb.csv", "a\0.csv", " a.csv", "a.csv ", "a:csv.csv", "a..csv", "a.exe"])("rejects unsafe filename %j", name => {
    expect(() => inspectCustomerUploadFile({ ...file("a,b"), fileName: name })).toThrow();
  });
  it.each(["", "Zg", "Zg=", "Zg===", "Zh==", "Zm9=", "Z g==", "Zg==\n", "Zg-_", "data:text/csv;base64,Zg=="])("rejects noncanonical base64 %j", base64 => {
    expect(() => inspectCustomerUploadFile({ ...file("a,b"), base64 })).toThrow();
  });
  it("caps encoded and actual decoded bytes independently, including same encoded length at boundary", () => {
    const cap = 10 * 1024 * 1024;
    const tooBig = Buffer.alloc(cap + 1, 65).toString("base64");
    expect(tooBig.length).toBe(Buffer.alloc(cap).toString("base64").length);
    expect(() => inspectCustomerUploadFile({ ...file("a,b"), base64: tooBig })).toThrow(/10MiB/);
    expect(() => inspectCustomerUploadFile({ ...file("a,b"), base64: "A".repeat(Math.ceil(cap / 3) * 4 + 4) })).toThrow(/10MiB/);
    const row = `${"a".repeat(1000)},${"b".repeat(1000)}\n`;
    const fullRows = Math.floor(cap / Buffer.byteLength(row));
    const csv = row.repeat(fullRows) + "c".repeat(cap - fullRows * row.length);
    expect(Buffer.byteLength(csv)).toBe(cap);
    // Exactly 10MiB passes binary/base64 checks; the independently bounded 8MiB manifest fails.
    expect(() => inspectCustomerUploadFile(file(csv))).toThrow(/原行清单超过 8MiB，请拆分文件/);
  });
  it("bounds the FULL manifest JSON including cells and originalContent, with no truncation", () => {
    const csv = (`${"a".repeat(1000)},${"b".repeat(1000)}\n`).repeat(1000);
    const result = inspectCustomerUploadFile(file(csv));
    expect(result.manifest!.sheets[0].rows).toHaveLength(1000);
    expect(Buffer.byteLength(JSON.stringify(result.manifest))).toBeLessThanOrEqual(8 * 1024 * 1024);
    expect(() => inspectCustomerUploadFile(file(csv.repeat(2)))).toThrow(/请拆分文件/);
  });
  it("rejects magic/extension/MIME mismatch and executable or binary masquerading as csv", () => {
    for (const input of [file(workbook(), "xls"), file(workbook("xls"), "xlsx"), file("a,b", "xlsx"), file(Buffer.from([0xff, 0xfe, 0, 0])), file("MZ executable"), file("#! /bin/sh\necho secret"), file("<html>bad</html>"), { ...file("a,b"), mimeType: "application/octet-stream" }, { ...file(workbook(), "xlsx"), mimeType: MIME.xls }]) expect(() => inspectCustomerUploadFile(input)).toThrow();
  });
  it.each(['"unterminated', 'a"b,c', '"a"x,b'])("rejects malformed CSV %j", csv => { expect(() => inspectCustomerUploadFile(file(csv))).toThrow(); });
  it("rejects >64 sheets, excessive dimensions, cells, and oversized text rather than truncating", () => {
    const wb = XLSX.utils.book_new(); for (let i = 0; i < 65; i++) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[i]]), `s${i}`);
    expect(() => inspectCustomerUploadFile(file(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }), "xlsx"))).toThrow();
    const bytes = alteredZip(e => { const n = "xl/worksheets/sheet1.xml"; e[n] = Buffer.from(Buffer.from(e[n]).toString().replace('ref="A1:B4"', 'ref="A1:XFD1048576"')); });
    expect(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).toThrow();
    expect(() => inspectCustomerUploadFile(file("a,".repeat(256) + "b"))).toThrow();
    expect(() => inspectCustomerUploadFile(file("a".repeat(16385)))).toThrow();
    expect(() => inspectCustomerUploadFile(file("a\n".repeat(10001)))).toThrow();
  });
  it.each(["xl/vbaProject.bin", "xl/activeX/activeX1.xml", "xl/externalLinks/externalLink1.xml", "xl/embeddings/oleObject1.bin", "xl/EncryptedPackage"])("rejects forbidden ZIP part %s", name => {
    const bytes = alteredZip(e => { e[name] = Buffer.from("forbidden"); });
    expect(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).toThrow();
  });
  it("rejects external relationships, macro content types, and DTD/entity XML", () => {
    for (const tweak of [
      (e: Record<string, Uint8Array>) => { e["xl/_rels/workbook.xml.rels"] = Buffer.from(Buffer.from(e["xl/_rels/workbook.xml.rels"]).toString().replace('<Relationship Id="rId1"', '<Relationship TargetMode="External" Id="rId1"')); },
      (e: Record<string, Uint8Array>) => { e["[Content_Types].xml"] = Buffer.from(Buffer.from(e["[Content_Types].xml"]).toString().replace("spreadsheetml.sheet.main+xml", "ms-excel.sheet.macroEnabled.main+xml")); },
      (e: Record<string, Uint8Array>) => { e["xl/workbook.xml"] = Buffer.from('<!DOCTYPE workbook [<!ENTITY x SYSTEM "file:///secret">]><workbook>&x;</workbook>'); },
    ]) expect(() => inspectCustomerUploadFile(file(alteredZip(tweak), "xlsx"))).toThrow();
  });
  it("rejects entity-encoded external relationships and actual macro content types", () => {
    const external = alteredZip(e => { const n = "xl/_rels/workbook.xml.rels"; e[n] = Buffer.from(Buffer.from(e[n]).toString().replace('<Relationship Id="rId1"', '<Relationship TargetMode="&#69;xternal" Id="rId1"')); });
    expect(() => inspectCustomerUploadFile(file(external, "xlsx"))).toThrow();
    const macro = alteredZip(e => { const n = "[Content_Types].xml"; e[n] = Buffer.from(Buffer.from(e[n]).toString().replace("spreadsheetml.sheet.main+xml", "ms-excel.sheet.macro&#69;nabled.main+xml")); });
    expect(() => inspectCustomerUploadFile(file(macro, "xlsx"))).toThrow();
  });
  it("rejects an executable renamed as an image inside an otherwise valid workbook", () => {
    const disguised = alteredZip(e => { e["xl/media/photo.png"] = Buffer.from("MZ executable masquerade"); });
    expect(() => inspectCustomerUploadFile(file(disguised, "xlsx"))).toThrow(/伪装/);
  });
  it("rejects ZIP traversal, duplicates/case collisions, symlink entries, CRC and header inconsistencies", () => {
    for (const name of ["../evil.xml", "/evil.xml", "xl/../evil.xml", "xl\\evil.xml", "xl//evil.xml", "xl/WORKBOOK.xml"]) expect(() => inspectCustomerUploadFile(file(alteredZip(e => { e[name] = Buffer.from("x"); }), "xlsx"))).toThrow();
    const duplicate = Buffer.from(zipSync({ "a.xml": Buffer.from("a"), "b.xml": Buffer.from("b") }, { level: 0 }));
    let p = 0; while ((p = duplicate.indexOf(Buffer.from("b.xml"), p)) !== -1) { duplicate[p] = 97; p++; }
    expect(() => inspectCustomerUploadFile(file(duplicate, "xlsx"))).toThrow();
    for (const tweak of [
      (b: Buffer) => b.writeUInt32LE(0xa1ff0000, central(b) + 38),
      (b: Buffer) => b.writeUInt16LE(1, central(b) + 8),
      (b: Buffer) => b.writeUInt32LE(123, 14),
      (b: Buffer) => b.writeUInt32LE(0xffffffff, central(b) + 42),
      (b: Buffer) => b.writeUInt16LE(45, central(b) + 6),
      (b: Buffer) => { const n = b.readUInt16LE(26), x = b.readUInt16LE(28); b[30 + n + x] ^= 255; },
    ]) { const b = Buffer.from(workbook()); tweak(b); expect(() => inspectCustomerUploadFile(file(b, "xlsx"))).toThrow(); }
  });
  it("rejects zipbomb declared/actual size mismatches, aggregate inflation, ratios and entry limits before SheetJS", () => {
    const read = vi.mocked(XLSX.read); read.mockClear();
    const ratio = alteredZip(e => { e["big.xml"] = Buffer.alloc(1024 * 1024, 65); });
    expect(() => inspectCustomerUploadFile(file(ratio, "xlsx"))).toThrow(/资源/);
    const b = Buffer.from(workbook()); const c = central(b); b.writeUInt32LE(65 * 1024 * 1024, c + 24); b.writeUInt32LE(65 * 1024 * 1024, 22);
    expect(() => inspectCustomerUploadFile(file(b, "xlsx"))).toThrow();
    const entries: Record<string, Uint8Array> = {}; for (let i = 0; i < 2049; i++) entries[`${i}.xml`] = Buffer.from("a");
    expect(() => inspectCustomerUploadFile(file(Buffer.from(zipSync(entries)), "xlsx"))).toThrow();
    const wrong = Buffer.from(zipSync({ "a.xml": Buffer.from("some compressed content here".repeat(30)) })); const cc = central(wrong); wrong.writeUInt32LE(2, 22); wrong.writeUInt32LE(2, cc + 24);
    expect(() => inspectCustomerUploadFile(file(wrong, "xlsx"))).toThrow();
    expect(read).not.toHaveBeenCalled();
  });
  it("checks aggregate 64MiB inflation BEFORE decompressing even the first entry", () => {
    const entries: Record<string, Uint8Array> = {}; for (let i = 0; i < 9; i++) entries[`${i}.xml`] = Buffer.alloc(45000, 65);
    const bytes = Buffer.from(zipSync(entries, { level: 0 }));
    let p = 0; while ((p = bytes.indexOf(Buffer.from("504b0102", "hex"), p)) !== -1) {
      bytes.writeUInt16LE(8, p + 10); bytes.writeUInt32LE(8 * 1024 * 1024, p + 24);
      const local = bytes.readUInt32LE(p + 42); bytes.writeUInt16LE(8, local + 8); bytes.writeUInt32LE(8 * 1024 * 1024, local + 22); p += 46;
    }
    vi.mocked(inflateRawSync).mockClear(); vi.mocked(XLSX.read).mockClear();
    expect(() => inspectCustomerUploadFile(file(bytes, "xlsx"))).toThrow(/资源超限/);
    expect(inflateRawSync).not.toHaveBeenCalled(); expect(XLSX.read).not.toHaveBeenCalled();
  });
  it("supports standard unencrypted BIFF8 xls with every worksheet", () => {
    const result = inspectCustomerUploadFile(file(workbook("xls"), "xls"));
    expect(result.manifest!.sheets.map(s => s.sheetName)).toEqual(["第一张", "第二张", "空表"]);
    expect(result.manifest!.sheets[1].rows.map(r => r.rowNumber)).toEqual([1, 4]);
    expect(result.manifest!.sheets[0].rows[2].originalContent).toContain('"numericPrecisionWarning":true');
    expect(JSON.parse(result.manifest!.sheets[0].rows[2].originalContent).evidence.at(-1)).toMatchObject({ kind: "biff8-row-records" });
    expect(JSON.parse(result.manifest!.sheets[0].rows[2].originalContent).evidence.at(-1).recordsHex.length).toBeGreaterThan(0);
  });
  it("rejects encrypted and macro CFB streams and encrypted/external BIFF records", () => {
    for (const name of ["EncryptedPackage", "EncryptionInfo", "_VBA_PROJECT", "VBA/dir", "ObjectPool/obj"]) {
      const cfb = XLSX.CFB.read(workbook("xls"), { type: "buffer" }); XLSX.CFB.utils.cfb_add(cfb, name, Buffer.from("x"));
      expect(() => inspectCustomerUploadFile(file(Buffer.from(XLSX.CFB.write(cfb, { type: "buffer" })), "xls"))).toThrow();
    }
    expect(() => inspectCustomerUploadFile(file(xlsWithRecord(0x002f, Buffer.alloc(6)), "xls"))).toThrow(/加密/);
    expect(() => inspectCustomerUploadFile(file(xlsWithRecord(0x01ae, Buffer.from([1, 0, 1, 0])), "xls"))).toThrow(/外部/);
    expect(() => inspectCustomerUploadFile(file(xlsWithRecord(0x00d3, Buffer.alloc(0)), "xls"))).toThrow();
  });
  it("rejects cyclic, out-of-bounds and inflated CFB before the SheetJS reader", () => {
    const read = vi.mocked(XLSX.read); read.mockClear();
    for (const tweak of [
      (b: Buffer) => b.writeUInt32LE(0xffffff, 44),
      (b: Buffer) => b.writeUInt32LE(0xffffff, 48),
      (b: Buffer) => { const d = (b.readUInt32LE(48) + 1) * 512; b.writeUInt32LE(0x7fffffff, d + 120); },
      (b: Buffer) => { const fat = (b.readUInt32LE(76) + 1) * 512, d = b.readUInt32LE(48); b.writeUInt32LE(d, fat + d * 4); },
    ]) { const b = Buffer.from(workbook("xls")); tweak(b); expect(() => inspectCustomerUploadFile(file(b, "xls"))).toThrow(); }
    expect(read).not.toHaveBeenCalled();
  });
});

describe("private storage (temporary local files only, no DB/network)", () => {
  it.skipIf(!process.env.CUSTOMER_UPLOAD_REGRESSION_FILE)("preserves the user's original 0x0006 Excel bytes through local private save/read", async () => {
    const bytes = await fs.readFile(process.env.CUSTOMER_UPLOAD_REGRESSION_FILE!);
    expect(crypto.createHash("sha256").update(bytes).digest("hex")).toBe("869c66b352c06b9e2864793a9c005bc812c81f794b84763795b23640f583d001");
    const input = { ...file(bytes, "xlsx"), fileName: "工作簿1--宝.xlsx" };
    const r = await root(), storage = createCustomerUploadPrivateStorage({ root: r });
    const stored = await storage.put(input);
    expect(stored.byteSize).toBe(47835);
    expect(stored.manifest!.sheets).toHaveLength(1);
    expect(stored.manifest!.sheets[0].rows).toHaveLength(319);
    expect((await storage.read(stored.locator)).equals(bytes)).toBe(true);
    expect((await fs.readFile(process.env.CUSTOMER_UPLOAD_REGRESSION_FILE!)).equals(bytes)).toBe(true);
  });
  it("publishes original bytes with opaque UUID, 0700 directory and 0600 file, and reads exact bytes", async () => {
    const r = await root(), storage = createCustomerUploadPrivateStorage({ root: r }), input = file("型号,数量\nA,1");
    const stored = await storage.put(input);
    expect(stored.locator).toMatch(/^[0-9a-f-]{36}$/); expect(stored.locator).not.toContain("原库存");
    expect(Object.keys(stored).sort()).toEqual(["byteSize", "fileName", "locator", "manifest", "mimeType", "sha256"]);
    expect((await storage.read(stored.locator)).equals(Buffer.from(input.base64, "base64"))).toBe(true);
    expect((await fs.stat(r)).mode & 0o777).toBe(0o700);
    expect((await fs.stat(path.join(r, stored.locator))).mode & 0o777).toBe(0o600);
    expect(await fs.readdir(r)).toEqual([stored.locator]);
  });
  it("does not deduplicate or overwrite identical uploads", async () => {
    const r = await root(), storage = createCustomerUploadPrivateStorage({ root: r });
    const [a, b] = await Promise.all([storage.put(file("a,b")), storage.put(file("a,b"))]);
    expect(a.locator).not.toBe(b.locator); expect(a.sha256).toBe(b.sha256); expect(await fs.readdir(r)).toHaveLength(2);
  });
  it("fails no-clobber collision, preserves existing bytes, and removes only its temporary file", async () => {
    const r = await root(), storage = createCustomerUploadPrivateStorage({ root: r });
    const id = "11111111-1111-4111-8111-111111111111";
    await fs.writeFile(path.join(r, id), "original", { mode: 0o600 });
    controls.uuid = id;
    await expect(storage.put(file("new,bytes"))).rejects.toThrow("私有文件保存失败");
    expect(await fs.readFile(path.join(r, id), "utf8")).toBe("original"); expect(await fs.readdir(r)).toEqual([id]);
  });
  it("does not unlink an existing temporary name when O_EXCL fails", async () => {
    const r = await root(), storage = createCustomerUploadPrivateStorage({ root: r });
    const id = "11111111-1111-4111-8111-111111111111", temp = `.${id}.tmp`;
    await fs.writeFile(path.join(r, temp), "other upload", { mode: 0o600 }); controls.uuid = id;
    await expect(storage.put(file("new,bytes"))).rejects.toThrow("私有文件保存失败");
    expect(await fs.readFile(path.join(r, temp), "utf8")).toBe("other upload"); expect(await fs.readdir(r)).toEqual([temp]);
  });
  it("rejects fixed-root escape, releases, public/uploads and relative paths synchronously", () => {
    for (const r of ["relative", "/opt/releases/a/private", "/opt/apps/public/private", "/opt/apps/uploads/private", "/opt/apps/a/../private", "/home/ubuntu/private", "/tmp/customer-private\0abcdef"]) expect(() => createCustomerUploadPrivateStorage({ root: r })).toThrow();
  });
  it("disallows non-test custom roots", async () => {
    const r = await root(); const env = process.env.NODE_ENV; process.env.NODE_ENV = "production";
    try { expect(() => createCustomerUploadPrivateStorage({ root: r })).toThrow(); }
    finally { process.env.NODE_ENV = env; }
  });
  it("rejects symlink roots and unsafe permissions without changing them", async () => {
    const r = await root(), link = await root(); await fs.rmdir(link); await fs.symlink(r, link);
    const storage = createCustomerUploadPrivateStorage({ root: link });
    await expect(storage.put(file("a,b"))).rejects.toThrow("私有文件保存失败");
    await fs.chmod(r, 0o750); await expect(createCustomerUploadPrivateStorage({ root: r }).put(file("a,b"))).rejects.toThrow();
    expect((await fs.stat(r)).mode & 0o777).toBe(0o750); expect(await fs.readdir(r)).toEqual([]);
  });
  it("rejects traversal, arbitrary paths, symlink locators, extra hardlinks, and public-mode files", async () => {
    const r = await root(), storage = createCustomerUploadPrivateStorage({ root: r }), stored = await storage.put(file("a,b"));
    for (const id of ["../secret", `/tmp/${stored.locator}`, stored.locator + "/a", stored.locator.toUpperCase(), "00000000-0000-4000-8000-000000000000"]) await expect(storage.read(id)).rejects.toThrow("私有文件不可读取");
    const link = "22222222-2222-4222-8222-222222222222"; await fs.symlink(path.join(r, stored.locator), path.join(r, link));
    await expect(storage.read(link)).rejects.toThrow();
    const hard = "33333333-3333-4333-8333-333333333333"; await fs.link(path.join(r, stored.locator), path.join(r, hard));
    await expect(storage.read(stored.locator)).rejects.toThrow(); await fs.unlink(path.join(r, hard));
    await fs.chmod(path.join(r, stored.locator), 0o644); await expect(storage.read(stored.locator)).rejects.toThrow();
  });
  it("rejects nonregular and oversized files without reading their bytes", async () => {
    const r = await root(), storage = createCustomerUploadPrivateStorage({ root: r });
    const id = "44444444-4444-4444-8444-444444444444"; await fs.mkdir(path.join(r, id), { mode: 0o700 });
    await expect(storage.read(id)).rejects.toThrow(); await fs.rmdir(path.join(r, id));
    await fs.writeFile(path.join(r, id), Buffer.alloc(10 * 1024 * 1024 + 1), { mode: 0o600 });
    await expect(storage.read(id)).rejects.toThrow();
  });
  it("does not include any path or raw cause in errors", async () => {
    const r = await root(), storage = createCustomerUploadPrivateStorage({ root: r }); await fs.rmdir(r);
    await expect(storage.put(file("a,b"))).rejects.toThrow(/^私有文件保存失败$/);
    await expect(storage.read("11111111-1111-4111-8111-111111111111")).rejects.toThrow(/^私有文件不可读取$/);
    await expect(fs.lstat(r)).rejects.toThrow();
  });
});
