import {
  BROKER_ROUTING_VERSION,
  type BrokerRecommendedChannel,
  type BrokerRoutingDecisionV1,
  type BrokerRoutingInputV1,
  type BrokerRoutingLane,
  type PackageChecklistItemV1,
} from "../contracts/broker-routing.ts";

export function evaluateBrokerRouting(input: BrokerRoutingInputV1): BrokerRoutingDecisionV1 {
  const {
    asOfDate,
    riskAssessment,
    financingReadiness,
    creditAssessment,
    debtCapacity,
    productSelection,
    financialAnalysis,
    creditPortfolio,
    hasLegalProfile,
    requestedAmountRub,
  } = input;

  const eligibleProductCodes = productSelection.candidates
    .filter((c) => c.fitLevel === "STRONG_MATCH" || c.fitLevel === "MODERATE_MATCH" || c.fitLevel === "CONDITIONAL_MATCH")
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
    .map((c) => c.productFamily);

  const fullMonths = debtCapacity.operatingBasis.fullMonthCount;
  const hasBank = fullMonths >= 3;
  const hasBfo = Boolean(financialAnalysis?.latestAnnual || financialAnalysis?.latestInterim);
  const hasBki = Boolean((creditPortfolio?.creditHistorySnapshots?.length ?? 0) > 0 || (creditPortfolio?.obligations?.length ?? 0) > 0);
  const hasCollateral = Boolean(debtCapacity.securedCapacity?.available);

  const packageChecklist: PackageChecklistItemV1[] = [
    {
      key: "BANK_STATEMENTS",
      labelRu: "Банковские выписки (от 3 полных месяцев)",
      status: hasBank ? "PRESENT" : "MISSING",
      noteRu: hasBank ? `Подтверждено полных месяцев: ${fullMonths}.` : "Необходимо загрузить выписки 1С или Excel (XLSX) минимум за 3 полных месяца.",
    },
    {
      key: "FINANCIAL_STATEMENTS",
      labelRu: "Бухгалтерская отчётность (БФО Ф1/Ф2)",
      status: hasBfo ? "PRESENT" : "MISSING",
      noteRu: hasBfo ? "Отчётность включена в расчёт рентабельности и оборотного капитала." : "Рекомендуется приложить БФО для расчёта двойного потолка ёмкости.",
    },
    {
      key: "LEGAL_PROFILE",
      labelRu: "Юридический профиль (ЕГРЮЛ / Чекко)",
      status: hasLegalProfile ? "PRESENT" : "OPTIONAL",
      noteRu: hasLegalProfile ? "Юридический статус проверен." : "Можно дополнить выпиской ЕГРЮЛ.",
    },
    {
      key: "CREDIT_HISTORY",
      labelRu: "Кредитная история (БКИ) и договоры",
      status: hasBki ? "PRESENT" : "OPTIONAL",
      noteRu: hasBki ? "Сведения о действующих обязательствах учтены." : "Опционально; уточняет график платежей и открытые лимиты.",
    },
    {
      key: "COLLATERAL",
      labelRu: "Сведения о залоговом обеспечении",
      status: hasCollateral ? "PRESENT" : "OPTIONAL",
      noteRu: hasCollateral ? "Указано обеспечение — требуется оценка банка." : "Не указано; расчёт выполнен по беззалоговому контуру.",
    },
  ];

  // 1. Hard stop -> REJECT
  const findings = riskAssessment?.findings ?? [];
  const globalStopFindings = findings.filter(
    (f) => f.severity === "CRITICAL" || f.code.includes("TERMINATED") || f.code.includes("LIQUIDATION") || f.code.includes("BANKRUPTCY"),
  );
  if (creditAssessment.status === "NOT_RATABLE_GLOBAL_STOP" || financingReadiness.level === "NOT_READY") {
    const reasons: string[] = [
      "Выявлены критические стоп-факторы (банкротство, ликвидация или прекращение деятельности) — автоматическая и стандартная подача невозможны.",
    ];
    if (globalStopFindings.length > 0) {
      reasons.push(`Активных критических стоп-факторов в профиле: ${globalStopFindings.length}.`);
    }
    return {
      version: BROKER_ROUTING_VERSION,
      asOfDate,
      lane: "REJECT",
      recommendedChannel: "DECLINED_STOP",
      reasons,
      eligibleProductCodes: [],
      packageChecklist,
      summaryRu: "Отклонение по стоп-факторам: передача в банки и маркетплейсы заблокирована до снятия юридических ограничений.",
    };
  }

  // 2. Check MANUAL triggers
  const manualReasons: string[] = [];
  let needsPrepareFirst = false;

  if (!hasBank || debtCapacity.status === "INSUFFICIENT_DATA") {
    manualReasons.push("Недостаточно подтверждённых банковских выписок (требуется от 3 полных активных месяцев).");
    needsPrepareFirst = true;
  }

  if (financingReadiness.level === "LOW" || financingReadiness.level === "UNKNOWN") {
    manualReasons.push("Низкая или неподтверждённая готовность к финансированию — требуется предварительная подготовка досье.");
    needsPrepareFirst = true;
  }

  const complianceFindings = findings.filter(
    (f) => f.domain === "COMPLIANCE" && (f.severity === "HIGH" || f.severity === "MEDIUM"),
  );
  if (complianceFindings.length > 0) {
    const hasHighComp = complianceFindings.some((f) => f.severity === "HIGH");
    manualReasons.push(
      hasHighComp
        ? "Выявлены критические комплаенс-сигналы по выписке (низкая налоговая нагрузка или высокая транзитность) — требуется ручное пояснение бизнес-модели."
        : "Выявлены умеренные комплаенс-сигналы по налогам или транзитности — требуется проверка брокера перед подачей.",
    );
  }

  if (debtCapacity.status === "PARTIAL") {
    manualReasons.push("Частичное покрытие данных или использование дополнительных источников — требуется ручная сверка пакета.");
  }

  const unsecuredMax = debtCapacity.unsecuredCapacity?.maxPrincipalPrudential ?? null;
  const securedMax = debtCapacity.securedCapacity?.available ? debtCapacity.securedCapacity.maxPrincipalPrudential : null;
  const dscr = debtCapacity.coverageRatios?.proFormaDscr.prudential ?? null;

  if (typeof requestedAmountRub === "number" && Number.isFinite(requestedAmountRub) && requestedAmountRub > 0) {
    if (unsecuredMax !== null && requestedAmountRub > unsecuredMax) {
      if (securedMax !== null && requestedAmountRub <= securedMax) {
        manualReasons.push("Запрошенная сумма превышает беззалоговую ёмкость и опирается на залоговое обеспечение — требуется ручное структурирование.");
      } else {
        manualReasons.push("Запрошенная сумма превышает расчётную долговую ёмкость — требуется корректировка суммы, срока или привлечение залога.");
      }
    }
  }

  if (dscr !== null && dscr < 1.2) {
    manualReasons.push("Про-форма покрытие долга (DSCR) ниже безопасного порога 1,2× — требуется ручной андеррайтинг.");
  }

  if (debtCapacity.groupContextAdjustment) {
    manualReasons.push("Указан контекст группы компаний (со слов клиента) — требуется ручная консолидация досье по группе.");
  }

  if (hasCollateral) {
    manualReasons.push("Сделка включает залоговое обеспечение — требуется ручная проверка и оценка предмета залога.");
  }

  if (manualReasons.length > 0) {
    const lane: BrokerRoutingLane = "MANUAL";
    const recommendedChannel: BrokerRecommendedChannel = needsPrepareFirst ? "PREPARE_FIRST" : "BROKER_DESK";
    return {
      version: BROKER_ROUTING_VERSION,
      asOfDate,
      lane,
      recommendedChannel,
      reasons: manualReasons,
      eligibleProductCodes,
      packageChecklist,
      summaryRu: needsPrepareFirst
        ? "Ручной разбор и доукомплектация: перед подачей в банки нужно закрыть пробелы в документах и факторах."
        : "Ручной брокерский контур: кейс подходит для структурирования через куратора с учётом особенностей профиля.",
    };
  }

  // 3. Clean case -> AUTO
  return {
    version: BROKER_ROUTING_VERSION,
    asOfDate,
    lane: "AUTO",
    recommendedChannel: "MARKETPLACE_AUTO",
    reasons: [
      "Стоп-факторы и критические комплаенс-сигналы отсутствуют.",
      `Готовность профиля подтверждена, загружено полных месяцев выписок: ${fullMonths}.`,
      "Запрошенные параметры соответствуют расчётной долговой ёмкости и безопасному покрытию платежей.",
    ],
    eligibleProductCodes,
    packageChecklist,
    summaryRu: "Автоматический конвейер: досье готово к прямой отправке на B2B-маркетплейсы и в банки-партнёры без звонков.",
  };
}
