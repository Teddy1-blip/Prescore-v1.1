import assert from "node:assert/strict";
import test from "node:test";
import { validateTemplateRegistry, renderTemplateText, EXPLANATION_TEMPLATE_REGISTRY } from "../lib/credit-engine/explainability/templates.ts";
import { buildDebtCapacity } from "../lib/credit-engine/debt-capacity/engine.ts";
import { buildBankStatementMetricsV2 } from "../lib/credit-engine/metrics/engine.ts";
import { evaluateRiskFacts } from "../lib/credit-engine/risk/engine.ts";
import { normalizeSnapshot } from "../lib/credit-engine/financial-analysis/normalizer.ts";
import { buildFinancialAnalysis } from "../lib/credit-engine/financial-analysis/engine.ts";
import { parseFinancingRequest } from "../lib/workspace/financing-request.ts";
import { baseline as dcBaseline } from "./fixtures/debt-capacity/builders.mjs";

const INN = "7701234567";
const AS_OF = "2026-06-30";

function makeFinancialAnalysis({ revenue, operatingProfit, interestExpense = 0, netProfit = operatingProfit }) {
  const snapshot = normalizeSnapshot({
    source: { sourceId: "bfo-v3", sourceType: "BFO", companyInn: INN, receivedAt: "2026-04-01", status: "READY", warnings: [], confidence: 95 },
    period: { kind: "ANNUAL", from: "2025-01-01", to: "2025-12-31", asOf: "2025-12-31", year: 2025, monthsCovered: 12, flowPeriodType: "ANNUAL", confidence: "HIGH" },
    scale: 1,
    rawLines: {
      "1600": 50_000_000,
      "1700": 50_000_000,
      "1200": 30_000_000,
      "1210": 5_000_000,
      "1230": 15_000_000,
      "1250": 10_000_000,
      "1300": 20_000_000,
      "1400": 10_000_000,
      "1410": 10_000_000,
      "1500": 20_000_000,
      "1510": 5_000_000,
      "1520": 15_000_000,
      "2110": revenue,
      "2200": operatingProfit,
      "2330": interestExpense,
      "2400": netProfit,
    },
  });
  return buildFinancialAnalysis([snapshot]);
}

test("1. Safe dynamic placeholders validate and render in explainability/templates.ts, rejecting unresolved ones", () => {
  const validClone = structuredClone(EXPLANATION_TEMPLATE_REGISTRY);
  validClone.templates[0].allowedPlaceholders = ["amountRub", "ratePct"];
  validClone.templates[0].whatObservedTemplateRu = "Лимит {{amountRub}} при ставке {{ratePct}}.";
  assert.doesNotThrow(() => validateTemplateRegistry(validClone));

  const rendered = renderTemplateText(validClone.templates[0], { amountRub: "15 000 000 ₽", ratePct: "22%" });
  assert.equal(rendered, "Лимит 15 000 000 ₽ при ставке 22%.");

  assert.throws(
    () => renderTemplateText(validClone.templates[0], { amountRub: "15 000 000 ₽" }),
    /UNRESOLVED_PLACEHOLDER:ratePct/,
  );

  const undeclaredClone = structuredClone(EXPLANATION_TEMPLATE_REGISTRY);
  undeclaredClone.templates[0].allowedPlaceholders = [];
  undeclaredClone.templates[0].whatObservedTemplateRu = "Необъявленный {{secret}}.";
  assert.throws(() => validateTemplateRegistry(undeclaredClone), /UNSUPPORTED_PLACEHOLDER/);
});

test("2. Debt Capacity calculates at exact 3 full active months without BKI and without daily balances", () => {
  const input = dcBaseline({ operating: Array(3).fill(1_000_000), debt: Array(3).fill(0) });
  delete input.creditPortfolio;
  // Remove daily balance availability to confirm no daily-balance lock.
  input.bankMetrics.liquidity.averageDailyBalance.value = null;
  input.bankMetrics.liquidity.averageDailyBalance.status = "UNKNOWN";
  input.bankMetrics.liquidity.averageDailyBalance.confidence = "UNKNOWN";

  const cap = buildDebtCapacity(input);
  assert.equal(cap.operatingBasis.fullMonthCount, 3);
  assert.equal(cap.status, "PARTIAL");
  assert.ok(cap.headlineCapacity.monthlyIncrementalDebtServiceCapacity.prudential > 0);
  assert.ok(cap.headlineCapacity.monthlyIncrementalDebtServiceCapacity.maximumPolicy > 0);
  assert.ok(cap.warnings.includes("PROVISIONAL_SHORT_BANK_HISTORY"));
  assert.ok(cap.warnings.includes("CAPACITY_WITHOUT_BFO_MARGIN"));
});

test("3. Dual ceiling caps low-margin company by BFO profitability, allows high-margin turnover ceiling, and handles negative profit", () => {
  // Monthly bank operating receipts = 10,000,000 RUB (120M annual).
  // Turnover ceiling: prudential = 2,000,000/mo, max = 2,500,000/mo.
  const lowMarginInput = dcBaseline({ operating: Array(12).fill(10_000_000), debt: Array(12).fill(0) });
  // 3% operating margin => 3,600,000/yr => 300,000/mo operating profit.
  // Profitability ceiling: prudential = 50% * 300k = 150,000/mo, max = 65% * 300k = 195,000/mo.
  lowMarginInput.financialAnalysis = makeFinancialAnalysis({ revenue: 120_000_000, operatingProfit: 3_600_000, interestExpense: 100_000 });
  const lowMarginCap = buildDebtCapacity(lowMarginInput);
  assert.equal(lowMarginCap.dualCeiling.bindingCeiling, "PROFITABILITY");
  assert.equal(lowMarginCap.headlineCapacity.monthlyIncrementalDebtServiceCapacity.prudential, 150_000);
  assert.equal(lowMarginCap.headlineCapacity.monthlyIncrementalDebtServiceCapacity.maximumPolicy, 195_000);
  assert.ok(lowMarginCap.dualCeiling.warnings.includes("PROFITABILITY_CEILING_BINDS_BELOW_TURNOVER"));

  // High-margin company (50% margin => 60M/yr => 5M/mo => 2.5M prudential profit ceiling > 2M turnover ceiling).
  const highMarginInput = dcBaseline({ operating: Array(12).fill(10_000_000), debt: Array(12).fill(0) });
  highMarginInput.financialAnalysis = makeFinancialAnalysis({ revenue: 120_000_000, operatingProfit: 60_000_000, interestExpense: 500_000 });
  const highMarginCap = buildDebtCapacity(highMarginInput);
  assert.equal(highMarginCap.dualCeiling.bindingCeiling, "TURNOVER");
  assert.equal(highMarginCap.headlineCapacity.monthlyIncrementalDebtServiceCapacity.prudential, 2_000_000);

  // Negative operating profit => capped conservatively at 0.
  const lossInput = dcBaseline({ operating: Array(12).fill(10_000_000), debt: Array(12).fill(0) });
  lossInput.financialAnalysis = makeFinancialAnalysis({ revenue: 120_000_000, operatingProfit: -2_400_000, interestExpense: 100_000 });
  const lossCap = buildDebtCapacity(lossInput);
  assert.equal(lossCap.dualCeiling.bindingCeiling, "NEGATIVE_PROFITABILITY");
  assert.equal(lossCap.headlineCapacity.monthlyIncrementalDebtServiceCapacity.prudential, 0);
  assert.equal(lossCap.headlineCapacity.monthlyIncrementalDebtServiceCapacity.maximumPolicy, 0);
  assert.ok(lossCap.dualCeiling.warnings.includes("NEGATIVE_OPERATING_PROFIT_CAPS_CAPACITY"));
});

test("4. Pro-forma DSCR/ICR and rate stress-test (+0 / +200 / +400 bps) strictly decrease max principal as rate rises", () => {
  const input = dcBaseline({ operating: Array(12).fill(10_000_000), debt: Array(12).fill(200_000) });
  input.financialAnalysis = makeFinancialAnalysis({ revenue: 120_000_000, operatingProfit: 36_000_000, interestExpense: 1_200_000 });
  const cap = buildDebtCapacity(input);

  assert.equal(cap.coverageRatios.proFormaDscr.status, "KNOWN");
  assert.ok(cap.coverageRatios.proFormaDscr.prudential > 1);
  assert.equal(cap.coverageRatios.proFormaIcr.status, "KNOWN");
  assert.ok(cap.coverageRatios.proFormaIcr.value > 1);

  assert.equal(cap.rateStressTest.scenarios.length, 3);
  const [base, plus200, plus400] = cap.rateStressTest.scenarios;
  assert.equal(base.label, "BASE");
  assert.equal(plus200.shockBps, 200);
  assert.equal(plus400.shockBps, 400);
  assert.ok(base.maxPrincipalPrudential > plus200.maxPrincipalPrudential);
  assert.ok(plus200.maxPrincipalPrudential > plus400.maxPrincipalPrudential);
  assert.ok(base.maxPrincipalMaximumPolicy > plus200.maxPrincipalMaximumPolicy);
  assert.ok(plus200.maxPrincipalMaximumPolicy > plus400.maxPrincipalMaximumPolicy);
  assert.ok(base.proFormaDscrPrudential >= plus200.proFormaDscrPrudential);
  assert.ok(plus200.proFormaDscrPrudential >= plus400.proFormaDscrPrudential);
});

test("5. Compliance risk rules fire for low tax burden (<0.9% HIGH, 1.2% MEDIUM, >=2% clean) and transit index (UNKNOWN when empty)", () => {
  const mkFact = (code, value, domain = "COMPLIANCE") => ({
    factId: `f-${code}-${value}`,
    semanticCode: code,
    domain,
    companyInn: INN,
    value,
    unit: typeof value === "boolean" ? "BOOLEAN" : "RATIO",
    status: "KNOWN",
    confidence: "HIGH",
    period: { from: "2026-01-01", to: AS_OF, asOf: AS_OF },
    origin: "DERIVED",
    sourceTypes: ["BANK_STATEMENT"],
    sourceIds: ["s-1"],
    evidence: [{ evidenceId: `ev-${code}`, sourceId: "s-1", sourceType: "BANK_STATEMENT", metricCode: null, factCode: code, portfolioObligationId: null, reconciliationFindingId: null, value, unit: typeof value === "boolean" ? "BOOLEAN" : "RATIO", periodFrom: "2026-01-01", periodTo: AS_OF, asOf: AS_OF, confidence: "HIGH", calculationBasis: code }],
    calculationBasis: code,
    warnings: [],
  });

  const highRisk = evaluateRiskFacts({
    companyInn: INN,
    asOfDate: AS_OF,
    facts: [mkFact("BANK_COVERAGE_ADEQUATE", true, "DATA_QUALITY"), mkFact("BANK_TAX_TO_OPERATING_RATIO", 0.005), mkFact("BANK_TRANSIT_INDEX", 0.95)],
  });
  const taxHigh = highRisk.findings.find(f => f.code === "RISK-COMP-LOW-TAX-BURDEN");
  const transitHigh = highRisk.findings.find(f => f.code === "RISK-COMP-TRANSIT-OPERATIONS");
  assert.equal(taxHigh?.severity, "HIGH");
  assert.equal(taxHigh?.domain, "COMPLIANCE");
  assert.equal(transitHigh?.severity, "HIGH");

  const mediumRisk = evaluateRiskFacts({
    companyInn: INN,
    asOfDate: AS_OF,
    facts: [mkFact("BANK_COVERAGE_ADEQUATE", true, "DATA_QUALITY"), mkFact("BANK_TAX_TO_OPERATING_RATIO", 0.012), mkFact("BANK_TRANSIT_INDEX", 0.88)],
  });
  assert.equal(mediumRisk.findings.find(f => f.code === "RISK-COMP-LOW-TAX-BURDEN")?.severity, "MEDIUM");
  assert.equal(mediumRisk.findings.find(f => f.code === "RISK-COMP-TRANSIT-OPERATIONS")?.severity, "MEDIUM");

  const clean = evaluateRiskFacts({
    companyInn: INN,
    asOfDate: AS_OF,
    facts: [mkFact("BANK_COVERAGE_ADEQUATE", true, "DATA_QUALITY"), mkFact("BANK_TAX_TO_OPERATING_RATIO", 0.025), mkFact("BANK_TRANSIT_INDEX", 0.95)],
  });
  assert.equal(clean.findings.find(f => f.code === "RISK-COMP-LOW-TAX-BURDEN"), undefined);
  assert.equal(clean.findings.find(f => f.code === "RISK-COMP-TRANSIT-OPERATIONS"), undefined);

  // Empty transactions => transitIndex is UNKNOWN / null (never 0).
  const { metricsV2: emptyMetrics } = buildBankStatementMetricsV2({
    transactions: [],
    periodFrom: "2026-01-01",
    periodTo: "2026-03-31",
    sources: [],
    calendarCoverage: [],
  });
  assert.equal(emptyMetrics.compliance.transitIndex.status, "UNKNOWN");
  assert.equal(emptyMetrics.compliance.transitIndex.value, null);
});

test("6. Collateral separates unsecuredCapacity vs securedCapacity with LTV discount and DSCR cash-flow cap", () => {
  const input = dcBaseline({ operating: Array(12).fill(10_000_000), debt: Array(12).fill(0) });
  input.collateralProfile = { marketValue: 20_000_000, assetType: "REAL_ESTATE" };
  const cap = buildDebtCapacity(input);

  assert.equal(cap.securedCapacity.available, true);
  assert.equal(cap.securedCapacity.appliedLtv, 0.7);
  assert.equal(cap.securedCapacity.collateralDiscountedValue, 14_000_000);
  assert.ok(cap.securedCapacity.maxPrincipalMaximumPolicy <= 14_000_000);
  assert.ok(cap.securedCapacity.maxPrincipalMaximumPolicy > 0);
  assert.ok(cap.unsecuredCapacity.maxPrincipalPrudential > 0);

  // Zero cash flow / negative profit must cap secured capacity at 0 (no infinite collateral limit).
  const zeroCfInput = dcBaseline({ operating: Array(12).fill(10_000_000), debt: Array(12).fill(2_600_000) });
  zeroCfInput.collateralProfile = { marketValue: 500_000_000, assetType: "REAL_ESTATE" };
  const zeroCfCap = buildDebtCapacity(zeroCfInput);
  assert.equal(zeroCfCap.securedCapacity.bindingConstraint, "ZERO_CASH_FLOW");
  assert.equal(zeroCfCap.securedCapacity.maxPrincipalMaximumPolicy, 0);
});

test("7. Group context adds SELF_DECLARED_UNVERIFIED adjustment without mutating single-INN capacity and parses via financingRequest", () => {
  const baseInput = dcBaseline({ operating: Array(12).fill(10_000_000), debt: Array(12).fill(0) });
  const baseCap = buildDebtCapacity(baseInput);

  const groupInput = dcBaseline({ operating: Array(12).fill(10_000_000), debt: Array(12).fill(0) });
  groupInput.groupContext = {
    entityCount: 4,
    totalGroupRevenue: 600_000_000,
    totalGroupEbitda: 96_000_000,
    otherEntitiesDebt: 40_000_000,
  };
  const groupCap = buildDebtCapacity(groupInput);

  assert.deepEqual(
    groupCap.headlineCapacity.monthlyIncrementalDebtServiceCapacity,
    baseCap.headlineCapacity.monthlyIncrementalDebtServiceCapacity,
  );
  assert.equal(groupCap.groupContextAdjustment?.verificationStatus, "SELF_DECLARED_UNVERIFIED");
  assert.equal(groupCap.groupContextAdjustment?.entityCount, 4);
  assert.equal(groupCap.groupContextAdjustment?.indicativeMonthlyGroupEbitda, 8_000_000);
  assert.ok(groupCap.groupContextAdjustment?.warnings.includes("GROUP_CONTEXT_SELF_DECLARED_NOT_VERIFIED"));

  const parsed = parseFinancingRequest({
    purpose: "WORKING_CAPITAL",
    product: "CREDIT_LINE",
    amount: 50_000_000,
    termMonths: 24,
    annualRatePercent: 21,
    collateralProfile: { marketValue: 80_000_000, assetType: "REAL_ESTATE" },
    groupContext: { entityCount: 3, totalGroupRevenue: 500_000_000, totalGroupEbitda: 80_000_000, otherEntitiesDebt: 10_000_000 },
  }, "2026-06-30T00:00:00Z");
  assert.equal(parsed.collateralProfile?.marketValue, 80_000_000);
  assert.equal(parsed.collateralProfile?.assetType, "REAL_ESTATE");
  assert.equal(parsed.groupContext?.entityCount, 3);
});
