import { createHash } from "node:crypto";
import type { WorkspaceModelV1 } from "./model.ts";
import type { BrokerRoutingDecisionV1 } from "../credit-engine/contracts/broker-routing.ts";
import { evaluateBrokerRouting } from "../credit-engine/production/broker-routing.ts";
import { publicText } from "../credit-engine/client-report/copy.ts";
import { buildInvestorTeaserModel, formatInvestorTeaserText } from "./investor-teaser.ts";

export type DossierPackDocumentInputV1 = {
  id: string;
  fileName: string;
  category: "1C_TXT" | "BANK_XLSX" | "BFO_PDF" | "BKI" | "OSV" | "EGRUL" | "OTHER";
  receivedAt?: string | null;
  bytes?: Uint8Array | null;
  missingReason?: string;
};

export type DossierPackManifestItemV1 = {
  id: string;
  archivePath: string | null;
  fileName: string;
  category: DossierPackDocumentInputV1["category"];
  receivedAt: string | null;
  sizeBytes: number;
  sha256: string | null;
  included: boolean;
  missingReason?: string;
};

export type DossierPackManifestV1 = {
  version: "PRESCORE-DOSSIER-PACK-1.0.0";
  generatedAt: string;
  companyInn: string;
  companyName: string;
  analysisId: string;
  routingLane: BrokerRoutingDecisionV1["lane"] | null;
  valuationIncluded: boolean;
  investorTeaserFile: string | null;
  includedDocumentCount: number;
  missingDocumentCount: number;
  documents: DossierPackManifestItemV1[];
  missingRequiredCategories: string[];
};

export type DossierPackInputV1 = {
  model: WorkspaceModelV1;
  routing?: BrokerRoutingDecisionV1 | null;
  documents?: DossierPackDocumentInputV1[];
  includeBrokerRouting?: boolean;
  includeValuation?: boolean;
  asOfDate?: string;
};

export function canAccessDossierPack(params: {
  isAdmin: boolean;
  isAssignedAgent: boolean;
  isOwner: boolean;
  entitlement: "FREE" | "FULL";
}): { allowed: boolean; status: 200 | 403; code?: string } {
  if (params.isAdmin || params.isAssignedAgent) return { allowed: true, status: 200 };
  if (!params.isOwner) return { allowed: false, status: 403, code: "FORBIDDEN_DOSSIER_ACCESS" };
  if (params.entitlement !== "FULL") return { allowed: false, status: 403, code: "FULL_ENTITLEMENT_REQUIRED" };
  return { allowed: true, status: 200 };
}

function sanitizeArchiveFileName(name: string, index: number): string {
  const cleaned = String(name || `document_${index + 1}`)
    .replace(/[\\/\0<>:"|?*\x00-\x1f]/g, "_")
    .replace(/\.\.+/g, ".")
    .trim()
    .slice(0, 120);
  return cleaned || `document_${index + 1}`;
}

function fmtRub(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${new Intl.NumberFormat("ru-RU").format(Math.round(v))} ₽`;
}

function sanitizeJsonValue(value: unknown): unknown {
  if (typeof value === "string") {
    return value
      .replace(/(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "[redacted]")
      .replace(/(?:password|secret|token|apiKey)\s*[:=]\s*\S+/gi, "[redacted]");
  }
  if (Array.isArray(value)) return value.map(sanitizeJsonValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/^(?:password|passwordHash|secret|token|apiKey|authorization|cookie)$/i.test(k)) continue;
      out[k] = sanitizeJsonValue(v);
    }
    return out;
  }
  return value;
}

// Standard CRC-32 table + PKZIP STORE writer (zero-dependency fallback when fflate is absent in pure-Node test VM).
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildStoreZip(entries: Record<string, Uint8Array>): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const [name, data] of Object.entries(entries)) {
    const nameBytes = encoder.encode(name);
    const crc = crc32(data);
    const size = data.length;

    const local = new Uint8Array(30 + nameBytes.length + size);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    locals.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);

    offset += local.length;
  }

  const centralSize = centrals.reduce((s, b) => s + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const out = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const l of locals) {
    out.set(l, pos);
    pos += l.length;
  }
  for (const c of centrals) {
    out.set(c, pos);
    pos += c.length;
  }
  out.set(eocd, pos);
  return out;
}

async function createZipBytes(entries: Record<string, Uint8Array>): Promise<Uint8Array> {
  try {
    const fflate = await import("fflate");
    if (typeof fflate.zipSync === "function") {
      return fflate.zipSync(entries, { level: 6 });
    }
  } catch {
    // Fallback to standard PKZIP STORE writer when fflate is unavailable in minimal test environments.
  }
  return buildStoreZip(entries);
}

export async function buildDossierPackZip(
  input: DossierPackInputV1,
): Promise<{ fileName: string; bytes: Uint8Array; manifest: DossierPackManifestV1 }> {
  const { model, includeBrokerRouting = false, includeValuation = false } = input;
  const companyInn = model.basic.analysis.company.inn || "unknown";
  const companyName = model.basic.analysis.company.name || `Компания ИНН ${companyInn}`;
  const dateStr = (input.asOfDate ?? model.full?.report.meta.asOfDate ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
  const safeInn = companyInn.replace(/[^0-9A-Za-z_-]/g, "") || "company";
  const fileName = `prescore-dossier-${safeInn}-${dateStr}.zip`;

  const report = model.full?.report ?? null;
  const canonical = model.full?.canonical ?? null;
  const investorTeaser = includeValuation ? buildInvestorTeaserModel(model) : null;
  const valuationIncluded = Boolean(includeValuation && model.entitlement === "FULL" && report?.businessValuation && investorTeaser);

  let routing: BrokerRoutingDecisionV1 | null = input.routing ?? null;
  if (!routing && canonical) {
    routing = evaluateBrokerRouting({
      asOfDate: dateStr,
      financingReadiness: canonical.financingReadiness,
      creditAssessment: canonical.creditAssessment,
      debtCapacity: canonical.debtCapacity,
      productSelection: canonical.productSelection,
      hasLegalProfile: Boolean(model.basic.checko || model.basic.legalRegistry),
      requestedAmountRub: model.basic.financingRequest?.amount ?? null,
    });
  }

  const activeRisks = (report?.allActiveRisks ?? report?.primaryFactors ?? []).map((f) => ({
    title: publicText(f.title),
    status: publicText(f.status.label),
    text: publicText(f.text),
    confidence: f.confidence,
  }));

  const passportSummary = sanitizeJsonValue({
    version: "PRESCORE-DOSSIER-PASSPORT-1.0.0",
    generatedAt: dateStr,
    analysisId: model.analysisId,
    company: { name: companyName, inn: companyInn },
    period: model.basic.analysis.period,
    prescoreIndex: canonical?.prescoreIndex.value ?? null,
    readiness: report?.readiness.level ?? canonical?.financingReadiness.level ?? "UNKNOWN",
    debtCapacity: report?.debtCapacitySummary ?? null,
    financingGuide: report?.financingGuide ?? null,
    activeRisks,
    account51Reconciliation: model.basic.account51Reconciliation ?? [],
    sourceNotesRu: report?.sourceNotesRu ?? [],
    ...(includeBrokerRouting && routing ? { brokerRouting: routing } : {}),
    ...(valuationIncluded && report?.businessValuation ? { businessValuation: report.businessValuation } : {}),
  });

  const summaryLines: string[] = [
    `ЦИФРОВОЙ ПАСПОРТ ЗАЁМЩИКА PRESCORE`,
    `==================================`,
    `Компания: ${companyName}`,
    `ИНН: ${companyInn}`,
    `Дата среза: ${dateStr}`,
    `Период выписок: ${model.basic.analysis.period.from || "—"} — ${model.basic.analysis.period.to || "—"}`,
    ``,
    `1. СВОДНЫЙ ПРОФИЛЬ`,
    `- Prescore Index: ${canonical?.prescoreIndex.value !== null && canonical?.prescoreIndex.value !== undefined ? `${canonical.prescoreIndex.value} / 1000` : "Не определён"}`,
    `- Готовность к финансированию: ${publicText(report?.readiness.level ?? "Не определена")}`,
    `- Ежемесячный запас обслуживания долга (осторожный): ${fmtRub(canonical?.debtCapacity.headlineCapacity.monthlyIncrementalDebtServiceCapacity.prudential)}`,
  ];

  if (report?.debtCapacitySummary) {
    const dc = report.debtCapacitySummary;
    summaryLines.push(
      `- Беззалоговый ориентир суммы: ${fmtRub(dc.unsecuredMaxPrincipalPrudential)}`,
      `- Залоговый ориентир: ${dc.securedAvailable ? fmtRub(dc.securedMaxPrincipalPrudential) : "Залог не указан"}`,
      `- Про-форма DSCR / ICR: ${dc.proFormaDscrPrudential !== null ? `${dc.proFormaDscrPrudential}×` : "—"} / ${dc.proFormaIcr !== null ? `${dc.proFormaIcr}×` : "—"}`,
    );
    if (dc.groupContextNoteRu) summaryLines.push(`- Группа компаний: ${publicText(dc.groupContextNoteRu)}`);
  }

  if (report?.financingGuide) {
    const fg = report.financingGuide;
    summaryLines.push(
      ``,
      `2. ВНУТРЕННЕЕ VS ВНЕШНЕЕ ФИНАНСИРОВАНИЕ`,
      `- Найденный внутренний резерв: ${fmtRub(fg.totalInternalReserveRub)}`,
      `- Экономия на рефинансировании: ${fmtRub(fg.totalInternalAnnualSavingsRub)} / год`,
    );
    if (fg.workingCapital.cccDays !== null) {
      summaryLines.push(`- Финансовый цикл (CCC): ${fg.workingCapital.cccDays} дн. (заморожено: ${fmtRub(fg.workingCapital.netWorkingCapitalLockedRub)})`);
    }
  }

  if (activeRisks.length > 0) {
    summaryLines.push(``, `3. АКТИВНЫЕ РИСКИ И СТОП-ФАКТОРЫ (${activeRisks.length})`);
    for (const r of activeRisks) {
      summaryLines.push(`- [${r.status}] ${r.title}: ${r.text}`);
    }
  }

  if (includeBrokerRouting && routing) {
    summaryLines.push(
      ``,
      `4. ВНУТРЕННЯЯ МАРШРУТИЗАЦИЯ БРОКЕРА`,
      `- Контур: ${routing.lane}`,
      `- Резюме: ${publicText(routing.summaryRu)}`,
      ...routing.reasons.map((reason) => `  * ${publicText(reason)}`),
    );
  }

  const encoder = new TextEncoder();
  const entries: Record<string, Uint8Array> = {};
  const manifestDocs: DossierPackManifestItemV1[] = [];
  const usedNames = new Set<string>();

  for (const [idx, doc] of (input.documents ?? []).entries()) {
    const baseName = sanitizeArchiveFileName(doc.fileName, idx);
    let uniqueName = baseName;
    let suffix = 1;
    while (usedNames.has(uniqueName)) {
      uniqueName = `${suffix++}_${baseName}`;
    }
    usedNames.add(uniqueName);

    if (doc.bytes && doc.bytes.length > 0) {
      const archivePath = `documents/${uniqueName}`;
      entries[archivePath] = doc.bytes;
      const hash = createHash("sha256").update(doc.bytes).digest("hex");
      manifestDocs.push({
        id: doc.id,
        archivePath,
        fileName: doc.fileName,
        category: doc.category,
        receivedAt: doc.receivedAt ?? null,
        sizeBytes: doc.bytes.length,
        sha256: hash,
        included: true,
      });
    } else {
      manifestDocs.push({
        id: doc.id,
        archivePath: null,
        fileName: doc.fileName,
        category: doc.category,
        receivedAt: doc.receivedAt ?? null,
        sizeBytes: 0,
        sha256: null,
        included: false,
        missingReason: doc.missingReason ?? "Оригинал файла отсутствует в хранилище",
      });
    }
  }

  const missingRequiredCategories = (routing?.packageChecklist ?? [])
    .filter((item) => item.status === "MISSING")
    .map((item) => item.labelRu);

  const investorTeaserFile = valuationIncluded && investorTeaser ? "03_investor_teaser.txt" : null;

  const manifest: DossierPackManifestV1 = {
    version: "PRESCORE-DOSSIER-PACK-1.0.0",
    generatedAt: dateStr,
    companyInn,
    companyName,
    analysisId: model.analysisId,
    routingLane: includeBrokerRouting && routing ? routing.lane : null,
    valuationIncluded,
    investorTeaserFile,
    includedDocumentCount: manifestDocs.filter((d) => d.included).length,
    missingDocumentCount: manifestDocs.filter((d) => !d.included).length,
    documents: manifestDocs,
    missingRequiredCategories,
  };

  entries["00_passport_summary.json"] = encoder.encode(JSON.stringify(passportSummary, null, 2) + "\n");
  entries["01_passport_summary.txt"] = encoder.encode(summaryLines.join("\n") + "\n");
  entries["02_manifest.json"] = encoder.encode(JSON.stringify(manifest, null, 2) + "\n");
  if (investorTeaserFile && investorTeaser) {
    entries[investorTeaserFile] = encoder.encode(formatInvestorTeaserText(investorTeaser));
  }

  const bytes = await createZipBytes(entries);
  return { fileName, bytes, manifest };
}
