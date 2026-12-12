const xmlEntities: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function decodeXmlEntities(value: string) {
  return value.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[\da-fA-F]+);/g, (reference, entity: string) => {
    if (!entity.startsWith("#")) return xmlEntities[entity];
    const hex = entity.startsWith("#x");
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return reference;
    return String.fromCodePoint(code);
  });
}

function isCustomDateFormatCode(formatCode: string): boolean {
  // Strip quoted string literals, escaped characters, and bracketed locale/color tokens.
  const cleaned = formatCode
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/\[[^\]]*\]/g, "")
    .toLowerCase();
  if (!cleaned || /general|#|0/.test(cleaned)) return false;
  // Must contain a calendar date token (year or day, or month alongside year/day/separator).
  return /(?:y{2,4}|d{1,4})/.test(cleaned);
}

/**
 * Parses xl/styles.xml and xl/workbook.xml to identify cellXfs indices that format numeric
 * values as Excel serial dates, and whether the workbook uses the 1904 date system.
 */
export function parseXlsxDateStyles(stylesXml: string, workbookXml = ""): {
  dateStyleIndices: Set<number>;
  date1904: boolean;
} {
  const date1904 = /<(?:[\w.-]+:)?workbookPr\b[^>]*\bdate1904=["'](?:1|true)["']/i.test(workbookXml);
  const dateStyleIndices = new Set<number>();
  if (!stylesXml) return { dateStyleIndices, date1904 };

  const customDateNumFmts = new Set<number>();
  const numFmtsBlock = stylesXml.match(/<(?:[\w.-]+:)?numFmts\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?numFmts>/i)?.[1] ?? "";
  for (const match of numFmtsBlock.matchAll(/<(?:[\w.-]+:)?numFmt\b([^>]*)\/?>/gi)) {
    const attrs = match[1];
    const id = Number(attrs.match(/\bnumFmtId=["'](\d+)["']/i)?.[1]);
    const rawCode = attrs.match(/\bformatCode=["']([^"']*)["']/i)?.[1] ?? "";
    if (Number.isInteger(id) && isCustomDateFormatCode(decodeXmlEntities(rawCode))) {
      customDateNumFmts.add(id);
    }
  }

  const cellXfsBlock = stylesXml.match(/<(?:[\w.-]+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?cellXfs>/i)?.[1] ?? "";
  let index = 0;
  for (const match of cellXfsBlock.matchAll(/<(?:[\w.-]+:)?xf\b([^>]*)(?:\/>|>[\s\S]*?<\/(?:[\w.-]+:)?xf>)/gi)) {
    const attrs = match[1];
    const numFmtId = Number(attrs.match(/\bnumFmtId=["'](\d+)["']/i)?.[1]);
    if (Number.isInteger(numFmtId) && ((numFmtId >= 14 && numFmtId <= 22) || customDateNumFmts.has(numFmtId))) {
      dateStyleIndices.add(index);
    }
    index += 1;
  }

  return { dateStyleIndices, date1904 };
}

/**
 * Converts an Excel serial date number (e.g. 45678 -> "2025-01-21") to ISO YYYY-MM-DD.
 * Handles both the standard 1900 system (with Lotus 1-2-3 leap-year bug) and 1904 system.
 */
export function excelSerialToIsoDate(serial: number, date1904 = false): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2_958_465) return null;
  const wholeDays = Math.floor(serial);
  let epochMs: number;
  let adjustedDays = wholeDays;
  if (date1904) {
    epochMs = Date.UTC(1904, 0, 1);
  } else {
    // Excel 1900 epoch: serial 1 = 1900-01-01, serial 60 = nonexistent 1900-02-29, serial 61 = 1900-03-01.
    epochMs = Date.UTC(1899, 11, 30);
    if (wholeDays < 60) adjustedDays = wholeDays + 1;
  }
  const date = new Date(epochMs + adjustedDays * 86_400_000);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

export function parseXlsxWorksheetXml(
  xml: string,
  shared: readonly string[],
  dateStyleIndices: ReadonlySet<number>,
  date1904 = false,
): { rows: string[][]; rowNumbers: number[] } {
  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  for (const row of xml.matchAll(/<(?:[\w.-]+:)?row\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?row>/g)) {
    if (rows.length > 100_000) throw Error("XLSX_ROW_LIMIT");
    const cells: string[] = [];
    for (const cell of row[2].matchAll(/<(?:[\w.-]+:)?c\b([^>]*?)(?:\/\s*>|>([\s\S]*?)<\/(?:[\w.-]+:)?c>)/g)) {
      const attrs = cell[1];
      const body = cell[2] ?? "";
      const raw = body.match(/<(?:[\w.-]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?v>/)?.[1]
        ?? body.match(/<(?:[\w.-]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?t>/)?.[1] ?? "";
      const cellType = attrs.match(/\bt=["']([^"']+)["']/i)?.[1];
      let value: string;
      if (raw && cellType === "s") {
        value = shared[Number(raw)] ?? "";
      } else if (raw && (!cellType || cellType === "n")) {
        const styleIndex = Number(attrs.match(/\bs=["'](\d+)["']/i)?.[1]);
        const numericValue = Number(raw);
        const isoDate = Number.isInteger(styleIndex) && dateStyleIndices.has(styleIndex)
          ? excelSerialToIsoDate(numericValue, date1904)
          : null;
        value = isoDate ?? decodeXmlEntities(raw);
      } else {
        value = decodeXmlEntities(raw);
      }
      const column = attrs.match(/\br=["']([A-Z]+)\d+["']/i)?.[1]?.toUpperCase();
      const index = column ? Array.from(column).reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : cells.length;
      if (index >= 0 && index < 16384) cells[index] = value.trim();
    }
    if (cells.length) {
      rows.push(cells);
      const sourceRow = Number(row[1].match(/\br=["'](\d+)["']/)?.[1]);
      rowNumbers.push(Number.isSafeInteger(sourceRow) && sourceRow > 0 ? sourceRow : (rowNumbers.at(-1) ?? 0) + 1);
    }
  }
  return { rows, rowNumbers };
}
