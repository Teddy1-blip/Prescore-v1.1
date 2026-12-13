'use client';

import { useState, type ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, Menu, Plus, X } from 'lucide-react';
import { pages, type Page, type ViewData } from './approved/types';
import { CashCards } from './approved/charts';
import type { WorkspaceFactV1, WorkspaceModelV1 } from '../../../lib/workspace/model';
import { date, FullAccessNotice, money } from './presentation';
import { sourceLabel, sourceState } from './credit-depth';
import { Why } from './client-insights';
import { publicText } from '../../../lib/credit-engine/client-report/copy';
import { buildExpressInnProfile } from '../../../lib/workspace/inn-express';
import { ThemeCustomizer } from './theme-customizer';
import './client-v2.css';

type Choice = { id: string; label: string };

type ShellProps = {
  view: string;
  choose: (view: string, section?: string) => void;
  availableViews: string[];
  company: string;
  companyId: string;
  companies: Choice[];
  onCompany: (id: string) => void;
  onAddCompany?: () => void;
  period: string;
  periods: Choice[];
  onPeriod: (period: string) => void;
  context?: ReactNode;
  readOnly: boolean;
  onUpload?: () => void;
  children: ReactNode;
};

const primaryNavigation: readonly Page[] = [
  'home',
  'banking',
  'bfo',
  'analysis',
  'analyst',
  'documents',
];

const toolsNavigation: readonly Page[] = [
  'obligations',
  'calendar',
  'financing',
  'valuation',
  'applications',
  'actions',
  'counterparties',
];

const footerNavigation: readonly Page[] = ['billing'];

export function ClientV2Shell(p: ShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const primaryAvailable = primaryNavigation.filter((view) => p.availableViews.includes(view));
  const toolsAvailable = toolsNavigation.filter((view) => p.availableViews.includes(view));
  const footerAvailable = footerNavigation.filter((view) => p.availableViews.includes(view));

  function navigate(view: string) {
    setMenuOpen(false);
    p.choose(view);
  }

  return (
    <div className="cv2-app" data-client-ui-version="2">
      <a className="cv2-skip" href="#cv2-main">Перейти к содержимому</a>
      {menuOpen && (
        <button
          type="button"
          className="cv2-backdrop"
          aria-label="Закрыть навигацию"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside className={'cv2-sidebar' + (menuOpen ? ' is-open' : '')} id="cv2-navigation">
        <a className="cv2-brand" href="/dashboard" aria-label="Prescore — обзор">
          prescore<span>.</span>
        </a>
        <div className="cv2-sidebar-caption">ФИНАНСЫ БИЗНЕСА</div>
        <div className="cv2-company-card">
          <div className="cv2-company-mark" aria-hidden="true">{p.company.trim()[0] || 'П'}</div>
          <div>
            <strong>{p.company}</strong>
            <span>Кредитный профиль</span>
          </div>
        </div>
        {p.onAddCompany && (
          <button
            type="button"
            className="cv2-sidebar-add-company"
            onClick={() => {
              setMenuOpen(false);
              p.onAddCompany?.();
            }}
          >
            <Plus size={14} aria-hidden="true" />
            <span>Добавить компанию</span>
          </button>
        )}
        <div className="cv2-nav-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav className="cv2-nav" aria-label="Основные разделы кабинета">
          {primaryAvailable.map((view) => (
            <button
              type="button"
              key={view}
              aria-current={p.view === view ? 'page' : undefined}
              onClick={() => navigate(view)}
            >
              <span>{pages[view][0]}</span>
            </button>
          ))}
        </nav>
        {toolsAvailable.length > 0 && (
          <div
            className="cv2-nav-tools"
            style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border-sidebar, #2E2E2E)' }}
          >
            <div className="cv2-nav-label">ИНСТРУМЕНТЫ</div>
            <nav className="cv2-nav" aria-label="Инструменты кабинета">
              {toolsAvailable.map((view) => (
                <button
                  type="button"
                  key={view}
                  aria-current={p.view === view ? 'page' : undefined}
                  onClick={() => navigate(view)}
                >
                  <span>{pages[view][0]}</span>
                </button>
              ))}
            </nav>
          </div>
        )}
        {footerAvailable.length > 0 && (
          <div className="cv2-nav-bottom">
            <nav className="cv2-nav" aria-label="Тариф и кабинет">
              {footerAvailable.map((view) => (
                <button
                  type="button"
                  key={view}
                  aria-current={p.view === view ? 'page' : undefined}
                  onClick={() => navigate(view)}
                >
                  <span>{pages[view][0]}</span>
                </button>
              ))}
            </nav>
          </div>
        )}
        <div className="cv2-sidebar-footer" style={footerAvailable.length === 0 ? { marginTop: 'auto' } : undefined}>
          <span className="cv2-status-dot" />
          <span>{p.readOnly ? 'Режим просмотра' : 'Защищённое рабочее пространство'}</span>
          <a href="/logout">Выйти <ArrowUpRight size={14} aria-hidden="true" /></a>
        </div>
      </aside>

      <div className="cv2-workarea">
        <header className="cv2-topbar">
          <button
            type="button"
            className="cv2-menu-toggle"
            aria-label={menuOpen ? 'Закрыть меню' : 'Открыть меню'}
            aria-expanded={menuOpen}
            aria-controls="cv2-navigation"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <div className="cv2-topbar-context">
            <label>
              <span>Компания</span>
              <select
                aria-label="Компания"
                value={p.companyId}
                onChange={(event) => p.onCompany(event.target.value)}
                disabled={p.companies.length < 2}
              >
                {p.companies.map((company) => (
                  <option key={company.id} value={company.id}>{company.label}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Период выписки</span>
              <select
                aria-label="Период выписки"
                value={p.period}
                onChange={(event) => p.onPeriod(event.target.value)}
                disabled={p.periods.length < 2}
              >
                {p.periods.map((period) => (
                  <option key={period.id} value={period.id}>{period.label}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="cv2-topbar-actions">
            <ThemeCustomizer />
            {p.onAddCompany && (
              <button type="button" className="cv2-add-company" onClick={p.onAddCompany}>
                <Plus size={16} aria-hidden="true" />
                <span>Добавить компанию</span>
              </button>
            )}
            {p.onUpload && (
              <button type="button" className="cv2-primary-action" onClick={p.onUpload}>
                <span>Обновить данные</span>
                <ArrowUpRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>
        <div className="cv2-context" aria-label="Контекст анализа">{p.context}</div>
        <main className="cv2-main" id="cv2-main" tabIndex={-1}>
          {p.children}
        </main>
        <footer className="cv2-footer">
          <span>Prescore · Финансовая ясность для бизнеса</span>
          <span>Окончательное решение о финансировании принимает кредитор.</span>
        </footer>
      </div>
    </div>
  );
}

function knownMoney(fact?: WorkspaceFactV1): string | null {
  if (!fact || !['KNOWN', 'PARTIAL'].includes(fact.status) || fact.value === null || !Number.isFinite(fact.value)) {
    return null;
  }
  return money(fact.value);
}

function ClientV2Home({
  model,
  data,
  dossierInn,
  choose,
  availableViews,
  retry,
  readOnly,
  reportAction,
  onApply,
  children,
}: {
  model: WorkspaceModelV1 | null;
  data: ViewData;
  dossierInn?: string;
  choose: (view: string, section?: string) => void;
  availableViews: string[];
  retry: () => void;
  readOnly: boolean;
  reportAction?: ReactNode;
  onApply?: (product?: string) => void;
  children: ReactNode;
}) {
  const report = model?.full?.report ?? null;
  const bank = model?.basic.bankingFacts;
  const inn = model?.basic.analysis.company.inn || dossierInn || '';
  const from = model?.basic.analysis.period.from;
  const to = model?.basic.analysis.period.to;
  const periodLabel = from || to
    ? `${from ? date(from) : '—'} — ${to ? date(to) : '—'}`
    : data.period || 'Период не определён';
  const asOfLabel = report?.meta.asOfDate ? date(report.meta.asOfDate) : data.asOf;

  const hasStatements = model?.basic.sources.statements.status === 'READY' || (bank?.monthly?.length ?? 0) > 0;
  const globalStop = Boolean(report?.hero.globalStop);
  const statusTag = !model
    ? { tone: 'neutral', text: dossierInn ? 'Досье без расчёта' : 'Выберите компанию' }
    : globalStop
      ? { tone: 'critical', text: 'Критичное ограничение' }
      : model.entitlement === 'FREE'
        ? { tone: 'warning', text: 'Базовый доступ' }
        : hasStatements
          ? { tone: 'positive', text: report?.hero.confidence || 'Полный профиль' }
          : { tone: 'warning', text: 'Без банковской выписки' };

  const indexVal = model?.full?.canonical.prescoreIndex.value ?? null;
  const readinessLevel =
    model?.full && model.full.canonical.financingReadiness.level !== 'UNKNOWN'
      ? report?.readiness.level ?? model.full.canonical.financingReadiness.level
      : null;
  const capacityVal =
    model?.full?.canonical.debtCapacity.headlineCapacity.monthlyIncrementalDebtServiceCapacity.prudential ?? null;
  const operatingFlow = knownMoney(bank?.operatingInflow) ?? knownMoney(bank?.grossInflow);
  const netFlow = knownMoney(bank?.netCashFlow);

  const kpis = [
    {
      key: 'index',
      label: 'Prescore Index',
      value: indexVal !== null ? `${indexVal} / 1000` : 'Не определён',
      note: report?.index.status || data.scoreExplanation || (model?.entitlement === 'FREE' ? 'Доступно в полном тарифе' : 'Требуются подтверждённые источники'),
      tone: indexVal !== null ? 'accent' : 'muted',
      action: availableViews.includes('analysis') && model ? () => choose('analysis', 'summary') : undefined,
    },
    {
      key: 'readiness',
      label: 'Готовность к финансированию',
      value: readinessLevel ?? 'Не определена',
      note: report?.readiness.text || (model?.entitlement === 'FREE' ? 'Оценка готовности входит в полный тариф' : 'Недостаточно подтверждённых сведений'),
      tone: readinessLevel ? 'default' : 'muted',
      action: availableViews.includes('analysis') && model ? () => choose('analysis', 'summary') : undefined,
    },
    {
      key: 'capacity',
      label: 'Долговая ёмкость (в месяц)',
      value: capacityVal !== null ? money(capacityVal) : 'Не подтверждена',
      note: report?.capacity.text || data.capacityText,
      tone: capacityVal !== null ? 'default' : 'muted',
      action: availableViews.includes('analysis') && model ? () => choose('analysis', 'capacity') : undefined,
    },
    {
      key: 'turnover',
      label: operatingFlow !== null ? 'Операционные поступления' : 'Чистый денежный поток',
      value: operatingFlow ?? netFlow ?? 'Нет выписки',
      note: netFlow !== null && operatingFlow !== null
        ? `Чистый поток: ${netFlow}`
        : hasStatements
          ? periodLabel
          : 'Загрузите банковскую выписку 1С или XLSX',
      tone: operatingFlow !== null || netFlow !== null ? 'default' : 'muted',
      action: availableViews.includes('banking') && model ? () => choose('banking') : undefined,
    },
  ];

  const claims = model?.full?.canonical.explainability.claims ?? [];
  const riskClaims = claims.filter(
    (c) =>
      c.riskFindingIds.length > 0 &&
      (c.claimKind === 'FINDING' || c.claimKind === 'DATA_LIMITATION') &&
      (c.status === 'GLOBAL_STOP' || c.status === 'CREDIT_RISK') &&
      !c.claimCode.includes('SOURCE-MISSING'),
  );
  const overviewRiskCards: Array<{
    key: string;
    tone: 'critical' | 'warning' | 'neutral';
    tag: string;
    title: string;
    text: string;
    claimIds: string[];
  }> = [];
  const seenRiskCards = new Set<string>();
  const pushRiskCard = (card: (typeof overviewRiskCards)[number]) => {
    const normTitle = publicText(card.title).trim().toLocaleLowerCase('ru-RU').replace(/\s+/g, ' ');
    const normText = publicText(card.text).trim().toLocaleLowerCase('ru-RU').replace(/\s+/g, ' ');
    const sig = `${normTitle}|${normText}`;
    if (!normTitle || seenRiskCards.has(sig)) return;
    seenRiskCards.add(sig);
    overviewRiskCards.push(card);
  };
  for (const claim of riskClaims) {
    if (overviewRiskCards.length >= 4) break;
    pushRiskCard({
      key: claim.claimId,
      tone: claim.status === 'GLOBAL_STOP' ? 'critical' : 'warning',
      tag: claim.status === 'GLOBAL_STOP' ? 'Стоп-фактор' : 'Кредитный риск',
      title: claim.titleRu,
      text: claim.textRu,
      claimIds: [claim.claimId],
    });
  }
  const genericStubTitle = /^(ограничение качества данных|контекст требует проверки|ограничение покрытия)$/i;
  if (overviewRiskCards.length < 3 && report?.expertise?.items?.length) {
    const expertiseFactors = report.expertise.items.filter(
      (i) => (i.category === 'ATTENTION' || i.category === 'CHECK') && !genericStubTitle.test(publicText(i.title).trim()),
    );
    for (const item of expertiseFactors) {
      if (overviewRiskCards.length >= 3) break;
      pushRiskCard({
        key: 'exp:' + item.id,
        tone: item.category === 'ATTENTION' ? 'warning' : 'neutral',
        tag: item.category === 'ATTENTION' ? 'Фактор оценки' : 'Требует уточнения',
        title: item.title,
        text: item.interpretation || item.fact,
        claimIds: item.claimIds,
      });
    }
  }
  if (overviewRiskCards.length === 0 && report) {
    for (const item of [...report.readiness.constraints, ...report.limitations]) {
      if (overviewRiskCards.length >= 3) break;
      pushRiskCard({
        key: 'lim:' + item.id,
        tone: 'neutral',
        tag: item.status.label,
        title: item.title,
        text: item.text,
        claimIds: [item.claimId],
      });
    }
  }
  const strengthItems = report?.expertise?.items.filter((i) => i.category === 'STRENGTH') ?? [];
  const planHorizons = report?.actionPlan.horizons ?? [];
  const primaryRecommendations = report?.recommendations.primary.slice(0, 3) ?? [];

  const availability = model?.basic.sources.availability ?? [];
  const hasSource = (key: string) => availability.some((s) => s.source === key && ['READY', 'PARTIAL', 'STALE'].includes(s.status));
  const hasFinancials = hasSource('FINANCIAL_STATEMENTS');
  const hasBureau = hasSource('CREDIT_HISTORY');
  const staleOrFailed = availability.filter((s) => ['STALE', 'FAILED'].includes(s.status));
  const readySources = availability.filter((s) => ['READY', 'PARTIAL'].includes(s.status));

  const basicSignals: Array<{ key: string; tone: 'warning' | 'neutral'; tag: string; title: string; text: string }> = [];
  if (model && !model.full) {
    if (bank && bank.netCashFlow.value !== null && bank.netCashFlow.status !== 'UNKNOWN' && bank.netCashFlow.value < 0) {
      basicSignals.push({
        key: 'neg-cashflow',
        tone: 'warning',
        tag: 'Денежный поток',
        title: 'Отрицательный чистый денежный поток',
        text: `За период ${periodLabel} чистый денежный поток составил ${money(bank.netCashFlow.value)}. Проверьте кассовые разрывы и структуру списаний.`,
      });
    }
    if (!hasStatements) {
      basicSignals.push({
        key: 'no-bank',
        tone: 'warning',
        tag: 'Нет выписки',
        title: 'Банковские обороты не подключены',
        text: 'Без банковской выписки 1С (.txt) или СберБизнес XLSX невозможно подтвердить регулярную выручку и обслуживание долга.',
      });
    }
    if (!hasFinancials) {
      basicSignals.push({
        key: 'no-bfo',
        tone: 'neutral',
        tag: 'Нет БФО',
        title: 'Бухгалтерская отчётность не загружена',
        text: 'Баланс (Ф1) и отчёт о финансовых результатах (Ф2) нужны для оценки капитала, ликвидности и рентабельности.',
      });
    }
    if (!hasBureau) {
      basicSignals.push({
        key: 'no-bki',
        tone: 'neutral',
        tag: 'Нет БКИ',
        title: 'Кредитная история не приложена',
        text: 'Отчёт БКИ (НБКИ, ОКБ или СБ БКИ) подтверждает действующий кредитный портфель и график платежей.',
      });
    }
    if (staleOrFailed.length > 0) {
      basicSignals.push({
        key: 'stale-sources',
        tone: 'warning',
        tag: 'Актуальность',
        title: 'Часть источников требует обновления',
        text: `Проверьте в разделе «Документы»: ${staleOrFailed.map((s) => `${sourceLabel(s.source)} (${sourceState(s.status)})`).join(', ')}.`,
      });
    }
  }

  const basicSteps: Array<{ key: string; tag: string; title: string; text: string; target?: string; actionLabel?: string }> = [];
  if (model && !model.full) {
    if (!hasStatements && availableViews.includes('documents') && !readOnly) {
      basicSteps.push({
        key: 'step-bank',
        tag: 'Шаг 1',
        title: 'Загрузить банковскую выписку за 6–12 месяцев',
        text: 'Подойдёт выписка 1С (.txt) или СберБизнес XLSX — расчёт оборотов и денежного потока запустится автоматически.',
        target: 'documents',
        actionLabel: 'Загрузить выписку',
      });
    }
    if (!hasFinancials && availableViews.includes('bfo') && !readOnly) {
      basicSteps.push({
        key: 'step-bfo',
        tag: basicSteps.length ? 'Шаг 2' : 'Шаг 1',
        title: 'Добавить бухгалтерскую отчётность (Ф1 / Ф2)',
        text: 'Загрузите годовой или квартальный баланс (PDF, Excel или CSV) — строки автоматически разложатся по кварталам.',
        target: 'bfo',
        actionLabel: 'Открыть БФО',
      });
    }
    if (!hasBureau && availableViews.includes('documents') && !readOnly) {
      basicSteps.push({
        key: 'step-bki',
        tag: `Шаг ${basicSteps.length + 1}`,
        title: 'Приложить отчёт БКИ по компании',
        text: 'Позволит сверить договорный график платежей с выпиской и рассчитать точную долговую ёмкость.',
        target: 'documents',
        actionLabel: 'Перейти в документы',
      });
    }
    if (model.entitlement === 'FREE' && availableViews.includes('billing')) {
      basicSteps.push({
        key: 'step-full',
        tag: `Шаг ${basicSteps.length + 1}`,
        title: 'Открыть полный кредитный профиль',
        text: 'Полный расчёт формирует Prescore Index, долговую ёмкость, подбор продуктов и пошаговый план 7-30-60.',
        target: 'billing',
        actionLabel: 'Условия доступа',
      });
    } else if (basicSteps.length === 0 && availableViews.includes('documents')) {
      basicSteps.push({
        key: 'step-refresh',
        tag: 'Следующий шаг',
        title: 'Проверить даты источников и обновить расчёт',
        text: 'Ключевые категории загружены. Сверьте периоды документов и повторите обновление полного профиля.',
        target: 'documents',
        actionLabel: 'Проверить документы',
      });
    }
  }

  if (!model) {
    return (
      <section className="cv2-page cv2-page-home" data-client-page="home" data-prescore-dashboard="v2">
        <header className="cv2-home-header">
          <div className="cv2-home-title-block">
            <div className="cv2-home-meta-row">
              <span className="cv2-eyebrow">ОБЗОР КОМПАНИИ</span>
              <span className={'cv2-tag cv2-tag-' + statusTag.tone}>{statusTag.text}</span>
            </div>
            <h1>{data.company}</h1>
            <p className="cv2-home-lead">
              {dossierInn
                ? `ИНН ${dossierInn} · Досье создано. Добавьте банковскую выписку, БФО или отчёт БКИ в разделе «Документы», чтобы запустить расчёт финансовой картины.`
                : 'Выберите компанию в верхней панели или добавьте новую по ИНН, чтобы сформировать финансовую картину.'}
            </p>
          </div>
          <div className="cv2-home-actions">
            {onApply && !readOnly && (
              <button type="button" className="cv2-btn cv2-btn-primary" onClick={() => onApply('')}>
                Подать заявку без звонков <ArrowRight size={15} aria-hidden="true" />
              </button>
            )}
            {availableViews.includes('documents') && !readOnly && (
              <button type="button" className={onApply ? 'cv2-btn' : 'cv2-btn cv2-btn-primary'} onClick={() => choose('documents')}>
                Перейти к загрузке документов <ArrowRight size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>
        <div className="cv2-page-content">{children}</div>
      </section>
    );
  }

  return (
    <section
      className="cv2-page cv2-page-home"
      data-client-page="home"
      data-prescore-dashboard="v2"
      data-client-route={report?.hero.route}
    >
      <header className="cv2-home-header">
        <div className="cv2-home-title-block">
          <div className="cv2-home-meta-row">
            <span className="cv2-eyebrow">ФИНАНСОВАЯ КАРТИНА БИЗНЕСА</span>
            <span className={'cv2-tag cv2-tag-' + statusTag.tone}>{statusTag.text}</span>
            {readOnly && <span className="cv2-tag cv2-tag-neutral">Режим чтения</span>}
          </div>
          <h1>{model.basic.analysis.company.name || data.company}</h1>
          <div className="cv2-home-identifiers">
            {inn && <span>ИНН {inn}</span>}
            <span>Период: {periodLabel}</span>
            {asOfLabel && <span>Срез на {asOfLabel}</span>}
          </div>
          <div className="cv2-home-verdict">
            <h2>{report?.hero.headline || model.basic.observedNetTitle || data.title}</h2>
            <p>{report?.hero.summary || data.summary}</p>
          </div>
          {!hasStatements && (
            <p className="cv2-inline-notice">
              Банковская выписка ещё не подключена к этому анализу — расчёт построен по отчётности и источникам досье.
            </p>
          )}
        </div>
        <div className="cv2-home-actions">
          {onApply && !readOnly && (
            <button type="button" className="cv2-btn cv2-btn-primary" onClick={() => onApply('')}>
              Подать заявку без звонков <ArrowRight size={15} aria-hidden="true" />
            </button>
          )}
          {availableViews.includes('analysis') && (
            <button type="button" className={onApply && !readOnly ? 'cv2-btn' : 'cv2-btn cv2-btn-primary'} onClick={() => choose('analysis', 'summary')}>
              Открыть кредитный профиль <ArrowRight size={15} aria-hidden="true" />
            </button>
          )}
          {availableViews.includes('documents') && !readOnly && (
            <button type="button" className="cv2-btn" onClick={() => choose('documents')}>
              Добавить документы
            </button>
          )}
          {reportAction}
        </div>
      </header>

      {!hasStatements && (() => {
        const express = buildExpressInnProfile(model, { inn, name: model.basic.analysis.company.name || data.company });
        return (
          <section className="cv2-panel cv2-express-inn" aria-label="Экспресс-профиль по ИНН">
            <header className="cv2-panel-head">
              <div>
                <span className="cv2-eyebrow">БЫСТРЫЙ СТАРТ ПО ИНН · БЕЗ ВЫПИСОК</span>
                <h2>{express.name}</h2>
                <div className="cv2-home-identifiers">
                  {express.inn && <span>ИНН {express.inn}</span>}
                  {express.ogrn && <span>ОГРН {express.ogrn}</span>}
                  {express.statusRu && <span>Статус: {express.statusRu}</span>}
                  {express.registrationDate && <span>Регистрация: {express.registrationDate}</span>}
                  {express.regionRu && <span>{express.regionRu}</span>}
                </div>
                {express.okvedRu && <p className="cv2-muted">ОКВЭД: {express.okvedRu}</p>}
              </div>
              <div className="cv2-home-actions">
                {availableViews.includes('documents') && !readOnly && (
                  <button type="button" className="cv2-btn cv2-btn-primary" onClick={() => choose('documents')}>
                    Загрузить выписки 1С / XLSX <ArrowRight size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            </header>
            {express.legalAlertsRu.map((a, i) => (
              <p key={i} className="cv2-inline-notice">{a}</p>
            ))}
            {express.preliminaryFull ? (
              <div className="cv2-home-guide-metrics">
                <div className="cv2-home-guide-metric">
                  <span>Выручка ({express.preliminaryFull.periodLabelRu})</span>
                  <strong className="cv2-num">{express.preliminaryFull.revenueRub !== null ? money(express.preliminaryFull.revenueRub) : '—'}</strong>
                </div>
                <div className="cv2-home-guide-metric">
                  <span>Чистая прибыль</span>
                  <strong className="cv2-num">{express.preliminaryFull.netProfitRub !== null ? money(express.preliminaryFull.netProfitRub) : '—'}</strong>
                </div>
                {express.preliminaryFull.cccDays !== null && (
                  <div className="cv2-home-guide-metric">
                    <span>Финансовый цикл (CCC)</span>
                    <strong className="cv2-num">{express.preliminaryFull.cccDays} дн.</strong>
                  </div>
                )}
              </div>
            ) : express.freeNoteRu ? (
              <p className="cv2-muted">{express.freeNoteRu}</p>
            ) : null}
            {express.preliminaryFull && <p className="cv2-muted">{express.preliminaryFull.noteRu}</p>}
            <ol className="cv2-express-checklist">
              {express.checklist.map((item) => (
                <li key={item.step} className={item.done ? 'cv2-step-done' : undefined}>
                  <div>
                    <strong>{item.step}. {item.titleRu}</strong>
                    <small>{item.noteRu}</small>
                  </div>
                  {!item.done && item.actionView && availableViews.includes(item.actionView) && !readOnly && (
                    <button type="button" className="cv2-btn" onClick={() => choose(item.actionView!)}>
                      {item.actionLabelRu}
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </section>
        );
      })()}

      <section className="cv2-kpi-strip" aria-label="Главные показатели">
        {kpis.map((item) => (
          <article key={item.key} className={'cv2-kpi-tile cv2-kpi-' + item.tone}>
            <span className="cv2-kpi-label">{item.label}</span>
            <strong
              className="cv2-kpi-value"
              {...(item.key === 'index' && indexVal !== null ? { 'data-credit-index': 'true' } : {})}
              {...(item.key === 'readiness' && readinessLevel ? { 'data-credit-readiness': 'true' } : {})}
              {...(item.key === 'capacity' && capacityVal !== null ? { 'data-prudential-capacity': 'true' } : {})}
            >
              {item.value}
            </strong>
            <small className="cv2-kpi-note">{item.note}</small>
            {item.action && (
              <button type="button" className="cv2-tile-link" onClick={item.action}>
                Подробнее <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
          </article>
        ))}
      </section>

      <section className="cv2-panel cv2-home-guide-card" aria-label="Внутренние резервы и внешнее финансирование">
        <header className="cv2-panel-head">
          <div>
            <span className="cv2-eyebrow">ПУТЕВОДИТЕЛЬ ПО ФИНАНСИРОВАНИЮ</span>
            <h2>Внутренние резервы vs Внешнее финансирование</h2>
          </div>
          {availableViews.includes('financing') && (
            <button type="button" className="cv2-btn cv2-btn-primary" onClick={() => choose('financing')}>
              Открыть путеводитель и What-If <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
        </header>
        {report?.financingGuide ? (
          <div className="cv2-home-guide-metrics">
            <div className="cv2-home-guide-metric">
              <span>Найдено внутренних резервов</span>
              <strong className="cv2-num">
                {report.financingGuide.totalInternalReserveRub !== null
                  ? money(report.financingGuide.totalInternalReserveRub)
                  : 'Загрузите БФО / БКИ'}
              </strong>
              <small>
                {report.financingGuide.totalInternalAnnualSavingsRub && report.financingGuide.totalInternalAnnualSavingsRub > 0
                  ? `Плюс экономия на рефинансировании: ${money(report.financingGuide.totalInternalAnnualSavingsRub)}/год`
                  : report.financingGuide.workingCapital.cccDays !== null
                    ? `Финансовый цикл (CCC): ${report.financingGuide.workingCapital.cccDays} дн.`
                    : 'Дебиторка, запасы и свободные лимиты'}
              </small>
            </div>
            <div className="cv2-home-guide-metric">
              <span>Внешняя ёмкость (ориентир)</span>
              <strong className="cv2-num">
                {report.financingGuide.externalUnsecuredLimitRub !== null
                  ? money(report.financingGuide.externalUnsecuredLimitRub)
                  : capacityVal !== null
                    ? `${money(capacityVal)} / мес`
                    : 'Не подтверждена'}
              </strong>
              <small>
                {report.financingGuide.externalSecuredLimitRub !== null
                  ? `С учётом залога: ${money(report.financingGuide.externalSecuredLimitRub)}`
                  : 'Беззалоговый ориентир по текущему профилю'}
              </small>
            </div>
          </div>
        ) : (
          <p className="cv2-muted">
            {report?.financingGuideTeaser?.summaryRu ??
              'Сравнение стоимости внутренних резервов (CCC, свободные лимиты, рефинансирование) и внешних продуктов доступно в полном расчёте Atlas.'}
          </p>
        )}
      </section>

      <section className="cv2-panel cv2-home-guide-card" aria-label="Ориентир стоимости бизнеса">
        <header className="cv2-panel-head">
          <div>
            <span className="cv2-eyebrow">ОЦЕНКА СТОИМОСТИ БИЗНЕСА</span>
            <h2>Ориентир стоимости компании и капитализация</h2>
          </div>
          {availableViews.includes('valuation') && (
            <button type="button" className="cv2-btn cv2-btn-primary" onClick={() => choose('valuation')}>
              Открыть оценку бизнеса <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
        </header>
        {report?.businessValuation ? (
          <div className="cv2-home-guide-metrics">
            <div className="cv2-home-guide-metric">
              <span>Ориентир стоимости (Equity)</span>
              <strong className="cv2-num">
                {report.businessValuation.headlineValuationRange.baseRub !== null
                  ? money(report.businessValuation.headlineValuationRange.baseRub)
                  : 'Недостаточно данных'}
              </strong>
              <small>
                {report.businessValuation.headlineValuationRange.minRub !== null &&
                report.businessValuation.headlineValuationRange.maxRub !== null
                  ? `Диапазон: ${money(report.businessValuation.headlineValuationRange.minRub)} — ${money(report.businessValuation.headlineValuationRange.maxRub)}`
                  : publicText(report.businessValuation.statusLabelRu)}
              </small>
            </div>
            <div className="cv2-home-guide-metric">
              <span>Отрасль и мультипликатор</span>
              <strong className="cv2-num">
                {`${report.businessValuation.adjustedMultiple.base.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`}
              </strong>
              <small>
                {publicText(report.businessValuation.sector.sectorLabelRu)} · аналитический ориентир (не 135-ФЗ)
              </small>
            </div>
          </div>
        ) : (
          <p className="cv2-muted">
            Аналитический ориентир стоимости компании по ОКВЭД, мост поправок от риск-профиля Atlas, калькулятор долей и
            симулятор капитализации доступны в полном расчёте (FULL).
          </p>
        )}
      </section>

      <div className="cv2-home-columns">
        <section className="cv2-panel" aria-label="Ключевые риски и стоп-факторы">
          <header className="cv2-panel-head">
            <div>
              <span className="cv2-eyebrow">КОНТРОЛЬ РИСКОВ</span>
              <h2>Ключевые риски и стоп-факторы</h2>
            </div>
            {availableViews.includes('analysis') && (
              <button type="button" className="cv2-link-btn" onClick={() => choose('analysis', 'summary')}>
                Все факторы <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
          </header>
          {!model.full ? (
            <div className="cv2-list">
              {basicSignals.length > 0 ? (
                basicSignals.slice(0, 4).map((sig) => (
                  <article key={sig.key} className={'cv2-list-item ' + (sig.tone === 'warning' ? 'is-warning' : '')}>
                    <div className="cv2-list-meta">
                      <span className={'cv2-tag ' + (sig.tone === 'warning' ? 'cv2-tag-warning' : 'cv2-tag-neutral')}>
                        {sig.tag}
                      </span>
                    </div>
                    <h3>{sig.title}</h3>
                    <p>{sig.text}</p>
                  </article>
                ))
              ) : (
                <p className="cv2-empty-note">
                  По загруженным базовым данным критических сигналов не выявлено. Для глубокой проверки стоп-факторов и долговых рисков завершите расчёт полного профиля.
                </p>
              )}
            </div>
          ) : overviewRiskCards.length === 0 ? (
            <p className="cv2-empty-note">
              По проверенным источникам критические стоп-факторы и существенные кредитные риски не выделены.
            </p>
          ) : (
            <div className="cv2-list">
              {overviewRiskCards.map((card) => (
                <article
                  key={card.key}
                  className={
                    'cv2-list-item ' +
                    (card.tone === 'critical' ? 'is-critical' : card.tone === 'warning' ? 'is-warning' : '')
                  }
                >
                  <div className="cv2-list-meta">
                    <span
                      className={
                        'cv2-tag ' +
                        (card.tone === 'critical'
                          ? 'cv2-tag-critical'
                          : card.tone === 'warning'
                            ? 'cv2-tag-warning'
                            : 'cv2-tag-neutral')
                      }
                    >
                      {card.tag}
                    </span>
                  </div>
                  <h3>{publicText(card.title)}</h3>
                  <p>{publicText(card.text)}</p>
                  {card.claimIds.length > 0 && <Why model={model} ids={card.claimIds} />}
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="cv2-panel" aria-label="Сильные стороны и ближайшие шаги">
          <header className="cv2-panel-head">
            <div>
              <span className="cv2-eyebrow">ДЕЙСТВИЯ 7 / 30 / 60</span>
              <h2>Сильные стороны и ближайшие шаги</h2>
            </div>
            {availableViews.includes('analysis') && (
              <button type="button" className="cv2-link-btn" onClick={() => choose('analysis', 'plan')}>
                План 7-30-60 <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
          </header>
          {!model.full ? (
            <div className="cv2-list">
              {(operatingFlow !== null || readySources.length > 0) && (
                <article className="cv2-list-item is-positive">
                  <div className="cv2-list-meta">
                    <span className="cv2-tag cv2-tag-positive">Подтверждено сейчас</span>
                  </div>
                  <h3>Базовые данные компании загружены</h3>
                  <p>
                    {operatingFlow !== null ? `Подтверждены поступления ${operatingFlow} за ${periodLabel}. ` : ''}
                    {readySources.length > 0
                      ? `Активные источники: ${readySources.map((s) => sourceLabel(s.source)).join(', ')}.`
                      : ''}
                  </p>
                </article>
              )}
              {basicSteps.slice(0, 3).map((step) => (
                <article key={step.key} className="cv2-list-item">
                  <div className="cv2-list-meta">
                    <span className="cv2-tag cv2-tag-accent">{step.tag}</span>
                  </div>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                  {step.target && step.actionLabel && (
                    <button type="button" className="cv2-tile-link" onClick={() => choose(step.target!)}>
                      {step.actionLabel} <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="cv2-list">
              {strengthItems.slice(0, 2).map((s) => (
                <article key={s.id} className="cv2-list-item is-positive">
                  <div className="cv2-list-meta">
                    <span className="cv2-tag cv2-tag-positive">Сильная сторона</span>
                  </div>
                  <h3>{publicText(s.title)}</h3>
                  <p>{publicText(s.interpretation)}</p>
                  {s.claimIds.length > 0 && <Why model={model} ids={s.claimIds} />}
                </article>
              ))}
              {planHorizons.flatMap((h) =>
                h.items.slice(0, 2).map((step) => (
                  <article key={h.id + ':' + step.id} className="cv2-list-item">
                    <div className="cv2-list-meta">
                      <span className="cv2-tag cv2-tag-accent">{h.title}</span>
                      <small>{date(h.date)}</small>
                    </div>
                    <h3>{publicText(step.title)}</h3>
                    <p>{publicText(step.summary)}</p>
                    <Why model={model} ids={[step.claimId]} />
                  </article>
                )),
              ).slice(0, 3)}
              {planHorizons.every((h) => h.items.length === 0) &&
                primaryRecommendations.map((rec) => (
                  <article key={rec.id} className="cv2-list-item">
                    <div className="cv2-list-meta">
                      <span className="cv2-tag cv2-tag-accent">Рекомендация</span>
                    </div>
                    <h3>{publicText(rec.title)}</h3>
                    <p>{publicText(rec.summary)}</p>
                    <Why model={model} ids={[rec.claimId]} />
                  </article>
                ))}
              {strengthItems.length === 0 &&
                planHorizons.every((h) => h.items.length === 0) &&
                primaryRecommendations.length === 0 && (
                  <p className="cv2-empty-note">
                    Дополнительные шаги появятся после расширения комплекта документов или уточнения запроса на финансирование.
                  </p>
                )}
            </div>
          )}
          <div className="cv2-panel-footer-links">
            {availableViews.includes('banking') && (
              <button type="button" className="cv2-btn" onClick={() => choose('banking')}>
                Движение денег
              </button>
            )}
            {availableViews.includes('bfo') && (
              <button type="button" className="cv2-btn" onClick={() => choose('bfo')}>
                Отчётность БФО
              </button>
            )}
            {availableViews.includes('applications') && (
              <button type="button" className="cv2-btn" onClick={() => choose('applications')}>
                Заявки
              </button>
            )}
          </div>
        </section>
      </div>

      {!model.full && <FullAccessNotice model={model} retry={retry} />}
    </section>
  );
}

export function ClientV2Page({
  view,
  model,
  data,
  dossierInn,
  choose,
  availableViews = [],
  retry = () => {},
  readOnly = false,
  reportAction,
  onApply,
  children,
}: {
  view: string;
  model: WorkspaceModelV1 | null;
  data: ViewData;
  dossierInn?: string;
  choose: (view: string, section?: string) => void;
  availableViews?: string[];
  retry?: () => void;
  readOnly?: boolean;
  reportAction?: ReactNode;
  onApply?: (product?: string) => void;
  children: ReactNode;
}) {
  const page = Object.hasOwn(pages, view) ? pages[view as Page] : null;
  if (view === 'home') {
    return (
      <ClientV2Home
        model={model}
        data={data}
        dossierInn={dossierInn}
        choose={choose}
        availableViews={availableViews}
        retry={retry}
        readOnly={readOnly}
        reportAction={reportAction}
        onApply={onApply}
      >
        {children}
      </ClientV2Home>
    );
  }

  const title = page?.[1] ?? (view === 'upload' ? 'Обновить данные' : 'Раздел кабинета');
  const subtitle = page?.[2] ?? 'Добавьте документы в защищённое досье компании.';
  const from = model?.basic.analysis.period.from;
  const to = model?.basic.analysis.period.to;
  const asOf = model?.full?.report.meta.asOfDate;
  const bank = model?.basic.bankingFacts;
  const index = model?.full?.canonical.prescoreIndex.value ?? null;
  const capacity = model?.full?.canonical.debtCapacity.headlineCapacity.monthlyIncrementalDebtServiceCapacity.prudential ?? null;
  const readiness = model?.full?.report.readiness;
  const value = (fact: NonNullable<typeof bank>['grossInflow']) =>
    fact.status === 'UNKNOWN' || fact.status === 'NOT_APPLICABLE' || fact.value === null
      ? 'Недостаточно данных'
      : money(fact.value);
  const metrics = view === 'banking' && bank
    ? [
        { label: 'Операционные поступления', value: value(bank.operatingInflow), note: 'По классификации операций' },
        { label: 'Внешние поступления', value: value(bank.grossInflow), note: 'За выбранный период' },
        { label: 'Внешние списания', value: value(bank.grossOutflow), note: 'За выбранный период' },
        { label: 'Чистый денежный поток', value: value(bank.netCashFlow), note: bank.endingBalance.value !== null && bank.endingBalance.status !== 'UNKNOWN' ? `Остаток: ${money(bank.endingBalance.value)}` : 'По данным выписки' },
      ]
    : view === 'analysis' && model?.full
      ? [
          { label: 'Prescore Index', value: index === null ? 'Не определён' : `${index} / 1000`, note: model.full.report.index.status },
          { label: 'Готовность к финансированию', value: readiness?.level === 'UNKNOWN' ? 'Не определена' : readiness?.level ?? 'Недостаточно данных', note: readiness?.text ?? 'В текущем анализе не опубликована' },
          { label: 'Дополнительный платёж', value: capacity === null ? 'Не подтверждён' : money(capacity), note: 'Осторожная оценка в месяц' },
        ]
      : view === 'documents' && model
        ? (() => {
            const sources = model.basic.sources.availability;
            const processed = sources.filter((source) => ['READY', 'PARTIAL'].includes(source.status)).length;
            const attention = sources.filter((source) => ['STALE', 'FAILED'].includes(source.status)).length;
            return [
              { label: 'Источники в анализе', value: String(processed), note: 'Обработаны или обработаны частично' },
              { label: 'Требуют внимания', value: String(attention), note: 'Устаревшие или с ошибкой обработки' },
              { label: 'Подтверждённые категории', value: String(new Set(sources.filter((source) => ['READY', 'PARTIAL', 'STALE'].includes(source.status)).map((source) => sourceLabel(source.source))).size), note: 'По карте источников' },
            ];
          })()
        : view === 'obligations' && model?.full
          ? [{ label: 'Опубликованные обязательства', value: String(model.full.report.analysisV3?.portfolio.length ?? 0), note: 'По доступным источникам кредитного портфеля' }]
          : null;

  return (
    <section className={'cv2-page cv2-page-' + view} data-client-page={view}>
      <header className="cv2-page-hero">
        <div>
          <span className="cv2-eyebrow">{page?.[0] ?? 'ДАННЫЕ КОМПАНИИ'}</span>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <div className="cv2-page-meta">
          {(from || to) && <span>Период анализа</span>}
          {(from || to) && <strong>{from ? date(from) : '—'} — {to ? date(to) : '—'}</strong>}
          {asOf && <small>Данные актуальны на {date(asOf)}</small>}
        </div>
      </header>
      {metrics && metrics.length > 0 && (
        <div className="cv2-key-metrics" aria-label="Ключевые показатели">
          {metrics.map((metric) => (
            <article key={metric.label}>
              <span>{metric.label}</span>
              <strong>{metric.value}</strong>
              <small>{metric.note}</small>
            </article>
          ))}
        </div>
      )}
      {view === 'banking' && model && (
        <div className="cv2-banking-charts">
          <CashCards data={data} go={(target) => choose(target)} />
        </div>
      )}
      {view === 'documents' && model && (
        <section className="cv2-source-overview" aria-label="Состояние источников">
          <h2>Источники в текущем профиле</h2>
          <div>
            {model.basic.sources.availability.map((source) => (
              <article key={source.source}>
                <span>{sourceLabel(source.source)}</span>
                <strong>{sourceState(source.status)}</strong>
              </article>
            ))}
          </div>
        </section>
      )}
      <div className="cv2-page-content">{children}</div>
    </section>
  );
}
