import test from "node:test";
import assert from "node:assert/strict";
import { publicCanonicalModel } from "../lib/credit-engine/production/public-model.ts";
import { publicText, humanizeWarningCode } from "../lib/credit-engine/client-report/copy.ts";
import { buildClientReportModel } from "../lib/credit-engine/client-report/adapter.ts";
import { buildSanitizedCreditContext } from "../lib/ai-credit-analyst.ts";
import { projectPrintBanking } from "../lib/workspace/print-banking.ts";
import { isReportFixtureAllowed } from "../app/dashboard/report-v2/fixture-gate.ts";
import { hasPendingOcrDocuments, nextOcrPollDelayMs, ocrDocumentStatusLabelRu } from "../lib/workspace/ocr-polling.ts";
import { buildExpressInnProfile } from "../lib/workspace/inn-express.ts";
import { buildDebtCapacity } from "../lib/credit-engine/debt-capacity/engine.ts";
import { buildProductSelection } from "../lib/credit-engine/product-selection/engine.ts";
import { buildRecommendations } from "../lib/credit-engine/recommendations/engine.ts";
import { buildActionPlan } from "../lib/credit-engine/action-plan/engine.ts";
import { buildExplainability } from "../lib/credit-engine/explainability/engine.ts";
import { buildReconciliation } from "../lib/credit-engine/reconciliation/engine.ts";
import { buildFinancingGuide } from "../lib/credit-engine/financing-guide/engine.ts";
import { compose, bank } from "./fixtures/debt-capacity/builders.mjs";
import { scenario as contextScenario } from "./fixtures/action-plan/builders.mjs";

function makeCanonicalBundle({ extraRiskCount = 8 } = {}) {
  const ctx = contextScenario({
    values: { BANK_TOP1: 0.55, BANK_IDENTITY_COVERAGE: 1, BANK_CONCENTRATION_COVERAGE: 1, BANK_TAX_TO_OPERATING_RATIO: 0.005 },
    caseValues: { financingPurpose: "WORKING_CAPITAL", requestedProduct: "CREDIT_LINE", requestedAmount: 20_000_000, requestedTermMonths: 24, urgency: "WITHIN_30_DAYS" },
  });
  const base = compose(ctx);
  const bm = bank({ operating: Array(6).fill(15_000_000) });
  const debtCapacity = buildDebtCapacity({ ...base, bankMetrics: bm });
  const productSelection = buildProductSelection({ ...base, bankMetrics: bm, debtCapacity });
  const recommendationSet = buildRecommendations({ ...base, bankMetrics: bm, debtCapacity, productSelection });
  const actionPlan = buildActionPlan({ ...base, bankMetrics: bm, debtCapacity, productSelection, recommendationSet });
  const explainability = buildExplainability({ ...base, bankMetrics: bm, debtCapacity, productSelection, recommendationSet, actionPlan, sourceReceipts: [] });

  // Inject 8 synthetic active CREDIT_RISK claims to verify zero truncation after 5th or 6th risk.
  for (let i = 1; i <= extraRiskCount; i++) {
    explainability.claims.push({
      claimId: `claim-extra-risk-${i}`,
      claimCode: `EXTRA-RISK-${i}`,
      claimKind: "FINDING",
      claimRole: "PRIMARY_DRIVER",
      section: "PRIMARY_DRIVERS",
      status: i === 1 ? "GLOBAL_STOP" : "CREDIT_RISK",
      severity: i === 1 ? "CRITICAL" : "HIGH",
      confidence: "HIGH",
      titleRu: `Активный кредитный риск №${i}`,
      textRu: `Подтверждённый фактор риска №${i} по досье компании.`,
      riskFindingIds: [`rf-extra-${i}`],
      recommendationIds: [],
      planItemIds: [],
      sourceReferenceIds: [],
      valueBindings: [],
    });
  }

  const company = { name: "ООО Синхрон", inn: base.riskAssessment.companyInn };
  const financingGuide = buildFinancingGuide({ asOfDate: base.asOfDate, bankMetrics: bm, debtCapacity, productSelection });
  const reconciliation = buildReconciliation({ companyInn: company.inn, asOfDate: base.asOfDate });
  if (base.riskAssessment.facts[0]) {
    base.riskAssessment.facts[0].warnings = [...(base.riskAssessment.facts[0].warnings ?? []), "BANK_XLSX_SUPERSEDED_BY_TXT", "FOREIGN_CURRENCY_ACCOUNT_SKIPPED"];
  }
  const reportInput = { ...base, debtCapacity, productSelection, recommendationSet, actionPlan, explainability, company };
  const fullRaw = buildClientReportModel(reportInput, { entitlement: "FULL", mode: "SAVED_ANALYSIS" });

  const canonical = {
    company,
    financingGuide,
    creditPortfolio: {
      version: "1.0",
      mode: "SHADOW",
      portfolioId: "pf-1",
      companyInn: company.inn,
      asOfDate: base.asOfDate,
      obligations: [],
      summary: {
        obligationCount: 0,
        activeObligationCount: 0,
        fundedDebt: { value: 0, knownAmount: 0, knownObligationCount: 0, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: [], warnings: [] },
        creditLimits: { value: 0, knownAmount: 0, knownObligationCount: 0, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: [], warnings: [] },
        utilizedLimits: { value: 0, knownAmount: 0, knownObligationCount: 0, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: [], warnings: [] },
        availableLimits: { value: 0, knownAmount: 0, knownObligationCount: 0, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: [], warnings: [] },
        leaseExposure: { value: 0, knownAmount: 0, knownObligationCount: 0, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: [], warnings: [] },
        factoringExposure: { value: 0, knownAmount: 0, knownObligationCount: 0, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: [], warnings: [] },
        contingentGuaranteeExposure: { value: 0, knownAmount: 0, knownObligationCount: 0, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: [], warnings: [] },
        scheduledPayments7d: { value: 0, knownAmount: 0, knownObligationCount: 0, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: [], warnings: [] },
        scheduledPayments30d: { value: 0, knownAmount: 0, knownObligationCount: 0, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: [], warnings: [] },
        scheduledPayments60d: { value: 0, knownAmount: 0, knownObligationCount: 0, unknownObligationCount: 0, coverage: 1, confidence: "HIGH", calculationBasis: "TEST", obligationIds: [], warnings: [] },
        weightedAverageKnownAnnualRate: null,
        annualRateCoverage: null,
        highestKnownAnnualRateObligationId: null,
        nearestMaturityObligationId: null,
        nearestMaturityDate: null,
        unknownOutstandingObligationCount: 0,
        unknownRateObligationCount: 0,
        confidence: "HIGH",
        warnings: [],
      },
    },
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
    reconciliation,
    asOfDate: base.asOfDate,
    version: "PRESCORE-CANONICAL-WIRING-1.4.0",
    analysisId: "analysis-sync-1",
    inputFingerprint: "fp-sync-1",
    sourceObservations: [{ sourceId: "s-1", sourceType: "BANK_STATEMENT", status: "READY", receivedAt: "2026-06-30", periodFrom: "2026-01-01", periodTo: "2026-06-30", warnings: ["BANK_XLSX_SUPERSEDED_BY_TXT", "FOREIGN_CURRENCY_ACCOUNT_SKIPPED"] }],
    model: fullRaw,
  };

  const publicReport = publicCanonicalModel(fullRaw, canonical);
  const zeroFact = { value: 15_000_000, unit: "RUB", status: "KNOWN", confidence: "HIGH", periodFrom: "2026-01-01", periodTo: "2026-06-30" };
  const workspaceModel = {
    version: "PRESCORE-WORKSPACE-MODEL-1.0.0",
    state: "READY_FULL",
    analysisId: "analysis-sync-1",
    access: { role: "OWNER", readOnly: false },
    entitlement: "FULL",
    fullAvailability: "READY",
    basic: {
      analysis: { id: "analysis-sync-1", company, createdAt: "2026-06-30", period: { from: "2026-01-01", to: "2026-06-30" } },
      account51Reconciliation: [
        {
          version: "PRESCORE-ACCOUNT51-RECONCILIATION-1.0",
          comparable: true,
          status: "AGREES",
          period: { bankFrom: "2026-01-01", bankTo: "2026-06-30", cardFrom: "2026-01-01", cardTo: "2026-06-30" },
          inflow: { card: 90_000_000, bank: 90_000_000, diff: 0 },
          outflow: { card: 82_000_000, bank: 82_000_000, diff: 0 },
          closingBalance: { card: 8_000_000, bank: 8_000_000, diff: 0 },
          warnings: [],
        },
      ],
      sources: {
        statements: { status: "READY", count: 1, bankNames: ["Сбербанк"], accountCount: 1, periodFrom: "2026-01-01", periodTo: "2026-06-30" },
        completeness: 0.9,
        missingSources: [],
        availability: [{ source: "BANK_STATEMENTS", status: "READY", periodFrom: "2026-01-01", periodTo: "2026-06-30" }],
      },
      bankingFacts: {
        grossInflow: zeroFact,
        grossOutflow: zeroFact,
        netCashFlow: zeroFact,
        operatingInflow: zeroFact,
        observedMonthlyOperatingAverage: zeroFact,
        fullMonthOperatingAverage: zeroFact,
        debtService: zeroFact,
        debtServiceToOperatingReceipts: zeroFact,
        loanPrincipalPayments: zeroFact,
        interestPayments: zeroFact,
        unsplitDebtPayments: zeroFact,
        leasingPayments: zeroFact,
        taxPayments: zeroFact,
        socialContributions: zeroFact,
        taxAndSocialPayments: zeroFact,
        taxToOperatingCashReceipts: zeroFact,
        transfersToIndividuals: zeroFact,
        endingBalance: zeroFact,
        averageDailyBalance: zeroFact,
        minimumDailyBalance: zeroFact,
        lowLiquidityDays: zeroFact,
        directCustomerTop1: zeroFact,
        directCustomerTop3: zeroFact,
        topCounterparties: [],
        monthly: [],
      },
      operations: { documents: { status: "AVAILABLE", count: 1, analysisCount: 1 }, applications: { status: "NONE", count: 0, activeCount: 0, statuses: [] } },
    },
    full: {
      report: publicReport,
      canonical: {
        prescoreIndex: base.prescoreIndex,
        financingReadiness: base.financingReadiness,
        creditAssessment: base.creditAssessment,
        debtCapacity,
        productSelection,
        recommendations: recommendationSet,
        actionPlan,
        explainability,
        expertise: publicReport.expertise ?? null,
      },
    },
  };

  return { publicReport, workspaceModel };
}

test("1. Risk parity: PDF model (allActiveRisks) and DeepSeek AI context keep all 8+ active risks without 5/6 truncation", () => {
  const { publicReport, workspaceModel } = makeCanonicalBundle({ extraRiskCount: 8 });
  assert.ok((publicReport.allActiveRisks?.length ?? 0) >= 8, "allActiveRisks must include all 8+ active risks");

  const aiCtx = buildSanitizedCreditContext("Какие главные риски и стоп-факторы у компании?", workspaceModel);
  assert.ok(aiCtx.factors.length >= 8, `AI context must preserve all 8+ risks, got ${aiCtx.factors.length}`);
  assert.equal(aiCtx.factors.length, publicReport.allActiveRisks.length, "AI context risk count matches PDF/V2 allActiveRisks");
});

test("2. PDF PrintBankingV1 and DeepSeek AI context include Account 51 reconciliation, humanized fallback notes, Debt Capacity V3, and Financing Guide", () => {
  const { publicReport, workspaceModel } = makeCanonicalBundle();

  assert.ok(publicReport.debtCapacitySummary, "Report includes Debt Capacity V3 summary");
  assert.equal(publicReport.debtCapacitySummary.rateStressScenarios.length, 3);
  assert.ok(publicReport.financingGuide, "Report includes Financing Guide");
  assert.ok((publicReport.sourceNotesRu?.length ?? 0) >= 2, "Report includes humanized fallback notes");

  const printBanking = projectPrintBanking(workspaceModel);
  assert.ok(printBanking, "projectPrintBanking returns data for FULL");
  assert.equal(printBanking.account51Reconciliation?.length, 1);
  assert.equal(printBanking.account51Reconciliation?.[0].status, "AGREES");
  assert.ok((printBanking.fallbackNotesRu?.length ?? 0) >= 2);

  const aiCtx = buildSanitizedCreditContext("Какая долговая ёмкость, резервы и сверка 51 счёта?", workspaceModel);
  assert.equal(aiCtx.account51Reconciliation?.length, 1);
  assert.ok(aiCtx.debt?.dualCeiling, "AI context includes dualCeiling");
  assert.equal(aiCtx.debt?.rateStressScenarios?.length, 3);
  assert.ok(aiCtx.financingGuide, "AI context includes financingGuide");
  assert.ok((aiCtx.sourceWarnings?.length ?? 0) >= 2);
});

test("3. report-v2 QA/Lab fixtures are strictly blocked when NODE_ENV === 'production'", () => {
  assert.equal(isReportFixtureAllowed("lab", { NODE_ENV: "production", PRESCORE_BASE_URL: "https://prescore-staging-dorogovab.amvera.io" }), false);
  assert.equal(isReportFixtureAllowed("sample", { NODE_ENV: "production", PRESCORE_INTERNAL_REPORT_PREVIEW: "1" }), false);
  assert.equal(isReportFixtureAllowed("sample", { NODE_ENV: "development", PRESCORE_INTERNAL_REPORT_PREVIEW: "1" }), true);
  assert.equal(isReportFixtureAllowed("lab", { NODE_ENV: "development", PRESCORE_BASE_URL: "https://prescore-staging-dorogovab.amvera.io" }), true);
});

test("4. Zero raw technical codes leak through publicText, humanizeWarningCode, sourceNotesRu, or AI context", () => {
  const rawSample = "RISK-CF-001 BANK_TOP1:HIGH BANK_XLSX_SUPERSEDED_BY_TXT FOREIGN_CURRENCY_ACCOUNT_SKIPPED FINANCIAL_SCALE_UNCONFIRMED CAPACITY_WITHOUT_BFO_MARGIN SELF_DECLARED_UNVERIFIED OSV_MISMATCH";
  const cleaned = publicText(rawSample);
  const forbidden = /\b(?:RISK-[A-Z0-9-]+|BANK_TOP1|BANK_XLSX_[A-Z0-9_]+|OSV_[A-Z0-9_]+|FINANCIAL_SCALE_[A-Z0-9_]+|FOREIGN_CURRENCY_[A-Z0-9_]+|CAPACITY_WITHOUT_BFO_MARGIN|SELF_DECLARED_UNVERIFIED)\b/;
  assert.ok(!forbidden.test(cleaned), `Raw code leaked into publicText: ${cleaned}`);

  assert.ok(humanizeWarningCode("BANK_XLSX_SUPERSEDED_BY_TXT")?.includes("выпиской 1С"));
  assert.ok(humanizeWarningCode("FOREIGN_CURRENCY_ACCOUNT_SKIPPED")?.includes("Валютный"));
  assert.ok(humanizeWarningCode("FINANCIAL_SCALE_UNCONFIRMED")?.includes("Единицы измерения"));

  const { publicReport, workspaceModel } = makeCanonicalBundle();
  const aiCtx = buildSanitizedCreditContext("Общий обзор рисков и источников", workspaceModel);
  const allStrings = [
    ...(publicReport.sourceNotesRu ?? []),
    ...(aiCtx.sourceWarnings ?? []),
    ...aiCtx.factors.flatMap((f) => [f.title, f.fact, f.why]),
  ];
  for (const s of allStrings) {
    assert.ok(!forbidden.test(s), `Raw code leaked into output: ${s}`);
  }
});

test("5. Express INN profile works without bank statements for FREE (no paid leaks) and FULL (preliminary BFO)", () => {
  const baseBasic = {
    analysis: { id: "a-inn", company: { name: "ООО Быстрый Старт", inn: "7701234567" }, createdAt: "2026-06-30", period: { from: "", to: "" } },
    checko: { status: "READY", fetchedAt: "2026-06-30", identity: { status: "Действует", registered: "2020-01-15", sourceId: "ch-1" } },
    sources: {
      statements: { status: "NOT_REQUESTED", count: 0, bankNames: [], accountCount: 0, periodFrom: null, periodTo: null },
      completeness: 0.2,
      missingSources: ["BANK_STATEMENTS"],
      availability: [{ source: "FINANCIAL_STATEMENTS", status: "READY", periodFrom: "2025-01-01", periodTo: "2025-12-31" }],
    },
    bankingFacts: { monthly: [] },
    operations: { documents: { status: "NONE", count: 0, analysisCount: 0 }, applications: { status: "NONE", count: 0, activeCount: 0, statuses: [] } },
  };

  // FREE: must NOT expose paid Checko rows or preliminaryFull figures
  const freeExpress = buildExpressInnProfile({ version: "1", state: "READY_BASIC", analysisId: "a-inn", access: { role: "OWNER", readOnly: false }, entitlement: "FREE", fullAvailability: "LOCKED", basic: baseBasic });
  assert.equal(freeExpress.entitlement, "FREE");
  assert.equal(freeExpress.preliminaryFull, undefined);
  assert.equal(freeExpress.hasPublicBfo, true);
  assert.ok(freeExpress.freeNoteRu?.includes("без звонков"));
  assert.equal(freeExpress.checklist[0].done, true);
  assert.equal(freeExpress.checklist[1].done, false);

  // FULL: shows preliminary BFO revenue/profit/CCC with explicit caveat
  const fullExpress = buildExpressInnProfile({
    version: "1",
    state: "READY_FULL",
    analysisId: "a-inn",
    access: { role: "OWNER", readOnly: false },
    entitlement: "FULL",
    fullAvailability: "READY",
    basic: baseBasic,
    full: {
      report: {
        hero: { globalStop: false },
        checko: { status: "READY", fetchedAt: "2026-06-30", rows: [{ label: "ОГРН", value: "1207700012345" }, { label: "ОКВЭД", value: "62.01 Разработка ПО" }] },
        financialAnalysis: {
          history: [
            {
              period: { year: 2025, from: "2025-01-01", to: "2025-12-31" },
              groups: [{ metrics: [{ key: "REVENUE", value: 120_000_000 }, { key: "NET_PROFIT", value: 18_000_000 }] }],
            },
          ],
        },
        financingGuide: { workingCapital: { cccDays: 34 } },
      },
    },
  });
  assert.equal(fullExpress.ogrn, "1207700012345");
  assert.equal(fullExpress.preliminaryFull?.revenueRub, 120_000_000);
  assert.equal(fullExpress.preliminaryFull?.netProfitRub, 18_000_000);
  assert.equal(fullExpress.preliminaryFull?.cccDays, 34);
  assert.ok(fullExpress.preliminaryFull?.noteRu.includes("Предварительно по ИНН"));
});

test("6. OCR polling stops cleanly on terminal statuses (READY, REVIEW, ERROR, FAILED) and backs off smoothly", () => {
  assert.equal(hasPendingOcrDocuments([{ status: "PROCESSING" }], []), true);
  assert.equal(hasPendingOcrDocuments([{ status: "PENDING" }], []), true);
  assert.equal(hasPendingOcrDocuments([{ status: "QUEUED" }], []), true);
  assert.equal(hasPendingOcrDocuments([{ status: "READY" }], [{ ocr: { through: 2, total: 5 } }]), true);

  assert.equal(hasPendingOcrDocuments([{ status: "READY" }, { status: "REVIEW" }, { status: "ERROR" }, { status: "FAILED" }, { status: "EMPTY" }], [{ ocr: { through: 5, total: 5 } }]), false);
  assert.equal(nextOcrPollDelayMs(0), 4000);
  assert.equal(nextOcrPollDelayMs(1), 5000);
  assert.equal(nextOcrPollDelayMs(4), 15000);
  assert.equal(nextOcrPollDelayMs(99), 15000);
  assert.equal(ocrDocumentStatusLabelRu("READY", false), "Распознано и учтено в расчёте");
  assert.equal(ocrDocumentStatusLabelRu("REVIEW"), "Нужна проверка цифр");
  assert.equal(ocrDocumentStatusLabelRu("PROCESSING"), "Идёт распознавание…");
});
