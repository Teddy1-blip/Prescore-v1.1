import assert from "node:assert/strict";
import test from "node:test";
import { buildBusinessValuation, VALUATION_DISCLAIMER_RU } from "../lib/credit-engine/production/valuation.ts";
import { buildInvestorTeaserModel, formatInvestorTeaserText } from "../lib/workspace/investor-teaser.ts";
import { buildDossierPackZip } from "../lib/workspace/dossier-pack.ts";
import { buildSanitizedCreditContext, AI_ANALYST_SYSTEM_PROMPT } from "../lib/ai-credit-analyst.ts";
import { minimizeQuestion } from "../lib/ai/providers/index.ts";
import { isReportFixtureAllowed } from "../app/dashboard/report-v2/fixture-gate.ts";

function parseStoreZipEntries(zipBytes) {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= zipBytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const name = decoder.decode(zipBytes.subarray(nameStart, nameStart + nameLen));
    const dataStart = nameStart + nameLen + extraLen;
    entries.set(name, zipBytes.subarray(dataStart, dataStart + compSize));
    offset = dataStart + compSize;
  }
  return entries;
}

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

function makeSampleWorkspaceModel(entitlement = "FULL", revenue = 1_200_000_000, ebitda = 240_000_000) {
  const valuation = buildBusinessValuation({
    asOfDate: "2026-04-01",
    okvedCode: "62.01",
    okvedName: "Разработка компьютерного ПО",
    financialAnalysis: {
      version: "2.0",
      mode: "SHADOW",
      sources: [],
      latestAnnual: {
        snapshot: {
          snapshotId: "s1",
          version: "2.0",
          companyInn: "7701234567",
          sourceId: "bfo-1",
          sourceType: "BFO",
          accountingStandard: "RAS",
          currency: "RUB",
          confirmedScale: 1000,
          period: { kind: "ANNUAL", from: "2025-01-01", to: "2025-12-31", asOf: "2025-12-31", year: 2025, monthsCovered: 12, flowPeriodType: "FULL_YEAR", confidence: "HIGH" },
          balance: {
            CASH: finVal(50_000_000),
            LONG_TERM_BORROWINGS: finVal(100_000_000),
            SHORT_TERM_BORROWINGS: finVal(20_000_000),
            EQUITY: finVal(300_000_000),
          },
          income: {
            REVENUE: finVal(revenue),
            OPERATING_PROFIT: finVal(ebitda),
            PROFIT_BEFORE_TAX: finVal(ebitda - 5_000_000),
            INTEREST_EXPENSE: finVal(5_000_000),
          },
          reportedNetAssets: finVal(320_000_000),
          equityNetAssetsProxy: finVal(300_000_000),
          quality: { parserConfidence: 1, completeness: 1, warnings: [] },
        },
        activity: {
          dsoDayRub: { code: "DSO_DAY_RUB", version: "1", value: 1_500_000, unit: "RUB", status: "KNOWN", confidence: "HIGH", origin: "DERIVED", periodFrom: null, periodTo: null, asOf: null, calculationBasis: "", dependencies: [], sourceIds: [], warnings: [] },
        },
      },
      history: [],
      trends: [],
      quality: { annualHistoryYears: 1, interimPeriods: 0, warnings: [] },
    },
    bankMetrics: {
      period: { fullMonths: 6 },
      operating: { fullMonthOperatingAverage: { value: 100_000_000, status: "KNOWN", confidence: "HIGH" } },
      liquidity: { endingBalance: { value: 50_000_000, status: "KNOWN", confidence: "HIGH" } },
      customers: { directCustomerTop1: { value: 0.55, status: "KNOWN", confidence: "HIGH" } },
    },
    riskAssessment: {
      findings: [{ code: "COMPLIANCE_LOW_TAX", domain: "COMPLIANCE", severity: "MEDIUM" }],
    },
    prescoreIndex: { value: 740 },
  });

  return {
    version: "PRESCORE-WORKSPACE-MODEL-1.0.0",
    state: entitlement === "FULL" ? "READY_FULL" : "READY_BASIC",
    analysisId: "an-teaser-1",
    access: { role: "OWNER", readOnly: false },
    entitlement,
    fullAvailability: entitlement === "FULL" ? "READY" : "LOCKED",
    basic: {
      analysis: {
        id: "an-teaser-1",
        company: { name: "ООО «ИнвестТех»", inn: "7701234567" },
        createdAt: "2026-04-01T00:00:00Z",
        period: { from: "2025-10-01", to: "2026-03-31" },
      },
      sources: {
        statements: { status: "READY", count: 1, bankNames: ["Сбербанк"], accountCount: 1, periodFrom: "2025-10-01", periodTo: "2026-03-31" },
        completeness: 0.9,
        missingSources: [],
        availability: [{ source: "BANK_STATEMENTS", status: "READY", periodFrom: "2025-10-01", periodTo: "2026-03-31" }],
      },
      bankingFacts: {
        grossInflow: { value: 600_000_000, unit: "RUB", status: "KNOWN", confidence: "HIGH", periodFrom: "2025-10-01", periodTo: "2026-03-31" },
        grossOutflow: { value: 500_000_000, unit: "RUB", status: "KNOWN", confidence: "HIGH", periodFrom: "2025-10-01", periodTo: "2026-03-31" },
        netCashFlow: { value: 100_000_000, unit: "RUB", status: "KNOWN", confidence: "HIGH", periodFrom: "2025-10-01", periodTo: "2026-03-31" },
        operatingInflow: { value: 580_000_000, unit: "RUB", status: "KNOWN", confidence: "HIGH", periodFrom: "2025-10-01", periodTo: "2026-03-31" },
        fullMonthOperatingAverage: { value: 96_000_000, unit: "RUB", status: "KNOWN", confidence: "HIGH", periodFrom: "2025-10-01", periodTo: "2026-03-31" },
        directCustomerTop1: { value: 0.55, unit: "RATIO", status: "KNOWN", confidence: "HIGH", periodFrom: "2025-10-01", periodTo: "2026-03-31" },
        directCustomerTop3: { value: 0.72, unit: "RATIO", status: "KNOWN", confidence: "HIGH", periodFrom: "2025-10-01", periodTo: "2026-03-31" },
        topCounterparties: [],
      },
      account51Reconciliation: [],
    },
    ...(entitlement === "FULL"
      ? {
          full: {
            report: {
              meta: { asOfDate: "2026-04-01", entitlement: "FULL", mode: "SAVED_ANALYSIS" },
              company: { name: "ООО «ИнвестТех»", inn: "7701234567" },
              hero: { globalStop: false },
              readiness: { level: "HIGH", constraints: [] },
              primaryFactors: [],
              limitations: [],
              recommendations: { primary: [], backlog: [] },
              actionPlan: { horizons: [] },
              productFit: { primary: [], other: [] },
              allActiveRisks: [
                {
                  id: "r1",
                  claimId: "c1",
                  title: "Концентрация на топ-1 клиенте",
                  text: "Доля крупнейшего покупателя превышает 50% (RISK-CONC-1 / BANK_TOP1).",
                  status: { label: "Кредитный риск", tone: "attention" },
                  confidence: "HIGH",
                  area: "Покупатели",
                  why: "Риск потери выручки",
                  impact: null,
                  sourceIds: [],
                  actionIds: [],
                  metrics: [],
                },
              ],
              sourceNotesRu: [],
              businessValuation: valuation,
            },
            canonical: {
              prescoreIndex: { value: 740, status: "KNOWN", confidence: "HIGH" },
              financingReadiness: { level: "HIGH", status: "KNOWN", confidence: "HIGH" },
              creditAssessment: { status: "RATED", confidence: "HIGH" },
              debtCapacity: {
                status: "AVAILABLE",
                confidence: "HIGH",
                operatingBasis: { fullMonthCount: 6 },
                observedDebtServiceBasis: { value: 0, knowledge: "KNOWN", confidence: "HIGH" },
                portfolioScheduledDebtService30d: { value: 0, knowledge: "UNKNOWN", confidence: "UNKNOWN" },
                recurringView: { existingDebtServiceAnchor: { value: 0, knowledge: "KNOWN", confidence: "HIGH", portfolioNumericallyUsed: false } },
                nearTerm30dView: { existingDebtServiceAnchor: { value: 0, knowledge: "KNOWN", confidence: "HIGH", portfolioNumericallyUsed: false } },
                headlineCapacity: { monthlyIncrementalDebtServiceCapacity: { prudential: 12_000_000, state: "AVAILABLE" } },
                scenarioResults: [],
                unsecuredCapacity: { maxPrincipalPrudential: 250_000_000 },
              },
              productSelection: {
                candidates: [{ productFamily: "WORKING_CAPITAL_LOAN", fitLevel: "STRONG_MATCH", confidence: "HIGH", rank: 1 }],
              },
              explainability: { claims: [], sourceReferences: [] },
            },
          },
        }
      : {}),
  };
}

test("1. Investor teaser model builds headline range, multiple bridge, stakes, upside scenarios, 135-FZ disclaimer, and zero raw codes", () => {
  const model = makeSampleWorkspaceModel("FULL");
  const teaser = buildInvestorTeaserModel(model);
  assert.ok(teaser);
  assert.equal(teaser.profile.inn, "7701234567");
  assert.equal(teaser.profile.okvedCode, "62.01");
  assert.ok((teaser.valuation.headlineRange.baseRub ?? 0) > 500_000_000);
  assert.equal(teaser.valuation.stakeTable.length, 4);
  assert.ok(teaser.valuation.adjustments.length >= 2);
  assert.ok(teaser.risksAndUpside.upsideScenarios.length >= 3);
  assert.ok((teaser.risksAndUpside.combinedUpsideDeltaRub ?? 0) > 0);
  assert.equal(teaser.risksAndUpside.disclaimerRu, VALUATION_DISCLAIMER_RU);
  assert.match(teaser.risksAndUpside.disclaimerRu, /135-ФЗ/);

  const text = formatInvestorTeaserText(teaser);
  assert.match(text, /ИНВЕСТИЦИОННЫЙ ТИЗЕР КОМПАНИИ/);
  assert.match(text, /135-ФЗ/);
  assert.doesNotMatch(text, /\b(?:RISK-[A-Z0-9-]+|BANK_[A-Z0-9_]+|CASHFLOW_PROXY|ASSET_FLOOR_ONLY)\b/);

  // FREE model returns null
  assert.equal(buildInvestorTeaserModel(makeSampleWorkspaceModel("FREE")), null);
});

test("2. Investor teaser QA/Lab fixtures are strictly blocked when NODE_ENV === 'production'", () => {
  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.equal(isReportFixtureAllowed("lab"), false);
    assert.equal(isReportFixtureAllowed("sample"), false);
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test("3. DeepSeek AI context includes valuation for FULL (preserving >= 1B RUB amounts through sanitizer) and rejects FREE", () => {
  assert.match(AI_ANALYST_SYSTEM_PROMPT, /135-ФЗ/);
  assert.match(AI_ANALYST_SYSTEM_PROMPT, /valuation/);

  const fullModel = makeSampleWorkspaceModel("FULL", 1_200_000_000, 240_000_000);
  const ctx = buildSanitizedCreditContext("Сколько стоит наша компания и за сколько продать 25% доли инвестору?", fullModel);
  assert.ok(ctx.valuation);
  assert.equal(ctx.valuation.okvedCode, "62.01");
  assert.equal(ctx.valuation.annualRevenueRub, 1_200_000_000);
  assert.equal(ctx.valuation.stakes.length, 3);
  assert.match(ctx.valuation.disclaimerRu, /135-ФЗ/);

  // Verify AI outbound sanitizer preserves large RUB amounts (>= 100M / >= 1B) cleanly
  const serialized = JSON.stringify(ctx.valuation);
  const sanitized = minimizeQuestion(serialized);
  assert.ok(sanitized.includes("1200000000"), "1.2B RUB revenue must not be mangled by sanitizer");
  assert.ok(sanitized.includes(String(ctx.valuation.equityValue.baseRub)), "Large Equity Value must survive sanitizer");

  // FREE session must throw CANONICAL_FULL_UNAVAILABLE
  const freeModel = makeSampleWorkspaceModel("FREE");
  assert.throws(() => buildSanitizedCreditContext("Сколько стоит компания?", freeModel), /CANONICAL_FULL_UNAVAILABLE/);
});

test("4. ZIP dossier pack excludes 03_investor_teaser.txt by default and includes it when includeValuation=true", async () => {
  const fullModel = makeSampleWorkspaceModel("FULL");

  // Default (includeValuation omitted / false): strictly credit pack
  const creditPack = await buildDossierPackZip({ model: fullModel, asOfDate: "2026-04-01" });
  const creditEntries = parseStoreZipEntries(creditPack.bytes);
  assert.equal(creditEntries.has("03_investor_teaser.txt"), false);
  assert.equal(creditPack.manifest.valuationIncluded, false);
  assert.equal(creditPack.manifest.investorTeaserFile, null);
  const creditSummary = JSON.parse(new TextDecoder().decode(creditEntries.get("00_passport_summary.json")));
  assert.equal(creditSummary.businessValuation, undefined);

  // Opt-in includeValuation: true
  const investPack = await buildDossierPackZip({
    model: fullModel,
    asOfDate: "2026-04-01",
    includeValuation: true,
  });
  const investEntries = parseStoreZipEntries(investPack.bytes);
  assert.equal(investEntries.has("03_investor_teaser.txt"), true);
  assert.equal(investPack.manifest.valuationIncluded, true);
  assert.equal(investPack.manifest.investorTeaserFile, "03_investor_teaser.txt");

  const teaserTxt = new TextDecoder().decode(investEntries.get("03_investor_teaser.txt"));
  assert.match(teaserTxt, /ИНВЕСТИЦИОННЫЙ ТИЗЕР КОМПАНИИ/);
  assert.match(teaserTxt, /135-ФЗ/);
  assert.doesNotMatch(teaserTxt, /\b(?:RISK-[A-Z0-9-]+|BANK_[A-Z0-9_]+|CASHFLOW_PROXY|ASSET_FLOOR_ONLY)\b/);

  const investSummary = JSON.parse(new TextDecoder().decode(investEntries.get("00_passport_summary.json")));
  assert.ok(investSummary.businessValuation);

  const manifestJson = JSON.parse(new TextDecoder().decode(investEntries.get("02_manifest.json")));
  assert.equal(manifestJson.valuationIncluded, true);
  assert.equal(manifestJson.investorTeaserFile, "03_investor_teaser.txt");
});
