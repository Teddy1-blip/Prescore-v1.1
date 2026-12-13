import type {
  FinancingWhatIfBaselineV1,
  FinancingWhatIfInputV1,
  FinancingWhatIfResultV1,
  FinancingWhatIfStatus,
} from "../contracts/financing-guide.ts";

function norm0(v: number): number {
  return Object.is(v, -0) ? 0 : v;
}

function roundRub(v: number): number {
  return norm0(Math.round(v));
}

function round2(v: number): number {
  return norm0(Math.round((v + Number.EPSILON) * 100) / 100);
}

export function annuityMonthlyPayment(principal: number, annualRatePct: number, termMonths: number): number {
  if (!Number.isFinite(principal) || principal <= 0 || !Number.isFinite(termMonths) || termMonths < 1) return 0;
  const r = Math.max(0, annualRatePct) / 100 / 12;
  if (r === 0) return roundRub(principal / termMonths);
  const payment = (principal * r) / -Math.expm1(-termMonths * Math.log1p(r));
  return Number.isFinite(payment) ? roundRub(payment) : 0;
}

export function simulateFinancingWhatIf(
  baseline: FinancingWhatIfBaselineV1,
  input: FinancingWhatIfInputV1,
): FinancingWhatIfResultV1 {
  const requestedAmountRub = roundRub(
    Math.max(0, Number.isFinite(input.requestedAmountRub) ? input.requestedAmountRub : 0),
  );
  const annualRatePct = round2(
    Math.max(0, Math.min(200, Number.isFinite(input.annualRatePct) ? input.annualRatePct : 0)),
  );
  const termMonths = Math.max(1, Math.min(600, Math.round(Number.isFinite(input.termMonths) ? input.termMonths : 12)));
  const rawDsoDays = Math.max(0, Math.min(30, Number.isFinite(input.dsoReductionDays) ? input.dsoReductionDays : 0));
  const effectiveDsoDays =
    baseline.currentDsoDays !== null && Number.isFinite(baseline.currentDsoDays)
      ? Math.min(rawDsoDays, Math.max(0, Math.floor(baseline.currentDsoDays)))
      : rawDsoDays;
  const revenueStressPct = round2(
    Math.max(-30, Math.min(0, Number.isFinite(input.revenueStressPct) ? input.revenueStressPct : 0)),
  );

  const releasedFromDsoRub =
    baseline.dsoDayRub !== null && Number.isFinite(baseline.dsoDayRub) && baseline.dsoDayRub > 0 && effectiveDsoDays > 0
      ? roundRub(baseline.dsoDayRub * effectiveDsoDays)
      : 0;

  const netExternalNeedRub = roundRub(Math.max(0, requestedAmountRub - releasedFromDsoRub));

  const monthlyPaymentRub = annuityMonthlyPayment(netExternalNeedRub, annualRatePct, termMonths);
  const totalInterestRub = roundRub(Math.max(0, monthlyPaymentRub * termMonths - netExternalNeedRub));

  const baselineMonthlyPaymentRub = annuityMonthlyPayment(requestedAmountRub, annualRatePct, termMonths);
  const baselineTotalInterestRub = roundRub(Math.max(0, baselineMonthlyPaymentRub * termMonths - requestedAmountRub));
  const interestSavedByDsoRub = roundRub(Math.max(0, baselineTotalInterestRub - totalInterestRub));

  const stressFactor = 1 + revenueStressPct / 100;
  const stressedCashFlow =
    baseline.monthlyCashFlowBasisRub !== null && Number.isFinite(baseline.monthlyCashFlowBasisRub)
      ? roundRub(baseline.monthlyCashFlowBasisRub * stressFactor)
      : null;

  const existingDebt = Math.max(0, Number.isFinite(baseline.existingMonthlyDebtServiceRub) ? baseline.existingMonthlyDebtServiceRub : 0);
  const totalMonthlyDebt = roundRub(existingDebt + monthlyPaymentRub);

  const proFormaDscr =
    stressedCashFlow !== null && totalMonthlyDebt > 0
      ? round2(stressedCashFlow / totalMonthlyDebt)
      : null;

  let proFormaIcr: number | null = null;
  if (baseline.annualOperatingProfitRub !== null && Number.isFinite(baseline.annualOperatingProfitRub)) {
    const stressedOpProfit = baseline.annualOperatingProfitRub * stressFactor;
    const newAnnualInterest = netExternalNeedRub * (annualRatePct / 100);
    const totalAnnualInterest = Math.max(0, baseline.existingAnnualInterestRub ?? 0) + newAnnualInterest;
    if (totalAnnualInterest > 0) {
      proFormaIcr = round2(stressedOpProfit / totalAnnualInterest);
    }
  }

  const freeCashAfterDebtRub = stressedCashFlow !== null ? roundRub(stressedCashFlow - totalMonthlyDebt) : null;

  let status: FinancingWhatIfStatus;
  let explanationRu: string;
  if (stressedCashFlow === null) {
    status = "INSUFFICIENT_DATA";
    explanationRu =
      "Недостаточно данных о денежном потоке или прибыли для оценки запаса обслуживания долга. Загрузите выписку за 3+ месяцев и БФО.";
  } else if (totalMonthlyDebt === 0) {
    status = "COMFORTABLE";
    explanationRu =
      releasedFromDsoRub > 0
        ? "Потребность полностью закрывается за счёт ускорения возврата дебиторской задолженности без привлечения нового долга."
        : "Долговая нагрузка отсутствует — денежный поток полностью свободен.";
  } else if (proFormaDscr !== null && proFormaDscr >= 1.35 && (freeCashAfterDebtRub ?? 0) > 0) {
    status = "COMFORTABLE";
    explanationRu =
      "Комфортная долговая нагрузка: денежный поток покрывает платежи с запасом даже с учётом выбранных параметров сценария.";
  } else if (proFormaDscr !== null && proFormaDscr >= 1.1 && (freeCashAfterDebtRub ?? 0) >= 0) {
    status = "WATCH";
    explanationRu =
      "Пограничная нагрузка: платежи обслуживаются, но запас прочности невелик. Снижение срока отсрочки покупателям или увеличение срока кредита повысят устойчивость.";
  } else {
    status = "OVERLOAD";
    explanationRu =
      "Высокий риск перегрузки: при заданных параметрах ежемесячный платёж превышает безопасный денежный поток. Рекомендуется уменьшить сумму внешнего долга, увеличить срок или задействовать внутренние резервы.";
  }

  return {
    requestedAmountRub,
    releasedFromDsoRub,
    netExternalNeedRub,
    monthlyPaymentRub,
    totalInterestRub,
    baselineMonthlyPaymentRub,
    baselineTotalInterestRub,
    interestSavedByDsoRub,
    proFormaDscr,
    proFormaIcr,
    freeCashAfterDebtRub,
    status,
    explanationRu,
  };
}
