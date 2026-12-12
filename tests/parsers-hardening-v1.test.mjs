import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { analyzeBankStatement, analyzeBankStatements, inspectBankStatement, STORED_TRANSACTIONS_LIMIT } from "../lib/credit-engine/bank-intake.ts";
import { adaptOneCDocument } from "../lib/credit-engine/normalization/one-c-parser-adapter.ts";
import { normalizeTransaction } from "../lib/credit-engine/normalization/transaction-normalizer.ts";
import { linkInternalTransfersAndReversals } from "../lib/credit-engine/normalization/transfer-matching.ts";
import { excelSerialToIsoDate, parseXlsxDateStyles, parseXlsxWorksheetXml } from "../lib/credit-engine/server/xlsx-dates.ts";
import { inspectSberBusinessXlsxRows } from "../lib/workspace/bank-xlsx-intake.ts";
import { withDossierSources } from "../lib/workspace/dossier-bank.ts";
import { parseNativePartyLedger } from "../lib/workspace/one-c-ledger.ts";
import { parseQuarterlyReportText } from "../lib/quarterly-report.ts";
import { autoFinancialFromReview } from "../lib/workspace/reviewed-financial.ts";
import { financialStatement } from "../lib/document-poc/financial.ts";
import { validStatementPeriod } from "../lib/workspace/statement-matrix.ts";
import { canConfirmBureauReview, readBureau } from "../lib/workspace/bureau-review.ts";
import { adaptUploadedBki } from "../lib/credit-engine/credit-portfolio/bki-adapter.ts";
import { buildCreditPortfolio } from "../lib/credit-engine/credit-portfolio/resolver.ts";
import { requestBodyLimit } from "../lib/release/security.ts";

const COMPANY_INN = "7701234567";
const RUB_ACCOUNT = "40702810900000012345";
const USD_ACCOUNT = "40702840900000054321";

test("1. Dual posting dates (Alfa/VTB) resolve direction by company account without conflict", () => {
  const raw = adaptOneCDocument({
    ТипДокумента: "Платежное поручение",
    Номер: "101",
    Дата: "15.03.2026",
    ДатаПоступило: "15.03.2026",
    ДатаСписано: "15.03.2026",
    Сумма: "250000.00",
    Плательщик: "ООО ПОКУПАТЕЛЬ",
    ПлательщикИНН: "7702000001",
    ПлательщикСчет: "40702810111111111111",
    Получатель: "ООО ТЕСТ",
    ПолучательИНН: COMPANY_INN,
    ПолучательСчет: RUB_ACCOUNT,
    НазначениеПлатежа: "Оплата за товар по договору 1",
    __account: RUB_ACCOUNT,
  }, {
    companyInn: COMPANY_INN,
    companyAccounts: [RUB_ACCOUNT],
    bank: "Альфа-Банк",
    sourceId: "st:1",
    sourceFileId: "st:1",
    sourceFileName: "alfa.txt",
    sourceRow: 10,
    rawReference: "sha:test",
    parserVersion: "1",
    ordinal: 0,
  });
  const tx = normalizeTransaction(raw);
  assert.equal(raw.postingSide, "IN");
  assert.equal(tx.direction, "IN");
  assert.equal(tx.directionEvidence.conflict, false);
  assert.equal(tx.date, "2026-03-15");
});

test("2. Foreign currency account is skipped with FOREIGN_CURRENCY_ACCOUNT_SKIPPED while RUB account + Modulbank BIK are parsed", () => {
  const txt = [
    "1CClientBankExchange",
    "ВерсияФормата=1.03",
    "Отправитель=Клиент-Банк",
    "ДатаНачала=01.01.2026",
    "ДатаКонца=31.01.2026",
    "СекцияРасчСчет",
    "ДатаНачала=01.01.2026",
    "ДатаКонца=31.01.2026",
    `РасчСчет=${RUB_ACCOUNT}`,
    "НачальныйОстаток=100000.00",
    "ВсегоПоступило=500000.00",
    "ВсегоСписано=0.00",
    "КонечныйОстаток=600000.00",
    "КонецРасчСчет",
    "СекцияРасчСчет",
    "ДатаНачала=01.01.2026",
    "ДатаКонца=31.01.2026",
    `РасчСчет=${USD_ACCOUNT}`,
    "НачальныйОстаток=1000.00",
    "КонечныйОстаток=2000.00",
    "КонецРасчСчет",
    "СекцияДокумент=Платежное поручение",
    "Номер=1",
    "Дата=10.01.2026",
    "Сумма=500000.00",
    "Плательщик=ООО ПОКУПАТЕЛЬ",
    "ПлательщикИНН=7702000001",
    "ПлательщикСчет=40702810111111111111",
    "Получатель=ООО ТЕСТ",
    `ПолучательИНН=${COMPANY_INN}`,
    `ПолучательСчет=${RUB_ACCOUNT}`,
    "ПолучательБИК=044525092",
    "НазначениеПлатежа=Оплата по договору за товар",
    "КонецДокумента",
    "СекцияДокумент=Валютный перевод",
    "Номер=2",
    "Дата=12.01.2026",
    "Сумма=1000.00",
    "Валюта=USD",
    "Плательщик=FOREIGN BUYER",
    "ПлательщикСчет=40702840111111111111",
    "Получатель=ООО ТЕСТ",
    `ПолучательИНН=${COMPANY_INN}`,
    `ПолучательСчет=${USD_ACCOUNT}`,
    "НазначениеПлатежа=Export contract payment",
    "КонецДокумента",
    "КонецФайла",
  ].join("\r\n");

  const inspection = inspectBankStatement(txt, "mixed.txt");
  assert.equal(inspection.bankName, "Модульбанк");
  assert.deepEqual(inspection.accounts, [RUB_ACCOUNT]);

  const analysis = analyzeBankStatement(txt, "mixed.txt");
  assert.equal(analysis.transactions.length, 1);
  assert.equal(analysis.metrics.operatingInflow, 500_000);
  assert.ok(analysis.warnings.includes("FOREIGN_CURRENCY_ACCOUNT_SKIPPED"));
  assert.ok(analysis.sourceManifest?.bankStatements[0]?.warnings.includes("FOREIGN_CURRENCY_ACCOUNT_SKIPPED"));
  assert.equal(STORED_TRANSACTIONS_LIMIT, 50_000);
});

test("3. Reversal matching is strictly 1-to-1 so two refunds never match the same original payment", () => {
  const makeTx = (id, date, direction) => ({
    transactionId: id,
    date,
    amount: 50000,
    currency: "RUB",
    companyInn: COMPANY_INN,
    companyAccount: RUB_ACCOUNT,
    direction,
    isOwnAccountTransfer: false,
    counterparty: { innNormalized: "7702000001" },
    rawValues: {},
  });
  const items = [
    makeTx("in-1", "2026-03-01", "IN"),
    makeTx("out-1", "2026-03-02", "OUT"),
    makeTx("out-2", "2026-03-03", "OUT"),
  ];
  const res = linkInternalTransfersAndReversals(items);
  assert.equal(res.possibleReversalCount, 1);
  assert.equal(items[1].possibleReversalOfTransactionId, "in-1");
  assert.equal(items[2].possibleReversalOfTransactionId, undefined);
});

test("4. SberBusiness XLSX accepts empty purpose with BANK_XLSX_PURPOSE_MISSING warning and dossier-bank flags BANK_XLSX_SUPERSEDED_BY_TXT", () => {
  const rows = [
    ["ПАО Сбербанк · СберБизнес"],
    [`Расчётный счёт ${RUB_ACCOUNT}, Российский рубль`],
    ["Дата проводки", "№ документа", "Сумма по дебету", "Сумма по кредиту", "Назначение платежа"],
    ["15.01.2026", "1", "1500.00", "", ""],
    ["16.01.2026", "2", "", "120000.00", "Оплата за товар по счёту 1"],
  ];
  const preview = inspectSberBusinessXlsxRows(rows);
  assert.equal(preview.format, "SBER_BUSINESS_OPERATIONS_XLSX");
  assert.equal(preview.operations.length, 2);
  assert.ok(preview.warnings.includes("BANK_XLSX_PURPOSE_MISSING"));
  assert.equal(preview.totalOutMinor, 150_000);
  assert.equal(preview.totalInMinor, 12_000_000);

  // Verify BANK_XLSX_SUPERSEDED_BY_TXT when TXT already exists
  const txt = [
    "1CClientBankExchange", "ВерсияФормата=1.03", "Отправитель=СберБанк",
    "ДатаНачала=01.01.2026", "ДатаКонца=31.01.2026",
    "СекцияРасчСчет", "ДатаНачала=01.01.2026", "ДатаКонца=31.01.2026", `РасчСчет=${RUB_ACCOUNT}`,
    "НачальныйОстаток=10000.00", "ВсегоПоступило=120000.00", "ВсегоСписано=0.00", "КонечныйОстаток=130000.00", "КонецРасчСчет",
    "СекцияДокумент=Платежное поручение", "Номер=2", "Дата=16.01.2026", "Сумма=120000.00",
    "Плательщик=ООО ПОКУПАТЕЛЬ", "ПлательщикИНН=7702000001", "ПлательщикСчет=40702810111111111111",
    "Получатель=ООО ТЕСТ", `ПолучательИНН=${COMPANY_INN}`, `ПолучательСчет=${RUB_ACCOUNT}`,
    "НазначениеПлатежа=Оплата за товар по счёту 1", "КонецДокумента", "КонецФайла",
  ].join("\r\n");
  const base = analyzeBankStatements([{ text: txt, fileName: "sber.txt" }]);
  const merged = withDossierSources(base, [{
    id: "xlsx:1",
    kind: "BANK_XLSX",
    documentId: "doc-1",
    payload: {
      envelope: {
        sourceId: "xlsx:1",
        sourceType: "OTHER",
        status: "READY",
        companyInn: COMPANY_INN,
        receivedAt: "2026-02-01T00:00:00Z",
        fileName: "sber.xlsx",
      },
      bankXlsxReview: {
        verifiedForAnalysis: true,
        sheets: [{
          name: "sheet1.xml",
          account: RUB_ACCOUNT,
          currency: "RUB",
          periodFrom: "2026-01-15",
          periodTo: "2026-01-16",
          operations: 2,
          inMinor: 12_000_000,
          outMinor: 150_000,
          entries: preview.operations,
        }],
      },
    },
  }]);
  assert.ok(merged.warnings.includes("BANK_XLSX_SUPERSEDED_BY_TXT"));
});

test("5. Native 1C OSV with Договоры and Субсчета parses without double counting and reconciles Итого", () => {
  const rows = [
    [`ООО ТЕСТ, ИНН ${COMPANY_INN}`],
    ["Оборотно-сальдовая ведомость по счету 60 за 01.01.2025 - 31.12.2025"],
    ["Счет", "Сальдо на начало периода", "", "Обороты за период", "", "Сальдо на конец периода", ""],
    ["Контрагенты", "Дебет", "Кредит", "Дебет", "Кредит", "Дебет", "Кредит"],
    ["Договоры", "", "", "", "", "", ""],
    ["60", "", "300.00", "100.00", "100.00", "", "300.00"],
    ["60.01", "", "300.00", "100.00", "100.00", "", "300.00"],
    ["ООО Поставщик А", "", "300.00", "100.00", "100.00", "", "300.00"],
    ["Договор №1", "", "120.00", "40.00", "40.00", "", "120.00"],
    ["Договор №2", "", "180.00", "60.00", "60.00", "", "180.00"],
    ["Итого", "", "300.00", "100.00", "100.00", "", "300.00"],
  ];
  const parsed = parseNativePartyLedger(rows, COMPANY_INN, true, "COUNTERPARTIES");
  assert.ok(parsed);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.balances.length, 2);
  assert.equal(parsed.balances[0].party, "ООО Поставщик А");
  assert.equal(parsed.balances[0].contract, "Договор №1");
  assert.equal(parsed.balances[0].credit, 120);
  assert.equal(parsed.balances[1].contract, "Договор №2");
  assert.equal(parsed.balances[1].credit, 180);

  // Mismatched Итого yields OSV_TOTAL_MISMATCH warning instead of silent distortion
  const bad = structuredClone(rows);
  bad[10][6] = "999.00";
  const mismatched = parseNativePartyLedger(bad, COMPANY_INN, true, "COUNTERPARTIES");
  assert.ok(mismatched?.warnings.includes("OSV_TOTAL_MISMATCH"));
});

test("6. BFO OKEI 384 / тыс. руб. in header wins over incidental млн. in notes, and OCR default scale sets scaleConfidence ASSUMED", () => {
  const bfoText = `
    Бухгалтерская отчетность за 9 месяцев 2025 г.
    Организация ООО "ТЕСТ" по ОКПО 12345678
    ИНН ${COMPANY_INN}
    Единица измерения: тыс. руб. по ОКЕИ 384
    Примечание: рыночная оценка объекта превышает 250 млн. руб.
    Внеоборотные активы 1100 1000
    Оборотные активы 1200 4000
    Дебиторская задолженность 1230 2000
    Денежные средства 1250 500
    БАЛАНС 1600 5000
    Капитал и резервы 1300 2000
    Долгосрочные обязательства 1400 1000
    Краткосрочные обязательства 1500 2000
    Кредиторская задолженность 1520 1500
    Выручка 2110 12000
    Чистая прибыль (убыток) 2400 1500
  `;
  const report = parseQuarterlyReportText(bfoText, "bfo.pdf");
  assert.equal(report.unitScale, 1_000);
  assert.equal(report.values.revenue, 12_000_000);
  assert.equal(report.financialMetadataV2?.scaleConfirmed, true);

  const autoSnap = autoFinancialFromReview({
    envelope: {
      sourceId: "bfo:ocr:1",
      sourceType: "QUARTERLY",
      status: "PROCESSING",
      companyInn: COMPANY_INN,
      receivedAt: "2026-01-10T00:00:00Z",
      fileName: "bfo_2kv_2025.pdf",
    },
    review: {
      version: "OCR-1",
      status: "READY_FOR_REVIEW",
      issues: [],
      fields: [
        { key: "company_inn", label: "ИНН", value: COMPANY_INN, unit: "", page: 1, fragment: COMPANY_INN, status: "SOURCE_ONLY" },
        { key: "period_end", label: "Дата", value: "2025-06-30", unit: "", page: 1, fragment: "30.06.2025", status: "SOURCE_ONLY" },
        { key: "1600", label: "Баланс", value: "5000", unit: "", page: 1, fragment: "1600 5000", status: "SOURCE_ONLY" },
        { key: "2110", label: "Выручка", value: "12000", unit: "", page: 1, fragment: "2110 12000", status: "SOURCE_ONLY" },
      ],
    },
  }, COMPANY_INN);
  assert.ok(autoSnap);
  assert.equal(autoSnap.scaleConfidence, "ASSUMED");
  assert.ok(autoSnap.quality.warnings.includes("FINANCIAL_SCALE_UNCONFIRMED"));
  assert.ok(autoSnap.source.warnings.includes("FINANCIAL_SCALE_UNCONFIRMED"));
});

test("7. XLSX styles.xml + workbook.xml convert Excel serial dates (45678) to ISO YYYY-MM-DD", () => {
  assert.equal(excelSerialToIsoDate(45678, false), "2025-01-21");
  assert.equal(excelSerialToIsoDate(44216, true), "2025-01-21");

  const stylesXml = `
    <styleSheet>
      <numFmts count="1">
        <numFmt numFmtId="164" formatCode="dd.mm.yyyy"/>
      </numFmts>
      <cellXfs count="3">
        <xf numFmtId="0"/>
        <xf numFmtId="14"/>
        <xf numFmtId="164"/>
      </cellXfs>
    </styleSheet>
  `;
  const { dateStyleIndices, date1904 } = parseXlsxDateStyles(stylesXml, "<workbook><workbookPr/></workbook>");
  assert.equal(date1904, false);
  assert.equal(dateStyleIndices.has(0), false);
  assert.equal(dateStyleIndices.has(1), true);
  assert.equal(dateStyleIndices.has(2), true);

  const sheetXml = `
    <worksheet><sheetData>
      <row r="1">
        <c r="A1" s="1"><v>45678</v></c>
        <c r="B1" s="2"><v>45678</v></c>
        <c r="C1" s="0"><v>45678</v></c>
      </row>
    </sheetData></worksheet>
  `;
  const { rows } = parseXlsxWorksheetXml(sheetXml, [], dateStyleIndices, date1904);
  assert.deepEqual(rows[0], ["2025-01-21", "2025-01-21", "45678"]);
});

test("8. PDF BFO extracts line 3600 (Net Assets) and statement-matrix accepts arbitrary interim months (4M, 10M)", () => {
  const doc = financialStatement({
    id: "pdf:1",
    kind: "FINANCIAL_STATEMENT",
    pages: 1,
    issues: [],
    lines: [
      { page: 1, text: "Бухгалтерская отчетность по состоянию на 30.04.2026", confidence: "HIGH", pdf: false },
      { page: 1, text: `ИНН: ${COMPANY_INN}`, confidence: "HIGH", pdf: false },
      { page: 1, text: "Единица измерения: тыс. руб.", confidence: "HIGH", pdf: false },
      { page: 1, text: "БАЛАНС | 1600 | 15000 | 12000", confidence: "HIGH", pdf: false },
      { page: 1, text: "Чистые активы | 3600 | 6400 | 5100", confidence: "HIGH", pdf: false },
    ],
  });
  const row3600 = doc.rows.find((r) => r.line_code.value === "3600");
  assert.ok(row3600);
  assert.equal(row3600.current_period_value.value, 6400);

  assert.equal(validStatementPeriod({
    kind: "INTERIM",
    from: "2026-01-01",
    to: "2026-04-30",
    asOf: "2026-04-30",
    year: 2026,
    monthsCovered: 4,
    flowPeriodType: "CUMULATIVE_YTD",
    confidence: "HIGH",
  }), true);
  assert.equal(validStatementPeriod({
    kind: "INTERIM",
    from: "2026-01-01",
    to: "2026-10-31",
    asOf: "2026-10-31",
    year: 2026,
    monthsCovered: 10,
    flowPeriodType: "CUMULATIVE_YTD",
    confidence: "HIGH",
  }), true);
});

test("9. Post-2022 NBKI UUID report parses obligations and feeds canonical credit portfolio", () => {
  const uid = "11111111-2222-3333-4444-555555555555-a";
  const nbkiText = [
    "Кредитный отчет для субъекта",
    "Предоставлен",
    "Дата: 24-08-2025",
    "Субъект кредитной истории",
    "Полное наименование: ООО ТЕСТ",
    `Номер налогоплательщика: ${COMPANY_INN}`,
    "При наличии вопросов обращайтесь в НБКИ",
    "\f",
    `УИд договора: ${uid}`,
    "Вид участия   Дата сделки   Тип",
    "Заёмщик   10-01-2025   Договор займа",
    "Сумма   Валюта   Обеспечение",
    "5000000,00   RUB   Н/Д",
    "Срочная задолженность",
    "Дата возникн.   Признак   Сумма   Сумма по осн.долгу   Проценты   Иные   Дата расчета   Дата события",
    "10-01-2025   Да   3200000,00   3000000,00   200000,00   0,00   20-08-2025   20-08-2025",
    "Просроченная задолженность: 0,00",
  ].join("\n");

  assert.equal(canConfirmBureauReview("BUREAU_STRUCTURE_REVIEW"), true);
  const report = readBureau(nbkiText, "nbki-2025.pdf", COMPANY_INN, "Компания-заёмщик");
  assert.equal(report.source, "НБКИ");
  assert.equal(report.subjectInn, COMPANY_INN);
  assert.equal(report.reportDate, "2025-08-24");
  assert.equal(report.obligations.length, 1);
  assert.equal(report.obligations[0].outstandingPrincipal, 3_000_000);
  assert.equal(report.obligations[0].totalOutstanding, 3_200_000);

  const envelope = {
    sourceId: "bki:nbki:2025",
    sourceType: "BKI",
    status: "READY",
    companyInn: COMPANY_INN,
    periodTo: report.reportDate,
    confidence: report.parserConfidence,
    receivedAt: "2025-08-24T00:00:00Z",
    warnings: [],
  };
  const snapshot = adaptUploadedBki(report, {
    companyInn: COMPANY_INN,
    source: envelope,
  });
  const portfolio = buildCreditPortfolio({
    companyInn: COMPANY_INN,
    asOfDate: "2025-08-24",
    creditHistorySnapshots: [snapshot],
  });
  assert.equal(portfolio.obligations.length, 1);
  assert.equal(portfolio.obligations[0].currentPosition.principalOutstanding.value, 3_000_000);
});

test("10. Upload body limits and proxy allowlist cover /api/documents (24 MB) and /api/legal-source (>= 24 MB)", () => {
  assert.equal(requestBodyLimit("/api/documents"), 24 * 1024 * 1024);
  assert.ok(requestBodyLimit("/api/legal-source") >= 24 * 1024 * 1024);
  const proxySrc = fs.readFileSync(path.join(process.cwd(), "proxy.ts"), "utf8");
  assert.match(proxySrc, /['"]\/api\/legal-source['"]/);
  assert.match(proxySrc, /['"]\/api\/documents['"]/);
});
