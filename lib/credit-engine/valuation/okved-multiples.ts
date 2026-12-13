import type { MultipleBandV1, OkvedMultipleProfileV1, OkvedSectorCode } from "../contracts/valuation.ts";

type SectorSpec = {
  sectorCode: OkvedSectorCode;
  sectorLabelRu: string;
  evToEbitda: MultipleBandV1;
  evToRevenue: MultipleBandV1;
};

const SECTORS: Record<OkvedSectorCode, SectorSpec> = {
  IT_SOFTWARE: {
    sectorCode: "IT_SOFTWARE",
    sectorLabelRu: "IT, разработка ПО и цифровые сервисы",
    evToEbitda: { low: 4.0, base: 5.5, high: 7.5 },
    evToRevenue: { low: 0.9, base: 1.4, high: 2.0 },
  },
  MANUFACTURING: {
    sectorCode: "MANUFACTURING",
    sectorLabelRu: "Производство и промышленность",
    evToEbitda: { low: 3.0, base: 4.0, high: 5.2 },
    evToRevenue: { low: 0.45, base: 0.65, high: 0.9 },
  },
  B2B_SERVICES: {
    sectorCode: "B2B_SERVICES",
    sectorLabelRu: "Профессиональные и B2B-услуги",
    evToEbitda: { low: 3.0, base: 4.2, high: 5.5 },
    evToRevenue: { low: 0.55, base: 0.85, high: 1.2 },
  },
  TRANSPORT_LOGISTICS: {
    sectorCode: "TRANSPORT_LOGISTICS",
    sectorLabelRu: "Транспорт и логистика",
    evToEbitda: { low: 2.8, base: 3.8, high: 4.8 },
    evToRevenue: { low: 0.4, base: 0.6, high: 0.85 },
  },
  WHOLESALE_TRADE: {
    sectorCode: "WHOLESALE_TRADE",
    sectorLabelRu: "Оптовая торговля и дистрибуция",
    evToEbitda: { low: 2.5, base: 3.5, high: 4.5 },
    evToRevenue: { low: 0.25, base: 0.4, high: 0.6 },
  },
  RETAIL_TRADE: {
    sectorCode: "RETAIL_TRADE",
    sectorLabelRu: "Розничная торговля и e-commerce",
    evToEbitda: { low: 2.6, base: 3.6, high: 4.8 },
    evToRevenue: { low: 0.3, base: 0.45, high: 0.65 },
  },
  CONSTRUCTION: {
    sectorCode: "CONSTRUCTION",
    sectorLabelRu: "Строительство и инжиниринг",
    evToEbitda: { low: 2.2, base: 3.2, high: 4.2 },
    evToRevenue: { low: 0.3, base: 0.45, high: 0.65 },
  },
  AGRICULTURE: {
    sectorCode: "AGRICULTURE",
    sectorLabelRu: "Сельское хозяйство и АПК",
    evToEbitda: { low: 2.8, base: 3.8, high: 5.0 },
    evToRevenue: { low: 0.5, base: 0.75, high: 1.0 },
  },
  HORECA: {
    sectorCode: "HORECA",
    sectorLabelRu: "Общепит и гостиничный бизнес (HoReCa)",
    evToEbitda: { low: 2.2, base: 3.0, high: 4.0 },
    evToRevenue: { low: 0.35, base: 0.55, high: 0.75 },
  },
  DEFAULT: {
    sectorCode: "DEFAULT",
    sectorLabelRu: "Универсальный сектор МСБ (базовый ориентир)",
    evToEbitda: { low: 2.5, base: 3.5, high: 4.5 },
    evToRevenue: { low: 0.35, base: 0.55, high: 0.8 },
  },
};

function parseOkvedDivision(rawCode: string | null | undefined): number | null {
  if (!rawCode) return null;
  const match = String(rawCode).trim().match(/^(\d{2})(?:\.|$|\s)/);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
}

export function resolveOkvedMultipleProfile(
  okvedCode?: string | null,
  okvedName?: string | null,
): OkvedMultipleProfileV1 {
  const cleanCode = okvedCode?.trim() || null;
  const cleanName = okvedName?.trim() || null;
  const div = parseOkvedDivision(cleanCode);

  let sectorCode: OkvedSectorCode = "DEFAULT";
  let matchedByOkved = false;

  if (div !== null) {
    matchedByOkved = true;
    if (div >= 1 && div <= 3) sectorCode = "AGRICULTURE";
    else if (div >= 10 && div <= 33) sectorCode = "MANUFACTURING";
    else if (div >= 41 && div <= 43) sectorCode = "CONSTRUCTION";
    else if (div === 45 || div === 46) sectorCode = "WHOLESALE_TRADE";
    else if (div === 47) sectorCode = "RETAIL_TRADE";
    else if (div >= 49 && div <= 53) sectorCode = "TRANSPORT_LOGISTICS";
    else if (div === 55 || div === 56) sectorCode = "HORECA";
    else if (div === 62 || div === 63) sectorCode = "IT_SOFTWARE";
    else if (div >= 69 && div <= 82) sectorCode = "B2B_SERVICES";
    else matchedByOkved = false;
  }

  const spec = SECTORS[sectorCode];
  return {
    sectorCode: spec.sectorCode,
    sectorLabelRu: spec.sectorLabelRu,
    okvedCode: cleanCode,
    okvedName: cleanName,
    matchedByOkved,
    evToEbitda: { ...spec.evToEbitda },
    evToRevenue: { ...spec.evToRevenue },
  };
}
