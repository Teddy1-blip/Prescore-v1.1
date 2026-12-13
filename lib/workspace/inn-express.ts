import type { WorkspaceModelV1 } from "./model.ts";

export type ExpressChecklistStepV1 = {
  step: 1 | 2 | 3;
  titleRu: string;
  done: boolean;
  noteRu: string;
  actionView?: "documents" | "bfo" | "obligations";
  actionLabelRu?: string;
};

export type ExpressInnProfileV1 = {
  inn: string;
  name: string;
  ogrn: string | null;
  statusRu: string | null;
  registrationDate: string | null;
  okvedRu: string | null;
  regionRu: string | null;
  legalAlertsRu: string[];
  hasPublicBfo: boolean;
  entitlement: "FREE" | "FULL";
  /** Populated strictly in FULL entitlement when public/uploaded BFO is available. */
  preliminaryFull?: {
    periodLabelRu: string;
    revenueRub: number | null;
    netProfitRub: number | null;
    cccDays: number | null;
    noteRu: string;
  };
  freeNoteRu?: string;
  checklist: ExpressChecklistStepV1[];
};

export function buildExpressInnProfile(
  model: WorkspaceModelV1 | null,
  fallback?: { inn?: string; name?: string },
): ExpressInnProfileV1 {
  const inn = model?.basic.analysis.company.inn || fallback?.inn || "";
  const name = model?.basic.analysis.company.name || fallback?.name || (inn ? `Компания ИНН ${inn}` : "Новая компания");
  const entitlement: "FREE" | "FULL" = model?.entitlement === "FULL" ? "FULL" : "FREE";

  const checko = model?.basic.checko;
  const checkoRows = entitlement === "FULL" ? (model?.full?.report.checko?.rows ?? []) : [];
  const findRow = (pattern: RegExp): string | null =>
    checkoRows.find((r) => pattern.test(r.label))?.value ?? null;
  const legal = model?.basic.legalRegistry;
  const activeReceipt = legal?.history.find((h) => h.id === legal.activeSourceId) ?? null;
  const lifecycleLabel: Record<string, string> = {
    ACTIVE: "Действует",
    TERMINATED: "Деятельность прекращена",
    LIQUIDATION: "Ликвидация",
    BANKRUPTCY_ACTIVE: "Действующая процедура банкротства",
  };

  const ogrn = findRow(/ОГРН/i);
  const statusRu =
    (activeReceipt?.lifecycle ? lifecycleLabel[activeReceipt.lifecycle] ?? null : null) ??
    checko?.identity?.status ??
    findRow(/Статус/i);
  const registrationDate = checko?.identity?.registered ?? findRow(/Регистрация|Дата регистрации/i);
  const okvedRu = findRow(/ОКВЭД|Вид деятельности/i);
  const regionRu = findRow(/Регион|Адрес/i);

  const legalAlertsRu: string[] = [];
  if (model?.full?.report.hero.globalStop) {
    legalAlertsRu.push("Выявлено критическое юридическое ограничение — проверьте статус компании.");
  } else if (statusRu && /ликвидац|банкрот|прекращ|недейств/i.test(statusRu)) {
    legalAlertsRu.push(`Юридический статус требует внимания: ${statusRu}.`);
  }

  const hasStatements = Boolean(
    model && (model.basic.sources.statements.status === "READY" || (model.basic.bankingFacts.monthly?.length ?? 0) > 0),
  );
  const hasBfoSource = Boolean(
    model?.basic.sources.availability.some((s) => (s.source === "FINANCIAL_STATEMENTS" || s.source === "QUARTERLY_REPORT") && ["READY", "PARTIAL", "STALE"].includes(s.status)),
  );
  const hasBkiSource = Boolean(
    model?.basic.sources.availability.some((s) => s.source === "CREDIT_HISTORY" && ["READY", "PARTIAL", "STALE"].includes(s.status)),
  );
  const fullHistory = model?.full?.report.financialAnalysis?.history ?? [];
  const hasPublicBfo = hasBfoSource || fullHistory.length > 0;

  let preliminaryFull: ExpressInnProfileV1["preliminaryFull"];
  let freeNoteRu: string | undefined;

  if (entitlement === "FULL" && fullHistory.length > 0) {
    const latest = fullHistory[fullHistory.length - 1];
    const allMetrics = latest.groups.flatMap((g) => g.metrics);
    const rev = allMetrics.find((m) => m.key === "REVENUE")?.value;
    const net = allMetrics.find((m) => m.key === "NET_PROFIT")?.value;
    const cccDays = model?.full?.report.financingGuide?.workingCapital.cccDays ?? null;
    const periodEnd = latest.period.to ?? latest.period.asOf ?? null;
    const periodYear = periodEnd ? periodEnd.slice(0, 4) : null;
    preliminaryFull = {
      periodLabelRu: periodYear && /^\d{4}$/.test(periodYear)
        ? `Отчётность за ${periodYear} г.`
        : periodEnd
          ? `Отчётность на ${periodEnd}`
          : "Последняя открытая БФО",
      revenueRub: typeof rev === "number" && Number.isFinite(rev) ? rev : null,
      netProfitRub: typeof net === "number" && Number.isFinite(net) ? net : null,
      cccDays,
      noteRu: "Предварительно по ИНН и БФО — для точного лимита и путеводителя загрузите банковские выписки 1С или XLSX.",
    };
  } else if (entitlement === "FREE") {
    freeNoteRu = hasPublicBfo
      ? "Компания найдена, открытая отчётность определена. Загрузите выписки 1С или Excel (XLSX) для базового разбора оборотов или сразу подайте заявку без звонков."
      : "Компания добавлена по ИНН. Загрузите банковские выписки 1С или Excel (XLSX), чтобы увидеть обороты, или подайте заявку без звонков прямо сейчас.";
  }

  const checklist: ExpressChecklistStepV1[] = [
    {
      step: 1,
      titleRu: "ИНН проверен",
      done: Boolean(inn),
      noteRu: statusRu ? `Статус: ${statusRu}` : "Карточка компании создана в кабинете",
    },
    {
      step: 2,
      titleRu: "Загрузите выписки 1С или XLSX",
      done: hasStatements,
      noteRu: hasStatements
        ? "Выписки подключены и участвуют в расчёте"
        : "От 3 полных месяцев — откроют долговую ёмкость и путеводитель по финансированию",
      actionView: "documents",
      actionLabelRu: "Загрузить выписки",
    },
    {
      step: 3,
      titleRu: "При необходимости БФО и БКИ",
      done: hasBfoSource && hasBkiSource,
      noteRu: "Уточнят рентабельность (двойной потолок), цикл CCC и экономию на рефинансировании",
      actionView: "bfo",
      actionLabelRu: "Открыть БФО и БКИ",
    },
  ];

  return {
    inn,
    name,
    ogrn,
    statusRu,
    registrationDate,
    okvedRu,
    regionRu,
    legalAlertsRu,
    hasPublicBfo,
    entitlement,
    ...(preliminaryFull ? { preliminaryFull } : {}),
    ...(freeNoteRu ? { freeNoteRu } : {}),
    checklist,
  };
}
