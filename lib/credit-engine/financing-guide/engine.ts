import {
  FINANCING_GUIDE_VERSION,
  type FinancingComparisonOptionV1,
  type FinancingGuideAvailability,
  type FinancingGuideInputV1,
  type FinancingGuideV1,
  type FinancingWhatIfBaselineV1,
  type InternalReserveSourceV1,
  type WorkingCapitalSummaryV1,
} from "../contracts/financing-guide.ts";
import type { FinancialMetricResult, FinancialPeriodAnalysis } from "../contracts/financial-statements.ts";
import type { MetricResult } from "../contracts/metrics.ts";
import type { ProductFamily, ProductFitLevel } from "../contracts/product-selection.ts";
import { annuityMonthlyPayment } from "./what-if.ts";

function norm0(v: number): number {
  return Object.is(v, -0) ? 0 : v;
}

function roundRub(v: number): number {
  return norm0(Math.round(v));
}

function round1(v: number): number {
  return norm0(Math.round((v + Number.EPSILON) * 10) / 10);
}

function round2(v: number): number {
  return norm0(Math.round((v + Number.EPSILON) * 100) / 100);
}

function fmtRub(v: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(roundRub(v))} ₽`;
}

function knownFin(m: FinancialMetricResult | undefined): number | null {
  if (!m || m.status === "UNKNOWN" || m.status === "NOT_APPLICABLE") return null;
  return typeof m.value === "number" && Number.isFinite(m.value) ? norm0(m.value) : null;
}

function knownBank(m: MetricResult | undefined): number | null {
  if (!m || m.status === "UNKNOWN" || m.status === "NOT_APPLICABLE") return null;
  return typeof m.value === "number" && Number.isFinite(m.value) ? norm0(m.value) : null;
}

function buildWorkingCapital(period: FinancialPeriodAnalysis | undefined): WorkingCapitalSummaryV1 {
  if (!period) {
    return {
      dsoDays: null,
      dioDays: null,
      dpoDays: null,
      cccDays: null,
      dsoDayRub: null,
      dioDayRub: null,
      dpoDayRub: null,
      netWorkingCapitalLockedRub: null,
      status: "UNKNOWN",
      periodLabelRu: null,
    };
  }
  const act = period.activity;
  const dso = knownFin(act.dso);
  const dio = knownFin(act.dio);
  const dpo = knownFin(act.dpo);
  const ccc = knownFin(act.ccc);
  const dsoDayRub = knownFin(act.dsoDayRub);
  const dioDayRub = knownFin(act.dioDayRub);
  const dpoDayRub = knownFin(act.dpoDayRub);
  const locked = knownFin(act.netWorkingCapitalLockedRub);
  const status = act.ccc?.status ?? (dso !== null ? "PARTIAL" : "UNKNOWN");
  const p = period.snapshot.period;
  const periodLabelRu = p.year
    ? p.kind === "ANNUAL"
      ? `БФО за ${p.year} г.`
      : `БФО за ${p.monthsCovered ?? ""} мес. ${p.year} г.`.trim()
    : p.to
      ? `Отчётность на ${p.to}`
      : "Бухгалтерская отчётность";
  return {
    dsoDays: dso !== null ? round1(dso) : null,
    dioDays: dio !== null ? round1(dio) : null,
    dpoDays: dpo !== null ? round1(dpo) : null,
    cccDays: ccc !== null ? round1(ccc) : null,
    dsoDayRub: dsoDayRub !== null ? roundRub(dsoDayRub) : null,
    dioDayRub: dioDayRub !== null ? roundRub(dioDayRub) : null,
    dpoDayRub: dpoDayRub !== null ? roundRub(dpoDayRub) : null,
    netWorkingCapitalLockedRub: locked !== null ? roundRub(locked) : null,
    status,
    periodLabelRu,
  };
}

function buildCccReserve(wc: WorkingCapitalSummaryV1): InternalReserveSourceV1 {
  const hasDso = wc.dsoDays !== null && wc.dsoDays > 0 && wc.dsoDayRub !== null && wc.dsoDayRub > 0;
  const hasDio = wc.dioDays !== null && wc.dioDays > 0 && wc.dioDayRub !== null && wc.dioDayRub > 0;

  if (!hasDso && !hasDio) {
    return {
      kind: "CCC_WORKING_CAPITAL",
      titleRu: "Высвобождение из оборотного капитала (CCC)",
      status: "UNKNOWN",
      amountRub: null,
      annualSavingsRub: null,
      monthlyEffectRub: null,
      estimatedCostAnnualRub: 0,
      summaryRu: "Загрузите бухгалтерскую отчётность (Ф1 и Ф2), чтобы рассчитать замороженные деньги в дебиторке и запасах.",
      formulaRu: "Сокращение отсрочки покупателям (DSO) × выручка в день + сокращение запасов (DIO) × себестоимость в день.",
      assumptionsRu: ["Требуются строки баланса 1230, 1210, 1520 и ОФР 2110, 2120."],
      sourceLabelsRu: wc.periodLabelRu ? [wc.periodLabelRu] : ["Бухгалтерская отчётность не загружена"],
    };
  }

  const dsoCutDays = hasDso ? Math.min(Math.floor(wc.dsoDays!), Math.max(3, Math.min(10, Math.round(wc.dsoDays! * 0.15)))) : 0;
  const dioCutDays = hasDio ? Math.min(Math.floor(wc.dioDays!), Math.max(2, Math.min(10, Math.round(wc.dioDays! * 0.1)))) : 0;
  const fromDso = hasDso && dsoCutDays > 0 ? roundRub(dsoCutDays * wc.dsoDayRub!) : 0;
  const fromDio = hasDio && dioCutDays > 0 ? roundRub(dioCutDays * wc.dioDayRub!) : 0;
  const total = roundRub(fromDso + fromDio);

  const parts: string[] = [];
  if (fromDso > 0) parts.push(`сокращение отсрочки покупателям на ${dsoCutDays} дн. даст ${fmtRub(fromDso)}`);
  if (fromDio > 0) parts.push(`ускорение оборачиваемости запасов на ${dioCutDays} дн. даст ${fmtRub(fromDio)}`);

  const formulaParts: string[] = [];
  if (hasDso && dsoCutDays > 0) formulaParts.push(`${dsoCutDays} дн. × ${fmtRub(wc.dsoDayRub!)}/день (дебиторка)`);
  if (hasDio && dioCutDays > 0) formulaParts.push(`${dioCutDays} дн. × ${fmtRub(wc.dioDayRub!)}/день (запасы)`);

  return {
    kind: "CCC_WORKING_CAPITAL",
    titleRu: "Высвобождение из оборотного капитала (CCC)",
    status: wc.status === "KNOWN" ? "KNOWN" : "PARTIAL",
    amountRub: total,
    annualSavingsRub: 0,
    monthlyEffectRub: null,
    estimatedCostAnnualRub: 0,
    summaryRu:
      total > 0
        ? `Реалистичный внутренний резерв — ${fmtRub(total)} под 0% годовых: ${parts.join("; ")}.`
        : "Оборачиваемость оборотного капитала уже близка к минимальной; существенного резерва высвобождения не выявлено.",
    formulaRu: formulaParts.length ? `${formulaParts.join(" + ")} = ${fmtRub(total)} (стоимость денег 0 ₽/год).` : "Сумма высвобождения по DSO и DIO равна 0 ₽.",
    assumptionsRu: [
      "Консервативная цель: сокращение DSO до 15% (3–10 дней) и DIO до 10% (2–10 дней).",
      ...(wc.cccDays !== null ? [`Текущий финансовый цикл (CCC): ${wc.cccDays} дн.`] : []),
    ],
    sourceLabelsRu: [wc.periodLabelRu ?? "Бухгалтерская отчётность (БФО)"],
  };
}

function buildAvailableLimitsReserve(input: FinancingGuideInputV1): InternalReserveSourceV1 {
  const pf = input.creditPortfolio;
  const avail = pf?.summary.availableLimits;
  if (!pf || !avail || avail.value === null || avail.knownObligationCount === 0) {
    return {
      kind: "AVAILABLE_CREDIT_LIMITS",
      titleRu: "Невыбранные кредитные лимиты (ВКЛ / овердрафт)",
      status: "UNKNOWN",
      amountRub: null,
      annualSavingsRub: null,
      monthlyEffectRub: null,
      estimatedCostAnnualRub: null,
      summaryRu: "В досье нет подтверждённых данных о действующих открытых лимитах. Загрузите отчёт БКИ или кредитные договоры.",
      formulaRu: "Сумма свободного остатка по активным кредитным линиям и овердрафтам.",
      assumptionsRu: ["Учитываются только подтверждённые активные лимиты из кредитного портфеля."],
      sourceLabelsRu: ["Кредитный портфель / БКИ"],
    };
  }

  const amount = roundRub(Math.max(0, avail.value));
  const rate = pf.summary.weightedAverageKnownAnnualRate;
  const estAnnualCost = amount > 0 && rate !== null && Number.isFinite(rate) ? roundRub(amount * (rate / 100)) : null;

  return {
    kind: "AVAILABLE_CREDIT_LIMITS",
    titleRu: "Невыбранные кредитные лимиты (ВКЛ / овердрафт)",
    status: avail.unknownObligationCount > 0 ? "PARTIAL" : "KNOWN",
    amountRub: amount,
    annualSavingsRub: null,
    monthlyEffectRub: null,
    estimatedCostAnnualRub: estAnnualCost,
    summaryRu:
      amount > 0
        ? rate !== null
          ? `Доступно ${fmtRub(amount)} по уже открытым линиям без оформления нового кредита (ориентир ставки по портфелю: ${round1(rate)}% годовых).`
          : `Доступно ${fmtRub(amount)} по уже открытым линиям без оформления нового кредита. Ставка не указана в портфеле.`
        : "По подтверждённым действующим линиям свободного невыбранного остатка нет.",
    formulaRu:
      rate !== null
        ? `Свободный остаток ${fmtRub(amount)}; ориентир годовой стоимости полной выборки при ${round1(rate)}% ≈ ${fmtRub(estAnnualCost ?? 0)}/год.`
        : `Свободный остаток ${fmtRub(amount)}; ставка не указана в портфеле.`,
    assumptionsRu: [
      rate !== null
        ? "Стоимость выборки оценена по средневзвешенной известной ставке действующего портфеля."
        : "Укажите ставки по действующим линиям для расчёта точной стоимости выборки.",
    ],
    sourceLabelsRu: ["Кредитный портфель / БКИ"],
  };
}

function buildRefinancingReserve(input: FinancingGuideInputV1): InternalReserveSourceV1 {
  const pf = input.creditPortfolio;
  const topId = pf?.summary.highestKnownAnnualRateObligationId;
  const targetObligation = topId ? pf?.obligations.find((o) => o.obligationId === topId) : undefined;
  const knownRate = targetObligation?.currentTerms.annualRate.value ?? null;
  const principal =
    targetObligation?.currentPosition.principalOutstanding.value ??
    targetObligation?.currentPosition.totalOutstanding.value ??
    null;

  if (!pf || !targetObligation || knownRate === null || principal === null || principal <= 0) {
    return {
      kind: "EXPENSIVE_DEBT_REFINANCING",
      titleRu: "Экономия на рефинансировании дорогого долга",
      status: "UNKNOWN",
      amountRub: null,
      annualSavingsRub: null,
      monthlyEffectRub: null,
      estimatedCostAnnualRub: null,
      summaryRu: "В портфеле недостаточно данных о ставках и остатках действующих кредитов для оценки экономии от рефинансирования.",
      formulaRu: "Остаток самого дорогого обязательства × снижение процентной ставки (в п.п.).",
      assumptionsRu: ["Требуются действующие обязательства с известной процентной ставкой и остатком основного долга."],
      sourceLabelsRu: ["Кредитный портфель / БКИ"],
    };
  }

  const benchmarkRate = Math.min(20, input.debtCapacity.rateStressTest?.baseAnnualRatePercent ?? 20);
  const spread = knownRate > benchmarkRate + 0.5 ? Math.min(knownRate - benchmarkRate, Math.max(2, knownRate - benchmarkRate)) : 0;
  const conservativeDropPct = spread > 0 ? round2(Math.min(spread, Math.max(2.5, spread * 0.75))) : 0;
  const annualSavings = conservativeDropPct > 0 ? roundRub(principal * (conservativeDropPct / 100)) : 0;
  const monthlySavings = annualSavings > 0 ? roundRub(annualSavings / 12) : 0;
  const creditor = targetObligation.identity.creditorName.value ?? "действующий кредитор";

  return {
    kind: "EXPENSIVE_DEBT_REFINANCING",
    titleRu: "Экономия на рефинансировании дорогого долга",
    status: pf.summary.unknownRateObligationCount > 0 ? "PARTIAL" : "KNOWN",
    amountRub: roundRub(principal),
    annualSavingsRub: annualSavings,
    monthlyEffectRub: monthlySavings,
    estimatedCostAnnualRub: null,
    summaryRu:
      annualSavings > 0
        ? `Самое дорогое обязательство (${creditor}, ${round1(knownRate)}% на ${fmtRub(principal)}) можно рефинансировать со снижением ставки на ~${round1(conservativeDropPct)} п.п. — экономия ${fmtRub(annualSavings)}/год (${fmtRub(monthlySavings)}/мес).`
        : `Максимальная известная ставка в портфеле (${round1(knownRate)}%) не превышает базовый рыночный ориентир (${round1(benchmarkRate)}%) — срочного выигрыша от рефинансирования нет.`,
    formulaRu:
      annualSavings > 0
        ? `${fmtRub(principal)} × ${round1(conservativeDropPct)}% = ${fmtRub(annualSavings)}/год (аналитическое допущение снижения ставки до ~${round1(knownRate - conservativeDropPct)}%).`
        : `Текущая ставка ${round1(knownRate)}% ≤ ориентира ${round1(benchmarkRate)}%.`,
    assumptionsRu: [
      "Аналитическое допущение: расчёт показывает экономию на процентах без учёта комиссий за досрочное погашение и нового залога.",
    ],
    sourceLabelsRu: ["Кредитный портфель / БКИ"],
  };
}

function buildLiquidityLeaksReserve(input: FinancingGuideInputV1): InternalReserveSourceV1 {
  const bank = input.bankMetrics;
  const hasBank = Boolean(bank && (bank.period.fullMonths > 0 || knownBank(bank.cashFlow.grossExternalCashOutflow) !== null));
  if (!bank || !hasBank) {
    return {
      kind: "LIQUIDITY_LEAKS",
      titleRu: "Утечки ликвидности по выпискам",
      status: "UNKNOWN",
      amountRub: null,
      annualSavingsRub: null,
      monthlyEffectRub: null,
      estimatedCostAnnualRub: 0,
      summaryRu: "Загрузите банковские выписки, чтобы проверить займы третьим лицам и нетипичные выводы ликвидности.",
      formulaRu: "Выданные займы третьим лицам + неясные переводы физлицам (кроме ИП) + снятие наличных (+ выводы собственнику при кассовых разрывах).",
      assumptionsRu: ["Операции с ИП (счета 40802*) исключены из утечек на физлиц."],
      sourceLabelsRu: ["Банковские выписки не загружены"],
    };
  }

  const loansIssued = Math.max(0, knownBank(bank.lending.loanIssuedAmount) ?? 0);
  const unclearIndiv = Math.max(0, knownBank(bank.individualAndCash.unclearIndividualAmount) ?? 0);
  const cashOut = Math.max(0, knownBank(bank.individualAndCash.cashWithdrawalAmount) ?? 0);
  const hasLiquidityStress =
    (knownBank(bank.liquidity.negativeReconstructedBalanceDays) ?? 0) > 0 ||
    (knownBank(bank.liquidity.lowLiquidityDays) ?? 0) > 0;
  const ownerOutDuringStress = hasLiquidityStress ? Math.max(0, knownBank(bank.ownerOutflows.ownerWithdrawalAmount) ?? 0) : 0;

  const totalLeaks = roundRub(loansIssued + unclearIndiv + cashOut + ownerOutDuringStress);
  const coveredMonths = Math.max(1, bank.period.fullMonths + bank.period.partialMonths);
  const monthlyLeaks = roundRub(totalLeaks / coveredMonths);
  const parts: string[] = [];
  if (loansIssued > 0) parts.push(`займы третьим лицам ${fmtRub(loansIssued)}`);
  if (unclearIndiv > 0) parts.push(`неподтверждённые переводы физлицам ${fmtRub(unclearIndiv)}`);
  if (cashOut > 0) parts.push(`снятие наличных ${fmtRub(cashOut)}`);
  if (ownerOutDuringStress > 0) parts.push(`выводы собственнику в период кассового напряжения ${fmtRub(ownerOutDuringStress)}`);

  return {
    kind: "LIQUIDITY_LEAKS",
    titleRu: "Утечки ликвидности по выпискам",
    status: bank.period.fullMonths >= 3 ? "KNOWN" : "PARTIAL",
    amountRub: totalLeaks,
    annualSavingsRub: null,
    monthlyEffectRub: monthlyLeaks,
    estimatedCostAnnualRub: 0,
    summaryRu:
      totalLeaks > 0
        ? `За анализируемый период выявлены оттоки вне операционного цикла на ${fmtRub(totalLeaks)} (в среднем ${fmtRub(monthlyLeaks)}/мес): ${parts.join(", ")}.`
        : "Подтверждённых нетипичных утечек ликвидности (займов третьим лицам и неясных выводов на физлиц) в выписке не обнаружено.",
    formulaRu:
      totalLeaks > 0
        ? `${parts.join(" + ")} = ${fmtRub(totalLeaks)} за ${coveredMonths} мес. (${fmtRub(monthlyLeaks)}/мес).`
        : "Сумма подтверждённых нетипичных оттоков за покрытый период выписки = 0 ₽.",
    assumptionsRu: [
      "Расчёты с ИП (40802*) и подтверждённая зарплата не считаются утечками ликвидности.",
    ],
    sourceLabelsRu: [`Банковские выписки (${bank.period.from ?? "—"} — ${bank.period.to ?? "—"})`],
  };
}

function fitToAvailability(fit: ProductFitLevel | undefined): FinancingGuideAvailability {
  if (fit === "STRONG_MATCH" || fit === "MODERATE_MATCH") return "AVAILABLE";
  if (fit === "CONDITIONAL_MATCH" || fit === "WEAK_MATCH") return "CONDITIONAL";
  if (fit === "NOT_APPLICABLE") return "UNAVAILABLE";
  return "INSUFFICIENT_DATA";
}

const PRODUCT_META: Record<
  ProductFamily,
  { titleRu: string; defaultRateDeltaPct: number; defaultTermMonths: number; keyConditionRu: string }
> = {
  TERM_LOAN: {
    titleRu: "Срочный кредит на развитие / оборот",
    defaultRateDeltaPct: 0,
    defaultTermMonths: 24,
    keyConditionRu: "Фиксированный график погашения; при наличии залога ставка и лимит улучшаются.",
  },
  CREDIT_LINE: {
    titleRu: "Кредитная линия",
    defaultRateDeltaPct: 0.5,
    defaultTermMonths: 12,
    keyConditionRu: "Выборка траншами под текущую потребность в оборотном капитале.",
  },
  REVOLVING_CREDIT_LINE: {
    titleRu: "Возобновляемая кредитная линия (ВКЛ)",
    defaultRateDeltaPct: 0.5,
    defaultTermMonths: 12,
    keyConditionRu: "Проценты начисляются только на фактически выбранную сумму траншей.",
  },
  OVERDRAFT: {
    titleRu: "Овердрафт к расчётному счёту",
    defaultRateDeltaPct: 1.5,
    defaultTermMonths: 6,
    keyConditionRu: "Короткие кассовые разрывы до 30–60 дней; привязан к стабильному обороту по счёту.",
  },
  FACTORING: {
    titleRu: "Факторинг под дебиторскую задолженность",
    defaultRateDeltaPct: 2.0,
    defaultTermMonths: 12,
    keyConditionRu: "Финансирование до 80–90% отгрузок B2B-покупателям с отсрочкой платежа.",
  },
  LEASING: {
    titleRu: "Лизинг оборудования и транспорта",
    defaultRateDeltaPct: -1.0,
    defaultTermMonths: 36,
    keyConditionRu: "Обеспечением выступает предмет лизинга; снижает нагрузку на оборотный капитал.",
  },
  BANK_GUARANTEE: {
    titleRu: "Банковская гарантия (тендеры / контракты)",
    defaultRateDeltaPct: -15.5,
    defaultTermMonths: 12,
    keyConditionRu: "Небанковское фондирование: оплачивается только комиссия за гарантию (ориентир 2,5–4,5% годовых).",
  },
};

export function buildFinancingGuide(input: FinancingGuideInputV1): FinancingGuideV1 {
  const period = input.financialAnalysis?.latestAnnual ?? input.financialAnalysis?.latestInterim;
  const wc = buildWorkingCapital(period);

  const cccReserve = buildCccReserve(wc);
  const limitsReserve = buildAvailableLimitsReserve(input);
  const refiReserve = buildRefinancingReserve(input);
  const leaksReserve = buildLiquidityLeaksReserve(input);
  const internalReserves: InternalReserveSourceV1[] = [cccReserve, limitsReserve, refiReserve, leaksReserve];

  const immediateReserveNums = [cccReserve.amountRub, limitsReserve.amountRub].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  const totalInternalReserveRub =
    immediateReserveNums.length > 0 ? roundRub(immediateReserveNums.reduce((a, b) => a + b, 0)) : null;
  const totalInternalAnnualSavingsRub =
    refiReserve.annualSavingsRub !== null ? roundRub(refiReserve.annualSavingsRub) : null;

  const cap = input.debtCapacity;
  const unsecuredLimit = cap.unsecuredCapacity?.maxPrincipalPrudential ?? null;
  const securedLimit = cap.securedCapacity?.available ? cap.securedCapacity.maxPrincipalPrudential : null;

  const baseRate =
    input.requestedAnnualRatePct ??
    cap.rateStressTest?.baseAnnualRatePercent ??
    20;
  const baseTerm =
    input.requestedTermMonths ??
    input.financingCase?.requestedTermMonths?.value ??
    cap.rateStressTest?.termMonths ??
    12;

  const explicitTarget =
    input.requestedAmountRub ??
    input.financingCase?.requestedAmount?.value ??
    null;
  const monthlyOperating = cap.operatingBasis.centralOperatingBasis.value;

  let targetAmountRub: number | null = null;
  let targetAmountSource: FinancingGuideV1["targetAmountSource"] = "UNAVAILABLE";
  let targetAmountNoteRu = "Укажите желаемую сумму финансирования в параметрах запроса для точного сравнения платежей.";

  if (explicitTarget !== null && Number.isFinite(explicitTarget) && explicitTarget > 0) {
    targetAmountRub = roundRub(explicitTarget);
    targetAmountSource = "CLIENT_REQUEST";
    targetAmountNoteRu = `Расчёт выполнен на запрошенную сумму ${fmtRub(targetAmountRub)}.`;
  } else if (unsecuredLimit !== null && unsecuredLimit > 0) {
    targetAmountRub = roundRub(unsecuredLimit);
    targetAmountSource = "ESTIMATED_ORIENTIR";
    targetAmountNoteRu = `Сумма не задана в запросе — показан ориентир в размере расчётной беззалоговой ёмкости (${fmtRub(targetAmountRub)}).`;
  } else if (monthlyOperating !== null && monthlyOperating > 0) {
    targetAmountRub = roundRub(monthlyOperating * 2);
    targetAmountSource = "ESTIMATED_ORIENTIR";
    targetAmountNoteRu = `Сумма не задана в запросе — показан ориентир в размере двухмесячного операционного оборота (${fmtRub(targetAmountRub)}).`;
  }

  const existingMonthlyDebt = Math.max(
    cap.recurringView.existingDebtServiceAnchor.value ?? 0,
    cap.nearTerm30dView.existingDebtServiceAnchor.value ?? 0,
  );
  const monthlyProxyEbitda = cap.dualCeiling?.profitabilityCeiling.monthlyProxyEbitda ?? null;
  const monthlyCashFlowBasisRub =
    monthlyProxyEbitda !== null && monthlyProxyEbitda > 0
      ? roundRub(monthlyProxyEbitda)
      : monthlyOperating !== null && monthlyOperating > 0
        ? roundRub(monthlyOperating * 0.25)
        : null;

  const proFormaDscrFor = (newMonthlyPay: number): number | null => {
    if (monthlyCashFlowBasisRub === null) return null;
    const total = existingMonthlyDebt + Math.max(0, newMonthlyPay);
    return total > 0 ? round2(monthlyCashFlowBasisRub / total) : null;
  };

  const comparison: FinancingComparisonOptionV1[] = [];

  // Internal 1: Working capital release (CCC)
  comparison.push({
    id: "INTERNAL_CCC",
    category: "INTERNAL",
    productFamily: "CCC_RELEASE",
    titleRu: "Высвобождение из оборотного капитала (дебиторка и запасы)",
    availability:
      cccReserve.status === "UNKNOWN"
        ? "INSUFFICIENT_DATA"
        : (cccReserve.amountRub ?? 0) > 0
          ? "AVAILABLE"
          : "UNAVAILABLE",
    reasonRu: cccReserve.summaryRu,
    estimatedLimitRub: cccReserve.amountRub,
    securedLimitRub: null,
    targetAmountRub: cccReserve.amountRub !== null && targetAmountRub !== null ? Math.min(targetAmountRub, cccReserve.amountRub) : cccReserve.amountRub,
    annualRatePct: 0,
    termMonths: null,
    monthlyPaymentRub: 0,
    annualCostRub: 0,
    totalOverpaymentRub: 0,
    proFormaDscr: proFormaDscrFor(0),
    keyConditionRu: "Бесплатный ресурс внутри бизнеса: не увеличивает долговую нагрузку и не требует залога.",
  });

  // Internal 2: Available credit limits
  if (limitsReserve.status !== "UNKNOWN" || (limitsReserve.amountRub ?? 0) > 0) {
    const limRate = input.creditPortfolio?.summary.weightedAverageKnownAnnualRate ?? null;
    const drawAmt =
      limitsReserve.amountRub !== null && targetAmountRub !== null
        ? Math.min(targetAmountRub, limitsReserve.amountRub)
        : limitsReserve.amountRub;
    const annualCost = drawAmt !== null && limRate !== null ? roundRub(drawAmt * (limRate / 100)) : null;
    const monthlyPay = drawAmt !== null && limRate !== null ? roundRub((drawAmt * (limRate / 100)) / 12) : null;
    comparison.push({
      id: "INTERNAL_AVAILABLE_LIMITS",
      category: "INTERNAL",
      productFamily: "EXISTING_LIMITS",
      titleRu: "Выборка свободного лимита действующей ВКЛ / овердрафта",
      availability: (limitsReserve.amountRub ?? 0) > 0 ? "AVAILABLE" : "UNAVAILABLE",
      reasonRu: limitsReserve.summaryRu,
      estimatedLimitRub: limitsReserve.amountRub,
      securedLimitRub: null,
      targetAmountRub: drawAmt,
      annualRatePct: limRate !== null ? round1(limRate) : null,
      termMonths: 12,
      monthlyPaymentRub: monthlyPay,
      annualCostRub: annualCost,
      totalOverpaymentRub: annualCost,
      proFormaDscr: monthlyPay !== null ? proFormaDscrFor(monthlyPay) : null,
      keyConditionRu: "Деньги уже одобрены банком — быстрее и дешевле открытия нового кредита.",
    });
  }

  // Internal 3: Refinancing expensive debt
  if (refiReserve.status !== "UNKNOWN" && (refiReserve.annualSavingsRub ?? 0) > 0) {
    comparison.push({
      id: "INTERNAL_REFINANCING",
      category: "INTERNAL",
      productFamily: "DEBT_REFINANCING",
      titleRu: "Рефинансирование самого дорогого действующего долга",
      availability: "CONDITIONAL",
      reasonRu: refiReserve.summaryRu,
      estimatedLimitRub: refiReserve.amountRub,
      securedLimitRub: null,
      targetAmountRub: refiReserve.amountRub,
      annualRatePct: null,
      termMonths: 12,
      monthlyPaymentRub: refiReserve.monthlyEffectRub !== null ? -refiReserve.monthlyEffectRub : null,
      annualCostRub: refiReserve.annualSavingsRub !== null ? -refiReserve.annualSavingsRub : null,
      totalOverpaymentRub: refiReserve.annualSavingsRub !== null ? -refiReserve.annualSavingsRub : null,
      proFormaDscr: proFormaDscrFor(0),
      keyConditionRu: "Снижает ежемесячный платёж без увеличения общей суммы долга.",
    });
  }

  // External instruments synchronized with productSelection & debtCapacity
  const targetFamilies: ProductFamily[] = [
    "TERM_LOAN",
    "CREDIT_LINE",
    "OVERDRAFT",
    "FACTORING",
    "LEASING",
    "BANK_GUARANTEE",
  ];
  const candidateMap = new Map(input.productSelection.candidates.map((c) => [c.productFamily, c]));

  for (const family of targetFamilies) {
    const candidate = candidateMap.get(family);
    const meta = PRODUCT_META[family];
    const availability = fitToAvailability(candidate?.fitLevel);
    const estRate =
      family === "BANK_GUARANTEE"
        ? round1(Math.max(2.5, Math.min(5.5, baseRate + meta.defaultRateDeltaPct)))
        : round1(Math.max(5, baseRate + meta.defaultRateDeltaPct));
    const estTerm = family === "TERM_LOAN" ? baseTerm : meta.defaultTermMonths;

    // Product-specific limit sizing (still bounded by unsecured/secured capacity, no artificial business-size cap)
    let estLimit = unsecuredLimit;
    if (family === "OVERDRAFT" && monthlyOperating !== null) {
      const overdraftBase = roundRub(monthlyOperating * 0.5);
      estLimit = unsecuredLimit !== null ? Math.min(unsecuredLimit, overdraftBase) : overdraftBase;
    } else if (family === "FACTORING") {
      const receivables = knownFin(period?.amounts.RECEIVABLES);
      if (receivables !== null && receivables > 0) {
        estLimit = roundRub(receivables * 0.85);
      }
    } else if (family === "LEASING" && securedLimit !== null) {
      estLimit = securedLimit;
    } else if (family === "BANK_GUARANTEE" && monthlyOperating !== null) {
      estLimit = roundRub(monthlyOperating * 3);
    }

    let monthlyPay: number | null = null;
    let annualCost: number | null = null;
    let totalOverpay: number | null = null;

    if (targetAmountRub !== null && targetAmountRub > 0) {
      if (family === "BANK_GUARANTEE") {
        annualCost = roundRub(targetAmountRub * (estRate / 100));
        totalOverpay = roundRub(annualCost * (estTerm / 12));
        monthlyPay = roundRub(totalOverpay / estTerm);
      } else if (family === "CREDIT_LINE" || family === "OVERDRAFT") {
        // Average 65% utilization for revolving lines / overdrafts
        const avgDrawn = targetAmountRub * 0.65;
        annualCost = roundRub(avgDrawn * (estRate / 100));
        totalOverpay = roundRub(annualCost * (estTerm / 12));
        monthlyPay = annuityMonthlyPayment(targetAmountRub, estRate, estTerm);
      } else {
        monthlyPay = annuityMonthlyPayment(targetAmountRub, estRate, estTerm);
        totalOverpay = roundRub(Math.max(0, monthlyPay * estTerm - targetAmountRub));
        annualCost = roundRub(totalOverpay / (estTerm / 12));
      }
    }

    const reasonRu =
      availability === "AVAILABLE"
        ? "Инструмент соответствует цели и текущему финансовому профилю компании."
        : availability === "CONDITIONAL"
          ? "Доступен при выполнении условий банка (подтверждение документов, залог или доработка рисков)."
          : availability === "UNAVAILABLE"
            ? "При текущем профиле или долговой ёмкости инструмент ограничен."
            : "Недостаточно подтверждённых данных для оценки применимости инструмента.";

    comparison.push({
      id: `EXTERNAL_${family}`,
      category: "EXTERNAL",
      productFamily: family,
      titleRu: meta.titleRu,
      availability,
      reasonRu,
      estimatedLimitRub: estLimit,
      securedLimitRub: family === "TERM_LOAN" || family === "CREDIT_LINE" ? securedLimit : null,
      targetAmountRub,
      annualRatePct: estRate,
      termMonths: estTerm,
      monthlyPaymentRub: monthlyPay,
      annualCostRub: annualCost,
      totalOverpaymentRub: totalOverpay,
      proFormaDscr: monthlyPay !== null ? proFormaDscrFor(monthlyPay) : null,
      keyConditionRu: meta.keyConditionRu,
    });
  }

  // Sort: internal cheapest first, then external sorted by annualCostRub ascending (available before unavailable)
  const availOrder: Record<FinancingGuideAvailability, number> = {
    AVAILABLE: 0,
    CONDITIONAL: 1,
    INSUFFICIENT_DATA: 2,
    UNAVAILABLE: 3,
  };
  comparison.sort((a, b) => {
    if (a.category !== b.category) return a.category === "INTERNAL" ? -1 : 1;
    const av = availOrder[a.availability] - availOrder[b.availability];
    if (av !== 0) return av;
    const ca = a.annualCostRub ?? Number.POSITIVE_INFINITY;
    const cb = b.annualCostRub ?? Number.POSITIVE_INFINITY;
    return ca - cb;
  });

  const rawOpProfit = knownFin(period?.amounts.OPERATING_PROFIT);
  const rawInterest = knownFin(period?.amounts.INTEREST_EXPENSE);
  const rawMonths = period?.snapshot.period.monthsCovered;
  const mFactor = rawMonths && rawMonths > 0 && rawMonths < 12 ? 12 / rawMonths : 1;

  const whatIfBaseline: FinancingWhatIfBaselineV1 = {
    defaultTargetAmountRub: targetAmountRub ?? 5_000_000,
    defaultAnnualRatePct: round1(baseRate),
    defaultTermMonths: Math.max(3, Math.min(120, baseTerm)),
    dsoDayRub: wc.dsoDayRub,
    currentDsoDays: wc.dsoDays,
    monthlyCashFlowBasisRub,
    existingMonthlyDebtServiceRub: roundRub(existingMonthlyDebt),
    annualOperatingProfitRub: rawOpProfit !== null ? roundRub(rawOpProfit * mFactor) : null,
    existingAnnualInterestRub: rawInterest !== null ? roundRub(Math.abs(rawInterest) * mFactor) : null,
    hasBfoMargin: monthlyProxyEbitda !== null,
  };

  return {
    version: FINANCING_GUIDE_VERSION,
    asOfDate: input.asOfDate,
    targetAmountRub,
    targetAmountSource,
    targetAmountNoteRu,
    totalInternalReserveRub,
    totalInternalAnnualSavingsRub,
    externalUnsecuredLimitRub: unsecuredLimit,
    externalSecuredLimitRub: securedLimit,
    workingCapital: wc,
    internalReserves,
    comparison,
    whatIfBaseline,
  };
}
