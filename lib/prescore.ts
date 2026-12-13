// Thin compatibility adapter kept for existing app/ and lib/workspace/ callers.
// All live 1C intake, screening, canonical batch normalization, and types live in
// lib/credit-engine/bank-intake.ts. Do not add new scoring or fields here.
export {
  analyzeBankStatement,
  analyzeBankStatements,
  analysisForStorage,
  inspectBankStatement,
  screenBankStatements,
  type Account51ReconciliationItemRecord,
  type Account51ReconciliationRecord,
  type AnalysisEvidence,
  type AnalysisResult,
  type FinancingRequestRecord,
  type NormalizedTransaction,
  type ProductFit,
  type Recommendation,
  type RiskSummary,
  type StatementInput,
  type StatementInspection,
  type StopFactor,
  type TransactionCategory,
  type TransactionDirection,
} from "./credit-engine/bank-intake.ts";
