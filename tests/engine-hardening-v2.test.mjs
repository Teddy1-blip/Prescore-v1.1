import assert from "node:assert/strict";
import test from "node:test";
import { freshness } from "../lib/credit-engine/risk/common.ts";
import { minimizeQuestion } from "../lib/ai/providers/index.ts";
import { buildTransactionSignals } from "../lib/credit-engine/classification/signals.ts";
import { analyzeFinancialPeriod } from "../lib/credit-engine/financial-analysis/metrics.ts";
import { normalizeSnapshot } from "../lib/credit-engine/financial-analysis/normalizer.ts";
import { buildCreditPortfolio } from "../lib/credit-engine/credit-portfolio/resolver.ts";
import { adaptUploadedBki } from "../lib/credit-engine/credit-portfolio/bki-adapter.ts";
import { buildPrescoreIndex } from "../lib/credit-engine/index/engine.ts";
import { points } from "../lib/credit-engine/index/common.ts";
import { money } from "../lib/credit-engine/debt-capacity/common.ts";
import { formatValueRu } from "../lib/credit-engine/explainability/format.ts";
import { readCachedDecisionRevision, readDecisionRevision } from "../lib/credit-engine/production/decision-history.ts";
import { CANONICAL_WIRING_VERSION } from "../lib/credit-engine/production/orchestrator.ts";
import { buildDataIntegritySummary } from "../lib/credit-engine/source-foundation.ts";
import { RISK_ENGINE_VERSION, RISK_REGISTRY_VERSION } from "../lib/credit-engine/contracts/risk-core.ts";
import { CONTEXT_ENGINE_VERSION, CONTEXT_METHODOLOGY, CONTEXT_RULES_VERSION } from "../lib/credit-engine/contracts/context.ts";

test("1. freshness() rejects future dates (anti-lookahead date <= asOf)", () => {
  assert.equal(freshness("2026-06-30", "2026-06-30", 30), true);
  assert.equal(freshness("2026-06-15", "2026-06-30", 30), true);
  assert.equal(freshness("2026-07-01", "2026-06-30", 30), false);
  assert.equal(freshness("2026-08-15", "2026-06-30", 90), false);
  assert.equal(CANONICAL_WIRING_VERSION, "PRESCORE-CANONICAL-WIRING-1.4.0");
});

test("2. AI sanitizer preserves valid JSON for 150M / 2.5B RUB amounts and ratios while masking PII", () => {
  const payload = JSON.stringify({
    revenue: 150_000_000,
    annualTurnover: 2_500_000_000,
    note: "Коэффициент текущей ликвидности 1.85, ИНН 7701234567, счёт 40702810000000000001, тел +7 (999) 111-22-33",
    inn: "7701234567",
  });
  const minimized = minimizeQuestion(payload);
  const parsed = JSON.parse(minimized);
  assert.equal(parsed.revenue, 150_000_000);
  assert.equal(parsed.annualTurnover, 2_500_000_000);
  assert.match(parsed.note, /1\.85/);
  assert.doesNotMatch(minimized, /7701234567|40702810000000000001|111-22-33/);
});

test("3. Sole proprietor (IP / 40802) is not flagged as private individual; extended payroll terms match PAYROLL", () => {
  const baseTx = {
    transactionId: "tx-1",
    companyInn: "7701234567",
    companyAccount: "40702810000000000001",
    bankDocumentId: "1",
    date: "2026-06-10",
    amount: 500_000,
    currency: "RUB",
    direction: "OUT",
    directionEvidence: "POSTING_SIDE",
    counterparty: { nameRaw: "ИП Иванов Иван Иванович", nameNormalized: "ип иванов иван иванович", innNormalized: "770123456789" },
    purposeRaw: "Оплата за поставку материалов по счету 15",
    purposeNormalized: "оплата за поставку материалов по счету 15",
    relatedPartyStatus: "UNRELATED",
    isOwnAccountTransfer: false,
    sourceId: "s1",
    sourceFileId: "f1",
    sourceFileName: "bank.txt",
    sourceRow: 1,
    rawReference: null,
    parserVersion: "1",
    normalizationVersion: "1",
    quality: { status: "VALID", confidence: "HIGH", warnings: [] },
    rawValues: { payerAccount: "40702810000000000001", recipientAccount: "40802810000000000099", payerInn: "7701234567", recipientInn: "770123456789" },
  };
  const ipSignals = buildTransactionSignals(baseTx);
  assert.equal(ipSignals.isIndividualCounterparty, false);

  const personalSignals = buildTransactionSignals({
    ...baseTx,
    counterparty: { nameRaw: "Иванов Иван Иванович", nameNormalized: "иванов иван иванович", innNormalized: "770123456789" },
    rawValues: { ...baseTx.rawValues, recipientAccount: "40817810000000000099" },
  });
  assert.equal(personalSignals.isIndividualCounterparty, true);

  const vacationSignals = buildTransactionSignals({
    ...baseTx,
    purposeRaw: "Выплата отпускных и больничных по ТК РФ",
    purposeNormalized: "выплата отпускных и больничных по тк рф",
  });
  assert.equal(vacationSignals.flags.has("PAYROLL"), true);
});

test("4. Missing optional BFO line 1240 in a reconciled section 1200 does not cascade-null liquidity/netDebt", () => {
  const snapshot = normalizeSnapshot({
    source: {
      sourceId: "bfo-reconciled",
      sourceType: "BFO",
      companyInn: "7701234567",
      receivedAt: "2026-04-01T00:00:00Z",
      status: "READY",
      warnings: [],
      confidence: 95,
    },
    period: { from: "2025-01-01", to: "2025-12-31", asOf: "2025-12-31", kind: "ANNUAL", flowPeriodType: "FULL_YEAR", monthsCovered: 12, year: 2025, confidence: "HIGH" },
    scale: 1000,
    accountingStandard: "RAS",
    rawLines: {
      "1100": 400, "1200": 550, "1210": 150, "1230": 300, "1250": 100, "1600": 950,
      "1300": 650, "1400": 0, "1500": 300, "1510": 100, "1520": 200, "1700": 950,
      "2110": 2000, "2400": 250,
    },
  });
  const analyzed = analyzeFinancialPeriod(snapshot);
  assert.notEqual(analyzed.liquidity.quickRatio.value, null);
  assert.notEqual(analyzed.liquidity.absoluteLiquidity.value, null);
  assert.notEqual(analyzed.capitalStructure.netDebt.value, null);
  assert.equal(analyzed.amounts.TOTAL_BORROWINGS.value, 100_000);
  assert.ok(analyzed.amounts.SHORT_TERM_FIN_INVESTMENTS.warnings.includes("OPTIONAL_LINE_ZERO_IN_RECONCILED_SECTION"));
});

test("5. One AMBIGUOUS observation in credit portfolio preserves confirmed totals with PARTIAL warning", () => {
  const bki = adaptUploadedBki({
    source: "НБКИ",
    subjectType: "Юридическое лицо",
    subjectName: "ООО Тест",
    subjectInn: "7701234567",
    relationshipToCompany: "Компания-заёмщик",
    affectsCompanyDebt: true,
    reportDate: "2026-06-01",
    bureauScore: null,
    bureauScoreMax: null,
    selfBanActive: false,
    parserConfidence: 95,
    fileName: "bki.pdf",
    obligations: [
      {
        id: "ob-1", creditor: "Банк А", product: "Срочный кредит", status: "Действующий", role: "Заёмщик",
        openedAt: "2025-01-01", scheduledCloseAt: "2027-01-01", updatedAt: "2026-06-01",
        originalAmount: 5_000_000, creditLimit: 5_000_000, outstandingPrincipal: 4_000_000, totalOutstanding: 4_000_000,
        monthlyPayment: 200_000, nextPaymentAmount: 200_000, nextPaymentDate: "2026-06-25",
        annualRate: 20, rateLabel: "20%", overdueAmount: 0, maxDelinquencyDays: 0,
        paymentQuality: "Без просрочек", collateral: "", guaranteeAmount: null, accountNumber: "ACC-1", sourcePageHint: "Стр. 1",
      },
      {
        id: "ob-2", creditor: "Банк А", product: "Срочный кредит", status: "Действующий", role: "Заёмщик",
        openedAt: "2025-03-01", scheduledCloseAt: "2027-03-01", updatedAt: "2026-06-01",
        originalAmount: 3_000_000, creditLimit: 3_000_000, outstandingPrincipal: 2_000_000, totalOutstanding: 2_000_000,
        monthlyPayment: 100_000, nextPaymentAmount: 100_000, nextPaymentDate: "2026-06-25",
        annualRate: 19, rateLabel: "19%", overdueAmount: 0, maxDelinquencyDays: 0,
        paymentQuality: "Без просрочек", collateral: "", guaranteeAmount: null, accountNumber: "ACC-2", sourcePageHint: "Стр. 2",
      },
    ],
    summary: { reportedOpenCount: 2, reportedClosedCount: 0, negativeAccounts: 0, inquiries30Days: 0, inquiries12Months: 0, inquiries24Months: 0, originalAmount: 8_000_000, outstandingPrincipal: 6_000_000, totalOutstanding: 6_000_000, monthlyPayment: 300_000, overdueAmount: 0, guaranteeExposure: 0, knownRatesCount: 2, weightedAnnualRate: 19.67, debtServiceQuality: "Без просрочек" },
    warnings: [],
  }, { companyInn: "7701234567", source: { sourceId: "bki-1", sourceType: "BKI", companyInn: "7701234567", receivedAt: "2026-06-01", status: "READY", warnings: [], confidence: 95 }, requestedAt: "2026-06-01", providerRequestId: "req-1", identityHints: { "ob-1": { creditorInn: "7701000000", contractNumber: "LN-1" }, "ob-2": { creditorInn: "7701000000", contractNumber: "LN-2" } } });
  const seed = buildCreditPortfolio({ companyInn: "7701234567", asOfDate: "2026-06-01", creditHistorySnapshots: [bki] });
  const withAmbiguous = buildCreditPortfolio({
    companyInn: "7701234567",
    asOfDate: "2026-06-01",
    creditHistorySnapshots: [bki],
    previousPortfolio: seed,
    observations: [{
      observationId: "obs-amb",
      observationGroupId: "zzz-grp-amb",
      sourceKind: "DEBT_DOCUMENT",
      sourceId: "m-1",
      companyInn: "7701234567",
      observedAt: "2026-06-01",
      effectiveFrom: null,
      effectiveTo: null,
      fieldCode: "principalOutstanding",
      value: 3_000_000,
      unit: "RUB",
      knowledge: "KNOWN",
      confidence: "MEDIUM",
      origin: "REPORTED",
      obligationHints: { creditorName: "Банк А" },
      evidence: [{ evidenceId: "ev-amb", sourceKind: "DEBT_DOCUMENT", sourceId: "m-1", observedAt: "2026-06-01", description: "Manual debt update", rawField: "principalOutstanding", rawValue: 3_000_000 }],
      warnings: [],
    }],
  });
  assert.equal(withAmbiguous.summary.fundedDebt.knownAmount, 6_000_000);
  assert.equal(withAmbiguous.summary.fundedDebt.value, 6_000_000);
  assert.equal(withAmbiguous.summary.fundedDebt.confidence, "LOW");
  assert.ok(withAmbiguous.summary.warnings.includes("PORTFOLIO_TOTALS_PARTIAL"));
  assert.ok(withAmbiguous.summary.warnings.includes("UNRESOLVED_OBLIGATION_OBSERVATIONS"));
});

test("6. Prescore Index under PARTIAL coverage is strictly < 1000", () => {
  const mkFact = (code, domain, value) => ({
    factId: `f-${code}`, semanticCode: code, domain, companyInn: "7701234567", value, unit: "RATIO",
    status: "KNOWN", confidence: "HIGH", period: { from: "2026-01-01", to: "2026-06-30", asOf: "2026-06-30" },
    origin: "DERIVED", sourceTypes: ["BANK_STATEMENT"], sourceIds: ["s1"],
    evidence: [{ evidenceId: `ev-${code}`, sourceType: "BANK_STATEMENT", sourceId: "s1", observedAt: "2026-06-30", confidence: "HIGH", origin: "DERIVED", description: code }],
    calculationBasis: code, warnings: [],
  });
  const index = buildPrescoreIndex({
    asOfDate: "2026-06-30",
    riskAssessment: {
      version: RISK_ENGINE_VERSION, ruleRegistryVersion: RISK_REGISTRY_VERSION, mode: "SHADOW", companyInn: "7701234567", asOfDate: "2026-06-30",
      facts: [
        mkFact("BANK_OPERATING_TREND", "CASH_FLOW", 0.1),
        mkFact("BANK_TOP1", "CASH_FLOW", 0.15),
        mkFact("BANK_COVERAGE_ADEQUATE", "CASH_FLOW", true),
        mkFact("BANK_DEBT_SERVICE_RATIO", "DEBT_SERVICE", 0.05),
      ],
      evaluations: [],
      findings: [],
      summary: {
        evaluatedRuleCount: 1, triggeredFindingCount: 0, globalStopCount: 0, creditRiskCount: 0, dataReviewCount: 0, informationCount: 0,
        criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, globalStopStatus: "NOT_TRIGGERED_WITH_AVAILABLE_DATA",
        highestCreditRiskSeverity: "NONE", dataReviewRequired: false, sourceFamilyCount: 1, evidenceConfidence: "HIGH", warnings: [],
      },
      warnings: [],
    },
    contextAssessment: {
      version: CONTEXT_ENGINE_VERSION, ruleRegistryVersion: CONTEXT_RULES_VERSION, methodology: CONTEXT_METHODOLOGY, mode: "SHADOW", companyInn: "7701234567", asOfDate: "2026-06-30",
      facts: [], evaluations: [], relations: [],
      summary: { evaluatedRuleCount: 0, supportedRelationCount: 0, corroboratingCount: 0, mitigatingCount: 0, explanatoryCount: 0, neutralCount: 0, requiresReviewCount: 0, riskFindingsWithContextCount: 0, riskFindingsWithoutContextCount: 0, evidenceConfidence: "HIGH", warnings: [] },
      warnings: [],
    },
  });
  assert.equal(index.status, "PARTIAL");
  assert.ok(index.value !== null && index.value <= 750 && index.value < 1000);
});

test("7. -0 is normalized to 0 across rounding/formatting and empty transactions keep confidence null", () => {
  assert.equal(Object.is(points(-0), 0), true);
  assert.equal(Object.is(money(-0), 0), true);
  assert.equal(formatValueRu(-0, "RUB"), "0 ₽");
  assert.equal(formatValueRu(-0.00001, "RUB"), "0 ₽");
  const integrity = buildDataIntegritySummary([], []);
  assert.equal(integrity.unknownClassificationRate, null);
  assert.equal(integrity.confidence, null);
});

test("8. Corrupted JSON in decision-history returns null safely instead of throwing", async () => {
  const brokenDb = {
    prepare() {
      return {
        bind() {
          return {
            async run() { return {}; },
            async first() { return { publicModel: "{broken-json", decisionDigest: "{also-broken" }; },
            async all() { return { results: [] }; },
          };
        },
      };
    },
  };
  assert.equal(await readDecisionRevision(brokenDb, "a1", "sha256:" + "0".repeat(64)), null);
  assert.equal(await readCachedDecisionRevision(brokenDb, { analysisId: "a1", inputFingerprint: "fp", engineVersion: CANONICAL_WIRING_VERSION }), null);
});
