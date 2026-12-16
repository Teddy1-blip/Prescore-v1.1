# Prescore

Prescore — веб-платформа для предварительной оценки кредитной готовности малого и среднего бизнеса в РФ.

Платформа преобразует банковские выписки и дополнительные финансовые источники в кредитный профиль компании: нормализует транзакции, рассчитывает обороты и ликвидность, выявляет стоп-факторы, связывает результаты с источниками данных и формирует аналитические действия на 7, 30 и 60 дней.

Prescore не является банком, кредитным бюро или платежным агентом. Результаты не являются одобрением кредита, банковской оценкой или гарантией будущего решения.

## Для кого проект

### Владелец или финансовый директор

- загрузить выписки в формате 1CClientBankExchange;
- увидеть обороты, денежный поток и налоговые платежи;
- проверить долговую нагрузку и ликвидность;
- увидеть риски и отсутствующие данные;
- получить план улучшения кредитного профиля;
- обсудить анализ с кредитным аналитиком;
- подготовить пакет документов и заявку.

### Агент или партнёр

- создать реферальную ссылку;
- зарегистрировать лид;
- привязать компанию к заявке;
- вести воронку статусов;
- добавлять банк, продукт и запрашиваемую сумму;
- общаться с клиентом и прикладывать документы;
- работать с сетью агентов и кураторов.

### Администратор

- управлять модулями и контрольными показателями;
- назначать ответственных за сделки;
- просматривать и редактировать заявки;
- выдавать и отзывать FREE/FULL-доступ;
- загружать справочные данные;
- управлять документами, перепиской и пользователями;
- просматривать аудит изменений.

## Основные возможности

### Загрузка и нормализация выписок

- принимает от 1 до 30 выписок;
- ограничивает суммарный текст запроса 60 МБ;
- проверяет формат 1C и отделяет распознанные файлы от неподдержанных;
- вычисляет хэш содержимого;
- нормализует суммы, валюту, даты, счета и контрагентов;
- определяет направление платежа;
- классифицирует экономические операции;
- обнаруживает точные дубликаты и пары внутренних переводов;
- сохраняет исходные значения и evidence для аудита.

### Финансовая диагностика

- обороты и чистый денежный поток;
- операционные и неоперационные поступления;
- налоговые, зарплатные, личные и долговые платежи;
- средняя и минимальная остаточная ликвидность;
- концентрация получателей;
- сезонность и динамика;
- кредитная нагрузка;
- финансовая отчетность и квартальные периоды;
- портфель кредитов и обязательств;
- сверка банковских, БФО, БКИ и других фактов.

### Risk и Stop Factors

В проекте реализован отдельный Risk Engine для кредитного анализа.

Он разделяет:

- `GLOBAL_STOP`;
- кредитные риски;
- data review;
- информационные факты.

Движок не создает bank policy, PD-модель, вероятность одобрения или решение конкретного банка. Неизвестные данные не заменяются нулем, а низкое качество evidence не повышает уровень уверенности.

### Кредитный профиль

Реализованы и покрыты тестами отдельные canonical-модули:

- Context / Case Engine;
- Prescore Index;
- Financing Readiness;
- Credit Assessment;
- Debt Capacity;
- Product Selection;
- Recommendation Engine;
- 7 / 30 / 60 Action Plan;
- Explainability Engine;
- Credit Lab.

Большая часть новых блоков находится в режиме `SHADOW` и не мигрировала на место главного legacy-результата. Shadow-модули являются отдельными проекциями: при некорректном входе или ошибке они возвращают warning и не изменяют существующий расчет.

### Кабинеты и CRM

- публичная landing-страница;
- кабинет клиента;
- кабинет агента;
- кабинет администратора;
- реферальные ссылки;
- лиды и заявки;
- статусы и история статусов;
- переписка;
- документы;
- платежные заявки;
- подписки и entitlements;
- модульные настройки;
- контроль отдельных показателей;
- аудит операций.

### Кредитный аналитик

Кредитный аналитик работает в двух режимах:

- локальный deterministic режим по правилам;
- опциональный режим DeepSeek-compatible API.

При подключении внешнего provider-кода используется сокращенный `SanitizedCreditContext`. Вопросы очищаются от email, номеров счетов и телефонов. Лимиты задаются переменными окружения.

### Работа с внешними данными

Код содержит интеграции и адаптеры для:

- выписок банка;
- БФО и квартальной отчетности;
- Чекко;
- БКИ;
- кредитного портфеля;
- юридических и контекстных фактов;
- данных о контрагентах;
- загруженных клиентом документов.

Отсутствующий или противоречивый источник остается ограничением данных. Это не может быть молча интерпретировано как подтвержденный негативный факт.

## Поток анализа

```text
Банковская выписка или пакет выписок
  -> проверка формата и хэширование
  -> парсинг 1C
  -> канонизация и дедупликация транзакций
  -> экономическая классификация
  -> агрегаты и финансовые показатели
  -> legacy Prescore-анализ
  -> optional SHADOW-модули
  -> FREE/FULL-проекция
  -> дашборд, отчет или HTTP API
```

Результат привязывается к пользователю и ИНН компании. Данные хранятся в Cloudflare D1.

## Доступ FREE и FULL

Доступ контролируется таблицей `analysis_entitlements`:

- `FREE` получает базовые агрегаты и ограниченную проекцию фактов;
- `FULL` получает расширенный анализ;
- FULL может быть выдан по оплате, legacy-подписке или административно;
- привилегированный пользователь-администратор может читать анализы;
- назначенный агент получает доступ к связанным с ним клиентам.

При создании анализа автоматически создается запись FREE. FULL не меняет сами исходные расчеты: он меняет projection для конкретного пользователя.

## Технологический стек

- **Node.js >=22.13.0**;
- **TypeScript**;
- **Next.js 16.2.6**;
- **React 19.2.6**;
- **Vinext 0.0.50**;
- **Vite 8**;
- **Cloudflare Workers**;
- **Cloudflare D1**;
- **Drizzle ORM и Drizzle Kit**;
- **Lucide React**;
- **pdfjs-dist**;
- **fflate**;
- **Node.js test runner**.

Проект не привязан только к OpenAI Workspace: аутентификация через ChatGPT/SIWC реализована через хостинговые заголовки и может оставаться опциональным integration-слоем для совместимого runtime.

## Структура репозитория

```text
app/
  page.tsx                 Публичная landing page
  dashboard/               Клиентский кабинет
  agent/                   Кабинет агента
  agents/                  Информация о партнерской сети
  admin/                   Административный кабинет
  api/                     HTTP API
  report/[id]/             Отчет и печатное представление
  offer/                   Предложение или оформление
  login/                   Авторизация
  checkout/                Оплата или оформление доступа

lib/
  prescore.ts              Основной pipeline анализа выписок
  entitlements.ts          FREE/FULL-доступ
  admin-controls.ts        Управление модулями и показателями
  ai-credit-analyst.ts     Локальный и provider-режим аналитика
  credit-engine/           Нормализация и кредитные движки
  excel-export.ts          Экспорт данных в Excel
  quarterly-report.ts      Квартальная отчетность
  credit-history.ts        Анализ кредитной истории

db/
  schema.ts                Таблицы Drizzle
  index.ts                 Подключение к D1

drizzle/
  migrations/              SQL-миграции
  meta/                    Метаданные миграций

tests/
  *.test.mjs               Unit и regression-тесты
  fixtures/                Golden-наборы и synthetic fixtures

docs/
  BLOCK5...BLOCK17.md      Спецификации кредитных движков

scripts/
  build-verified.sh        Проверенная сборка
  validate-artifact.sh     Проверка Sites artifact
  *-lab.mjs                Лаборатории кредитных движков

worker/
  index.ts                 Worker entrypoint
```

Архитектурные спецификации движков находятся в [`docs/`](docs/). Золотые наборы находятся в `tests/fixtures/`.

## Требования

- Node.js 22.13.0 или новее;
- npm;
- Cloudflare D1 binding `DB`;
- совместимый Vinext/Vite/Cloudflare runtime;
- Linux-подобная среда или CI для install/build/helper-скриптов;
- опционально: API ключ Чекко;
- опционально: DeepSeek-compatible API для AI-аналитика.

Некоторые скрипты используют `bash`, `flock`, `curl`, GNU `timeout` и Unix-пути окружения. На Windows рекомендуется WSL или CI runner на Linux.

## Локальный запуск

```bash
npm ci
npm run dev
```

Сборка:

```bash
npm run build
npm run start
```

Проверка без сборки:

```bash
npm run lint
node --experimental-strip-types --test tests/*.test.mjs
```

Полная проверка с сборкой:

```bash
npm test
```

На audited-коммитах проект проходит:

- production-style Vinext build;
- artifact validation;
- ESLint;
- полный Node test suite из 5486 тестов.

Конфигурация локального D1 находится в `.openai/hosting.json`; binding называется `DB`.

## Переменные окружения

Не храните секреты в репозитории. Передавайте их через Cloudflare/хостинговую среду.

| Binding или переменная | Назначение |
|---|---|
| `DB` | Cloudflare D1 binding |
| `ASSETS` | Статические ресурсы Worker |
| `IMAGES` | Cloudflare image optimization |
| `CHECKO_API_KEY` | API Чекко |
| `DEEPSEEK_API_KEY` | Ключ внешнего AI-provider |
| `DEEPSEEK_MODEL` | Имя модели |
| `DEEPSEEK_BASE_URL` | OpenAI-compatible endpoint |
| `AI_QUESTIONS_PER_DAY` | Суточный лимит AI-вопросов |
| `AI_QUESTIONS_PER_MINUTE` | Минутный лимит AI-вопросов |

Если ключи DeepSeek не заданы, AI-аналитик использует локальный rules mode.

## База данных

Схема приложения находится в `db/schema.ts`.

Основные группы таблиц:

- `analyses`;
- `analysis_entitlements`;
- `deals`;
- `checko_profiles`;
- `agent_leads`;
- `agent_accounts`;
- `agent_applications`;
- `agent_prospects`;
- `application_messages`;
- `application_status_history`;
- `client_documents`;
- `subscriptions`;
- `payments`;
- `payment_orders`;
- `module_settings`;
- `control_settings`;
- `ai_conversations`;
- `ai_messages`;
- `ai_usage`;
- `audit_log`.

Генерация миграций:

```bash
npm run db:generate
```

Часть маршрутов создает собственные таблицы при первом вызове. Это удобно для локального развития, но перед production-развертыванием следует явно проверить D1 provisioning и миграционную последовательность.

## HTTP API

| Маршрут | Назначение |
|---|---|
| `/api/analysis` | Запуск и сохранение анализа выписки |
| `/api/workspace` | Рабочий кабинет и связанные сделки |
| `/api/documents` | Документы заявки |
| `/api/source-documents` | Исходные документы и источники |
| `/api/checko` | Профиль и финансовые данные Чекко |
| `/api/conclusion` | Заключение анализа |
| `/api/offers` | Финансовые продукты и маршруты |
| `/api/orders` | Платежные заявки |
| `/api/ai-analyst` | Вопросы кредитному аналитику |
| `/api/agent` | Лиды и заявки агента |
| `/api/admin` | Административные операции |
| `/api/communications` | Сообщения по заявкам |
| `/api/modules` | Модули и control-настройки |
| `/api/agent/prospects` | Проспекты и импорт агентских данных |

Методы и схемы находятся в `app/api/**/route.ts`.

## Тестирование

Основной набор:

```bash
npm test
```

Отдельные группы:

```bash
node --experimental-strip-types --test tests/bank-statements.test.mjs
node --experimental-strip-types --test tests/transaction-normalization.test.mjs
node --experimental-strip-types --test tests/risk-engine-v1.test.mjs
node --experimental-strip-types --test tests/prescore-index-v1.test.mjs
node --experimental-strip-types --test tests/debt-capacity-v1.test.mjs
node --experimental-strip-types --test tests/product-selection-v1.test.mjs
node --experimental-strip-types --test tests/recommendations-v1.test.mjs
node --experimental-strip-types --test tests/action-plan-v1.test.mjs
node --experimental-strip-types --test tests/explainability-v1.test.mjs
node --experimental-strip-types --test tests/credit-lab-v0.test.mjs
```

Тесты используют synthetic fixtures и golden-fingerprint. Они проверяют детерминированность, неизменяемость входа, source lineage, temporal cuts, confidence, полноту coverage и защиту от overwrite golden-файлов.

Laboratory-команды:

```bash
npm run credit-lab
node --experimental-strip-types scripts/recommendation-lab.mjs
node --experimental-strip-types scripts/action-plan-lab.mjs
node --experimental-strip-types scripts/explainability-lab.mjs
```

## Безопасность и качество данных

- API использует серверный идентификатор пользователя;
- пользователь не читает чужие анализы;
- администратор или назначенный агент имеют расширенный доступ;
- данные привязываются к ИНН и account owner;
- внешний AI-provider получает сокращенный и очищенный контекст;
- production-секреты не должны попадать в git;
- SHADOW-модули не используют сеть и БД в pure calculation;
- неизвестные факты сохраняются как неизвестные;
- отсутствующая evidence не интерпретируется как ноль;
- санкционированный банк или продукт не угадывается по общему профилю.

## Известные ограничения

- пакет manifest и название npm-пакета сохраняют legacy-имя `site-creator-vinext-starter`;
- проект использует Vinext `0.0.50`, а не 1.x;
- Next.js и Vinext/Vite сосуществуют в одном runtime-подходе;
- новые кредитные блоки в значительной части находятся в SHADOW-режиме;
- работа с внешними банками и реальная выдача решений не интегрирована;
- платежный код не следует считать готовым акquirer/payment gateway;
- лицензия публичного репозитория не указана;
- production-внешние ключи и D1 provisioning требуют отдельной настройки;
- production-развертывание ориентировано на Amvera workflow.

## Развертывание

Проект содержит ручной workflow production-доставки на Amvera:

`.github/workflows/amvera-production.yml`

Workflow проверяет точный source SHA, защищенные refs, production destination и exact product tree.

Перед production-развертыванием необходимо подтвердить:

- source SHA;
- target branch;
- миграции D1;
- backup базы;
- binding `DB`;
- secrets Чекко и AI-provider;
- production secrets Amvera;
- план отката.

## Лицензия

Файл лицензии в репозитории не найден. До явного выбора лицензии использование и распространение кодовой базы юридически не определены в README.
