export const CSV_MAX_BYTES = 2 * 1024 * 1024;
export const CSV_MAX_ROWS = 500;

/** Form input only: exact decimal-to-integer conversion, not financial accounting. */
export function moneyInputToCents(value: string, allowNegative = false): number {
  const pattern = allowNegative ? /^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/ : /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;
  if (!pattern.test(value)) throw new Error("金额须为人民币数字，最多两位小数；不接受空格、逗号、科学计数或舍入");
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = unsigned.split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  const signed = negative ? -cents : cents;
  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) throw new Error("金额超过可安全提交的整数分范围");
  return Number(signed);
}

export function centsText(value: number | null | undefined): string {
  if (value == null || !Number.isSafeInteger(value)) return "待核定";
  const integer = BigInt(value);
  const unsigned = integer < 0n ? -integer : integer;
  return `${integer < 0n ? "-" : ""}${(unsigned / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${(unsigned % 100n).toString().padStart(2, "0")}`;
}

export function centsInput(value: number): string {
  if (!Number.isSafeInteger(value)) throw new Error("来源金额不是整数分");
  return centsText(value).replace(/,/g, "");
}

/** RFC-style quoted CSV parser. All rows are returned or the entire file fails. */
export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  if (new TextEncoder().encode(text).byteLength > CSV_MAX_BYTES) throw new Error("CSV文件不得超过2MB");
  if (text.includes("\0") || text.includes("\uFFFD")) throw new Error("请使用有效UTF-8 CSV文本");
  const source = text.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closed = false;
  function finishField() { row.push(field); field = ""; closed = false; }
  function finishRow() {
    finishField();
    records.push(row); row = [];
    if (records.length > CSV_MAX_ROWS + 1) throw new Error("CSV最多导入500条，不能截断导入");
  }
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else field += char;
      continue;
    }
    if (char === '"') {
      if (field || closed) throw new Error("CSV引号格式错误");
      quoted = true;
    } else if (char === ",") finishField();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      finishRow();
    } else {
      if (closed) throw new Error("CSV引号闭合后只能为分隔符");
      field += char;
    }
  }
  if (quoted) throw new Error("CSV存在未闭合的引号");
  if (field || row.length || closed) finishRow();
  if (records.length < 2) throw new Error("CSV需要表头和至少一条记录");
  const [headers, ...rows] = records;
  if (headers.some(header => !header) || new Set(headers).size !== headers.length) throw new Error("CSV表头不能为空或重复");
  if (rows.some(record => record.length !== headers.length)) throw new Error("CSV每条记录字段数必须与表头一致");
  return { headers, rows };
}

export function currentFinanceYear(): number {
  return Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Shanghai", year: "numeric" }).format(new Date()));
}
export function validFinanceYear(year: number): boolean { return Number.isInteger(year) && year >= 2000 && year <= 2100; }
export function requestId(): string { return crypto.randomUUID(); }
export function financeError(error: unknown): string { return error instanceof Error ? error.message : "请求失败，请重试"; }
