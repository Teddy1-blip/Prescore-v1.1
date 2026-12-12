import assert from "node:assert/strict";
import test from "node:test";

import { analyzeBankStatement } from "../lib/prescore.ts";
import { block2StatementFixture } from "./fixtures/block2-statements.mjs";

const expected = {
  score: 0,
  grade: "—",
  readiness: "Недостаточно данных",
  metrics: {
    months: 6, statements: 1, accounts: 1, transactions: 44,
    grossInflow: 7720000, operatingInflow: 6900000, nonOperatingInflow: 750000, unknownInflow: 70000,
    inflow: 6900000, outflow: 4125000, avgMonthlyInflow: 1150000, monthlyTrend: 30, volatility: 0.15,
    topOneConcentration: 0.4348, topThreeConcentration: 0.8261, topFiveConcentration: 1, largeIncomingShare: 0.5652,
    taxRegularity: 1, riskyOutflowShare: 0.0073, debtServiceShare: 0.1565, endingBalance: 800000, liquidityDays: 35.4,
    // 700,000 + 7,970,000 - 4,375,000 differs from the reported closing 800,000.
    averageDailyBalance: null, minimumDailyBalance: null, cashGapDays: null, negativeBalanceDays: null,
    seasonality: 1.22, supplierPaymentRegularity: 1, dataQuality: 100,
    estimatedLimitMin: 0, estimatedLimitMax: 0, stressLimitMax: 0,
    currentMonthlyDebtPayment: 180000, baseMonthlyPaymentCapacity: 0, stressMonthlyPaymentCapacity: 0,
    stressMonthlyInflow: 0, referenceTermMonths: 0, referenceAnnualRate: 0, limitConfidence: 0,
  },
  monthly: [
    { month: "янв 26", inflow: 900000, outflow: 665000 },
    { month: "фев 26", inflow: 1000000, outflow: 665000 },
    { month: "мар 26", inflow: 1100000, outflow: 665000 },
    { month: "апр 26", inflow: 1200000, outflow: 665000 },
    { month: "май 26", inflow: 1300000, outflow: 665000 },
    { month: "июн 26", inflow: 1400000, outflow: 800000 },
  ],
  topCounterparties: [
    { name: "ООО Альфа", amount: 3000000, share: 0.4348 },
    { name: "ООО Бета", amount: 1400000, share: 0.2029 },
    { name: "ООО Гамма", amount: 1300000, share: 0.1884 },
    { name: "ООО Дельта", amount: 1200000, share: 0.1739 },
  ],
  factors: [],
  productFits: [],
  recommendations: [],
  categories: { cash: 1, debt: 6, internal: 1, leasing: 6, loan_inflow: 1, other: 1, owner_funding: 1, payroll: 6, personal: 1, refund_in: 1, refund_out: 1, revenue: 6, supplier: 6, tax: 6 },
};

function projection(result) {
  return {
    score: result.score,
    grade: result.grade,
    readiness: result.readiness,
    metrics: result.metrics,
    monthly: result.monthly,
    topCounterparties: result.topCounterparties,
    factors: result.factors.map((item) => [item.code, item.severity, item.title]),
    productFits: result.productFits.map((item) => [item.product, item.status, item.amountMin, item.amountMax]),
    recommendations: result.recommendations.map((item) => [item.product, item.priority, item.title]),
    categories: Object.fromEntries([...new Set(result.transactions.map((item) => item.category))].sort().map((category) => [category, result.transactions.filter((item) => item.category === category).length])),
  };
}

test("Block 2 preserves the credit baseline and withholds daily balances for an unreconciled statement", () => {
  const result = analyzeBankStatement(block2StatementFixture(), "block2.txt");
  assert.equal(result.statementBalanceCheck?.state, "MISMATCH");
  assert.deepEqual(projection(result), expected);
  assert.equal(result.normalization?.version, "PRESCORE-TX-NORMALIZER-1");
  assert.equal(result.normalization?.originalCount, 44);
  assert.ok(result.transactions.every((item) => item.canonicalTransactionId && item.normalizationVersion === "PRESCORE-TX-NORMALIZER-1"));
});
