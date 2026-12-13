export const COPY={
 sections:{overview:'Обзор',factors:'Почему такая оценка',financing:'Возможности финансирования',plan:'Что делать',data:'Данные и ограничения',full:'Полный анализ'},
 capacity:'Расчетный дополнительный запас обслуживания долга',
 capacityDisclaimer:'Расчётный запас обслуживания долга, не решение банка и не одобренный лимит.',
 checkpoint:'Контрольная точка Prescore, а не юридический срок. Выполнение задачи не означает устранение фактора без повторной аналитической проверки.',
 reportDisclaimer:'Prescore предоставляет аналитическую оценку на основе предоставленных и доступных данных. Результат не является решением банка, гарантией выдачи финансирования или кредитным рейтингом бюро кредитных историй.',
 bankSeparation:'Подходящие механики финансирования не являются предложениями банков. Предложения и заявки рассматриваются отдельно.',
 free:'Полный анализ покажет факторы оценки, расчетный запас обслуживания долга и персональный план действий.',
 unknown:'Для этого расчета пока недостаточно данных.',
 components:{FINANCIAL_STRENGTH:'Финансовая устойчивость',OPERATING_BEHAVIOR:'Операционная деятельность',DEBT_CREDIT:'Долг и кредитная история',LEGAL_CORPORATE:'Юридический профиль'},
 readiness:{HIGH:'Высокая готовность',MEDIUM:'Средняя готовность',LOW:'Низкая готовность',NOT_READY:'Не готово к оценке финансирования',UNKNOWN:'Недостаточно данных'},
 actionStatus:{READY_TO_START:'Можно начать',WAITING_FOR_PREREQUISITE:'Сначала выполните предыдущий шаг',VERIFY_FIRST:'Сначала проверить',BLOCKED_BY_DATA:'Нужны данные',MONITORING:'Наблюдение',ACTIONABLE:'Можно начать',CONDITIONAL:'При выполнении условий'},
 sources:{BANK_STATEMENT:'Банковские выписки',FINANCIAL_STATEMENT:'Финансовая отчетность',CREDIT_HISTORY:'Кредитная история',LEGAL_SOURCE:'Юридические данные',CREDIT_PORTFOLIO:'Обязательства',CLIENT_DECLARATION:'Сведения клиента',RECONCILIATION:'Сверка источников',DERIVED_ANALYTICS:'Аналитические расчеты',OTHER:'Другие источники'},
 capacityAlignment:{SUPPORTED:'Поддерживается расчетом обслуживания долга',CONSTRAINED:'Ограничено расчетным запасом',UNKNOWN:'Нужны данные об обслуживании долга',INDIRECT_NOT_PRODUCT_LIMIT:'Косвенный ориентир, не лимит продукта',NOT_APPLICABLE:'Запас обслуживания не определяет этот продукт'},
 requested:{ALIGNED_WITH_PRIMARY:'Запрошенный продукт соответствует основным вариантам',ALIGNED_WITH_CANDIDATE:'Запрошенный продукт соответствует одному из вариантов',CONDITIONAL:'Соответствие требует выполнения условий',NOT_ALIGNED_WITH_MODELED_PURPOSE:'Запрошенный продукт не соответствует основной механике задачи',UNKNOWN:'Запрошенный продукт не определен'},
 requirements:{FINANCING_PURPOSE_REQUIRED:'Уточните цель финансирования',CONTRACT_EVIDENCE_REQUIRED:'Нужны документы по контракту',RECEIVABLES_OR_INVOICE_EVIDENCE_REQUIRED:'Нужны документы по дебиторской задолженности',ASSET_SPECIFICATION_REQUIRED:'Нужна спецификация имущества',DEBT_CAPACITY_REQUIRED_FOR_FUNDED_PRODUCT:'Нужны данные для расчета обслуживания долга',EXPLICIT_RATE_TERM_SCENARIO_REQUIRED_FOR_PRINCIPAL_REFERENCE:'Нужен явный сценарий ставки и срока',PRODUCT_SPECIFIC_LIMIT_NOT_MODELED:'Лимит конкретного продукта не рассчитывается'},
 groups:{DATA_FIRST:'Данные и проверка',DEBT_AND_BKI:'Долг и БКИ',CASH_FLOW:'Денежный поток',FINANCIAL_STATEMENTS:'Финансовая отчетность',LEGAL:'Юридические вопросы',FINANCING_CASE:'Задача финансирования',PRODUCT_PREPARATION:'Подготовка финансирования'}
} as const;
export const CATEGORY_GROUP:Record<string,keyof typeof COPY.groups>={DATA_QUALITY:'DATA_FIRST',VERIFICATION:'DATA_FIRST',DOCUMENT_PREPARATION:'DATA_FIRST',DEBT_SERVICE:'DEBT_AND_BKI',CREDIT_HISTORY:'DEBT_AND_BKI',CREDIT_PORTFOLIO:'DEBT_AND_BKI',CASH_FLOW_AND_OPERATIONS:'CASH_FLOW',CUSTOMER_STRUCTURE:'CASH_FLOW',FINANCIAL_STRUCTURE:'FINANCIAL_STATEMENTS',LEGAL_CORPORATE:'LEGAL',FINANCING_CASE:'FINANCING_CASE',PRODUCT_PREPARATION:'PRODUCT_PREPARATION'};
// Unified human-readable Russian labels for engine / parser / fallback warnings (no raw codes in UI/PDF/AI).
export const WARNING_LABELS_RU:Record<string,string>={
 BANK_XLSX:'Использована банковская выписка в формате Excel (XLSX).',
 ACCOUNT_51:'Использована карточка 51 счёта 1С как дополнительный источник оборотов.',
 BANK_XLSX_SUPERSEDED_BY_TXT:'Выписка Excel (XLSX) за пересекающийся период заменена более полной выпиской 1С (.txt).',
 FOREIGN_CURRENCY_ACCOUNT_SKIPPED:'Валютный расчётный счёт пропущен при рублёвом суммировании и не искажает рублёвый оборот.',
 FINANCIAL_SCALE_UNCONFIRMED:'Единицы измерения в отчётности (тыс. ₽ / ₽) определены автоматически и требуют сверки.',
 CAPACITY_WITHOUT_BFO_MARGIN:'Долговая ёмкость рассчитана только по банковским оборотам (без учёта рентабельности по БФО).',
 PROVISIONAL_SHORT_BANK_HISTORY:'Предварительный расчёт: подтверждено менее 6 полных месяцев банковских выписок (достаточно от 3 мес.).',
 PROFITABILITY_CEILING_BINDS_BELOW_TURNOVER:'Расчётная ёмкость ограничена рентабельностью по БФО ниже потолка по обороту.',
 NEGATIVE_OPERATING_PROFIT_CAPS_CAPACITY:'Отрицательная операционная прибыль по БФО ограничивает дополнительную долговую ёмкость.',
 SELF_DECLARED_UNVERIFIED:'Данные указаны со слов компании и не подтверждены первичными документами.',
 GROUP_CONTEXT_SELF_DECLARED_NOT_VERIFIED:'Параметры группы компаний учтены как ориентир со слов компании и не заменяют расчёт по основному ИНН.',
 DOES_NOT_REPLACE_SINGLE_INN_CAPACITY:'Показатели группы компаний не изменяют базовую ёмкость по основному ИНН.',
 COLLATERAL_VALUATION_SELF_DECLARED_UNVERIFIED:'Оценка залога указана со слов компании и требует независимого подтверждения банком.',
 COLLATERAL_CANNOT_OVERRIDE_ZERO_CASH_FLOW:'Наличие залога не компенсирует отсутствие подтверждённого денежного потока для обслуживания долга.',
 SECURED_LIMIT_CAPPED_BY_DSCR:'Залоговый лимит ограничен способностью бизнеса обслуживать платёж по денежному потоку (DSCR).',
 SOURCE_STALE:'Актуальность части источников ограничена: сведения устарели относительно даты оценки.',
 ACCOUNT_COVERAGE_NOT_PROVEN:'Полнота охвата всех расчётных счетов компании не подтверждена.',
 PORTFOLIO_OUTSTANDING_UNKNOWN:'Текущий остаток долга по части обязательств не подтверждён.',
 PORTFOLIO_SCHEDULE_INCOMPLETE:'Договорный график платежей подтверждён не полностью.',
 CCC_SERVICE_COMPANY_NO_INVENTORIES:'Финансовый цикл рассчитан без учёта запасов (сервисная структура баланса).',
 NEGATIVE_OR_ZERO_CCC_SUPPLIER_FUNDED:'Финансовый цикл нулевой или отрицательный: оборотный капитал финансируется за счёт отсрочки поставщиков.',
};
export function humanizeWarningCode(code:string):string|null{
 const key=String(code??'').trim();
 if(!key)return null;
 if(WARNING_LABELS_RU[key])return WARNING_LABELS_RU[key];
 if(/^(?:DEBT_CAPACITY_SHADOW|NOT_BANK_APPROVAL|NOT_PRODUCT_RECOMMENDATION|CAPACITY_NOT_COMPLETE|ENDING_BALANCE_DENOMINATOR|ENDING_DENOMINATOR_FALLBACK|AVERAGE_DENOMINATOR_USED)$/i.test(key))return null;
 return null;
}
// Presentation vocabulary only: no generated company-specific conclusion.
export function clientText(text:string){return text.replaceAll('Debt Capacity','расчет обслуживания долга').replaceAll('Product Fit','соответствие задаче').replaceAll('Product Selection','подбор механик финансирования').replaceAll('Risk Engine','оценка факторов').replaceAll('Context Engine','контекст анализа').replaceAll('Explainability','объяснение результата').replaceAll('Credit Assessment','оценка профиля').replaceAll('CREDIT_RISK','кредитные факторы').replaceAll('DATA_REVIEW','проверка данных').replaceAll('GLOBAL_STOP','ограничение оценки');}

// Final UI wording only; canonical report fingerprints remain unchanged.
export function publicText(text:string){
 let out=clientText(text).replaceAll('Используется исходная причина ограничения.','Для уточнения готовности проверьте связанный источник и выполните указанное в плане действие; затем обновите анализ.').replaceAll('Контекст требует дополнительной проверки и не является положительным фактором.','Обстоятельства компании пока не подтверждают положительный вывод. Проверьте связанные документы и пояснения; после подтверждения Prescore уточнит интерпретацию.').replaceAll('Проверить основание нулевого остатка долга','Подтвердить текущий остаток основного долга').replaceAll('Если источник показывает ноль, подтвердите, что это заявленный остаток, а не результат отсутствующего поля.','Запросите у кредитора актуальный остаток основного долга и дату его подтверждения. Исторический остаток и нулевая просрочка не подтверждают отсутствие текущего долга.').replaceAll('Кредитный фактор, уже отраженный в индексе','Фактор кредитной оценки; числовое влияние учитывается только при рассчитанном индексе');
 out=out.replace(/\b(?:BANK_XLSX_SUPERSEDED_BY_TXT|FOREIGN_CURRENCY_ACCOUNT_SKIPPED|FINANCIAL_SCALE_UNCONFIRMED|CAPACITY_WITHOUT_BFO_MARGIN|SELF_DECLARED_UNVERIFIED|GROUP_CONTEXT_SELF_DECLARED_NOT_VERIFIED|COLLATERAL_VALUATION_SELF_DECLARED_UNVERIFIED)\b/g,m=>WARNING_LABELS_RU[m]??'');
 out=out.replace(/\b(?:RISK-[A-Z0-9-]+|BANK_TOP1(?::[^\s,;.]+)?|BANK_[A-Z0-9_]+|ACCOUNT_51_[A-Z0-9_]+|OSV_[A-Z0-9_]+|FINANCIAL_SCALE_[A-Z0-9_]+|FOREIGN_CURRENCY_[A-Z0-9_]+|FSM-[A-Z0-9-]+)\b/g,'').replace(/\s{2,}/g,' ').trim();
 return out;
}
