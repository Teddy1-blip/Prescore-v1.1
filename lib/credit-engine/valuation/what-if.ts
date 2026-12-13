import type {
  ValuationRangeRubV1,
  ValuationWhatIfBaselineV1,
  ValuationWhatIfDriverV1,
  ValuationWhatIfInputV1,
  ValuationWhatIfResultV1,
} from "../contracts/valuation.ts";

const MIN_ADJ_PCT = -45;
const MAX_ADJ_PCT = 25;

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

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(min, Math.min(max, n));
}

export function simulateValuationWhatIf(
  baseline: ValuationWhatIfBaselineV1,
  input: ValuationWhatIfInputV1 = {},
): ValuationWhatIfResultV1 {
  const stakePct = round1(clamp(input.stakePct ?? 25, 1, 100));
  const currentMult = round2(
    baseline.baseSectorMultiple.base * (1 + clamp(baseline.currentAdjustmentPct, MIN_ADJ_PCT, MAX_ADJ_PCT) / 100),
  );

  const hasEarningsBase =
    baseline.basisMethod === "EV_EBITDA"
      ? baseline.annualEbitdaRub !== null && baseline.annualEbitdaRub > 0
      : baseline.basisMethod === "EV_REVENUE"
        ? baseline.annualRevenueRub !== null && baseline.annualRevenueRub > 0
        : baseline.basisMethod === "CASHFLOW_PROXY"
          ? baseline.annualEbitdaRub !== null && baseline.annualEbitdaRub > 0
          : false;

  if (baseline.status === "INSUFFICIENT_DATA" || !hasEarningsBase) {
    const floor = baseline.assetFloorRub;
    const stakeFloor = floor !== null ? roundRub(floor * (stakePct / 100)) : null;
    return {
      available: false,
      stakePct,
      currentEquityBaseRub: floor,
      simulatedEquityRange: { minRub: floor, baseRub: floor, maxRub: floor },
      simulatedEquityBaseRub: floor,
      deltaEquityRub: floor !== null ? 0 : null,
      deltaEquityPct: floor !== null ? 0 : null,
      currentMultiple: currentMult,
      simulatedMultiple: currentMult,
      simulatedNetDebtRub: roundRub(baseline.netDebtRub),
      cashFreedFromDsoRub: 0,
      currentStakeRub: stakeFloor,
      simulatedStakeRange: { minRub: stakeFloor, baseRub: stakeFloor, maxRub: stakeFloor },
      simulatedStakeRub: stakeFloor,
      stakeDeltaRub: stakeFloor !== null ? 0 : null,
      drivers: [],
    };
  }

  const revenueChangePct = clamp(input.revenueChangePct ?? 0, -20, 40);
  const marginDeltaPp = clamp(input.ebitdaMarginDeltaPp ?? 0, -5, 10);
  const dsoDays = clamp(input.dsoReductionDays ?? 0, 0, 30);

  // Current baseline Equity
  const currentEarningsBase =
    baseline.basisMethod === "EV_REVENUE"
      ? (baseline.annualRevenueRub ?? 0)
      : (baseline.annualEbitdaRub ?? 0);
  const currentEvBase = currentEarningsBase * currentMult;
  const currentEquityBase = Math.max(0, currentEvBase - baseline.netDebtRub);

  // 1. Earnings effect (revenue growth + margin delta)
  let simBase = currentEarningsBase;
  if (baseline.basisMethod === "EV_EBITDA" && baseline.annualRevenueRub && baseline.annualRevenueRub > 0 && baseline.ebitdaMarginPct !== null) {
    const simRev = baseline.annualRevenueRub * (1 + revenueChangePct / 100);
    const simMargin = Math.max(1, baseline.ebitdaMarginPct + marginDeltaPp);
    simBase = simRev * (simMargin / 100);
  } else if (baseline.basisMethod === "EV_REVENUE" && baseline.annualRevenueRub) {
    simBase = baseline.annualRevenueRub * (1 + revenueChangePct / 100);
  } else {
    // CASHFLOW_PROXY or EBITDA without revenue denominator
    const marginScale = 1 + marginDeltaPp / 20;
    simBase = Math.max(0, currentEarningsBase * (1 + revenueChangePct / 100) * Math.max(0.5, marginScale));
  }

  // 2. Multiple adjustment restoration (removing top-1 client & compliance discounts)
  const restoredTopClient = input.reduceTopClientRisk ? Math.abs(baseline.topClientDiscountPct) : 0;
  const restoredCompliance = input.fixComplianceRisk ? Math.abs(baseline.complianceDiscountPct) : 0;
  const simAdjPct = clamp(
    baseline.currentAdjustmentPct + restoredTopClient + restoredCompliance,
    MIN_ADJ_PCT,
    MAX_ADJ_PCT,
  );
  const simScale = 1 + simAdjPct / 100;
  const simMultLow = round2(baseline.baseSectorMultiple.low * simScale);
  const simMultBase = round2(baseline.baseSectorMultiple.base * simScale);
  const simMultHigh = round2(baseline.baseSectorMultiple.high * simScale);

  // 3. Working capital cash release (DSO reduction lowers Net Debt directly)
  const cashFreedFromDso =
    baseline.dsoDayRub !== null && baseline.dsoDayRub > 0 ? roundRub(baseline.dsoDayRub * dsoDays) : 0;
  const simNetDebt = roundRub(baseline.netDebtRub - cashFreedFromDso);

  const simEqLow = roundRub(Math.max(0, simBase * simMultLow - simNetDebt));
  const simEqBase = roundRub(Math.max(0, simBase * simMultBase - simNetDebt));
  const simEqHigh = roundRub(Math.max(0, simBase * simMultHigh - simNetDebt));

  const currentEqRounded = roundRub(currentEquityBase);
  const deltaEquityRub = roundRub(simEqBase - currentEqRounded);
  const deltaEquityPct =
    currentEqRounded > 0 ? round1(((simEqBase - currentEqRounded) / currentEqRounded) * 100) : null;

  const stakeRatio = stakePct / 100;
  const currentStakeRub = roundRub(currentEqRounded * stakeRatio);
  const simulatedStakeRange: ValuationRangeRubV1 = {
    minRub: roundRub(simEqLow * stakeRatio),
    baseRub: roundRub(simEqBase * stakeRatio),
    maxRub: roundRub(simEqHigh * stakeRatio),
  };
  const simulatedStakeRub = simulatedStakeRange.baseRub ?? 0;
  const stakeDeltaRub = roundRub(simulatedStakeRub - currentStakeRub);

  // Decompose key value drivers in RUB
  const drivers: ValuationWhatIfDriverV1[] = [];
  const earningsDeltaRub = roundRub((simBase - currentEarningsBase) * currentMult);
  if (earningsDeltaRub !== 0) {
    drivers.push({
      labelRu:
        earningsDeltaRub > 0
          ? "Рост операционной прибыли (выручка и рентабельность)"
          : "Снижение операционной прибыли по сценарию",
      impactRub: earningsDeltaRub,
    });
  }
  if (restoredTopClient > 0) {
    const impact = roundRub(simBase * baseline.baseSectorMultiple.base * (restoredTopClient / 100));
    if (impact !== 0) {
      drivers.push({
        labelRu: "Снятие дисконта за концентрацию на топ-1 клиенте",
        impactRub: impact,
      });
    }
  }
  if (restoredCompliance > 0) {
    const impact = roundRub(simBase * baseline.baseSectorMultiple.base * (restoredCompliance / 100));
    if (impact !== 0) {
      drivers.push({
        labelRu: "Устранение налоговых и комплаенс-замечаний",
        impactRub: impact,
      });
    }
  }
  if (cashFreedFromDso > 0) {
    drivers.push({
      labelRu: `Высвобождение кэша из дебиторки (−${Math.round(dsoDays)} дн. DSO)`,
      impactRub: cashFreedFromDso,
    });
  }
  drivers.sort((a, b) => Math.abs(b.impactRub) - Math.abs(a.impactRub));

  return {
    available: true,
    stakePct,
    currentEquityBaseRub: currentEqRounded,
    simulatedEquityRange: { minRub: simEqLow, baseRub: simEqBase, maxRub: simEqHigh },
    simulatedEquityBaseRub: simEqBase,
    deltaEquityRub,
    deltaEquityPct,
    currentMultiple: currentMult,
    simulatedMultiple: simMultBase,
    simulatedNetDebtRub: simNetDebt,
    cashFreedFromDsoRub: cashFreedFromDso,
    currentStakeRub,
    simulatedStakeRange,
    simulatedStakeRub,
    stakeDeltaRub,
    drivers,
  };
}
