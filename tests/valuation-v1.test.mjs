import assert from "node:assert/strict";
import test from "node:test";
import {
  buildBusinessValuation,
  resolveOkvedMultipleProfile,
  simulateValuationWhatIf,
  VALUATION_DISCLAIMER_RU,
} from "../lib/credit-engine/production/valuation.ts";
import { publicCanonicalModel } from "../lib/credit-engine/production/public-model.ts";
import { CANONICAL_WIRING_VERSION } from "../lib/credit-engine/production/orchestrator.ts";

function finVal(value) {
  return {
    value,
    status: value === null ? "UNKNOWN" : "KNOWN",
    confidence: value === null ? "UNKNOWN" : "HIGH",
    origin: "REPORTED",
    sourceId: "bfo-1",
    sourceType: "BFO",
    warnings: [],
  };
}

function makeFinancialAnalysis({
  revenue = 120_000_000,
  operatingProfit = 24_000_000,
  ltDebt = 15_000_000,
  stDebt = 5_000_000,
  cash = 8_000_000,
  netAssets3600 = 30_000_000,
  equity1300 = 28_000_000,
  dsoDayRub = 330_000,
  kind = "ANNUAL",
  monthsCovered = 12,
} = {}) {
  const period = {
    snapshot: {
      snapshotId: "snap-1",
      version: "2.0",
      companyInn: "7701234567",
      sourceId: "bfo-1",
      sourceType: "BFO",
      source: {
        sourceId: "bfo-1",
        sourceType: "BFO",
        companyInn: "7701234567",
        status: "READY",
        receivedAt: "2026-03-31",
        periodFrom: "2025-01-01",
        periodTo: "2025-12-31",
      },
      accountingStandard: "RAS",
      currency: "RUB",
      confirmedScale: 1000,
      period: {
        kind,
        from: "2025-01-01",
        to: "2025-12-31",
        asOf: "2025-12-31",
        year: 2025,
        monthsCovered,
        flowPeriodType: kind === "ANNUAL" ? "FULL_YEAR" : "CUMULATIVE_YTD",
        confidence: "HIGH",
      },
      balance: {
        ASSETS_TOTAL: finVal(100_000_000),
        NON_CURRENT_ASSETS: finVal(40_000_000),
        INTANGIBLE_ASSETS: finVal(null),
        FIXED_ASSETS: finVal(40_000_000),
        CURRENT_ASSETS: finVal(60_000_000),
        INVENTORIES: finVal(15_000_000),
        INPUT_VAT: finVal(null),
        RECEIVABLES: finVal(30_000_000),
        SHORT_TERM_FIN_INVESTMENTS: finVal(null),
        CASH: finVal(cash),
        OTHER_CURRENT_ASSETS: finVal(null),
        EQUITY: finVal(equity1300),
        RETAINED_EARNINGS: finVal(equity1300),
        LONG_TERM_LIABILITIES: finVal(ltDebt),
        LONG_TERM_BORROWINGS: finVal(ltDebt),
        SHORT_TERM_LIABILITIES: finVal(stDebt + 10_000_000),
        SHORT_TERM_BORROWINGS: finVal(stDebt),
        PAYABLES: finVal(10_000_000),
        OTHER_SHORT_TERM_LIABILITIES: finVal(null),
        BALANCE_TOTAL: finVal(100_000_000),
      },
      income: {
        REVENUE: finVal(revenue),
        COST_OF_SALES: finVal(revenue - operatingProfit),
        GROSS_PROFIT: finVal(operatingProfit),
        SELLING_EXPENSES: finVal(null),
        ADMIN_EXPENSES: finVal(null),
        OPERATING_PROFIT: finVal(operatingProfit),
        INTEREST_INCOME: finVal(null),
        INTEREST_EXPENSE: finVal(1_000_000),
        OTHER_INCOME: finVal(null),
        OTHER_EXPENSES: finVal(null),
        PROFIT_BEFORE_TAX: finVal(operatingProfit - 1_000_000),
        INCOME_TAX_EXPENSE: finVal(null),
        NET_PROFIT: finVal(Math.round((operatingProfit - 1_000_000) * 0.8)),
      },
      reportedNetAssets: finVal(netAssets3600),
      equityNetAssetsProxy: finVal(equity1300),
      quality: { parserConfidence: 1, completeness: 1, warnings: [] },
    },
    activity: {
      dsoDayRub: {
        code: "DSO_DAY_RUB",
        version: "1",
        value: dsoDayRub,
        unit: "RUB",
        status: dsoDayRub !== null ? "KNOWN" : "UNKNOWN",
        confidence: "HIGH",
        origin: "DERIVED",
        periodFrom: "2025-01-01",
        periodTo: "2025-12-31",
        asOf: "2025-12-31",
        calculationBasis: "receivables/365",
        dependencies: [],
        sourceIds: ["bfo-1"],
        warnings: [],
      },
    },
  };
  return {
    version: "2.0",
    mode: "SHADOW",
    sources: [],
    latestAnnual: kind === "ANNUAL" ? period : undefined,
    latestInterim: kind === "INTERIM" ? period : undefined,
    history: [period],
    trends: [],
    quality: { annualHistoryYears: kind === "ANNUAL" ? 1 : 0, interimPeriods: kind === "INTERIM" ? 1 : 0, warnings: [] },
  };
}

function makeBankMetrics({ fullMonths = 6, monthlyOpAvg = 10_000_000, top1Share = 0.2, endingBalance = 5_000_000 } = {}) {
  return {
    period: { fullMonths },
    operating: {
      fullMonthOperatingAverage: { value: monthlyOpAvg, status: "KNOWN", confidence: "HIGH" },
    },
    liquidity: {
      endingBalance: { value: endingBalance, status: "KNOWN", confidence: "HIGH" },
    },
    customers: {
      directCustomerTop1: { value: top1Share, status: "KNOWN", confidence: "HIGH" },
    },
  };
}

test("1. OKVED sector lookup maps IT, wholesale, manufacturing, and falls back to DEFAULT", () => {
  const it = resolveOkvedMultipleProfile("62.01", "Разработка компьютерного ПО");
  assert.equal(it.sectorCode, "IT_SOFTWARE");
  assert.equal(it.matchedByOkved, true);
  assert.equal(it.evToEbitda.base, 5.5);

  const wholesale = resolveOkvedMultipleProfile("46.90", "Торговля оптовая неспециализированная");
  assert.equal(wholesale.sectorCode, "WHOLESALE_TRADE");
  assert.equal(wholesale.evToEbitda.base, 3.5);

  const mfg = resolveOkvedMultipleProfile("25.11", "Производство строительных металлоконструкций");
  assert.equal(mfg.sectorCode, "MANUFACTURING");
  assert.equal(mfg.evToEbitda.base, 4.0);

  const unknown = resolveOkvedMultipleProfile(null, null);
  assert.equal(unknown.sectorCode, "DEFAULT");
  assert.equal(unknown.matchedByOkved, false);
});

test("2. EV, Net Debt, Equity Value & assetFloor work accurately for both 30M and 1.2B RUB companies without ceilings", () => {
  const small = buildBusinessValuation({
    asOfDate: "2026-04-01",
    okvedCode: "46.90",
    financialAnalysis: makeFinancialAnalysis({
      revenue: 30_000_000,
      operatingProfit: 5_000_000,
      ltDebt: 2_000_000,
      stDebt: 1_000_000,
      cash: 1_000_000,
      netAssets3600: 6_000_000,
    }),
  });
  assert.equal(small.status, "AVAILABLE");
  assert.equal(small.basisMethod, "EV_EBITDA");
  assert.equal(small.netDebtRub, 2_000_000);
  assert.equal(small.assetFloor.source, "NET_ASSETS_3600");
  assert.equal(small.assetFloor.valueRub, 6_000_000);
  assert.ok((small.equityValue.baseRub ?? 0) > 10_000_000);

  const large = buildBusinessValuation({
    asOfDate: "2026-04-01",
    okvedCode: "25.11",
    financialAnalysis: makeFinancialAnalysis({
      revenue: 1_200_000_000,
      operatingProfit: 240_000_000,
      ltDebt: 150_000_000,
      stDebt: 50_000_000,
      cash: 80_000_000,
      netAssets3600: 350_000_000,
    }),
  });
  assert.equal(large.status, "AVAILABLE");
  assert.equal(large.netDebtRub, 120_000_000);
  // 240M * 4.0x (plus quality premium 10% = 4.4x -> EV 1,056M - 120M = 936M)
  assert.ok((large.enterpriseValue.baseRub ?? 0) >= 960_000_000);
  assert.ok((large.equityValue.baseRub ?? 0) >= 840_000_000);
  assert.equal(large.stakeTable.length, 4);
  assert.equal(large.stakeTable.find((r) => r.stakePct === 100)?.baseRub, large.headlineValuationRange.baseRub);
});

test("3. Atlas risk discounts (top-1 concentration + compliance) reduce multiple & impactRub; quality adds premium", () => {
  const clean = buildBusinessValuation({
    asOfDate: "2026-04-01",
    okvedCode: "62.01",
    financialAnalysis: makeFinancialAnalysis({ revenue: 100_000_000, operatingProfit: 25_000_000 }),
    bankMetrics: makeBankMetrics({ top1Share: 0.15 }),
    prescoreIndex: { value: 820 },
    riskAssessment: { findings: [] },
  });
  assert.ok(clean.totalAdjustmentPct > 0);
  assert.ok(clean.adjustments.some((a) => a.key === "QUALITY_PREMIUM" && a.direction === "PREMIUM" && a.impactRub > 0));

  const risky = buildBusinessValuation({
    asOfDate: "2026-04-01",
    okvedCode: "62.01",
    financialAnalysis: makeFinancialAnalysis({ revenue: 100_000_000, operatingProfit: 25_000_000 }),
    bankMetrics: makeBankMetrics({ top1Share: 0.62 }),
    riskAssessment: {
      findings: [{ code: "COMPLIANCE_LOW_TAX", domain: "COMPLIANCE", severity: "HIGH" }],
    },
  });
  assert.ok(risky.totalAdjustmentPct < 0);
  assert.ok(risky.adjustedMultiple.base < clean.adjustedMultiple.base);
  assert.ok((risky.equityValue.baseRub ?? 0) < (clean.equityValue.baseRub ?? 0));
  const top1Adj = risky.adjustments.find((a) => a.key === "TOP_CLIENT_CONCENTRATION");
  const compAdj = risky.adjustments.find((a) => a.key === "COMPLIANCE_RISK");
  assert.ok(top1Adj && top1Adj.impactRub < 0);
  assert.ok(compAdj && compAdj.impactRub < 0);
});

test("4. Honest CASHFLOW_PROXY without BFO and INSUFFICIENT_DATA when empty", () => {
  const proxy = buildBusinessValuation({
    asOfDate: "2026-04-01",
    okvedCode: "46.90",
    bankMetrics: makeBankMetrics({ fullMonths: 6, monthlyOpAvg: 12_000_000 }),
  });
  assert.equal(proxy.status, "CASHFLOW_PROXY");
  assert.equal(proxy.confidence, "LIMITED");
  assert.ok((proxy.enterpriseValue.baseRub ?? 0) > 0);

  const empty = buildBusinessValuation({ asOfDate: "2026-04-01" });
  assert.equal(empty.status, "INSUFFICIENT_DATA");
  assert.equal(empty.equityValue.baseRub, null);
  assert.equal(empty.enterpriseValue.baseRub, null);
});

test("5. simulateValuationWhatIf is strictly monotone for margin, DSO, and risk removal, with no -0", () => {
  const val = buildBusinessValuation({
    asOfDate: "2026-04-01",
    okvedCode: "46.90",
    financialAnalysis: makeFinancialAnalysis({ revenue: 200_000_000, operatingProfit: 20_000_000, dsoDayRub: 500_000 }),
    bankMetrics: makeBankMetrics({ top1Share: 0.58 }),
    riskAssessment: {
      findings: [{ code: "COMPLIANCE_LOW_TAX", domain: "COMPLIANCE", severity: "HIGH" }],
    },
  });

  const base = simulateValuationWhatIf(val.whatIfBaseline, { stakePct: 25 });
  assert.equal(base.available, true);
  assert.equal(base.deltaEquityRub, 0);
  assert.equal(Object.is(base.deltaEquityRub, -0), false);

  const betterMargin = simulateValuationWhatIf(val.whatIfBaseline, { ebitdaMarginDeltaPp: 5, stakePct: 25 });
  assert.ok((betterMargin.simulatedEquityBaseRub ?? 0) > (base.simulatedEquityBaseRub ?? 0));
  assert.ok((betterMargin.simulatedStakeRub ?? 0) > (base.simulatedStakeRub ?? 0));

  const lowerDso = simulateValuationWhatIf(val.whatIfBaseline, { dsoReductionDays: 15, stakePct: 25 });
  assert.equal(lowerDso.cashFreedFromDsoRub, 7_500_000);
  assert.ok((lowerDso.simulatedEquityBaseRub ?? 0) > (base.simulatedEquityBaseRub ?? 0));

  const fixedRisks = simulateValuationWhatIf(val.whatIfBaseline, {
    reduceTopClientRisk: true,
    fixComplianceRisk: true,
    stakePct: 25,
  });
  assert.ok(fixedRisks.simulatedMultiple > base.currentMultiple);
  assert.ok((fixedRisks.simulatedEquityBaseRub ?? 0) > (base.simulatedEquityBaseRub ?? 0));
  assert.ok(fixedRisks.drivers.length >= 2);
});

test("6. FREE vs FULL isolation strips businessValuation in FREE and exposes it in FULL", async () => {
  const { buildCanonicalCreditAnalysis } = await import("../lib/credit-engine/production/orchestrator.ts");
  const { buildClientReportModel } = await import("../lib/credit-engine/client-report/adapter.ts");
  const { analyzeBankStatements } = await import("../lib/prescore.ts");
  const { statementFixture } = await import("./fixtures/block1-statements.mjs");
  const { bank: fullBank } = await import("./fixtures/debt-capacity/builders.mjs");
  const { profile, snapshot, source, inn, date } = await import("./fixtures/credit-lab/builders.mjs");

  const first = statementFixture({ inn, periodFrom: "01.06.2026", periodTo: "30.06.2026", transactionDate: "01.06.2026" });
  const last = statementFixture({ inn, periodFrom: "01.06.2026", periodTo: "30.06.2026", transactionDate: "30.06.2026", number: "2" });
  const analysis = analyzeBankStatements([
    { text: first.replace("КонецФайла", last.slice(last.indexOf("СекцияДокумент"))), fileName: "val-e2e.txt" },
  ]);
  analysis.id = "an-val-e2e-1";
  analysis.periodFrom = "2025-07-01";
  analysis.periodTo = date;
  analysis.metricsV2 = fullBank();
  analysis.sourceManifest.bankStatements = [source("BANK_STATEMENT", { sourceId: "cap-bank", periodFrom: "2025-07-01", periodTo: date })];
  const snap = snapshot();
  analysis.sourceManifest.bfo = snap.source;
  analysis.financialStatementsV2 = [snap];

  const companyProfile = profile();
  companyProfile.company.okvedCode = "62.01";
  companyProfile.company.okved = "Разработка компьютерного программного обеспечения";

  const canonical = buildCanonicalCreditAnalysis({ analysis, companyProfile });
  assert.equal(canonical.version, "PRESCORE-CANONICAL-WIRING-1.5.0");
  assert.equal(CANONICAL_WIRING_VERSION, "PRESCORE-CANONICAL-WIRING-1.5.0");
  assert.equal(canonical.businessValuation.status, "AVAILABLE");
  assert.equal(canonical.businessValuation.sector.sectorCode, "IT_SOFTWARE");

  const fullReport = publicCanonicalModel(canonical.model, canonical);
  assert.ok(fullReport.businessValuation);
  assert.equal(
    fullReport.businessValuation.headlineValuationRange.baseRub,
    canonical.businessValuation.headlineValuationRange.baseRub,
  );

  const freeBase = buildClientReportModel(
    { ...canonical, company: { name: analysis.companyName, inn: analysis.companyInn } },
    { entitlement: "FREE", mode: "SAVED_ANALYSIS" },
  );
  const freeReport = publicCanonicalModel(freeBase, canonical);
  assert.equal(freeReport.businessValuation, undefined);
});

test("7. 135-FZ legal disclaimer is present and user-facing Russian texts contain zero raw technical codes", () => {
  const val = buildBusinessValuation({
    asOfDate: "2026-04-01",
    okvedCode: "46.90",
    financialAnalysis: makeFinancialAnalysis(),
    bankMetrics: makeBankMetrics({ top1Share: 0.55 }),
    riskAssessment: {
      findings: [{ code: "COMPLIANCE_TRANSIT", domain: "COMPLIANCE", severity: "MEDIUM" }],
    },
  });
  assert.equal(val.disclaimerRu, VALUATION_DISCLAIMER_RU);
  assert.match(val.disclaimerRu, /135-ФЗ/);

  const texts = [
    val.statusLabelRu,
    val.confidenceLabelRu,
    val.basisLabelRu,
    val.netDebtSourceRu,
    val.assetFloor.sourceLabelRu,
    ...val.adjustments.map((a) => a.labelRu),
    ...val.evidenceNotesRu,
  ];
  for (const t of texts) {
    assert.doesNotMatch(t, /\b(?:RISK-|BANK_|CASHFLOW_PROXY|ASSET_FLOOR_ONLY|INSUFFICIENT_DATA)\b/, `Raw code leaked: ${t}`);
  }
});
