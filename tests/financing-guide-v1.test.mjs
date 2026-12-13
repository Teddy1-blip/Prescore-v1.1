import test from "node:test";
import assert from "node:assert/strict";
import { analyzeFinancialPeriod } from "../lib/credit-engine/financial-analysis/metrics.ts";
import { buildFinancingGuide } from "../lib/credit-engine/financing-guide/engine.ts";
import { simulateFinancingWhatIf } from "../lib/credit-engine/production/what-if.ts";
import { publicCanonicalModel } from "../lib/credit-engine/production/public-model.ts";
import { buildDebtCapacity } from "../lib/credit-engine/debt-capacity/engine.ts";
import { buildProductSelection } from "../lib/credit-engine/product-selection/engine.ts";
import { buildClientReportModel } from "../lib/credit-engine/client-report/adapter.ts";
import { buildExplainability } from "../lib/credit-engine/explainability/engine.ts";
import { buildRecommendations } from "../lib/credit-engine/recommendations/engine.ts";
import { buildActionPlan } from "../lib/credit-engine/action-plan/engine.ts";
import { buildReconciliation } from "../lib/credit-engine/reconciliation/engine.ts";
import { compose, bank } from "./fixtures/debt-capacity/builders.mjs";
import { scenario as contextScenario } from "./fixtures/action-plan/builders.mjs";

function makeSnapshot({
  inn = "7701234567",
  revenue = 365_000_000,
  costOfSales = 255_500_000,
  operatingProfit = 54_750_000,
  interestExpense = 6_000_000,
  netProfit = 40_000_000,
  receivables = 60_000_000,
  inventories = 35_000_000,
  payables = 28_000_000,
  currentAssets = 110_000_000,
  shortTermLiab = 40_000_000,
  equity = 90_000_000,
  assetsTotal = 180_000_000,
  omitInventories = false,
  omitPayables = false,
} = {}) {
  const val = (v, rawCode) => ({
    value: v,
    status: v === null ? "UNKNOWN" : "KNOWN",
    confidence: v === null ? "UNKNOWN" : "HIGH",
    origin: "REPORTED",
    rawCode,
    sourceId: "src-bfo-2025",
    sourceType: "BFO",
    warnings: [],
  });
  return {
    snapshotId: "snap-bfo-2025",
    version: "PRESCORE-FS-NORMALIZER-2.0.0-SHADOW",
    companyInn: inn,
    sourceId: "src-bfo-2025",
    sourceType: "BFO",
    source: {
      sourceId: "src-bfo-2025",
      sourceType: "BFO",
      companyInn: inn,
      status: "READY",
      periodFrom: "2025-01-01",
      periodTo: "2025-12-31",
      asOf: "2025-12-31",
      receivedAt: "2026-03-15",
      confidence: 0.95,
      warnings: [],
    },
    accountingStandard: "RAS",
    currency: "RUB",
    confirmedScale: 1000,
    period: {
      kind: "ANNUAL",
      from: "2025-01-01",
      to: "2025-12-31",
      asOf: "2025-12-31",
      year: 2025,
      monthsCovered: 12,
      flowPeriodType: "FULL_YEAR",
      confidence: "HIGH",
    },
    balance: {
      ASSETS_TOTAL: val(assetsTotal, "1600"),
      NON_CURRENT_ASSETS: val(assetsTotal - currentAssets, "1100"),
      INTANGIBLE_ASSETS: val(0, "1110"),
      FIXED_ASSETS: val(assetsTotal - currentAssets, "1150"),
      CURRENT_ASSETS: val(currentAssets, "1200"),
      INVENTORIES: val(omitInventories ? null : inventories, "1210"),
      INPUT_VAT: val(0, "1220"),
      RECEIVABLES: val(receivables, "1230"),
      SHORT_TERM_FIN_INVESTMENTS: val(0, "1240"),
      CASH: val(15_000_000, "1250"),
      OTHER_CURRENT_ASSETS: val(0, "1260"),
      EQUITY: val(equity, "1300"),
      RETAINED_EARNINGS: val(equity, "1370"),
      LONG_TERM_LIABILITIES: val(50_000_000, "1400"),
      LONG_TERM_BORROWINGS: val(50_000_000, "1410"),
      SHORT_TERM_LIABILITIES: val(shortTermLiab, "1500"),
      SHORT_TERM_BORROWINGS: val(12_000_000, "1510"),
      PAYABLES: val(omitPayables ? null : payables, "1520"),
      OTHER_SHORT_TERM_LIABILITIES: val(0, "1550"),
      BALANCE_TOTAL: val(assetsTotal, "1700"),
    },
    income: {
      REVENUE: val(revenue, "2110"),
      COST_OF_SALES: val(costOfSales, "2120"),
      GROSS_PROFIT: val(revenue - costOfSales, "2100"),
      SELLING_EXPENSES: val(20_000_000, "2210"),
      ADMIN_EXPENSES: val(34_750_000, "2220"),
      OPERATING_PROFIT: val(operatingProfit, "2200"),
      INTEREST_INCOME: val(0, "2320"),
      INTEREST_EXPENSE: val(interestExpense, "2330"),
      OTHER_INCOME: val(0, "2340"),
      OTHER_EXPENSES: val(0, "2350"),
      PROFIT_BEFORE_TAX: val(operatingProfit - interestExpense, "2300"),
      INCOME_TAX_EXPENSE: val(8_750_000, "2410"),
      NET_PROFIT: val(netProfit, "2400"),
    },
    reportedNetAssets: val(equity, "3600"),
    equityNetAssetsProxy: val(equity, "1300"),
    quality: { parserConfidence: 0.95, completeness: 1, warnings: [] },
  };
}

function makePortfolio({ availableLimit = 12_000_000, expensiveRate = 27.5, expensivePrincipal = 20_000_000 } = {}) {
  const pv = (value) => ({ value, status: value === null ? "UNKNOWN" : "KNOWN", confidence: "HIGH", sourceIds: ["bki-1"], evidence: [], warnings: [] });
  const agg = (value, count = 1) => ({ value, knownAmount: value ?? 0, knownObligationCount: count, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: ["ob-1"], warnings: [] });
  return {
    version: "PRESCORE-CREDIT-PORTFOLIO-1.0.0-SHADOW",
    mode: "SHADOW",
    portfolioId: "pf-1",
    companyInn: "7701234567",
    asOfDate: "2026-07-01",
    creditHistorySnapshots: [],
    obligations: [
      {
        obligationId: "ob-expensive",
        companyInn: "7701234567",
        type: "TERM_LOAN",
        exposureClass: "FUNDED_DEBT",
        identity: {
          creditorName: pv("Банк Дорогой"),
          creditorInn: pv("7707083893"),
          contractNumber: pv("КД-100"),
          contractDate: pv("2025-01-10"),
          accountNumber: pv(null),
          externalIds: [],
        },
        status: pv("ACTIVE"),
        currentTerms: {
          annualRate: pv(expensiveRate),
          currency: pv("RUB"),
          creditLimit: pv(expensivePrincipal),
          maturityDate: pv("2028-01-10"),
          paymentFrequency: pv("MONTHLY"),
          secured: pv(false),
        },
        currentPosition: {
          principalOutstanding: pv(expensivePrincipal),
          totalOutstanding: pv(expensivePrincipal),
          drawnAmount: pv(expensivePrincipal),
          availableLimit: pv(0),
          overdueAmount: pv(0),
          contingentExposure: pv(0),
          nextPaymentAmount: pv(950_000),
          nextPaymentDate: pv("2026-07-15"),
        },
        termsHistory: [],
        positionHistory: [],
        schedule: [],
        events: [],
        sourceIds: ["bki-1"],
        identityConfidence: "HIGH",
        warnings: [],
        identityAliases: [],
      },
    ],
    paymentObservations: [],
    paymentMatches: [],
    unmatchedPaymentObservationIds: [],
    events: [],
    positionChecks: [],
    summary: {
      obligationCount: 2,
      activeObligationCount: 2,
      fundedDebt: agg(expensivePrincipal),
      creditLimits: agg(availableLimit + expensivePrincipal, 2),
      utilizedLimits: agg(expensivePrincipal),
      availableLimits: agg(availableLimit),
      leaseExposure: agg(0, 0),
      factoringExposure: agg(0, 0),
      contingentGuaranteeExposure: agg(0, 0),
      scheduledPayments7d: agg(0, 0),
      scheduledPayments30d: agg(950_000),
      scheduledPayments60d: agg(1_900_000),
      weightedAverageKnownAnnualRate: 21.0,
      annualRateCoverage: 1,
      highestKnownAnnualRateObligationId: "ob-expensive",
      nearestMaturityObligationId: "ob-expensive",
      nearestMaturityDate: "2028-01-10",
      unknownOutstandingObligationCount: 0,
      unknownRateObligationCount: 0,
      confidence: "HIGH",
      warnings: [],
    },
    warnings: [],
    observationHistory: [],
    obligationMatches: [],
  };
}

function makeBankMetrics(monthlyOperating = 30_000_000, { loansIssued = 3_000_000, unclearIndiv = 1_500_000, cashOut = 500_000 } = {}) {
  const b = bank({ operating: Array(6).fill(monthlyOperating) });
  const m = (code, value) => ({
    code,
    version: b.version,
    value,
    unit: "RUB",
    status: "KNOWN",
    confidence: "HIGH",
    calculationBasis: "TEST",
    includedTransactionCount: 1,
    excludedTransactionCount: 0,
    periodFrom: b.period.from,
    periodTo: b.period.to,
    asOf: b.period.to,
    sourceIds: ["bank-1"],
    warnings: [],
  });
  b.lending = { loanIssuedAmount: m("BSM-LEND-001", loansIssued) };
  b.individualAndCash.unclearIndividualAmount = m("BSM-IND-002", unclearIndiv);
  b.individualAndCash.cashWithdrawalAmount = m("BSM-IND-003", cashOut);
  b.ownerOutflows = { dividendAmount: m("BSM-OWN-001", 0), ownerWithdrawalAmount: m("BSM-OWN-002", 0) };
  return b;
}

function makeUpstream(monthlyOperating = 30_000_000, finAnalysis = undefined) {
  const ctx = contextScenario({
    values: { BANK_TOP1: 0.2, BANK_IDENTITY_COVERAGE: 1, BANK_CONCENTRATION_COVERAGE: 1, BANK_TAX_TO_OPERATING_RATIO: 0.03 },
    caseValues: { financingPurpose: "WORKING_CAPITAL", requestedProduct: "CREDIT_LINE", requestedAmount: monthlyOperating * 1.5, requestedTermMonths: 24, urgency: "WITHIN_30_DAYS" },
  });
  const base = compose(ctx);
  const bm = makeBankMetrics(monthlyOperating);
  const debtCapacity = buildDebtCapacity({ ...base, bankMetrics: bm, financialAnalysis: finAnalysis });
  const productSelection = buildProductSelection({ ...base, bankMetrics: bm, debtCapacity });
  return { base, bm, debtCapacity, productSelection };
}

test("1. Financial analysis computes DPO, CCC, and working capital day RUB (with service-company fallback and honest UNKNOWN)", () => {
  const full = analyzeFinancialPeriod(makeSnapshot());
  assert.equal(Math.round(full.activity.dso.value), 60);
  assert.equal(Math.round(full.activity.dio.value), 50);
  assert.equal(Math.round(full.activity.dpo.value), 40);
  assert.equal(Math.round(full.activity.ccc.value), 70);
  assert.equal(Math.round(full.activity.dsoDayRub.value), 1_000_000);
  assert.equal(Math.round(full.activity.dioDayRub.value), 700_000);
  assert.equal(Math.round(full.activity.dpoDayRub.value), 700_000);
  assert.equal(full.activity.netWorkingCapitalLockedRub.value, 67_000_000);

  // Service company without inventories line 1210 still computes CCC = DSO - DPO (PARTIAL, no domino)
  const service = analyzeFinancialPeriod(makeSnapshot({ omitInventories: true }));
  assert.equal(service.activity.ccc.status, "PARTIAL");
  assert.equal(Math.round(service.activity.ccc.value), 20);
  assert.ok(service.activity.ccc.warnings.includes("CCC_SERVICE_COMPANY_NO_INVENTORIES"));

  // Missing payables -> DPO and CCC stay honestly UNKNOWN (never 0)
  const noPayables = analyzeFinancialPeriod(makeSnapshot({ omitPayables: true }));
  assert.equal(noPayables.activity.dpo.status, "UNKNOWN");
  assert.equal(noPayables.activity.dpo.value, null);
  assert.equal(noPayables.activity.ccc.status, "UNKNOWN");
  assert.equal(noPayables.activity.ccc.value, null);
  assert.equal(noPayables.activity.netWorkingCapitalLockedRub.value, null);
});

test("2. Financing Guide computes all 4 internal reserves (CCC, availableLimits, refinancing savings, liquidity leaks)", () => {
  const period = analyzeFinancialPeriod(makeSnapshot());
  const fin = { version: "2.0", mode: "SHADOW", sources: [], latestAnnual: period, history: [period], trends: [], quality: { annualHistoryYears: 1, interimPeriods: 0, warnings: [] } };
  const { bm, debtCapacity, productSelection } = makeUpstream(30_000_000, fin);
  const portfolio = makePortfolio({ availableLimit: 12_000_000, expensiveRate: 27.5, expensivePrincipal: 20_000_000 });

  const guide = buildFinancingGuide({
    asOfDate: "2026-07-01",
    financialAnalysis: fin,
    bankMetrics: bm,
    creditPortfolio: portfolio,
    debtCapacity,
    productSelection,
    requestedAmountRub: 45_000_000,
    requestedTermMonths: 24,
    requestedAnnualRatePct: 20,
  });

  assert.equal(guide.internalReserves.length, 4);
  const byKind = Object.fromEntries(guide.internalReserves.map((r) => [r.kind, r]));

  // CCC: 15% of 60d = 9d * 1M = 9M; 10% of 50d = 5d * 0.7M = 3.5M -> 12.5M
  assert.equal(byKind.CCC_WORKING_CAPITAL.amountRub, 12_500_000);
  assert.equal(byKind.CCC_WORKING_CAPITAL.estimatedCostAnnualRub, 0);

  // Available limits: 12M
  assert.equal(byKind.AVAILABLE_CREDIT_LIMITS.amountRub, 12_000_000);

  // Refinancing expensive debt: 27.5% vs 20% -> positive annual savings
  assert.ok((byKind.EXPENSIVE_DEBT_REFINANCING.annualSavingsRub ?? 0) > 1_000_000);
  assert.ok((byKind.EXPENSIVE_DEBT_REFINANCING.monthlyEffectRub ?? 0) > 80_000);

  // Liquidity leaks: 3M + 1.5M + 0.5M = 5M
  assert.equal(byKind.LIQUIDITY_LEAKS.amountRub, 5_000_000);
  assert.equal(guide.totalInternalReserveRub, 24_500_000);

  // Honest UNKNOWN when BFO & BKI are absent
  const noBfo = buildFinancingGuide({ asOfDate: "2026-07-01", bankMetrics: bm, debtCapacity, productSelection });
  const noBfoByKind = Object.fromEntries(noBfo.internalReserves.map((r) => [r.kind, r]));
  assert.equal(noBfoByKind.CCC_WORKING_CAPITAL.status, "UNKNOWN");
  assert.equal(noBfoByKind.CCC_WORKING_CAPITAL.amountRub, null);
  assert.equal(noBfoByKind.AVAILABLE_CREDIT_LIMITS.status, "UNKNOWN");
});

test("3. Internal vs External comparison puts cheapest internal funds first and scales from 20M to 800M+ RUB without caps", () => {
  for (const annualRev of [20_000_000, 800_000_000]) {
    const monthlyOp = annualRev / 12;
    const period = analyzeFinancialPeriod(
      makeSnapshot({
        revenue: annualRev,
        costOfSales: annualRev * 0.7,
        operatingProfit: annualRev * 0.15,
        receivables: (annualRev / 365) * 45,
        inventories: ((annualRev * 0.7) / 365) * 30,
        payables: ((annualRev * 0.7) / 365) * 25,
      }),
    );
    const fin = { version: "2.0", mode: "SHADOW", sources: [], latestAnnual: period, history: [period], trends: [], quality: { annualHistoryYears: 1, interimPeriods: 0, warnings: [] } };
    const { bm, debtCapacity, productSelection } = makeUpstream(monthlyOp, fin);
    const guide = buildFinancingGuide({
      asOfDate: "2026-07-01",
      financialAnalysis: fin,
      bankMetrics: bm,
      debtCapacity,
      productSelection,
      requestedAmountRub: annualRev * 0.15,
      requestedTermMonths: 24,
      requestedAnnualRatePct: 20,
    });
    assert.equal(guide.comparison[0].category, "INTERNAL");
    assert.equal(guide.comparison[0].annualCostRub, 0);
    const termLoan = guide.comparison.find((c) => c.productFamily === "TERM_LOAN");
    assert.ok(termLoan);
    assert.ok((termLoan.annualCostRub ?? 0) > (guide.comparison[0].annualCostRub ?? 0));
    if (annualRev === 800_000_000) {
      assert.ok((guide.totalInternalReserveRub ?? 0) > 10_000_000, "Large business reserve scales proportionally without artificial cap");
      assert.ok((termLoan.targetAmountRub ?? 0) === 120_000_000);
    }
  }
});

test("4. simulateFinancingWhatIf is monotonic in rate, revenue stress, and DSO reduction, and never emits -0", () => {
  const baseline = {
    defaultTargetAmountRub: 30_000_000,
    defaultAnnualRatePct: 20,
    defaultTermMonths: 24,
    dsoDayRub: 1_000_000,
    currentDsoDays: 45,
    monthlyCashFlowBasisRub: 4_000_000,
    existingMonthlyDebtServiceRub: 500_000,
    annualOperatingProfitRub: 48_000_000,
    existingAnnualInterestRub: 2_000_000,
    hasBfoMargin: true,
  };

  const base = simulateFinancingWhatIf(baseline, { requestedAmountRub: 30_000_000, annualRatePct: 20, termMonths: 24, dsoReductionDays: 0, revenueStressPct: 0 });
  const higherRate = simulateFinancingWhatIf(baseline, { requestedAmountRub: 30_000_000, annualRatePct: 28, termMonths: 24, dsoReductionDays: 0, revenueStressPct: 0 });
  const stressedRev = simulateFinancingWhatIf(baseline, { requestedAmountRub: 30_000_000, annualRatePct: 20, termMonths: 24, dsoReductionDays: 0, revenueStressPct: -25 });
  const withDso = simulateFinancingWhatIf(baseline, { requestedAmountRub: 30_000_000, annualRatePct: 20, termMonths: 24, dsoReductionDays: 10, revenueStressPct: 0 });

  assert.ok(higherRate.proFormaDscr < base.proFormaDscr, "Higher rate reduces pro-forma DSCR");
  assert.ok(stressedRev.proFormaDscr < base.proFormaDscr, "Negative revenue stress reduces pro-forma DSCR");
  assert.equal(withDso.releasedFromDsoRub, 10_000_000);
  assert.equal(withDso.netExternalNeedRub, 20_000_000);
  assert.ok(withDso.totalInterestRub < base.totalInterestRub, "DSO reduction reduces total interest");
  assert.ok(withDso.interestSavedByDsoRub > 0);
  assert.ok(withDso.proFormaDscr > base.proFormaDscr);

  const zeroCase = simulateFinancingWhatIf(baseline, { requestedAmountRub: 0, annualRatePct: 0, termMonths: 12, dsoReductionDays: 0, revenueStressPct: 0 });
  for (const val of Object.values(zeroCase)) {
    if (typeof val === "number") assert.ok(!Object.is(val, -0), "No -0 in What-If output");
  }
});

test("5. FREE entitlement never leaks financingGuide calculations and returns safe teaser instead", () => {
  const period = analyzeFinancialPeriod(makeSnapshot());
  const fin = { version: "2.0", mode: "SHADOW", sources: [], latestAnnual: period, history: [period], trends: [], quality: { annualHistoryYears: 1, interimPeriods: 0, warnings: [] } };
  const { base, bm, debtCapacity, productSelection } = makeUpstream(30_000_000, fin);
  const recommendationSet = buildRecommendations({ ...base, bankMetrics: bm, debtCapacity, productSelection });
  const actionPlan = buildActionPlan({ ...base, bankMetrics: bm, debtCapacity, productSelection, recommendationSet });
  const explainability = buildExplainability({ ...base, bankMetrics: bm, debtCapacity, productSelection, recommendationSet, actionPlan, sourceReceipts: [] });
  const guide = buildFinancingGuide({ asOfDate: "2026-07-01", financialAnalysis: fin, bankMetrics: bm, debtCapacity, productSelection });

  const company = { name: "ООО Тест", inn: base.riskAssessment.companyInn };
  const reportInput = { ...base, debtCapacity, productSelection, recommendationSet, actionPlan, explainability, company };
  const freeRaw = buildClientReportModel(reportInput, { entitlement: "FREE", mode: "SAVED_ANALYSIS" });
  freeRaw.financingGuide = guide; // simulate accidental attach
  const fullRaw = buildClientReportModel(reportInput, { entitlement: "FULL", mode: "SAVED_ANALYSIS" });

  const canonicalResult = {
    company,
    financingGuide: guide,
    creditPortfolio: { ...makePortfolio(), obligations: [] },
    riskAssessment: base.riskAssessment,
    contextAssessment: base.contextAssessment,
    prescoreIndex: base.prescoreIndex,
    financingReadiness: base.financingReadiness,
    creditAssessment: base.creditAssessment,
    debtCapacity,
    productSelection,
    recommendationSet,
    actionPlan,
    explainability,
    financialAnalysis: fin,
    reconciliation: buildReconciliation({ companyInn: company.inn, asOfDate: base.asOfDate, financialAnalysis: fin }),
    asOfDate: base.asOfDate,
    version: "PRESCORE-CANONICAL-WIRING-1.4.0",
    analysisId: "a-1",
    inputFingerprint: "fp-1",
    sourceObservations: [],
    model: fullRaw,
  };

  const freePublic = publicCanonicalModel(freeRaw, canonicalResult);
  assert.equal(freePublic.financingGuide, undefined, "FREE must never expose financingGuide");
  assert.equal(freePublic.financingGuideTeaser?.locked, true);

  const fullPublic = publicCanonicalModel(fullRaw, canonicalResult);
  assert.ok(fullPublic.financingGuide);
  assert.equal(fullPublic.financingGuideTeaser, undefined);
});

test("6. Client-facing strings in FinancingGuide and What-If contain zero raw internal/risk codes", () => {
  const period = analyzeFinancialPeriod(makeSnapshot());
  const fin = { version: "2.0", mode: "SHADOW", sources: [], latestAnnual: period, history: [period], trends: [], quality: { annualHistoryYears: 1, interimPeriods: 0, warnings: [] } };
  const { bm, debtCapacity, productSelection } = makeUpstream(30_000_000, fin);
  const guide = buildFinancingGuide({
    asOfDate: "2026-07-01",
    financialAnalysis: fin,
    bankMetrics: bm,
    creditPortfolio: makePortfolio(),
    debtCapacity,
    productSelection,
  });
  const sim = simulateFinancingWhatIf(guide.whatIfBaseline, { requestedAmountRub: 20_000_000, annualRatePct: 20, termMonths: 24, dsoReductionDays: 5, revenueStressPct: -10 });

  const texts = [
    guide.targetAmountNoteRu,
    ...guide.internalReserves.flatMap((r) => [r.titleRu, r.summaryRu, r.formulaRu, ...r.assumptionsRu, ...r.sourceLabelsRu]),
    ...guide.comparison.flatMap((c) => [c.titleRu, c.reasonRu, c.keyConditionRu]),
    sim.explanationRu,
  ];
  const forbidden = /\b(?:RISK-[A-Z0-9-]+|BANK_[A-Z0-9_]+|INTERNAL_[A-Z0-9_]+|FSM-[A-Z0-9-]+)\b/;
  for (const t of texts) {
    assert.ok(!forbidden.test(t), `Unexpected raw technical code in client text: ${t}`);
  }
});
