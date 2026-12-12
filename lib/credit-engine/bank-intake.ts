import { reportedEndpoint, reconcileStatementBalances, statementMoney, type BalanceCheck } from "./metrics/statement-balances.ts";
import type { RiskShadowFields } from "./contracts/risk.ts";
import { buildRiskShadow } from "./risk/integration.ts";
import type { CreditHistoryInsight, CreditHistoryReport, CreditPortfolioComparison } from "../credit-history.ts";
import type { QuarterlyFinancialReport } from "../quarterly-report.ts";
import type { FinancialShadowFields } from "./financial-analysis/integration.ts";
import type { ReconciliationShadowFields } from "./contracts/reconciliation.ts";
import type { CreditPortfolioShadowFields } from "./contracts/credit-portfolio.ts";
import { portfolioForAnalysis } from "./credit-portfolio/integration.ts";
import { reconciliationForAnalysis } from "./reconciliation/integration.ts";
import {
  INFRASTRUCTURE_VERSIONS,
  type AnalysisIntegritySummary,
  type AnalysisSourceManifest,
  type DeduplicationDiagnostic,
  type InfrastructureVersions,
  type StatementScreeningResult,
} from "./contracts/sources.ts";
import { buildAnalysisIntegrity, sourceReference } from "./source-foundation.ts";
import {
  TRANSACTION_NORMALIZATION_VERSION,
  type CanonicalTransaction,
  type CanonicalTransactionQuality,
  type DirectionEvidence,
  type DuplicateStatus,
  type NormalizationSummary,
  type RelatedPartyStatus,
  type TransferPairConfidence,
} from "./contracts/transactions.ts";
import { adaptOneCDocument } from "./normalization/one-c-parser-adapter.ts";
import { normalizeTransaction } from "./normalization/transaction-normalizer.ts";
import { canonicalToLegacyFacts } from "./normalization/compatibility-adapter.ts";
import { deduplicateTransactions, EXACT_DUPLICATE_RULE } from "./normalization/deduplication.ts";
import { linkInternalTransfersAndReversals } from "./normalization/transfer-matching.ts";
import type { ClassificationSummary, TransactionClassification } from "./contracts/classification.ts";
import { classifyEconomicTransaction, summarizeClassifications } from "./classification/classifier.ts";
import type { BankStatementMetricsV2, MetricsComparisonSummary } from "./contracts/metrics.ts";
import { buildBankStatementMetricsV2, cashSeriesRows, classifyTransactions } from "./metrics/engine.ts";
import type { CASE_URGENCIES, FINANCING_PURPOSES, REQUESTED_PRODUCTS } from "./contracts/context.ts";
import type { ConflictResolution } from "./normalization/conflicts.ts";

export type TransactionDirection = "in" | "out" | "unknown";

export type TransactionCategory =
  | "revenue"
  | "loan_inflow"
  | "owner_funding"
  | "refund_in"
  | "tax"
  | "payroll"
  | "personal"
  | "cash"
  | "debt"
  | "leasing"
  | "supplier"
  | "refund_out"
  | "internal"
  | "other";

export type NormalizedTransaction = {
  id: string;
  canonicalTransactionId?: string;
  bankDocumentId?: string;
  date: string;
  amount: number;
  currency?: string;
  direction: TransactionDirection;
  directionEvidence?: DirectionEvidence;
  counterparty: string;
  counterpartyInn: string;
  purpose: string;
  category: TransactionCategory;
  categoryConfidence?: "high" | "medium" | "low";
  classificationEvidence?: string;
  account: string;
  sourceId?: string;
  sourceFileId?: string;
  sourceFileName?: string;
  bank?: string;
  sourceRow?: number;
  fileHash?: boolean;
  rawReference?: string;
  parserVersion?: string;
  classifierVersion?: string;
  normalizationVersion?: string;
  quality?: CanonicalTransactionQuality;
  duplicateStatus?: DuplicateStatus;
  duplicateOfTransactionId?: string;
  transferPairId?: string;
  transferPairConfidence?: TransferPairConfidence;
  possibleReversalOfTransactionId?: string;
  relatedPartyStatus?: RelatedPartyStatus;
  isOwnAccountTransfer?: boolean;
  classification?: TransactionClassification;
};

export type StopFactor = {
  code?: string;
  severity: "critical" | "warning" | "info";
  decisionClass?: "stop" | "manual-review" | "risk" | "information";
  source?: "Выписки" | "БФО" | "Квартальная отчётность" | "Правовой контур" | "БКИ" | "Сверка источников";
  period?: string;
  evidence?: string;
  needsReview?: boolean;
  title: string;
  detail: string;
  impact?: string;
  action?: string;
};

export type Recommendation = {
  product: string;
  title: string;
  rationale: string;
  action: string;
  expectedEffect?: string;
  horizon?: string;
  priority: "high" | "medium" | "low";
  trigger?: string;
  evidence?: string;
  relatedMetric?: string;
  source?: string;
  period?: string;
};

export type AnalysisEvidence = {
  id: string;
  conclusion: string;
  metric: string;
  value: string;
  source: string;
  period: string;
};

export type RiskSummary = {
  title: string;
  detail: string;
  source: string;
  evidence: string;
};

export type ProductFit = {
  product: string;
  status: "recommended" | "conditional" | "not-now";
  statusLabel: string;
  amountMin: number;
  amountMax: number;
  why: string[];
  conditions: string[];
};

export type StatementInput = {
  fileHash?: boolean;
  parserVersion?: string;
  text: string;
  fileName: string;
  sourceId?: string;
  contentHash?: string;
};

export type StatementInspection = {
  ownerEvidenceCount: number;
  fileName: string;
  companyInn: string;
  companyName: string;
  bankName: string;
  accounts: string[];
  periodFrom: string;
  periodTo: string;
  coveragePeriodFrom?: string;
  coveragePeriodTo?: string;
  openingBalanceKnown?: boolean;
  endingBalanceKnown?: boolean;
};

export type FinancingRequestRecord = {
  purpose: typeof FINANCING_PURPOSES[number];
  product: typeof REQUESTED_PRODUCTS[number];
  amount: number | null;
  termMonths: number | null;
  annualRatePercent: number | null;
  contractReference?: string;
  urgency?: typeof CASE_URGENCIES[number];
  receivedAt: string;
};

export type Account51ReconciliationItemRecord = {
  card: number | null;
  bank: number | null;
  diff: number | null;
};

export type Account51ReconciliationRecord = {
  version: "PRESCORE-ACCOUNT51-RECONCILIATION-1.0";
  comparable: boolean;
  status: "AGREES" | "DIFFERS" | "PERIOD_MISMATCH" | "BANK_MISSING";
  period: {
    bankFrom: string | null;
    bankTo: string | null;
    cardFrom: string;
    cardTo: string;
  };
  inflow: Account51ReconciliationItemRecord;
  outflow: Account51ReconciliationItemRecord;
  closingBalance: Account51ReconciliationItemRecord;
  warnings: string[];
};

export type AnalysisResult = FinancialShadowFields & ReconciliationShadowFields & CreditPortfolioShadowFields & RiskShadowFields & {
  checkoAttempt?: import("../external/checko-cache.ts").CheckoState;
  legalRegistryV1?: import("../legal-registry.ts").LegalRegistryV1;
  financingRequestV1?: FinancingRequestRecord;
  account51Reconciliation?: Account51ReconciliationRecord[];
  id: string;
  companyName: string;
  companyInn: string;
  fileName: string;
  sourceFiles: string[];
  bankNames: string[];
  periodFrom: string;
  periodTo: string;
  score: number;
  grade: string;
  readiness: string;
  createdAt: string;
  metrics: {
    months: number;
    statements: number;
    accounts: number;
    transactions: number;
    grossInflow: number;
    operatingInflow: number;
    nonOperatingInflow: number;
    unknownInflow: number;
    inflow: number;
    outflow: number;
    avgMonthlyInflow: number;
    monthlyTrend: number;
    volatility: number;
    topOneConcentration: number;
    topThreeConcentration: number;
    topFiveConcentration: number;
    largeIncomingShare: number;
    taxRegularity: number;
    riskyOutflowShare: number;
    debtServiceShare: number;
    endingBalance: number | null;
    liquidityDays: number | null;
    averageDailyBalance: number | null;
    minimumDailyBalance: number | null;
    cashGapDays: number | null;
    negativeBalanceDays: number | null;
    seasonality: number;
    supplierPaymentRegularity: number;
    dataQuality: number;
    estimatedLimitMin: number;
    estimatedLimitMax: number;
    stressLimitMax: number;
    currentMonthlyDebtPayment: number;
    baseMonthlyPaymentCapacity: number;
    stressMonthlyPaymentCapacity: number;
    stressMonthlyInflow: number;
    referenceTermMonths: number;
    referenceAnnualRate: number;
    limitConfidence: number;
  };
  monthly: Array<{ month: string; inflow: number; outflow: number }>;
  topCounterparties: Array<{ name: string; amount: number; share: number }>;
  factors: StopFactor[];
  topRisks: RiskSummary[];
  strengths: RiskSummary[];
  evidence: AnalysisEvidence[];
  recommendations: Recommendation[];
  productFits: ProductFit[];
  transactions: NormalizedTransaction[];
  warnings: string[];
  methodologyVersion?: string;
  creditHistory?: CreditHistoryReport;
  creditPortfolioComparison?: CreditPortfolioComparison;
  creditHistoryInsights?: CreditHistoryInsight[];
  quarterlyReport?: QuarterlyFinancialReport;
  sourceManifest?: AnalysisSourceManifest;
  integrity?: AnalysisIntegritySummary;
  screeningResults?: StatementScreeningResult[];
  deduplication?: DeduplicationDiagnostic;
  infrastructureVersions?: InfrastructureVersions;
  normalization?: NormalizationSummary;
  classification?: ClassificationSummary;
  metricsV2?: BankStatementMetricsV2;
  metricsComparison?: MetricsComparisonSummary;
  statementBalanceCheck?: BalanceCheck;
  transactionsTruncated?: boolean;
  storedTransactionCount?: number;
  originalTransactionCount?: number;
};

type AccountBlock = {
  declaredIn: number | null;
  declaredOut: number | null;
  account: string;
  openingBalance: number | null;
  endingBalance: number | null;
  periodFrom: string;
  periodTo: string;
};

type ParsedDocument = Record<string, string> & { __account?: string };

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const round = (value: number, digits = 0) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

function normalizeDate(value?: string) {
  if (!value) return "";
  const matched = value.trim().match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/);
  if (!matched) return "";
  const [, day, month, year] = matched;
  const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const stamp = Date.parse(iso);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === iso ? iso : "";
}

function normalizeAccount(value?: string) {
  return /^\d{20}$/.test((value ?? "").replace(/[ -]/g, "")) ? value!.replace(/[ -]/g, "") : "";
}

function normalizeInn(value?: string) {
  return /^(?:\d{10}|\d{12})$/.test((value ?? "").trim()) ? value!.trim() : "";
}

function field(record: Record<string, string>, ...names: string[]) {
  for (const name of names) if (record[name]) return record[name].trim();
  // Some bank 1C exporters vary only the key casing. Keep exact aliases
  // authoritative, then fall back to a case-insensitive lookup without
  // widening the accepted field names.
  const entries = Object.entries(record);
  for (const name of names) {
    const normalizedName = name.toLocaleLowerCase("ru-RU").replace(/ё/g, "е");
    const matched = entries.find(([key, value]) =>
      Boolean(value) && key.trim().toLocaleLowerCase("ru-RU").replace(/ё/g, "е") === normalizedName);
    if (matched) return matched[1].trim();
  }
  return "";
}

function companySideName(record: Record<string, string>, side: "payer" | "recipient") {
  return side === "payer"
    ? field(record, "Плательщик", "Плательщик1", "НаименованиеПлательщика", "ПлательщикНаименование")
    : field(record, "Получатель", "Получатель1", "НаименованиеПолучателя", "ПолучательНаименование");
}

function isBankInterfaceName(value: string) {
  const text = value.toLowerCase().replace(/ё/g, "е");
  return !value.trim() || /(psb[\s-]*online|псб[\s-]*онлайн|промсвязьбанк|client.?bank|клиент.?банк|банк.?клиент|internet.?bank|интернет.?банк|online.?bank|isimplebank|bankfaktura)/i.test(text);
}

function cleanCompanyName(value: string) {
  return value.replace(/\s+/g, " ").replace(/^[-–—\s]+|[-–—\s]+$/g, "").trim();
}

function bankNameFromHeader(header: Record<string, string>, fileName: string) {
  const source = `${field(header, "Отправитель", "Банк", "НаименованиеБанка")} ${fileName}`.toLowerCase().replace(/ё/g, "е");
  if (/(psb|псб|промсвяз)/.test(source)) return "ПСБ";
  if (/(alfa|альфа)/.test(source)) return "Альфа-Банк";
  if (/(tinkoff|тинькофф|t-bank|т-банк)/.test(source)) return "Т-Банк";
  if (/(sber|сбер)/.test(source)) return "СберБанк";
  if (/(vtb|втб)/.test(source)) return "ВТБ";
  if (/(modul|модуль)/.test(source)) return "Модульбанк";
  if (/(tochka|точка)/.test(source)) return "Банк Точка";
  if (/(ак\s*барс|ak\s*bars)/.test(source)) return "АК БАРС БАНК";
  if (/(совком)/.test(source)) return "Совкомбанк";
  if (/(урал.?фд)/.test(source)) return "Урал ФД";
  if (/(уралсиб)/.test(source)) return "Уралсиб";
  if (/(левобереж)/.test(source)) return "Банк «Левобережный»";
  if (/(райф)/.test(source)) return "Райффайзенбанк";
  if (/(ланта)/.test(source)) return "Ланта-Банк";
  if (/(новокиб)/.test(source)) return "НБК-Банк";
  if (/(углемет)/.test(source)) return "Углеметбанк";
  if (/(\bббр\b)/.test(source)) return "ББР Банк";
  if (/(\bсгб\b)/.test(source)) return "Банк СГБ";
  if (/(\bкхб\b)/.test(source)) return "КХБ";
  const sender = cleanCompanyName(field(header, "Отправитель", "Банк", "НаименованиеБанка"));
  return sender && !isBankInterfaceName(sender) ? sender : "Банк не определён";
}

function normalizedBankLabel(value: string) {
  const source = cleanCompanyName(value);
  const text = source.toLowerCase().replace(/ё/g, "е");
  if (!source || isBankInterfaceName(source) || /^(г\.|город\s)/.test(text)) return "";
  if (/(сбер)/.test(text)) return "СберБанк";
  if (/(альфа)/.test(text)) return "Альфа-Банк";
  if (/(тинькофф|т-банк)/.test(text)) return "Т-Банк";
  if (/(втб)/.test(text)) return "ВТБ";
  if (/(промсвяз|псб)/.test(text)) return "ПСБ";
  if (/(точка)/.test(text)) return "Банк Точка";
  if (/(модуль)/.test(text)) return "Модульбанк";
  if (/(уралсиб)/.test(text)) return "Уралсиб";
  if (/(фк\s*открытие|банк\s*[«\"]?открытие)/.test(text)) return "Банк «Открытие»";
  if (/(московский кредитный банк)/.test(text)) return "МКБ";
  if (/(газпромбанк|банк гпб)/.test(text)) return "Газпромбанк";
  if (/(локо.?банк)/.test(text)) return "ЛОКО-Банк";
  if (/(убрир)/.test(text)) return "УБРиР";
  if (/(совком)/.test(text)) return "Совкомбанк";
  if (/(райфф?айзен)/.test(text)) return "Райффайзенбанк";
  if (/(ак\s*барс)/.test(text)) return "АК БАРС БАНК";
  if (/(левобереж)/.test(text)) return "Банк «Левобережный»";
  if (/(ланта)/.test(text)) return "Ланта-Банк";
  if (/(углемет)/.test(text)) return "Углеметбанк";
  if (/(ббр)/.test(text)) return "ББР Банк";
  if (/(сгб)/.test(text)) return "Банк СГБ";
  if (/(агророс)/.test(text)) return "Банк Агророс";
  if (/(кузбасхимбанк)/.test(text)) return "Кузбассхимбанк";
  if (/(новокиб)/.test(text)) return "НОВОКИБ";
  if (/(урал\s*фд)/.test(text)) return "Урал ФД";
  return source;
}

function bankNameFromDocuments(documents: ParsedDocument[], accounts: AccountBlock[], header: Record<string, string>, fileName: string) {
  // Settlement accounts identify the client. Correspondent, bank loan and transit
  // accounts on a payment order supply no ownership evidence by themselves.
  const accountSet = new Set(accounts.map((item) => item.account).filter((a) => /^(?:40[5-8]|42[0-3])\d{17}$/.test(a)));
  const candidates = new Map<string, number>();
  const add = (value: string) => {
    const label = normalizedBankLabel(value);
    if (label) candidates.set(label, (candidates.get(label) ?? 0) + 1);
  };
  const addByBik = (bik: string) => {
    if (bik.replace(/\D/g, "") === "044525092") candidates.set("Модульбанк", (candidates.get("Модульбанк") ?? 0) + 1);
  };
  for (const doc of documents) {
    const payerAccount = normalizeAccount(field(doc, "ПлательщикСчет", "СчетПлательщика"));
    const recipientAccount = normalizeAccount(field(doc, "ПолучательСчет", "СчетПолучателя"));
    if (accountSet.has(payerAccount)) {
      addByBik(field(doc, "ПлательщикБИК", "БИКПлательщика"));
      add(field(doc, "ПлательщикБанк1", "БанкПлательщика", "ПлательщикБанк", "НаименованиеБанкаПлательщика"));
    }
    if (accountSet.has(recipientAccount)) {
      addByBik(field(doc, "ПолучательБИК", "БИКПолучателя"));
      add(field(doc, "ПолучательБанк1", "БанкПолучателя", "ПолучательБанк", "НаименованиеБанкаПолучателя"));
    }
  }
  const detected = [...candidates.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return detected || bankNameFromHeader(header, fileName);
}

function getCategory(purpose: string, direction: TransactionDirection, internal: boolean): Pick<NormalizedTransaction, "category" | "categoryConfidence" | "classificationEvidence"> {
  const text = purpose.toLowerCase().replace(/ё/g, "е");
  const result = (category: TransactionCategory, classificationEvidence: string, categoryConfidence: "high" | "medium" | "low" = "high") => ({ category, classificationEvidence, categoryConfidence });
  if (internal) return result("internal", "ИНН плательщика и получателя совпадает с владельцем счёта");
  if (direction === "in") {
    if (/(выдач|предоставлен|зачислен|транш|кредитн.*средств|кредит по|договор.*кредит|займ от|договор.*займ|финансирован.*фактор)/.test(text)) return result("loan_inflow", "Назначение содержит признаки кредита, займа или финансирования");
    if (/(взнос.*устав|вклад.*имущество|финансов.*помощ|пополнен.*собствен|взнос.*учред|от учредител|добавочн.*капитал)/.test(text)) return result("owner_funding", "Назначение содержит признаки взноса собственника или финансовой помощи");
    if (/(возврат.*ошиб|возврат.*излиш|возврат.*аванс|возврат.*денеж|возврат платеж|сторно)/.test(text)) return result("refund_in", "Назначение содержит признаки возврата или сторно");
    if (/(оплат[аы]?\s|оплата по|за товар|за услуг|за работ|по счет|по договор|реализац|выручк|эквайринг|маркетплейс)/.test(text)) return result("revenue", "Назначение подтверждает оплату товаров, работ или услуг");
    return result("other", "Нет достаточных признаков операционной выручки", "low");
  }
  if (/(налог|ндс|ндфл|фнс|уфк|страхов.*взнос|единый налоговый)/.test(text)) return result("tax", "Налоговое назначение платежа");
  if (/(заработн|зарплат|оплат.*труд|реестр.*сотруд|аванс.*сотруд)/.test(text)) return result("payroll", "Заработная плата или выплаты сотрудникам");
  if (/(выдач.*налич|сняти.*налич|чеков.*книж|cash)/.test(text)) return result("cash", "Снятие или выдача наличных");
  if (/(погашен.*кредит|процент.*кредит|погашен.*займ|возврат.*займ|основн.*долг|кредитн.*договор)/.test(text)) return result("debt", "Погашение долга или процентов");
  if (/(лизинг|лизингов)/.test(text)) return result("leasing", "Лизинговый платёж");
  if (/(возврат.*покупател|возврат.*оплат|возврат.*аванс|сторно)/.test(text)) return result("refund_out", "Возврат покупателю или сторно");
  if (/(физическ.*лиц|перевод.*карт|материал.*помощ|подотчет)/.test(text)) return result("personal", "Перевод физическому лицу или подотчёт");
  if (/(оплат|счет|договор|товар|услуг|работ|аренд|постав)/.test(text)) return result("supplier", "Оплата поставщику или подрядчику");
  return result("other", "Назначение не классифицировано", "low");
}

function parseExchange(text: string) {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n").map((line) => line.trim());
  if (!lines.some((line) => line.toLowerCase().includes("1cclientbankexchange"))) {
    throw new Error("Файл не похож на 1CClientBankExchange TXT");
  }

  const header: Record<string, string> = {};
  const accounts: AccountBlock[] = [];
  const documents: ParsedDocument[] = [];
  let accountFields: Record<string, string> | null = null;
  let documentFields: ParsedDocument | null = null;
  let currentAccount = "";

  let documentStart = 0;
  for (const [index, line] of lines.entries()) {
    if (line === "СекцияРасчСчет") {
      accountFields = {};
      continue;
    }
    if (line === "КонецРасчСчет") {
      if (accountFields) {
        currentAccount = normalizeAccount(field(accountFields, "РасчСчет")) || currentAccount;
        accounts.push({
          account: currentAccount,
          openingBalance: statementMoney(field(accountFields, "НачальныйОстаток")),
          declaredIn: statementMoney(field(accountFields, "ВсегоПоступило")),
          declaredOut: statementMoney(field(accountFields, "ВсегоСписано")),
          endingBalance: statementMoney(field(accountFields, "КонечныйОстаток")),
          periodFrom: normalizeDate(field(accountFields, "ДатаНачала")),
          periodTo: normalizeDate(field(accountFields, "ДатаКонца")),
        });
      }
      accountFields = null;
      continue;
    }
    if (line.startsWith("СекцияДокумент=")) {
      documentStart = index + 1;
      documentFields = { ТипДокумента: line.slice(line.indexOf("=") + 1), __account: currentAccount };
      continue;
    }
    if (line === "КонецДокумента") {
      if (documentFields) documents.push({ ...documentFields, __sourceRow: String(documentStart) });
      documentFields = null;
      continue;
    }
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (documentFields) documentFields[key] = value;
    else if (accountFields) accountFields[key] = value;
    else header[key] = value;
  }

  // Russian 40817 accounts belong to individuals. A bank TXT for such an
  // account may be readable, but it is not corporate settlement turnover.
  // Reject the source rather than risk mixing private cash flow into B-Score.
  if (accounts.some(({ account }) => /^40817\d{15}$/.test(account))) {
    throw new Error("Личный счёт 40817 не является подтверждённым расчётным счётом компании.");
  }
  if (!documents.length) throw new Error("В выписке нет операций. Владение счётом по этой выписке не подтверждено.");
  const rubleCode = (code: string) => !code || /^(?:RUB|RUR|643|810|руб\.?|российский рубль)$/i.test(code.trim());
  const isForeignAccount = (account: string) => /^\d{20}$/.test(account) && !["643", "810"].includes(account.slice(5, 8));
  const foreignAccountSet = new Set(accounts.filter(({ account }) => isForeignAccount(account)).map(({ account }) => account));
  const rubleAccounts = accounts.filter(({ account }) => !foreignAccountSet.has(account));
  const rubleDocuments = documents.filter((doc) => {
    if (!rubleCode(field(doc, "Валюта", "КодВалюты"))) return false;
    const payer = normalizeAccount(field(doc, "ПлательщикСчет", "СчетПлательщика"));
    const recipient = normalizeAccount(field(doc, "ПолучательСчет", "СчетПолучателя"));
    if ((payer && foreignAccountSet.has(payer)) || (recipient && foreignAccountSet.has(recipient))) return false;
    return true;
  });
  const headerForeign = !rubleCode(field(header, "Валюта", "КодВалюты"));
  const skippedForeignCurrency = headerForeign || foreignAccountSet.size > 0 || rubleDocuments.length < documents.length;
  if (skippedForeignCurrency && (headerForeign || !rubleAccounts.length || !rubleDocuments.length)) {
    throw new Error("Для рублёвого анализа нужны выписки в рублях. Валютные суммы требуют отдельного расчёта.");
  }
  // Some bank 1C exports put every dated account section before every
  // payment document. The most recently printed section is then NOT the
  // payment's account. Resolve the posting account from the document's
  // own payer/recipient side, never from an unrelated preceding section.
  const declared = new Set(rubleAccounts.map((item) => item.account).filter(Boolean));
  for (const document of rubleDocuments) {
    const payer = normalizeAccount(field(document, "ПлательщикСчет", "СчетПлательщика"));
    const recipient = normalizeAccount(field(document, "ПолучательСчет", "СчетПолучателя"));
    const payerOwn = Boolean(payer && declared.has(payer));
    const recipientOwn = Boolean(recipient && declared.has(recipient));
    if (payerOwn && !recipientOwn) document.__account = payer;
    else if (recipientOwn && !payerOwn) document.__account = recipient;
    else if (payerOwn && recipientOwn) {
      // Two genuine company accounts: the bank's posting-side date identifies
      // the outgoing vs incoming leg. Do not infer a leg from payment number.
      const debit = Boolean(field(document, "ДатаСписано"));
      const credit = Boolean(field(document, "ДатаПоступило"));
      document.__account = debit !== credit ? (debit ? payer : recipient)
        : (declared.has(normalizeAccount(document.__account)) ? document.__account : "");
    } else {
      // Neither party account is in the declared corporate account sections.
      // A neighboring section is not positive ownership evidence.
      document.__account = "";
    }
  }
  return { header, accounts: rubleAccounts, documents: rubleDocuments, skippedForeignCurrency };
}

function deriveIdentity(documents: ParsedDocument[], accounts: AccountBlock[], header: Record<string, string> = {}) {
  // Settlement accounts identify the client. Correspondent, bank loan and transit
  // accounts on a payment order supply no ownership evidence by themselves.
  const accountSet = new Set(accounts.map((item) => item.account).filter((a) => /^(?:40[5-8]|42[0-3])\d{17}$/.test(a)));
  const candidates = new Map<string, { inn: string; names: Map<string, number>; hits: number }>();
  const evidencedAccounts = new Set<string>();
  const addCandidate = (account: string, inn: string, name: string) => {
    if (!inn) return;
    evidencedAccounts.add(account);
    const value = candidates.get(inn) ?? { inn, names: new Map<string, number>(), hits: 0 };
    value.hits += 1;
    const cleaned = cleanCompanyName(name);
    if (cleaned && !isBankInterfaceName(cleaned)) value.names.set(cleaned, (value.names.get(cleaned) ?? 0) + 1);
    candidates.set(inn, value);
  };
  for (const doc of documents) {
    const payerAccount = normalizeAccount(field(doc, "ПлательщикСчет", "СчетПлательщика"));
    const recipientAccount = normalizeAccount(field(doc, "ПолучательСчет", "СчетПолучателя"));
    const payerInn = normalizeInn(field(doc, "ПлательщикИНН", "ИННПлательщика"));
    const recipientInn = normalizeInn(field(doc, "ПолучательИНН", "ИННПолучателя"));
    if (accountSet.has(payerAccount) && payerInn) {
      addCandidate(payerAccount, payerInn, companySideName(doc, "payer"));
    }
    if (accountSet.has(recipientAccount) && recipientInn) {
      addCandidate(recipientAccount, recipientInn, companySideName(doc, "recipient"));
    }
  }
  // Require owner evidence only for accounts that actually have postings in
  // this export. A declared but inactive account must not invalidate an
  // otherwise valid statement batch.
  const activeAccounts = new Set(documents
    .map((doc) => normalizeAccount(doc.__account))
    .filter((account): account is string => Boolean(account)));
  if (accounts.some((a) => activeAccounts.has(a.account) && !evidencedAccounts.has(a.account))) {
    throw new Error("По одному из активных счетов нет подтверждения владельца по ИНН и стороне операции.");
  }
  if (candidates.size > 1) throw new Error("По указанным счетам найдены разные ИНН владельцев. Проверьте состав файла.");
  const selected = [...candidates.values()][0];
  if (!selected) return { inn: "", name: "Компания", hits: 0 };
  const rankedNames = [...selected.names.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
  const headerName = cleanCompanyName(field(header, "ВладелецСчета", "Организация", "Клиент", "Наименование"));
  const name = rankedNames[0]?.[0] || (!isBankInterfaceName(headerName) ? headerName : "") || `Компания ИНН ${selected.inn}`;
  return { inn: selected.inn, name, hits: selected.hits };
}

export function inspectBankStatement(text: string, fileName = "bank.txt"): StatementInspection {
  const { header, accounts, documents } = parseExchange(text);
  const identity = deriveIdentity(documents, accounts, header);
  const dates = documents.map((doc) => normalizeDate(field(doc, "Дата"))).filter(Boolean).sort();
  const declaredFrom = [...accounts.map((item) => item.periodFrom), normalizeDate(field(header, "ДатаНачала"))].filter(Boolean).sort()[0];
  const declaredTo = [...accounts.map((item) => item.periodTo), normalizeDate(field(header, "ДатаКонца"))].filter(Boolean).sort().at(-1);
  return {
    fileName,
    companyInn: identity.inn,
    companyName: identity.name,
    ownerEvidenceCount: identity.hits,
    bankName: bankNameFromDocuments(documents, accounts, header, fileName),
    accounts: [...new Set(accounts.map((item) => item.account).filter(Boolean))],
    periodFrom: dates[0] || normalizeDate(field(header, "ДатаНачала")),
    periodTo: dates[dates.length - 1] || normalizeDate(field(header, "ДатаКонца")),
    coveragePeriodFrom: declaredFrom || undefined,
    coveragePeriodTo: declaredTo || undefined,
    openingBalanceKnown: accounts.length > 0 && accounts.every((item) => item.openingBalance !== null),
    endingBalanceKnown: accounts.length > 0 && accounts.every((item) => item.endingBalance !== null),
  };
}

export function screenBankStatements(inputs: StatementInput[], anchorInn = "") {
  const recognized: Array<StatementInput & { inspection: StatementInspection }> = [];
  const unrecognizedFiles: string[] = [];
  const provisional: Array<{ input: StatementInput; inspection?: StatementInspection; status?: StatementScreeningResult["status"]; reason?: string }> = [];
  for (const input of inputs) {
    try {
      if (!input.text.toLowerCase().includes("1cclientbankexchange")) {
        unrecognizedFiles.push(input.fileName);
        provisional.push({ input, status: "UNSUPPORTED", reason: "Файл не содержит заголовок 1CClientBankExchange." });
        continue;
      }
      const inspection = inspectBankStatement(input.text, input.fileName);
      if (!inspection.companyInn) {
        unrecognizedFiles.push(input.fileName);
        provisional.push({ input, inspection, status: "INVALID", reason: "Не удалось определить ИНН владельца счёта." });
        continue;
      }
      recognized.push({ ...input, inspection });
      provisional.push({ input, inspection });
    } catch (error) {
      unrecognizedFiles.push(input.fileName);
      provisional.push({ input, status: "UNRECOGNIZED", reason: error instanceof Error ? error.message : "Структура выписки не распознана." });
    }
  }
  const companyInn = anchorInn || recognized[0]?.inspection.companyInn || "";
  const accepted: StatementInput[] = [];
  const seenHashes = new Set<string>();
  const screeningResults: StatementScreeningResult[] = provisional.map((item) => {
    const inspection = item.inspection;
    let status = item.status;
    let reason = item.reason;
    if (!status && inspection) {
      if (inspection.companyInn !== companyInn) {
        status = "COMPANY_MISMATCH";
        reason = `ИНН файла ${inspection.companyInn} не совпадает с ИНН выбранной компании ${companyInn}.`;
      } else if (item.input.contentHash && seenHashes.has(item.input.contentHash)) {
        status = "DUPLICATE";
        reason = "Файл с таким SHA-256 уже присутствует в наборе.";
      } else {
        status = "ACCEPTED";
        if (item.input.contentHash) seenHashes.add(item.input.contentHash);
        accepted.push(item.input);
      }
    }
    return {
      fileName: item.input.fileName,
      status: status ?? "INVALID",
      detectedInn: inspection?.companyInn,
      expectedInn: companyInn || undefined,
      bankName: inspection?.bankName,
      periodFrom: inspection?.coveragePeriodFrom ?? inspection?.periodFrom,
      periodTo: inspection?.coveragePeriodTo ?? inspection?.periodTo,
      sourceId: item.input.sourceId,
      contentHash: item.input.contentHash,
      openingBalanceStatus: inspection ? (inspection.openingBalanceKnown ? "KNOWN" : "UNKNOWN") : undefined,
      endingBalanceStatus: inspection ? (inspection.endingBalanceKnown ? "KNOWN" : "UNKNOWN") : undefined,
      reason,
    };
  });
  return {
    companyInn,
    accepted: companyInn ? accepted : [],
    unrecognizedFiles,
    screeningResults,
  };
}

function monthLabel(key: string) {
  const [year, month] = key.split("-");
  const labels = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
  return `${labels[Number(month) - 1]} ${year.slice(2)}`;
}

type CanonicalTransactionBatch = {
  retained: CanonicalTransaction[];
  eligibleOriginalCount: number;
  deduplication: ReturnType<typeof deduplicateTransactions>;
  normalization: NormalizationSummary;
};

function buildCanonicalTransactionBatch(inputs: StatementInput[], resolutions: ConflictResolution[] = []): CanonicalTransactionBatch {
  const canonical: CanonicalTransaction[] = [];
  const reconciledSources = new Set<string>();
  for (const input of inputs) {
    const { header, accounts, documents } = parseExchange(input.text);
    const identity = deriveIdentity(documents, accounts, header);
    const bank = bankNameFromDocuments(documents, accounts, header, input.fileName);
    const sourceId = input.sourceId || `statement:${input.contentHash || input.fileName}`;
    const companyAccounts = accounts.map((item) => item.account).filter(Boolean);
    const sourceStart = canonical.length;
    documents.forEach((document, ordinal) => {
      const item = normalizeTransaction(adaptOneCDocument(document, {
        companyInn: identity.inn,
        companyAccounts,
        bank,
        sourceId,
        sourceFileId: sourceId,
        sourceFileName: input.fileName,
        sourceRow: Number(document.__sourceRow),
        rawReference: sourceReference(input.contentHash || ""),
        parserVersion: input.parserVersion ?? INFRASTRUCTURE_VERSIONS.statementParser,
        ordinal,
      }));
      if (input.fileHash) item.fileHash = true;
      canonical.push(item);
    });
    const observations = canonical.slice(sourceStart);
    // Distinct entries can share a payment number. Treat them as bank postings
    // only if every row jointly explains the bank's own totals and balances.
    if (observations.every((t) => t.amount !== null && t.amount > 0 && t.date) &&
        reconcileStatementBalances(accounts, observations.map(canonicalToLegacyFacts), false, true).state === "VERIFIED") {
      reconciledSources.add(sourceId);
    }
  }
  const eligible = canonical.filter((item) => item.date && item.amount !== null && item.amount > 0);
  const deduplication = deduplicateTransactions(eligible, resolutions, reconciledSources);
  const links = linkInternalTransfersAndReversals(deduplication.retained);
  const summaryWarnings = [...new Set(canonical.flatMap((item) => item.quality.warnings))];
  const normalization: NormalizationSummary = {
    version: TRANSACTION_NORMALIZATION_VERSION,
    originalCount: canonical.length,
    normalizedCount: canonical.length,
    retainedCount: deduplication.retained.length,
    invalidCount: canonical.length - eligible.length,
    exactDuplicateCount: deduplication.exactDuplicateCount,
    probableDuplicateCount: deduplication.probableDuplicateCount,
    ownTransferCount: deduplication.retained.filter((item) => item.isOwnAccountTransfer).length,
    transferPairCount: links.transferPairCount,
    possibleReversalCount: links.possibleReversalCount,
    unknownDirectionCount: deduplication.retained.filter((item) => item.direction === "UNKNOWN").length,
    warnings: summaryWarnings,
  };
  return { retained: deduplication.retained, eligibleOriginalCount: eligible.length, deduplication, normalization };
}

function analyzeCombinedStatement(
  text: string,
  fileName: string,
  sourceFiles: string[],
  bankNames: string[],
  canonicalBatch: CanonicalTransactionBatch,
): AnalysisResult {
  const { header, accounts, documents, skippedForeignCurrency } = parseExchange(text);
  const identity = deriveIdentity(documents, accounts, header);
  const warnings: string[] = [];
  if (skippedForeignCurrency) warnings.push("FOREIGN_CURRENCY_ACCOUNT_SKIPPED");

  const shadowClassifications: Array<{ transaction: CanonicalTransaction; classification: TransactionClassification }> = [];
  const transactions = canonicalBatch.retained.map((item): NormalizedTransaction => {
    const facts = canonicalToLegacyFacts(item);
    const payerInn = normalizeInn(item.rawValues.payerInn || "");
    const recipientInn = normalizeInn(item.rawValues.recipientInn || "");
    const internal = Boolean(identity.inn && payerInn === identity.inn && recipientInn === identity.inn);
    const legacyClassification = getCategory(facts.purpose, facts.direction, internal);
    const classification = classifyEconomicTransaction(item, { legacyCategory: legacyClassification.category });
    shadowClassifications.push({ transaction: item, classification });
    return { ...facts, ...legacyClassification, classification };
  });

  if (!transactions.length) throw new Error("Документы найдены, но даты или суммы не удалось распознать");
  const unknownCount = transactions.filter((item) => item.direction === "unknown").length;
  if (unknownCount) warnings.push(`Не определено направление у ${unknownCount} операций`);

  const external = transactions.filter((item) => item.category !== "internal");
  const incoming = external.filter((item) => item.direction === "in");
  const outgoing = external.filter((item) => item.direction === "out");
  const operatingIncoming = incoming.filter((item) => item.category === "revenue");
  const grossInflow = incoming.reduce((sum, item) => sum + item.amount, 0);
  const inflow = operatingIncoming.reduce((sum, item) => sum + item.amount, 0);
  const unknownInflow = incoming.filter((item) => item.category === "other").reduce((sum, item) => sum + item.amount, 0);
  const nonOperatingInflow = Math.max(0, grossInflow - inflow - unknownInflow);
  const outflow = outgoing.reduce((sum, item) => sum + item.amount, 0);
  const dates = transactions.map((item) => item.date).sort();
  const periodFrom = dates[0];
  const periodTo = dates[dates.length - 1];
  const monthKeys = [...new Set(transactions.map((item) => item.date.slice(0, 7)))].sort();
  const months = monthKeys.length;
  const monthly = monthKeys.map((month) => ({
    month: monthLabel(month),
    inflow: operatingIncoming.filter((item) => item.date.startsWith(month)).reduce((sum, item) => sum + item.amount, 0),
    outflow: outgoing.filter((item) => item.date.startsWith(month)).reduce((sum, item) => sum + item.amount, 0),
  }));
  const avgMonthlyInflow = months ? inflow / months : 0;
  const mean = avgMonthlyInflow;
  const variance = months ? monthly.reduce((sum, item) => sum + (item.inflow - mean) ** 2, 0) / months : 0;
  const volatility = mean ? Math.sqrt(variance) / mean : 1;
  const split = Math.max(1, Math.floor(months / 2));
  const firstAverage = monthly.slice(0, split).reduce((sum, item) => sum + item.inflow, 0) / split;
  const lastRows = monthly.slice(-split);
  const lastAverage = lastRows.reduce((sum, item) => sum + item.inflow, 0) / Math.max(1, lastRows.length);
  const monthlyTrend = firstAverage ? (lastAverage / firstAverage - 1) * 100 : 0;

  const counterparties = new Map<string, number>();
  for (const item of operatingIncoming) {
    const key = item.counterpartyInn || item.counterparty;
    counterparties.set(key, (counterparties.get(key) ?? 0) + item.amount);
  }
  const ranked = [...counterparties.entries()].map(([key, amount]) => {
    const tx = operatingIncoming.find((item) => (item.counterpartyInn || item.counterparty) === key);
    return { name: tx?.counterparty ?? key, amount, share: inflow ? amount / inflow : 0 };
  }).sort((a, b) => b.amount - a.amount);
  const topOneConcentration = ranked[0]?.share ?? 0;
  const topThreeConcentration = ranked.slice(0, 3).reduce((sum, item) => sum + item.share, 0);
  const topFiveConcentration = ranked.slice(0, 5).reduce((sum, item) => sum + item.share, 0);
  const largestIncoming = [...operatingIncoming].sort((a, b) => b.amount - a.amount).slice(0, 3).reduce((sum, item) => sum + item.amount, 0);
  const largeIncomingShare = inflow ? largestIncoming / inflow : 0;
  const taxMonths = new Set(outgoing.filter((item) => item.category === "tax").map((item) => item.date.slice(0, 7))).size;
  const taxRegularity = months ? taxMonths / months : 0;
  const supplierMonths = new Set(outgoing.filter((item) => item.category === "supplier").map((item) => item.date.slice(0, 7))).size;
  const supplierPaymentRegularity = months ? supplierMonths / months : 0;
  const riskyOutflow = outgoing.filter((item) => ["personal", "cash"].includes(item.category)).reduce((sum, item) => sum + item.amount, 0);
  const debtPayments = cashSeriesRows(classifyTransactions(transactions), "debtService");
  const debtOutflow = debtPayments.reduce((sum, item) => sum + Math.round(item.amount * 100), 0) / 100;
  const riskyOutflowShare = outflow ? riskyOutflow / outflow : 0;
  const debtServiceShare = inflow ? debtOutflow / inflow : 0;
  const statementBalanceCheck = reconcileStatementBalances(accounts, transactions,
    canonicalBatch.normalization.invalidCount > 0 || !!canonicalBatch.deduplication.conflicts?.length);
  const endingBalance = statementBalanceCheck.state === "VERIFIED" ? statementBalanceCheck.closing : reportedEndpoint(accounts);
  const avgDailyOutflow = outflow / Math.max(1, months * 30.4);
  const liquidityDays = endingBalance === null || !avgDailyOutflow ? null : endingBalance / avgDailyOutflow;

  let averageDailyBalance: number | null = null;
  let minimumDailyBalance: number | null = null;
  let cashGapDays: number | null = null;
  let negativeBalanceDays: number | null = null;
  if (statementBalanceCheck.state === "VERIFIED") {
    let balanceCents = Math.round(statementBalanceCheck.opening * 100);
    const byDay = new Map<string, number>();
    for (const item of transactions) {
      const cents = Math.round(item.amount * 100);
      byDay.set(item.date, (byDay.get(item.date) ?? 0) + (item.direction === "in" ? cents : -cents));
    }
    const daily: number[] = [];
    const cursor = new Date(statementBalanceCheck.from + "T00:00:00Z");
    const end = new Date(statementBalanceCheck.to + "T00:00:00Z");
    while (cursor <= end) {
      const key = cursor.toISOString().slice(0, 10);
      balanceCents += byDay.get(key) ?? 0;
      daily.push(balanceCents / 100);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    if (daily.length) {
      averageDailyBalance = daily.reduce((sum, value) => sum + value, 0) / daily.length;
      minimumDailyBalance = Math.min(...daily);
      negativeBalanceDays = daily.filter((value) => value < 0).length;
      const gapThreshold = Math.max(0, avgDailyOutflow * 3);
      cashGapDays = daily.filter((value) => value < gapThreshold).length;
    }
  }
  const seasonality = monthly.length > 1 && mean ? Math.max(...monthly.map((item) => item.inflow)) / mean : 1;

  const requiredFields = transactions.length * 4;
  const actualFields = transactions.reduce((sum, item) => sum + Number(Boolean(item.date)) + Number(Boolean(item.amount)) + Number(item.direction !== "unknown") + Number(Boolean(item.counterparty)), 0);
  const historyQuality = clamp(months / 6);
  const dataQuality = clamp((actualFields / Math.max(1, requiredFields)) * 0.75 + historyQuality * 0.25);

  const coveredMonths = statementBalanceCheck.state === "VERIFIED"
    ? (Number(statementBalanceCheck.to.slice(0, 4)) - Number(statementBalanceCheck.from.slice(0, 4))) * 12
      + Number(statementBalanceCheck.to.slice(5, 7)) - Number(statementBalanceCheck.from.slice(5, 7)) + 1
    : months;
  const currentMonthlyDebtPayment = coveredMonths ? debtOutflow / coveredMonths : 0;

  return {
    statementBalanceCheck,
    id: globalThis.crypto?.randomUUID?.() ?? `analysis-${Date.now()}`,
    companyName: identity.name || field(header, "Отправитель") || "Компания",
    companyInn: identity.inn,
    fileName,
    sourceFiles,
    bankNames,
    periodFrom,
    periodTo,
    // Neutral compatibility defaults; canonical scoring lives in production/orchestrator.ts.
    score: 0,
    grade: "—",
    readiness: "Недостаточно данных",
    createdAt: new Date().toISOString(),
    metrics: {
      months,
      statements: sourceFiles.length,
      accounts: new Set(accounts.map((item) => item.account).filter(Boolean)).size,
      transactions: transactions.length,
      grossInflow: round(grossInflow, 2),
      operatingInflow: round(inflow, 2),
      nonOperatingInflow: round(nonOperatingInflow, 2),
      unknownInflow: round(unknownInflow, 2),
      inflow: round(inflow, 2),
      outflow: round(outflow, 2),
      avgMonthlyInflow: round(avgMonthlyInflow, 2),
      monthlyTrend: round(monthlyTrend, 1),
      volatility: round(volatility, 2),
      topOneConcentration: round(topOneConcentration, 4),
      topThreeConcentration: round(topThreeConcentration, 4),
      topFiveConcentration: round(topFiveConcentration, 4),
      largeIncomingShare: round(largeIncomingShare, 4),
      taxRegularity: round(taxRegularity, 4),
      riskyOutflowShare: round(riskyOutflowShare, 4),
      debtServiceShare: round(debtServiceShare, 4),
      endingBalance: endingBalance === null ? null : round(endingBalance, 2),
      liquidityDays: liquidityDays === null ? null : round(liquidityDays, 1),
      averageDailyBalance: averageDailyBalance === null ? null : round(averageDailyBalance, 2),
      minimumDailyBalance: minimumDailyBalance === null ? null : round(minimumDailyBalance, 2),
      cashGapDays,
      negativeBalanceDays,
      seasonality: round(seasonality, 2),
      supplierPaymentRegularity: round(supplierPaymentRegularity, 4),
      dataQuality: round(dataQuality * 100),
      currentMonthlyDebtPayment: round(currentMonthlyDebtPayment, 2),
      estimatedLimitMin: 0,
      estimatedLimitMax: 0,
      stressLimitMax: 0,
      baseMonthlyPaymentCapacity: 0,
      stressMonthlyPaymentCapacity: 0,
      stressMonthlyInflow: 0,
      referenceTermMonths: 0,
      referenceAnnualRate: 0,
      limitConfidence: 0,
    },
    monthly,
    topCounterparties: ranked.slice(0, 5).map((item) => ({ ...item, amount: round(item.amount, 2), share: round(item.share, 4) })),
    factors: [],
    topRisks: [],
    strengths: [],
    evidence: [],
    recommendations: [],
    productFits: [],
    transactions,
    deduplication: {
      ...(canonicalBatch.deduplication.conflicts.length ? { conflicts: canonicalBatch.deduplication.conflicts } : {}),
      originalCount: canonicalBatch.eligibleOriginalCount,
      removedCount: canonicalBatch.eligibleOriginalCount - transactions.length,
      retainedCount: transactions.length,
      sourceFiles,
      rule: EXACT_DUPLICATE_RULE,
      candidates: canonicalBatch.deduplication.candidates.length
        ? canonicalBatch.deduplication.candidates.map((item) => ({
          ...item,
          status: item.rule === EXACT_DUPLICATE_RULE ? "EXACT" as const : "PROBABLE" as const,
        }))
        : undefined,
      candidatesTruncated: canonicalBatch.deduplication.candidatesTruncated || undefined,
      exactDuplicateCount: canonicalBatch.deduplication.exactDuplicateCount,
      probableDuplicateCount: canonicalBatch.deduplication.probableDuplicateCount,
    },
    normalization: canonicalBatch.normalization,
    classification: summarizeClassifications(shadowClassifications),
    warnings,
    methodologyVersion: "PRESCORE-CORE-2026.08",
  };
}

export function analyzeBankStatement(text: string, fileName = "bank.txt"): AnalysisResult {
  const inspection = inspectBankStatement(text, fileName);
  if (!inspection.companyInn) throw new Error(`В выписке «${fileName}» не найден ИНН владельца счёта`);
  const input: StatementInput = { text, fileName, sourceId: `statement:${fileName}` };
  const result = analyzeCombinedStatement(text, fileName, [fileName], [inspection.bankName], buildCanonicalTransactionBatch([input]));
  return addSourceFoundation(result, [input], [inspection], [{
    fileName,
    status: "ACCEPTED",
    detectedInn: inspection.companyInn,
    expectedInn: inspection.companyInn,
    bankName: inspection.bankName,
    periodFrom: inspection.coveragePeriodFrom ?? inspection.periodFrom,
    periodTo: inspection.coveragePeriodTo ?? inspection.periodTo,
    sourceId: input.sourceId,
    openingBalanceStatus: inspection.openingBalanceKnown ? "KNOWN" : "UNKNOWN",
    endingBalanceStatus: inspection.endingBalanceKnown ? "KNOWN" : "UNKNOWN",
  }]);
}

export function analyzeBankStatements(submitted: StatementInput[], options: { screeningResults?: StatementScreeningResult[]; conflictResolutions?: ConflictResolution[] } = {}): AnalysisResult {
  if (!submitted.length) throw new Error("Добавьте хотя бы одну банковскую выписку");
  // The HTTP route screens the batch. Direct callers may also pass a copy of
  // the same journal. Keep it in the receipt, never in the posting population.
  const seen = new Set<string>();
  const inputs = submitted.filter((input) => {
    if (seen.has(input.text)) return false;
    seen.add(input.text);
    return true;
  });
  const inspections = inputs.map((input) => inspectBankStatement(input.text, input.fileName));
  const owner = inspections.find((item) => item.companyInn);
  if (!owner) throw new Error("Не удалось определить ИНН владельца счетов");
  for (const item of inspections) {
    if (!item.companyInn) throw new Error(`В выписке «${item.fileName}» не найден ИНН владельца счёта`);
    if (item.companyInn !== owner.companyInn) {
      throw new Error(`Выписка «${item.fileName}» относится к ИНН ${item.companyInn}, а выбранная компания — ИНН ${owner.companyInn}. Объединение запрещено.`);
    }
  }
  const combined = inputs.map((input) => input.text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/^КонецФайла\s*$/gim, "")).join("\n");
  const sourceFiles = inputs.map((item) => item.fileName);
  const bankNames = [...new Set(inspections.map((item) => item.bankName))];
  const label = inputs.length === 1 ? inputs[0].fileName : `${inputs.length} выписки · ${bankNames.join(", ")}`;
  const result = analyzeCombinedStatement(combined, label, sourceFiles, bankNames, buildCanonicalTransactionBatch(inputs, options.conflictResolutions));
  const screeningResults = options.screeningResults ?? inspections.map((inspection, index): StatementScreeningResult => ({
    fileName: inspection.fileName,
    status: "ACCEPTED",
    detectedInn: inspection.companyInn,
    expectedInn: owner.companyInn,
    bankName: inspection.bankName,
    periodFrom: inspection.coveragePeriodFrom ?? inspection.periodFrom,
    periodTo: inspection.coveragePeriodTo ?? inspection.periodTo,
    sourceId: inputs[index].sourceId,
    contentHash: inputs[index].contentHash,
    openingBalanceStatus: inspection.openingBalanceKnown ? "KNOWN" : "UNKNOWN",
    endingBalanceStatus: inspection.endingBalanceKnown ? "KNOWN" : "UNKNOWN",
  }));
  if (!options.screeningResults && submitted.length !== inputs.length) {
    const receiptsByText = new Map(inputs.map((input, index) => [input.text, screeningResults[index]]));
    seen.clear();
    const receipts = submitted.map((input) => {
      const original = receiptsByText.get(input.text)!;
      if (seen.has(input.text)) return { ...original, fileName: input.fileName, status: "DUPLICATE" as const,
        reason: "Содержимое выписки уже присутствует в наборе." };
      seen.add(input.text);
      return original;
    });
    return addSourceFoundation(result, inputs, inspections, receipts);
  }
  return addSourceFoundation(result, inputs, inspections, screeningResults);
}

function addSourceFoundation(
  result: AnalysisResult,
  inputs: StatementInput[],
  inspections: StatementInspection[],
  screeningResults: StatementScreeningResult[],
): AnalysisResult {
  const bankStatements = inputs.map((input, index) => {
    const inspection = inspections[index];
    const parsedInput = parseExchange(input.text);
    const warnings: string[] = [];
    if (parsedInput.skippedForeignCurrency) warnings.push("FOREIGN_CURRENCY_ACCOUNT_SKIPPED");
    if (!inspection.openingBalanceKnown) warnings.push("Начальный остаток не подтверждён для всех счетов источника.");
    if (!inspection.endingBalanceKnown) warnings.push("Конечный остаток не подтверждён для всех счетов источника.");
    return {
      sourceId: input.sourceId || `statement:${input.contentHash || `${index + 1}:${input.fileName}`}`,
      sourceType: "BANK_STATEMENT" as const,
      status: "READY" as const,
      periodBasis: inspection.coveragePeriodFrom && inspection.coveragePeriodTo ? "DECLARED" as const : "OBSERVED_ONLY" as const,
      companyInn: inspection.companyInn,
      companyName: inspection.companyName,
      ownerEvidence: { rule: "DECLARED_ACCOUNT_AND_PARTY_INN" as const, matchingSides: inspection.ownerEvidenceCount },
      accountCoverage: parsedInput.accounts.map((a) => ({ account: a.account, periodFrom: a.periodFrom || inspection.coveragePeriodFrom, periodTo: a.periodTo || inspection.coveragePeriodTo })).filter((a) => a.account),
      fileName: input.fileName,
      sourceName: inspection.bankName,
      periodFrom: inspection.coveragePeriodFrom ?? inspection.periodFrom,
      periodTo: inspection.coveragePeriodTo ?? inspection.periodTo,
      receivedAt: result.createdAt,
      parserVersion: input.parserVersion ?? INFRASTRUCTURE_VERSIONS.statementParser,
      normalizationVersion: INFRASTRUCTURE_VERSIONS.transactionNormalizer,
      classifierVersion: INFRASTRUCTURE_VERSIONS.transactionClassifier,
      integrityVersion: INFRASTRUCTURE_VERSIONS.integrity,
      confidence: null,
      warnings,
      rawReference: sourceReference(input.contentHash || ""),
      contentHash: input.contentHash,
      fieldAvailability: {
        openingBalance: inspection.openingBalanceKnown ? "KNOWN" as const : "UNKNOWN" as const,
        endingBalance: inspection.endingBalanceKnown ? "KNOWN" as const : "UNKNOWN" as const,
      },
    };
  });
  const sourceManifest: AnalysisSourceManifest = { bankStatements };
  const integrityWarnings = screeningResults
    .filter((item) => item.status !== "ACCEPTED")
    .map((item) => `${item.fileName}: ${item.status}${item.reason ? ` — ${item.reason}` : ""}`);
  const enriched: AnalysisResult = {
    ...result,
    sourceManifest,
    screeningResults,
    infrastructureVersions: INFRASTRUCTURE_VERSIONS,
    integrity: buildAnalysisIntegrity(sourceManifest, result.transactions, integrityWarnings),
  };
  const shadow = buildBankStatementMetricsV2({
    transactions: enriched.transactions,
    conflicts: enriched.deduplication?.conflicts,
    integrity: enriched.integrity,
    sourceManifest: enriched.sourceManifest,
    // Calendar coverage is derived from statement coverage, not transaction extrema.
    // Use the same source window for every canonical metric and daily reconstruction.
    // This runs only on complete upload input; never repair persisted display rows here.
    periodFrom: bankStatements.map((source) => source.periodFrom).filter((date): date is string => !!date).sort()[0] ?? enriched.periodFrom,
    periodTo: bankStatements.map((source) => source.periodTo).filter((date): date is string => !!date).sort().at(-1) ?? enriched.periodTo,
    openingBalance: result.statementBalanceCheck?.state === "VERIFIED" ? result.statementBalanceCheck.opening : null,
    reportedEnding: reportedEndpoint(inputs.flatMap((input) => parseExchange(input.text).accounts)),
    balanceEvidenceComplete: result.statementBalanceCheck?.state === "VERIFIED",
    legacyMetrics: enriched.metrics,
  });
  const canonical = { ...enriched, ...shadow };
  const enrichedPortfolio = { ...canonical, ...reconciliationForAnalysis(canonical), ...portfolioForAnalysis(canonical, { completeTransactions: canonical.transactions, asOfDate: canonical.periodTo }) };
  return { ...enrichedPortfolio, ...buildRiskShadow({ analysis: enrichedPortfolio, asOfDate: canonical.periodTo }) };
}

export const STORED_TRANSACTIONS_LIMIT = 50_000;

export function analysisForStorage(result: AnalysisResult) {
  // A truncated normalized list is an audit/display projection only. It must never be
  // treated as the complete raw statement dataset for a future engine recalculation.
  const originalTransactionCount = result.originalTransactionCount ?? result.transactions?.length ?? 0;
  const transactions = (result.transactions ?? []).slice(0, STORED_TRANSACTIONS_LIMIT).map((item) => ({
    ...item,
    account: item.account ? `••••${item.account.slice(-4)}` : "",
    purpose: item.purpose.slice(0, 500),
  }));
  return {
    ...result,
    transactions,
    transactionsTruncated: Boolean(result.transactionsTruncated || originalTransactionCount > transactions.length),
    storedTransactionCount: transactions.length,
    originalTransactionCount,
  };
}
