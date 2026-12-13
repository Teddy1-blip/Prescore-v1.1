import type { RawBankTransactionInput } from "./transaction-normalizer.ts";
import { determineDirection } from "./direction.ts";
import { normalizeAccountValue } from "./value-normalizers.ts";
import { normalizeInnValue } from "./counterparty-normalizer.ts";

type OneCRecord = Record<string, string> & { __account?: string };

function field(record: OneCRecord, ...names: string[]) {
  for (const name of names) if (record[name]) return record[name].trim();
  return "";
}

export type OneCAdapterContext = Omit<RawBankTransactionInput,
  "bankDocumentId" | "date" | "documentDate" | "amount" | "currency" | "payerName" | "payerInn" | "payerAccount" |
  "recipientName" | "recipientInn" | "recipientAccount" | "purpose" | "statementAccount">;

export function adaptOneCDocument(document: OneCRecord, context: OneCAdapterContext): RawBankTransactionInput {
  // An explicit blank from the source parser means the document did not match
  // any declared account. Do not invent ownership from the first account.
  // Only legacy callers that omit __account altogether use the old fallback.
  const statementAccount = document.__account === undefined
    ? context.companyAccounts[0] || null : document.__account || null;
  const companyAccounts = new Set([...context.companyAccounts, statementAccount]
    .map(value => normalizeAccountValue(value).value).filter((value): value is string => Boolean(value)));
  // Use the same side-selection rules as normalization. The counterparty's
  // posting date must not move this account's cash to a different day/month.
  const creditDate = field(document, "ДатаПоступило");
  const debitDate = field(document, "ДатаСписано");
  const payerInn = normalizeInnValue(field(document, "ПлательщикИНН", "ИННПлательщика")).value;
  const recipientInn = normalizeInnValue(field(document, "ПолучательИНН", "ИННПолучателя")).value;
  const payerAccount = normalizeAccountValue(field(document, "ПлательщикСчет", "СчетПлательщика")).value;
  const recipientAccount = normalizeAccountValue(field(document, "ПолучательСчет", "СчетПолучателя")).value;
  const companyInn = normalizeInnValue(context.companyInn).value;
  let postingSide: "IN" | "OUT" | undefined = creditDate && !debitDate ? "IN"
    : debitDate && !creditDate ? "OUT" : undefined;
  if (!postingSide && creditDate && debitDate) {
    const payerIsOwnAccount = Boolean(payerAccount && companyAccounts.has(payerAccount));
    const recipientIsOwnAccount = Boolean(recipientAccount && companyAccounts.has(recipientAccount));
    if (recipientIsOwnAccount && !payerIsOwnAccount) postingSide = "IN";
    else if (payerIsOwnAccount && !recipientIsOwnAccount) postingSide = "OUT";
    else if (!payerIsOwnAccount && !recipientIsOwnAccount && companyInn) {
      const payerIsOwnInn = payerInn === companyInn;
      const recipientIsOwnInn = recipientInn === companyInn;
      if (recipientIsOwnInn && !payerIsOwnInn) postingSide = "IN";
      else if (payerIsOwnInn && !recipientIsOwnInn) postingSide = "OUT";
    }
  }
  const { direction } = determineDirection({
    postingSide,
    companyInn,
    companyAccounts,
    payerInn,
    recipientInn,
    payerAccount,
    recipientAccount,
  });
  const documentDate = field(document, "Дата") || null;
  const postingDate = direction === "IN" ? field(document, "ДатаПоступило")
    : direction === "OUT" ? field(document, "ДатаСписано") : "";
  return {
    ...context,
    postingSide,
    bankDocumentId: field(document, "Номер") || null,
    date: postingDate || documentDate,
    ...(postingDate ? { documentDate } : {}),
    amount: field(document, "Сумма") || null,
    currency: field(document, "Валюта", "КодВалюты") || null,
    payerName: field(document, "Плательщик", "Плательщик1", "НаименованиеПлательщика", "ПлательщикНаименование") || null,
    payerInn: field(document, "ПлательщикИНН", "ИННПлательщика") || null,
    payerAccount: field(document, "ПлательщикСчет", "СчетПлательщика") || null,
    recipientName: field(document, "Получатель", "Получатель1", "НаименованиеПолучателя", "ПолучательНаименование") || null,
    recipientInn: field(document, "ПолучательИНН", "ИННПолучателя") || null,
    recipientAccount: field(document, "ПолучательСчет", "СчетПолучателя") || null,
    purpose: field(document, "НазначениеПлатежа", "Назначение") || null,
    statementAccount,
  };
}
