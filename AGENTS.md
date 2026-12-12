# AGENTS.md — Обязательные правила работы с репозиторием Prescore

Обязательно для всех ИИ-агентов (Antigravity, Cursor, Claude, Codex) и разработчиков.

## 1. Единственная рабочая и деплой-ветка: `staging`
- На Amvera деплоится **только** ветка `staging` (`.github/workflows/amvera-staging-rc3.yml`).
- Перед началом работы обязательно выполнить `git fetch origin staging && git pull --ff-only origin staging`.
- **Запрещено** создавать параллельные «главные» ветки, делать `git push --force` или удалять remote-ветки без явного подтверждения владельца.

## 2. Единственный канонический движок скоринга
- Единственная точка расчёта кредитного профиля: `lib/credit-engine/production/orchestrator.ts` (`buildCanonicalCreditAnalysis`).
- **Запрещено** писать параллельные скоринги, лимиты, планы действий или вызывать `lib/credit-engine/risk/` в обход `orchestrator.ts`.
- **Запрещено** дублировать числовые пороги правил в `lib/`, UI-компонентах или AI-промптах — использовать единые `policy.ts` / `contracts/`.
- Не добавлять новые поля в legacy-часть `lib/prescore.ts` и `lib/credit-policy.ts`.

## 3. Единственный живой клиентский ЛК: `/dashboard`
- Боевой клиентский кабинет Carbon V2 живёт на `/dashboard` (`app/dashboard/page.tsx` → `app/components/workspace/client.tsx`, `presentation="v2"`).
- `/dashboard-next` — только совместимый алиас на тот же `ClientWorkspaceView`.
- **Запрещено** создавать дубли дашбордов, монтировать `ApprovedShell`/`ApprovedPage` в V2 или возвращать удалённые legacy-компоненты (`bank-offers.tsx`, `checko-profile.tsx`, `credit-conclusion.tsx`, `client-overview.tsx`).

## 4. Границы импортов (чистая архитектура)
- `lib/credit-engine/**` **не должен** импортировать `lib/prescore.ts`, `lib/workspace/**`, `app/**` или `lib/credit-engine/credit-lab/**`.
- `lib/credit-engine/contracts/**` (Block 0) **не должен** импортировать вычислительные блоки (1–19).
- `app/**` и `lib/workspace/**` должны вызывать движок через `lib/credit-engine/production/**` и `lib/credit-engine/contracts/**`, не залезая в приватные внутренние файлы блоков.
- **Запрещено** мутировать БД в `GET`-роутах и писать `CREATE/ALTER TABLE` в runtime API-роутах — только SQL-миграции в `lib/db/migrations/` + `lib/db/schema.ts`.

## 5. Неприкасаемые парсеры и OCR + трекер плана
- Продуктовый источник правды: `docs/PRODUCT_SPEC.md` — не противоречить утверждённой модели FREE/FULL, Carbon V2 и границам с управленческим учётом.
- Перед началом любой работы агент обязан свериться с `docs/EXECUTION_PLAN.md` и не перескакивать через этапы без запроса владельца.
- **Абсолютный запрет на удаление парсеров, OCR и ломание их форматов без явного запроса владельца:**
  - `lib/credit-engine/server/document-extraction.ts`
  - вся директория `lib/document-poc/**`
  - `lib/workspace/{bank-xlsx-intake,account51-card,one-c-ledger,ledger-import,reviewed-financial,bureau-review}.ts`
  - `lib/credit-history.ts`, `lib/credit-history-okb.ts`

## 6. Обязательная проверка перед коммитом
1. Проверить отсутствие битых импортов и `TS`-ошибок (`npm run typecheck`, если доступны `node_modules`).
2. Прогнать `node --experimental-strip-types --test tests/*.test.mjs` — убедиться в отсутствии новых падений.
3. При любом изменении логики расчёта, дат, порогов или подавления рисков — **обязательно** обновить версию политики / `CANONICAL_WIRING_VERSION` и синхронизировать соответствующие тесты.
4. Не подменять неизвестные/отсутствующие значения нулём (`null` ≠ `0`) и не выводить в UI внутренние коды (`READY_BASIC`, `snapshotId`, `QA_ONLY`).
