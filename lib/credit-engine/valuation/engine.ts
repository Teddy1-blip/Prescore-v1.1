import {
  VALUATION_DISCLAIMER_RU,
  VALUATION_VERSION,
  type AssetFloorV1,
  type BusinessValuationInputV1,
  type BusinessValuationV1,
  type MultipleBandV1,
  type ValuationAdjustmentV1,
  type ValuationBasisMethod,
  type ValuationConfidence,
  type ValuationRangeRubV1,
  type ValuationStakeRowV1,
  type ValuationStatus,
} from "../contracts/valuation.ts";
import type { FinancialPeriodAnalysis, FinancialStatementValue } from "../contracts/financial-statements.ts";
import { resolveOkvedMultipleProfile } from "./okved-multiples.ts";

const MIN_ADJ_PCT = -45;
const MAX_ADJ_PCT = 25;
const DEFAULT_STAKES = [10, 25, 50, 100] as const;

function norm0(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

function roundRub(n: number): number {
  return norm0(Math.round(n));
}

function round1(n: number): number {
  return norm0(Math.round((n + Number.EPSILON) * 10) / 10);
}

function round2(n: number): number {
  return norm0(Math.round((n + Number.EPSILON) * 100) / 100);
}

function knownVal(v: FinancialStatementValue | undefined): number | null {
  if (!v || v.status === "UNKNOWN" || v.status === "NOT_APPLICABLE") return null;
  return typeof v.value === "number" && Number.isFinite(v.value) ? norm0(v.value) : null;
}

function annualizeFlow(value: number | null, period: FinancialPeriodAnalysis | undefined): number | null {
  if (value === null) return null;
  const p = period?.snapshot.period;
  if (!p) return value;
  if (p.kind === "ANNUAL" || p.flowPeriodType === "FULL_YEAR") return value;
  const months = p.monthsCovered;
  if (typeof months === "number" && Number.isFinite(months) && months >= 1 && months < 12) {
    return (value / months) * 12;
  }
  return value;
}

function buildStakeTable(range: ValuationRangeRubV1): ValuationStakeRowV1[] {
  return DEFAULT_STAKES.map((stakePct) => {
    const k = stakePct / 100;
    return {
      stakePct,
      minRub: range.minRub !== null ? roundRub(range.minRub * k) : null,
      baseRub: range.baseRub !== null ? roundRub(range.baseRub * k) : null,
      maxRub: range.maxRub !== null ? roundRub(range.maxRub * k) : null,
    };
  });
}

function fmtRubRu(n: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(roundRub(n))} ₽`;
}

export function buildBusinessValuation(input: BusinessValuationInputV1): BusinessValuationV1 {
  const {
    asOfDate,
    okvedCode,
    okvedName,
    financialAnalysis,
    bankMetrics,
    creditPortfolio,
    riskAssessment,
    prescoreIndex,
    debtCapacity,
    collateralProfile,
  } = input;

  const sector = resolveOkvedMultipleProfile(okvedCode, okvedName);
  const period = financialAnalysis?.latestAnnual ?? financialAnalysis?.latestInterim;
  const snap = period?.snapshot;
  const evidenceNotesRu: string[] = [];

  if (sector.matchedByOkved) {
    evidenceNotesRu.push(
      `Отраслевой мультипликатор определён по ОКВЭД ${sector.okvedCode}${sector.okvedName ? ` («${sector.okvedName}»)` : ""}: сектор «${sector.sectorLabelRu}».`,
    );
  } else {
    evidenceNotesRu.push(
      "Код ОКВЭД не указан или не относится к типовым отраслевым группам — применён базовый консервативный ориентир для МСБ.",
    );
  }

  // --- 1. Earnings / Revenue base ---
  const rawRevenue = knownVal(snap?.income.REVENUE);
  const rawOpProfit = knownVal(snap?.income.OPERATING_PROFIT);
  const rawEbt = knownVal(snap?.income.PROFIT_BEFORE_TAX);
  const rawInterest = knownVal(snap?.income.INTEREST_EXPENSE);

  const annualRevenue = annualizeFlow(rawRevenue, period);
  let annualProxyEbitda: number | null = null;
  let earningsOriginLabel = "";

  if (rawOpProfit !== null) {
    annualProxyEbitda = annualizeFlow(rawOpProfit, period);
    earningsOriginLabel = "Операционная прибыль (строка 2200 БФО, proxy-EBITDA)";
  } else if (rawEbt !== null) {
    const ebit = rawEbt + (rawInterest !== null ? Math.abs(rawInterest) : 0);
    annualProxyEbitda = annualizeFlow(ebit, period);
    earningsOriginLabel = "Прибыль до налогообложения + проценты (строки 2300 + 2330 БФО)";
  }

  const fullMonths = bankMetrics?.period.fullMonths ?? debtCapacity?.operatingBasis.fullMonthCount ?? 0;
  const monthlyOperatingAvg =
    bankMetrics?.operating.fullMonthOperatingAverage.status !== "UNKNOWN"
      ? (bankMetrics?.operating.fullMonthOperatingAverage.value ?? null)
      : null;

  let status: ValuationStatus = "INSUFFICIENT_DATA";
  let confidence: ValuationConfidence = "UNKNOWN";
  let basisMethod: ValuationBasisMethod = "NONE";
  let basisLabelRu = "Недостаточно данных для доходного расчёта";
  let earningsBaseRub: number | null = null;
  let baseMultiple: MultipleBandV1 = { ...sector.evToEbitda };

  if (annualProxyEbitda !== null && annualProxyEbitda > 0) {
    status = "AVAILABLE";
    confidence = period?.snapshot.period.kind === "ANNUAL" ? "HIGH" : "MEDIUM";
    basisMethod = "EV_EBITDA";
    basisLabelRu = `${earningsOriginLabel} × мультипликатор EV/EBITDA`;
    earningsBaseRub = roundRub(annualProxyEbitda);
    baseMultiple = { ...sector.evToEbitda };
    evidenceNotesRu.push(`База прибыли: ${earningsOriginLabel} — ${fmtRubRu(earningsBaseRub)} в годовом выражении.`);
  } else if (annualRevenue !== null && annualRevenue > 0) {
    status = "AVAILABLE";
    confidence = "MEDIUM";
    basisMethod = "EV_REVENUE";
    basisLabelRu = "Выручка по БФО (строка 2110) × отраслевой мультипликатор EV/Выручка";
    earningsBaseRub = roundRub(annualRevenue);
    baseMultiple = { ...sector.evToRevenue };
    evidenceNotesRu.push(
      `Операционная прибыль по БФО отсутствует или не положительна — расчёт выполнен по резервному мультипликатору EV/Выручка от базы ${fmtRubRu(earningsBaseRub)}.`,
    );
  } else if (fullMonths >= 3 && monthlyOperatingAvg !== null && monthlyOperatingAvg > 0) {
    // Conservative cash-flow proxy from verified bank statements when BFO is absent (10% conservative EBITDA proxy).
    const annualizedReceipts = monthlyOperatingAvg * 12;
    const proxyCashflowEbitda = annualizedReceipts * 0.1;
    status = "CASHFLOW_PROXY";
    confidence = "LIMITED";
    basisMethod = "CASHFLOW_PROXY";
    basisLabelRu = "Консервативная оценка денежного потока по банковским выпискам (без БФО)";
    earningsBaseRub = roundRub(proxyCashflowEbitda);
    baseMultiple = { ...sector.evToEbitda };
    evidenceNotesRu.push(
      `БФО не загружена: ориентир построен по ${fullMonths} полным месяцам банковских выписок (оценка годовых поступлений ${fmtRubRu(annualizedReceipts)}, консервативная рентабельность 10%). Загрузите БФО для точного расчёта.`,
    );
  }

  const effectiveAnnualRevenueRub =
    annualRevenue !== null && annualRevenue > 0
      ? roundRub(annualRevenue)
      : fullMonths >= 3 && monthlyOperatingAvg !== null && monthlyOperatingAvg > 0
        ? roundRub(monthlyOperatingAvg * 12)
        : null;

  const ebitdaMarginPct =
    annualProxyEbitda !== null && annualRevenue !== null && annualRevenue > 0
      ? round1((annualProxyEbitda / annualRevenue) * 100)
      : basisMethod === "CASHFLOW_PROXY"
        ? 10
        : null;

  // --- 2. Net Debt (Balance Sheet -> Credit Portfolio fallback) ---
  const ltDebt = knownVal(snap?.balance.LONG_TERM_BORROWINGS);
  const stDebt = knownVal(snap?.balance.SHORT_TERM_BORROWINGS);
  const bfoCash = knownVal(snap?.balance.CASH);
  const portfolioDebt =
    creditPortfolio?.summary?.fundedDebt?.value !== undefined &&
    creditPortfolio.summary.fundedDebt.value !== null &&
    Number.isFinite(creditPortfolio.summary.fundedDebt.value)
      ? creditPortfolio.summary.fundedDebt.value
      : null;
  const bankEndingCash =
    bankMetrics?.liquidity?.endingBalance?.status !== "UNKNOWN"
      ? (bankMetrics?.liquidity?.endingBalance?.value ?? null)
      : null;

  let netDebtRub: number | null = null;
  let netDebtSourceRu = "Данные о долге и денежных остатках отсутствуют";
  if (ltDebt !== null || stDebt !== null) {
    const grossDebt = (ltDebt ?? 0) + (stDebt ?? 0);
    const cash = bfoCash ?? bankEndingCash ?? 0;
    netDebtRub = roundRub(grossDebt - cash);
    netDebtSourceRu =
      bfoCash !== null
        ? "По балансу БФО: (строки 1410 + 1510) − денежные средства (строка 1250)"
        : "По балансу БФО (1410 + 1510) с учётом остатка по выписке";
    evidenceNotesRu.push(`Чистый долг (${fmtRubRu(netDebtRub)}): ${netDebtSourceRu}.`);
  } else if (portfolioDebt !== null) {
    const cash = bankEndingCash ?? 0;
    netDebtRub = roundRub(portfolioDebt - cash);
    netDebtSourceRu = "По кредитному портфелю (БКИ/договоры) за вычетом остатка на счетах";
    evidenceNotesRu.push(`Чистый долг (${fmtRubRu(netDebtRub)}): ${netDebtSourceRu}.`);
  } else if (bankEndingCash !== null) {
    netDebtRub = roundRub(-bankEndingCash);
    netDebtSourceRu = "Кредитная нагрузка не подтверждена; учтён денежный остаток на расчётном счёте";
  }

  // --- 3. Asset Floor (line 3600 -> 1300 + optional collateral note) ---
  const netAssets3600 = knownVal(snap?.reportedNetAssets);
  const equity1300 = knownVal(snap?.balance.EQUITY) ?? knownVal(snap?.equityNetAssetsProxy);
  const collateralVal =
    typeof collateralProfile?.estimatedMarketValue === "number" &&
    Number.isFinite(collateralProfile.estimatedMarketValue) &&
    collateralProfile.estimatedMarketValue > 0
      ? roundRub(collateralProfile.estimatedMarketValue)
      : null;

  let assetFloor: AssetFloorV1 = {
    valueRub: null,
    source: "NONE",
    sourceLabelRu: "Бухгалтерский баланс не загружен",
    collateralMarketValueRub: collateralVal,
    collateralNoteRu: collateralVal
      ? `Заявленная рыночная стоимость залогового имущества (со слов компании): ${fmtRubRu(collateralVal)}.`
      : null,
  };

  if (netAssets3600 !== null) {
    assetFloor = {
      ...assetFloor,
      valueRub: roundRub(netAssets3600),
      source: "NET_ASSETS_3600",
      sourceLabelRu: "Чистые активы по БФО (строка 3600)",
    };
    evidenceNotesRu.push(`Имущественный ориентир: чистые активы (строка 3600) — ${fmtRubRu(netAssets3600)}.`);
  } else if (equity1300 !== null) {
    assetFloor = {
      ...assetFloor,
      valueRub: roundRub(equity1300),
      source: "EQUITY_1300",
      sourceLabelRu: "Собственный капитал по БФО (строка 1300)",
    };
    evidenceNotesRu.push(`Имущественный ориентир: собственный капитал (строка 1300) — ${fmtRubRu(equity1300)}.`);
  }

  // If earnings base is unavailable, check if we have a positive asset floor
  if (status === "INSUFFICIENT_DATA" && assetFloor.valueRub !== null && assetFloor.valueRub > 0) {
    status = "ASSET_FLOOR_ONLY";
    confidence = "LIMITED";
    basisLabelRu = "Ориентир по стоимости чистых активов (доходная база не положительна или отсутствует)";
  }

  // --- 4. Atlas Risk & Quality Adjustments Bridge ---
  const adjustments: ValuationAdjustmentV1[] = [];
  const findings = riskAssessment?.findings ?? [];

  let topClientDiscountPct = 0;
  let complianceDiscountPct = 0;

  const top1Share =
    bankMetrics?.customers?.directCustomerTop1?.status !== "UNKNOWN"
      ? (bankMetrics?.customers?.directCustomerTop1?.value ?? null)
      : null;
  if (top1Share !== null) {
    // Support both fraction (0.55) and percent (55) encodings safely
    const pct = top1Share <= 1 ? top1Share * 100 : top1Share;
    if (pct > 50) topClientDiscountPct = -20;
    else if (pct >= 35) topClientDiscountPct = -10;
    if (topClientDiscountPct < 0) {
      adjustments.push({
        key: "TOP_CLIENT_CONCENTRATION",
        labelRu: `Высокая зависимость от крупнейшего покупателя (${round1(pct)}% поступлений)`,
        deltaPct: topClientDiscountPct,
        impactRub: 0,
        direction: "DISCOUNT",
      });
    }
  }

  const compHigh = findings.some((f) => f.domain === "COMPLIANCE" && f.severity === "HIGH");
  const compMed = findings.some((f) => f.domain === "COMPLIANCE" && f.severity === "MEDIUM");
  if (compHigh) {
    complianceDiscountPct = -20;
    adjustments.push({
      key: "COMPLIANCE_RISK",
      labelRu: "Критичные налоговые или транзитные комплаенс-сигналы по выписке",
      deltaPct: complianceDiscountPct,
      impactRub: 0,
      direction: "DISCOUNT",
    });
  } else if (compMed) {
    complianceDiscountPct = -10;
    adjustments.push({
      key: "COMPLIANCE_RISK",
      labelRu: "Умеренные налоговые или комплаенс-замечания по выписке",
      deltaPct: complianceDiscountPct,
      impactRub: 0,
      direction: "DISCOUNT",
    });
  }

  const hasOverdueOrDebtHigh = findings.some(
    (f) => (f.domain === "CREDIT_HISTORY" || f.domain === "DEBT_SERVICE") && (f.severity === "HIGH" || f.severity === "CRITICAL"),
  );
  const dscr = debtCapacity?.coverageRatios?.proFormaDscr.prudential ?? null;
  if (hasOverdueOrDebtHigh) {
    adjustments.push({
      key: "DEBT_AND_DSCR_PRESSURE",
      labelRu: "Повышенная долговая нагрузка или просрочки по обязательствам",
      deltaPct: -15,
      impactRub: 0,
      direction: "DISCOUNT",
    });
  } else if (dscr !== null && dscr < 1.2) {
    adjustments.push({
      key: "DEBT_AND_DSCR_PRESSURE",
      labelRu: `Ограниченный запас покрытия долга (DSCR ${round2(dscr)}×)`,
      deltaPct: -10,
      impactRub: 0,
      direction: "DISCOUNT",
    });
  }

  if (status === "CASHFLOW_PROXY" || basisMethod === "EV_REVENUE") {
    adjustments.push({
      key: "TRANSPARENCY_DISCOUNT",
      labelRu: "Дисконт за неполную отчётность (нет подтверждённой операционной прибыли БФО)",
      deltaPct: -10,
      impactRub: 0,
      direction: "DISCOUNT",
    });
  }

  const indexValue = prescoreIndex?.value ?? null;
  const hasHighRisk = findings.some((f) => f.severity === "CRITICAL" || f.severity === "HIGH");
  if (
    status === "AVAILABLE" &&
    basisMethod === "EV_EBITDA" &&
    !hasHighRisk &&
    ((indexValue !== null && indexValue >= 700) || (ebitdaMarginPct !== null && ebitdaMarginPct >= 15 && (dscr === null || dscr >= 1.5)))
  ) {
    const premiumPct = indexValue !== null && indexValue >= 800 ? 15 : 10;
    adjustments.push({
      key: "QUALITY_PREMIUM",
      labelRu: "Премия за высокое качество финансового профиля и низкий риск",
      deltaPct: premiumPct,
      impactRub: 0,
      direction: "PREMIUM",
    });
  }

  const rawAdjSum = adjustments.reduce((s, a) => s + a.deltaPct, 0);
  const totalAdjustmentPct = norm0(Math.max(MIN_ADJ_PCT, Math.min(MAX_ADJ_PCT, rawAdjSum)));
  const multScale = 1 + totalAdjustmentPct / 100;

  const adjustedMultiple: MultipleBandV1 = {
    low: round2(baseMultiple.low * multScale),
    base: round2(baseMultiple.base * multScale),
    high: round2(baseMultiple.high * multScale),
  };

  // Compute RUB impact of each adjustment on base EV
  if (earningsBaseRub !== null && earningsBaseRub > 0) {
    const unadjustedEvBase = earningsBaseRub * baseMultiple.base;
    for (const adj of adjustments) {
      adj.impactRub = roundRub(unadjustedEvBase * (adj.deltaPct / 100));
    }
  }

  // --- 5. Enterprise Value & Equity Value ---
  const effectiveNetDebt = netDebtRub ?? 0;
  let enterpriseValue: ValuationRangeRubV1 = { minRub: null, baseRub: null, maxRub: null };
  let rawEquityValue: ValuationRangeRubV1 = { minRub: null, baseRub: null, maxRub: null };
  let equityValue: ValuationRangeRubV1 = { minRub: null, baseRub: null, maxRub: null };

  if (earningsBaseRub !== null && earningsBaseRub > 0 && (status === "AVAILABLE" || status === "CASHFLOW_PROXY")) {
    const evMin = roundRub(earningsBaseRub * adjustedMultiple.low);
    const evBase = roundRub(earningsBaseRub * adjustedMultiple.base);
    const evMax = roundRub(earningsBaseRub * adjustedMultiple.high);
    enterpriseValue = { minRub: evMin, baseRub: evBase, maxRub: evMax };

    const rawMin = roundRub(evMin - effectiveNetDebt);
    const rawBase = roundRub(evBase - effectiveNetDebt);
    const rawMax = roundRub(evMax - effectiveNetDebt);
    rawEquityValue = { minRub: rawMin, baseRub: rawBase, maxRub: rawMax };

    equityValue = {
      minRub: roundRub(Math.max(0, rawMin)),
      baseRub: roundRub(Math.max(0, rawBase)),
      maxRub: roundRub(Math.max(0, rawMax)),
    };
  }

  const debtExceedsEv = rawEquityValue.baseRub !== null && rawEquityValue.baseRub < 0;
  const assetFloorExceedsEquity =
    assetFloor.valueRub !== null &&
    assetFloor.valueRub > 0 &&
    (equityValue.baseRub === null || assetFloor.valueRub > equityValue.baseRub);

  const headlineValuationRange: ValuationRangeRubV1 =
    status === "ASSET_FLOOR_ONLY"
      ? { minRub: assetFloor.valueRub, baseRub: assetFloor.valueRub, maxRub: assetFloor.valueRub }
      : equityValue;

  const statusLabelRu =
    status === "AVAILABLE"
      ? "Расчёт выполнен по финансовой отчётности"
      : status === "CASHFLOW_PROXY"
        ? "Предварительный ориентир по банковским выпискам"
        : status === "ASSET_FLOOR_ONLY"
          ? "Ориентир по имущественной базе (чистые активы)"
          : "Недостаточно данных для расчёта стоимости";

  const confidenceLabelRu =
    confidence === "HIGH"
      ? "Высокая уверенность (годовая БФО)"
      : confidence === "MEDIUM"
        ? "Средняя уверенность (промежуточная БФО / выручка)"
        : confidence === "LIMITED"
          ? "Ограниченная уверенность (без полной БФО)"
          : "Нет достаточных данных";

  const dsoDayRubRaw = period?.activity.dsoDayRub;
  const dsoDayRub =
    dsoDayRubRaw && dsoDayRubRaw.status !== "UNKNOWN" && typeof dsoDayRubRaw.value === "number" && Number.isFinite(dsoDayRubRaw.value)
      ? roundRub(dsoDayRubRaw.value)
      : null;

  return {
    version: VALUATION_VERSION,
    asOfDate,
    status,
    confidence,
    statusLabelRu,
    confidenceLabelRu,
    sector,
    basisMethod,
    basisLabelRu,
    earningsBaseRub,
    annualRevenueRub: effectiveAnnualRevenueRub,
    ebitdaMarginPct,
    baseMultiple,
    totalAdjustmentPct,
    adjustedMultiple,
    adjustments,
    enterpriseValue,
    netDebtRub,
    netDebtSourceRu,
    rawEquityValue,
    equityValue,
    debtExceedsEv,
    assetFloor,
    assetFloorExceedsEquity,
    headlineValuationRange,
    stakeTable: buildStakeTable(headlineValuationRange),
    evidenceNotesRu,
    disclaimerRu: VALUATION_DISCLAIMER_RU,
    whatIfBaseline: {
      status,
      basisMethod,
      annualRevenueRub: effectiveAnnualRevenueRub,
      annualEbitdaRub: basisMethod === "EV_EBITDA" || basisMethod === "CASHFLOW_PROXY" ? earningsBaseRub : null,
      ebitdaMarginPct,
      baseSectorMultiple: baseMultiple,
      currentAdjustmentPct: totalAdjustmentPct,
      topClientDiscountPct,
      complianceDiscountPct,
      netDebtRub: effectiveNetDebt,
      assetFloorRub: assetFloor.valueRub,
      dsoDayRub,
    },
  };
}
