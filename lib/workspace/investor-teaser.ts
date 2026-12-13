import type { WorkspaceModelV1 } from "./model.ts";
import {
  simulateValuationWhatIf,
  VALUATION_DISCLAIMER_RU,
  type BusinessValuationV1,
  type ValuationAdjustmentV1,
  type ValuationRangeRubV1,
  type ValuationStakeRowV1,
} from "../credit-engine/production/valuation.ts";
import { publicText } from "../credit-engine/client-report/copy.ts";

export const INVESTOR_TEASER_VERSION = "PRESCORE-INVESTOR-TEASER-1.0.0";

export type InvestorTeaserUpsideItemV1 = {
  titleRu: string;
  impactRub: number;
  detailRu: string;
};

export type InvestorTeaserModelV1 = {
  version: typeof INVESTOR_TEASER_VERSION;
  analysisId: string;
  asOfDate: string;
  profile: {
    companyName: string;
    inn: string;
    ogrn: string | null;
    region: string | null;
    statusRu: string | null;
    sectorLabelRu: string;
    okvedCode: string | null;
    okvedName: string | null;
    prescoreIndex: number | null;
    readinessLabelRu: string;
    confidenceLabelRu: string;
    statusLabelRu: string;
    strengthsRu: string[];
  };
  valuation: {
    basisLabelRu: string;
    headlineRange: ValuationRangeRubV1;
    enterpriseValue: ValuationRangeRubV1;
    netDebtRub: number | null;
    netDebtSourceRu: string;
    debtExceedsEv: boolean;
    assetFloorRub: number | null;
    assetFloorSourceRu: string;
    assetFloorExceedsEquity: boolean;
    collateralNoteRu: string | null;
    annualRevenueRub: number | null;
    earningsBaseRub: number | null;
    ebitdaMarginPct: number | null;
    cccDays: number | null;
    baseMultipleBase: number;
    adjustedMultipleBase: number;
    totalAdjustmentPct: number;
    adjustments: ValuationAdjustmentV1[];
    stakeTable: ValuationStakeRowV1[];
  };
  risksAndUpside: {
    activeRisks: Array<{ titleRu: string; statusRu: string; textRu: string }>;
    upsideScenarios: InvestorTeaserUpsideItemV1[];
    combinedUpsideEquityRub: number | null;
    combinedUpsideDeltaRub: number | null;
    evidenceNotesRu: string[];
    disclaimerRu: string;
  };
};

function fmtRub(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${new Intl.NumberFormat("ru-RU").format(Math.round(value))} ₽`;
}

function fmtSignedRub(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return "0 ₽";
  return `${rounded > 0 ? "+" : "−"}${new Intl.NumberFormat("ru-RU").format(Math.abs(rounded))} ₽`;
}

function fmtMult(value: number): string {
  return `${value.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`;
}

function cleanUserText(raw: string): string {
  return publicText(String(raw ?? ""))
    .replace(/\b(?:RISK-[A-Z0-9-]+|BANK_[A-Z0-9_]+|CASHFLOW_PROXY|ASSET_FLOOR_ONLY|INSUFFICIENT_DATA)\b/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function buildInvestorTeaserModel(model: WorkspaceModelV1): InvestorTeaserModelV1 | null {
  if (model.entitlement !== "FULL" || !model.full) return null;
  const report = model.full.report;
  const val: BusinessValuationV1 | undefined = report.businessValuation;
  if (!val) return null;

  const companyName = cleanUserText(model.basic.analysis.company.name || report.company.name || `Компания ИНН ${model.basic.analysis.company.inn}`);
  const inn = model.basic.analysis.company.inn || report.company.inn;
  const checko = report.checko;

  // Extract 3–5 clean business strengths from expertise / valuation
  const strengthsSet = new Set<string>();
  const strengthItems = (report.expertise?.items ?? []).filter((item) => item.category === "STRENGTH");
  for (const s of strengthItems) {
    const label = cleanUserText(s.title || s.fact);
    if (label) strengthsSet.add(label);
    if (strengthsSet.size >= 5) break;
  }
  if (strengthsSet.size < 3) {
    if (val.ebitdaMarginPct !== null && val.ebitdaMarginPct >= 10) {
      strengthsSet.add(`Устойчивая операционная рентабельность (${val.ebitdaMarginPct}% EBITDA)`);
    }
    if (val.netDebtRub !== null && val.netDebtRub <= 0) {
      strengthsSet.add("Отрицательный чистый долг: денежные остатки покрывают кредитную нагрузку");
    }
    if (val.assetFloor.valueRub !== null && val.assetFloor.valueRub > 0) {
      strengthsSet.add(`Подтверждённая имущественная база (${cleanUserText(val.assetFloor.sourceLabelRu)})`);
    }
    if ((model.full.canonical.prescoreIndex.value ?? 0) >= 650) {
      strengthsSet.add(`Высокий кредитный профиль (Prescore Index ${model.full.canonical.prescoreIndex.value} / 1000)`);
    }
  }

  const rawRisks = report.allActiveRisks ?? report.primaryFactors ?? [];
  const activeRisks = rawRisks.slice(0, 12).map((f) => ({
    titleRu: cleanUserText(f.title),
    statusRu: cleanUserText(f.status.label),
    textRu: cleanUserText(f.text),
  }));

  // Deterministic capitalization upside scenarios via simulateValuationWhatIf
  const upsideScenarios: InvestorTeaserUpsideItemV1[] = [];
  const baseSim = simulateValuationWhatIf(val.whatIfBaseline, { stakePct: 100 });
  let combinedUpsideEquityRub: number | null = null;
  let combinedUpsideDeltaRub: number | null = null;

  if (baseSim.available) {
    if (val.whatIfBaseline.topClientDiscountPct < 0) {
      const s = simulateValuationWhatIf(val.whatIfBaseline, { reduceTopClientRisk: true, stakePct: 100 });
      if ((s.deltaEquityRub ?? 0) > 0) {
        upsideScenarios.push({
          titleRu: "Диверсификация клиентской базы (снижение доли топ-1 < 30%)",
          impactRub: s.deltaEquityRub!,
          detailRu: `Снятие дисконта ${val.whatIfBaseline.topClientDiscountPct}% повышает мультипликатор с ${fmtMult(baseSim.currentMultiple)} до ${fmtMult(s.simulatedMultiple)}.`,
        });
      }
    }
    if (val.whatIfBaseline.complianceDiscountPct < 0) {
      const s = simulateValuationWhatIf(val.whatIfBaseline, { fixComplianceRisk: true, stakePct: 100 });
      if ((s.deltaEquityRub ?? 0) > 0) {
        upsideScenarios.push({
          titleRu: "Устранение налоговых и комплаенс-замечаний",
          impactRub: s.deltaEquityRub!,
          detailRu: `Снятие комплаенс-дисконта ${val.whatIfBaseline.complianceDiscountPct}% расширяет круг покупателей и инвесторов.`,
        });
      }
    }
    if ((val.whatIfBaseline.dsoDayRub ?? 0) > 0) {
      const s = simulateValuationWhatIf(val.whatIfBaseline, { dsoReductionDays: 10, stakePct: 100 });
      if ((s.deltaEquityRub ?? 0) > 0) {
        upsideScenarios.push({
          titleRu: "Сокращение дебиторской задолженности (DSO) на 10 дней",
          impactRub: s.deltaEquityRub!,
          detailRu: `Высвобождение ${fmtRub(s.cashFreedFromDsoRub)} оборотного кэша напрямую снижает чистый долг.`,
        });
      }
    }
    const marginSim = simulateValuationWhatIf(val.whatIfBaseline, { ebitdaMarginDeltaPp: 2, stakePct: 100 });
    if ((marginSim.deltaEquityRub ?? 0) > 0) {
      upsideScenarios.push({
        titleRu: "Повышение рентабельности EBITDA на +2 п.п.",
        impactRub: marginSim.deltaEquityRub!,
        detailRu: "Операционная оптимизация при сохранении текущего мультипликатора.",
      });
    }

    const combined = simulateValuationWhatIf(val.whatIfBaseline, {
      reduceTopClientRisk: val.whatIfBaseline.topClientDiscountPct < 0,
      fixComplianceRisk: val.whatIfBaseline.complianceDiscountPct < 0,
      dsoReductionDays: (val.whatIfBaseline.dsoDayRub ?? 0) > 0 ? 10 : 0,
      ebitdaMarginDeltaPp: 2,
      stakePct: 100,
    });
    combinedUpsideEquityRub = combined.simulatedEquityBaseRub;
    combinedUpsideDeltaRub = combined.deltaEquityRub;
  }

  const checkoRows = checko?.rows ?? [];
  const checkoRegion = checkoRows.find((r) => r.label === "Регион")?.value ?? null;
  const checkoStatus = checkoRows.find((r) => r.label === "Юридический статус")?.value ?? null;

  return {
    version: INVESTOR_TEASER_VERSION,
    analysisId: model.analysisId,
    asOfDate: val.asOfDate,
    profile: {
      companyName,
      inn,
      ogrn: null,
      region: checkoRegion ? cleanUserText(checkoRegion) : null,
      statusRu: checkoStatus ? cleanUserText(checkoStatus) : null,
      sectorLabelRu: cleanUserText(val.sector.sectorLabelRu),
      okvedCode: val.sector.okvedCode,
      okvedName: val.sector.okvedName ? cleanUserText(val.sector.okvedName) : null,
      prescoreIndex: model.full.canonical.prescoreIndex.value ?? null,
      readinessLabelRu: cleanUserText(report.readiness.level),
      confidenceLabelRu: cleanUserText(val.confidenceLabelRu),
      statusLabelRu: cleanUserText(val.statusLabelRu),
      strengthsRu: [...strengthsSet].slice(0, 5),
    },
    valuation: {
      basisLabelRu: cleanUserText(val.basisLabelRu),
      headlineRange: val.headlineValuationRange,
      enterpriseValue: val.enterpriseValue,
      netDebtRub: val.netDebtRub,
      netDebtSourceRu: cleanUserText(val.netDebtSourceRu),
      debtExceedsEv: val.debtExceedsEv,
      assetFloorRub: val.assetFloor.valueRub,
      assetFloorSourceRu: cleanUserText(val.assetFloor.sourceLabelRu),
      assetFloorExceedsEquity: val.assetFloorExceedsEquity,
      collateralNoteRu: val.assetFloor.collateralNoteRu ? cleanUserText(val.assetFloor.collateralNoteRu) : null,
      annualRevenueRub: val.annualRevenueRub,
      earningsBaseRub: val.earningsBaseRub,
      ebitdaMarginPct: val.ebitdaMarginPct,
      cccDays: report.financingGuide?.workingCapital.cccDays ?? null,
      baseMultipleBase: val.baseMultiple.base,
      adjustedMultipleBase: val.adjustedMultiple.base,
      totalAdjustmentPct: val.totalAdjustmentPct,
      adjustments: val.adjustments.map((a) => ({ ...a, labelRu: cleanUserText(a.labelRu) })),
      stakeTable: val.stakeTable,
    },
    risksAndUpside: {
      activeRisks,
      upsideScenarios,
      combinedUpsideEquityRub,
      combinedUpsideDeltaRub,
      evidenceNotesRu: val.evidenceNotesRu.map(cleanUserText),
      disclaimerRu: val.disclaimerRu || VALUATION_DISCLAIMER_RU,
    },
  };
}

export function formatInvestorTeaserText(teaser: InvestorTeaserModelV1): string {
  const { profile, valuation, risksAndUpside } = teaser;
  const lines: string[] = [
    `ИНВЕСТИЦИОННЫЙ ТИЗЕР КОМПАНИИ (PRESCORE)`,
    `========================================`,
    `Компания: ${profile.companyName}`,
    `ИНН: ${profile.inn}`,
    ...(profile.region ? [`Регион: ${profile.region}`] : []),
    ...(profile.statusRu ? [`Статус: ${profile.statusRu}`] : []),
    `Отрасль: ${profile.sectorLabelRu}${profile.okvedCode ? ` (ОКВЭД ${profile.okvedCode})` : ""}`,
    `Дата среза: ${teaser.asOfDate}`,
    `Prescore Index: ${profile.prescoreIndex !== null ? `${profile.prescoreIndex} / 1000` : "Не определён"}`,
    ``,
    `1. ИТОГОВЫЙ ОРИЕНТИР СТОИМОСТИ`,
    `- Ориентир стоимости бизнеса (Equity, база): ${fmtRub(valuation.headlineRange.baseRub)}`,
    `- Диапазон стоимости (Мин — Макс): ${fmtRub(valuation.headlineRange.minRub)} — ${fmtRub(valuation.headlineRange.maxRub)}`,
    `- Стоимость до долга (EV, база): ${fmtRub(valuation.enterpriseValue.baseRub)}`,
    `- Чистый долг: ${fmtRub(valuation.netDebtRub)} (${valuation.netDebtSourceRu})`,
    `- Имущественный ориентир: ${fmtRub(valuation.assetFloorRub)} (${valuation.assetFloorSourceRu})`,
    ``,
    `2. ФИНАНСОВАЯ БАЗА И МОСТ МУЛЬТИПЛИКАТОРА`,
    `- Метод: ${valuation.basisLabelRu}`,
    `- Годовая выручка: ${fmtRub(valuation.annualRevenueRub)}`,
    `- База прибыли / EBITDA: ${fmtRub(valuation.earningsBaseRub)}${valuation.ebitdaMarginPct !== null ? ` (маржа ${valuation.ebitdaMarginPct}%)` : ""}`,
    ...(valuation.cccDays !== null ? [`- Финансовый цикл (CCC): ${valuation.cccDays} дн.`] : []),
    `- Базовый мультипликатор отрасли: ${fmtMult(valuation.baseMultipleBase)}`,
    `- Скорректированный мультипликатор: ${fmtMult(valuation.adjustedMultipleBase)} (итоговая поправка ${valuation.totalAdjustmentPct > 0 ? `+${valuation.totalAdjustmentPct}%` : `${valuation.totalAdjustmentPct}%`})`,
  ];

  if (valuation.adjustments.length > 0) {
    lines.push(`Корректировки Atlas:`);
    for (const a of valuation.adjustments) {
      lines.push(`  * ${a.labelRu}: ${a.deltaPct > 0 ? `+${a.deltaPct}%` : `${a.deltaPct}%`} (${fmtSignedRub(a.impactRub)})`);
    }
  }

  lines.push(``, `3. ОРИЕНТИРОВОЧНАЯ СТОИМОСТЬ ДОЛЕЙ`);
  for (const row of valuation.stakeTable) {
    lines.push(`- Доля ${row.stakePct}%: база ${fmtRub(row.baseRub)} (диапазон ${fmtRub(row.minRub)} — ${fmtRub(row.maxRub)})`);
  }

  if (profile.strengthsRu.length > 0) {
    lines.push(``, `4. КЛЮЧЕВЫЕ СИЛЬНЫЕ СТОРОНЫ`);
    for (const s of profile.strengthsRu) lines.push(`- ${s}`);
  }

  if (risksAndUpside.activeRisks.length > 0) {
    lines.push(``, `5. АКТИВНЫЕ РИСКИ (${risksAndUpside.activeRisks.length})`);
    for (const r of risksAndUpside.activeRisks) {
      lines.push(`- [${r.statusRu}] ${r.titleRu}: ${r.textRu}`);
    }
  }

  if (risksAndUpside.upsideScenarios.length > 0) {
    lines.push(``, `6. ПОТЕНЦИАЛ РОСТА КАПИТАЛИЗАЦИИ (WHAT-IF)`);
    for (const u of risksAndUpside.upsideScenarios) {
      lines.push(`- ${u.titleRu}: ${fmtSignedRub(u.impactRub)} (${u.detailRu})`);
    }
    if (risksAndUpside.combinedUpsideEquityRub !== null && risksAndUpside.combinedUpsideDeltaRub !== null) {
      lines.push(
        `- Совокупный потенциал стоимости бизнеса: ${fmtRub(risksAndUpside.combinedUpsideEquityRub)} (${fmtSignedRub(risksAndUpside.combinedUpsideDeltaRub)})`,
      );
    }
  }

  lines.push(``, `7. ЮРИДИЧЕСКИЙ ДИСКЛЕЙМЕР (ФЗ № 135-ФЗ)`, risksAndUpside.disclaimerRu);
  return lines.join("\n") + "\n";
}
