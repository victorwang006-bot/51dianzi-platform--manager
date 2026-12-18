/**
 * BOM-aligned smart part-number extraction for customer/channel inventory uploads.
 *
 * Mirrors the battle-tested token filtering & extraction rules from
 * `shared/bomSmartParser.ts` in `51dianzi-platform`:
 * - Clean single part numbers (including 7–14 digit numeric MPNs and slash suffixes
 *   such as `LM358/SO`) are left completely untouched (`extracted: false`).
 * - Mixed Chinese descriptions, comma-brand cells (`20TQC47MYF,SANYO`), and
 *   multi-MPN slash/bracket cells (`W25Q256FVEIG/W25Q256JVEIQ`) extract the clean
 *   primary MPN along with optional alternate MPNs and a non-binding brand hint.
 */

const PACKAGE_TOKEN_RE =
  /^(?:01005|0201|0402|0603|0805|1206|1210|1812|2010|2512|SOT-?\d+(?:-\d+)?|SOD-?\d+[A-Z]?|SMA|SMB|SMC|SMF|SOP-?\d+(?:-[\d.]+mm)?|SOIC-?\d+|SSOP-?\d+|TSSOP-?\d+|MSOP-?\d+|VSOP-?\d+|ESOP-?\d+|QFN-?\d+|DFN-?\d+|LQFP-?\d+|TQFP-?\d+|QFP-?\d+|BGA-?\d+|WLCSP-?\d+|DIP-?\d+|PDIP-?\d+|TO-?\d+(?:-\d+)?|DO-?\d+|LL-?34|MELF|PRPAK[\w\-x×]*|PDFN[\w\-x×]*|SC-?\d+(?:-\d+)?|DO-?214[A-Z]{0,2})$/i;

const KNOWN_BRAND_RE =
  /(?:^|[\s(/（,-])(?:ST|STM|STMicro|TI|Texas|NXP|ON|onsemi|安森美|Infineon|英飞凌|Microchip|微芯|ADI|Analog|Maxim|美信|DIODES|美台|LITEON|光宝|Vishay|威世|ROHM|罗姆|Toshiba|东芝|Renesas|瑞萨|Nexperia|安世|Winbond|华邦|GigaDevice|GD|兆易|YAGEO|国巨|Murata|村田|Samsung|三星|TDK|AVX|KEMET|Bourns|Littelfuse|力特|Nichicon|Rubycon|Panasonic|松下|SANYO|三洋|Wurth|Würth|伍尔特|Omron|欧姆龙|TE|Molex|JST|Amphenol|Espressif|乐鑫|晶导|新洁能|NCE|华朔|HUASHUO|微盟|MICRONE|长电|CJ|顺络|Sunlord|风华|FH|三环|CCTC|厚声|UNI-?ROYAL|华新科|Walsin|旺诠|Ralec|太诱|Taiyo|圣邦|SGMICRO|思瑞浦|3PEAK|矽力杰|Silergy|扬杰|捷捷微|士兰微|润石|杰华特|韦尔|芯海|国民技术|雅特力|极海|航顺|先楫|合泰|盛群|芯旺微|立锜|Richtek|MPS|Monolithic)(?:$|[\s)/）,-])/i;

const SINGLE_BRAND_TOKEN_RE =
  /^(?:ST|STM|STMicro|TI|NXP|ON|onsemi|Infineon|Microchip|ADI|Maxim|DIODES|LITEON|Vishay|ROHM|Toshiba|Renesas|Nexperia|Winbond|GigaDevice|GD|YAGEO|Murata|Samsung|TDK|AVX|KEMET|Bourns|Littelfuse|Nichicon|Rubycon|Panasonic|SANYO|Wurth|Omron|TE|Molex|JST|Amphenol|Espressif|NCE|HUASHUO|MICRONE|CJ|Sunlord|FH|CCTC|Walsin|Ralec|SGMICRO|3PEAK|Silergy|Richtek|MPS|[\u4e00-\u9fa5]{2,8}(?:电子|微电子|半导体|科技|高科|松下|三洋|国巨|村田|三星|风华|顺络|华邦|安森美|英飞凌|德州仪器|亚德诺|伍尔特)?)$/i;

const SKIP_MPN_TOKENS = new Set([
  "TVS",
  "ESD",
  "MOS",
  "MOSFET",
  "LDO",
  "MCU",
  "LED",
  "SMD",
  "SMT",
  "PCB",
  "BOM",
  "ROHS",
  "DIP",
  "CMOS",
  "UART",
  "GPIO",
  "PWM",
  "ADC",
  "DAC",
  "SPI",
  "I2C",
  "USB",
  "CAN",
  "RS485",
  "RS232",
  "ACDC",
  "DCDC",
  "NPN",
  "PNP",
  "PCS",
  "HTTP",
  "HTTPS",
  "SOP",
  "SOIC",
  "SOT",
  "SOD",
  "QFN",
  "DFN",
  "LQFP",
  "TQFP",
  "TSSOP",
  "MSOP",
  "BGA",
  "SMC",
  "SMB",
  "SMA",
  "IC",
  "NC",
  "NA",
  "X7R",
  "X5R",
  "X6S",
  "X7S",
  "C0G",
  "NP0",
  "Y5V",
  "SANYO",
  "YAGEO",
  "MURATA",
  "PANASONIC",
  "WINBOND",
  "SAMSUNG",
  "VISHAY",
  "ROHM",
  "TDK",
  "KEMET",
  "BOURNS",
  "MICROCHIP",
  "INFINEON",
  "ONSEMI",
  "DIODES",
  "LITEON",
  "NEXPERIA",
  "TOSHIBA",
  "RENESAS",
  "WURTH",
]);

const NON_PART_COLUMN_HEADER_RE =
  /(?:序号|行号|价格|单价|报价|金额|总价|小计|成本|数量|库存|交期|货期|批次|批号|日期|年份|币种|货币|税务|税率|含税|未税|品牌|厂牌|原厂|厂商|厂家|制造商|手机|电话|邮箱|联系|客户|仓库|库位|位号|失败原因|price|amount|cost|qty|quantity|stock|lead\s*time|delivery|date\s*code|currency|tax|vat|brand|manufacturer|mfr|phone|email|refdes)/i;

const DESCRIPTION_COLUMN_HEADER_RE =
  /(?:物料描述|规格描述|品名规格|规格参数|产品名称|商品名称|物料名称|品名|器件名称|产品信息|物料信息|详细描述|描述|规格|description|desc|spec|specification|product|item)/i;

const GENERIC_CN_COMPONENT_WORD_RE =
  /(?:贴片|直插|插件|原装|全新|现货|正品|进口|国产|环保|无铅|封装|规格|型号|料号|电容|电阻|电感|磁珠|二极管|三极管|稳压|芯片|晶振|谐振器|连接器|插座|插头|排针|排母|端子|保险丝|熔断器|继电器|光耦|开关|按键|蜂鸣器|传感器|变压器|整流|可控硅|场效应|压敏|热敏|共模|滤波|双向|单向|瞬态|抑制|模块|接口|驱动|功放|运放|电源|管理|保护|电池|天线|数码管|发光|指示灯)/;

const CN_MANUFACTURER_SUFFIX_RE =
  /^[\u4e00-\u9fa5]{2,8}(?:电子|微电子|半导体|科技|高科|光电|电气|微|芯)$/;

export interface InventoryPartCandidateExtraction {
  partNumber: string;
  alternatePartNumbers: string[];
  brandHint?: string;
  extracted: boolean;
}

/**
 * Checks whether a purely numeric token looks like a genuine manufacturer numeric MPN
 * (e.g., Würth `74438356015`, TE codes, 7–14 digits), excluding phone numbers,
 * YYYYMMDD dates, and round-thousand quantities.
 */
export function isLikelyNumericMpnToken(raw: string): boolean {
  const token = raw.normalize("NFKC").trim();
  if (!/^\d{7,14}$/.test(token)) return false;
  if (/^1[3-9]\d{9}$/.test(token)) return false;
  if (/^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(token))
    return false;
  if (/000$/.test(token)) return false;
  return true;
}

/**
 * Checks whether a token looks like an electronic component part number
 * (e.g., `SMCJ75CA`, `STM32F103C8T6`, `AMS1117-3.3`, `GRM155R71C104KA88D`).
 */
export function isLikelyPartNumberToken(raw: string): boolean {
  const token = raw.normalize("NFKC").trim();
  if (token.length < 4 || token.length > 48) return false;
  if (!/^[A-Za-z0-9][A-Za-z0-9\-+./_#]*$/.test(token)) return false;
  const upper = token.toUpperCase();
  if (SKIP_MPN_TOKENS.has(upper)) return false;
  if (PACKAGE_TOKEN_RE.test(upper)) return false;
  if (/^\d+(?:\.\d+)?$/.test(upper)) return false;
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(upper)) return false;
  if (/^[RCUDLQJ]\d+(?:[-,~][RCUDLQJ]?\d+)?$/i.test(upper)) return false;
  if (
    /^\d+(?:\.\d+)?(?:PF|NF|UF|MF|OHM|K|M|R|KR|MR|V|MV|KV|A|MA|UA|W|MW|HZ|KHZ|MHZ|GHZ|MM|CM|DB|NS|US|MS|MIL)$/i.test(
      upper
    )
  ) {
    return false;
  }
  // Exclude LCSC C-codes such as C438224
  if (/^C\d{5,8}$/.test(upper)) return false;
  const letterCount = (upper.match(/[A-Z]/g) ?? []).length;
  const digitCount = (upper.match(/\d/g) ?? []).length;
  if (letterCount < 2 || digitCount < 1) return false;
  return true;
}

function scoreMpnToken(token: string): number {
  let score = token.length;
  if (/^[A-Za-z]{2,}\d/.test(token)) score += 12;
  if (token.includes("-")) score += 4;
  if (/[A-Za-z]$/.test(token)) score += 2;
  return score;
}

function isLikelyBrandSuffixToken(token: string): boolean {
  const t = token.normalize("NFKC").trim();
  if (!t || t.length < 2 || t.length > 24) return false;
  if (isLikelyPartNumberToken(t) || isLikelyNumericMpnToken(t)) return false;
  if (KNOWN_BRAND_RE.test(t)) return true;
  if (/[\u4e00-\u9fa5]/.test(t)) {
    if (GENERIC_CN_COMPONENT_WORD_RE.test(t)) return false;
    return CN_MANUFACTURER_SUFFIX_RE.test(t);
  }
  return SINGLE_BRAND_TOKEN_RE.test(t);
}

/**
 * Extracts a clean primary MPN from a mixed-description / compound inventory cell.
 * Clean single part numbers are returned verbatim with `extracted: false`.
 */
export function extractInventoryPartCandidate(
  raw: string
): InventoryPartCandidateExtraction {
  const trimmed = String(raw ?? "").normalize("NFKC").trim();
  if (!trimmed) {
    return { partNumber: "", alternatePartNumbers: [], extracted: false };
  }

  // 1) Pure single token (no Chinese, no spaces, no multi-value/brand delimiters)
  if (!/[\u4e00-\u9fa5\s,，;；/\\|()（）【】[\]]/.test(trimmed)) {
    return { partNumber: trimmed, alternatePartNumbers: [], extracted: false };
  }

  // 2) Slash-only token (e.g., `W25Q256FVEIG/W25Q256JVEIQ` vs `LM358/SO` vs `SMCJ75CA/ON`)
  if (
    !/[\u4e00-\u9fa5\s,，;；\\|()（）【】[\]]/.test(trimmed) &&
    trimmed.includes("/")
  ) {
    const slashParts = trimmed
      .split("/")
      .map(s => s.trim())
      .filter(Boolean);
    const validParts = slashParts.filter(
      p => isLikelyPartNumberToken(p) || isLikelyNumericMpnToken(p)
    );
    if (validParts.length >= 2) {
      const unique: string[] = [];
      const seen = new Set<string>();
      for (const p of validParts) {
        const key = p.toUpperCase();
        if (!seen.has(key)) {
          seen.add(key);
          unique.push(p);
        }
      }
      return {
        partNumber: unique[0],
        alternatePartNumbers: unique.slice(1, 6),
        extracted: true,
      };
    }
    if (
      slashParts.length === 2 &&
      isLikelyBrandSuffixToken(slashParts[1]) &&
      validParts.length === 1
    ) {
      return {
        partNumber: validParts[0],
        alternatePartNumbers: [],
        brandHint: slashParts[1],
        extracted: true,
      };
    }
    return { partNumber: trimmed, alternatePartNumbers: [], extracted: false };
  }

  // 3) Mixed Chinese description, comma-brand, bracketed specs, or multi-MPN text
  const rawTokens = trimmed
    .split(/[\s,，;；/\\|()（）【】[\]<>《》:：、]+/)
    .map(t => t.trim())
    .filter(Boolean);

  const mpnTokens: string[] = [];
  const seenMpn = new Set<string>();
  let knownBrandHint: string | undefined;
  let fallbackBrandHint: string | undefined;

  for (const token of rawTokens) {
    if (isLikelyPartNumberToken(token) || isLikelyNumericMpnToken(token)) {
      const key = token.toUpperCase();
      if (!seenMpn.has(key)) {
        seenMpn.add(key);
        mpnTokens.push(token);
      }
    } else if (!knownBrandHint && KNOWN_BRAND_RE.test(token) && !GENERIC_CN_COMPONENT_WORD_RE.test(token)) {
      knownBrandHint = token;
    } else if (!fallbackBrandHint && isLikelyBrandSuffixToken(token)) {
      fallbackBrandHint = token;
    }
  }
  const brandHint = knownBrandHint ?? fallbackBrandHint;

  if (mpnTokens.length > 0) {
    const ordered = /[\u4e00-\u9fa5]/.test(trimmed)
      ? [...mpnTokens].sort((a, b) => scoreMpnToken(b) - scoreMpnToken(a))
      : mpnTokens;
    return {
      partNumber: ordered[0],
      alternatePartNumbers: ordered.slice(1, 6),
      brandHint,
      extracted:
        ordered[0] !== trimmed || ordered.length > 1 || Boolean(brandHint),
    };
  }

  return { partNumber: trimmed, alternatePartNumbers: [], extracted: false };
}

/**
 * Detects enterprise ERP internal fixed-length code columns (e.g., 12-char `1036HL52G301`)
 * so content-based column recommendation does not prefer an ERP code over a real MPN column.
 */
function looksLikeInternalCodeColumn(samples: readonly string[]): boolean {
  if (samples.length < 4) return false;
  const lengths = new Map<number, number>();
  let startsWithDigits = 0;
  let noPunctuation = 0;
  for (const cell of samples) {
    const trimmed = cell.normalize("NFKC").trim();
    lengths.set(trimmed.length, (lengths.get(trimmed.length) ?? 0) + 1);
    if (/^\d{3,}/.test(trimmed)) startsWithDigits += 1;
    if (/^[A-Za-z0-9]+$/.test(trimmed)) noPunctuation += 1;
  }
  let modeLen = 0;
  let modeCount = 0;
  lengths.forEach((count, len) => {
    if (count > modeCount) {
      modeLen = len;
      modeCount = count;
    }
  });
  return (
    modeLen >= 8 &&
    modeCount / samples.length >= 0.78 &&
    startsWithDigits / samples.length >= 0.7 &&
    noPunctuation / samples.length >= 0.85
  );
}

/**
 * Fallback column detector used ONLY when header-alias mapping cannot identify
 * a `partNumber` column (and no ambiguous standard part-number headers exist).
 * Scans unmapped columns and picks the strongest column whose cells contain
 * genuine electronic component part numbers (clean or embedded in descriptions).
 */
export function detectPartNumberColumnFromGrid(
  grid: readonly (readonly unknown[])[],
  usedColumns: ReadonlySet<number>,
  isDisallowedHeader?: (header: unknown) => boolean
): number {
  const headerRow = grid[0] ?? [];
  if (grid.length < 2 || headerRow.length === 0) return -1;

  let bestColumn = -1;
  let bestScore = 0;

  for (let col = 0; col < headerRow.length; col += 1) {
    if (usedColumns.has(col)) continue;
    const headerText = String(headerRow[col] ?? "").trim();
    if (isDisallowedHeader?.(headerRow[col])) continue;
    if (headerText && NON_PART_COLUMN_HEADER_RE.test(headerText)) continue;

    const samples: string[] = [];
    for (let r = 1; r < grid.length && samples.length < 50; r += 1) {
      const value = String(grid[r]?.[col] ?? "").trim();
      if (value) samples.push(value);
    }
    if (samples.length === 0) continue;
    if (looksLikeInternalCodeColumn(samples)) continue;

    let hitCount = 0;
    let extractedHitCount = 0;
    for (const cell of samples) {
      const candidate = extractInventoryPartCandidate(cell);
      if (candidate.extracted) {
        hitCount += 1;
        extractedHitCount += 1;
      } else if (
        isLikelyPartNumberToken(candidate.partNumber) ||
        isLikelyNumericMpnToken(candidate.partNumber)
      ) {
        hitCount += 1;
      }
    }

    const ratio = hitCount / samples.length;
    const qualifies =
      samples.length <= 2
        ? hitCount === samples.length
        : hitCount >= 2 && ratio >= 0.5;
    if (!qualifies) continue;

    let score = ratio * 100 + Math.min(hitCount, 20);
    if (headerText && DESCRIPTION_COLUMN_HEADER_RE.test(headerText)) {
      score += 15;
    }
    if (extractedHitCount > 0) {
      score += 5;
    }

    if (score > bestScore) {
      bestScore = score;
      bestColumn = col;
    }
  }

  return bestColumn;
}
