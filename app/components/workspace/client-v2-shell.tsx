'use client';

import { useState, type ReactNode } from 'react';
import { ArrowUpRight, Menu, Plus, X } from 'lucide-react';
import { pages, type Page } from './approved/types';
import type { WorkspaceModelV1 } from '../../../lib/workspace/model';
import { date, money } from './presentation';
import { sourceLabel, sourceState } from './credit-depth';
import './client-v2.css';

type Choice = { id: string; label: string };

type ShellProps = {
  view: string;
  choose: (view: string) => void;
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

const navigation: Page[] = [
  'home',
  'banking',
  'bfo',
  'analysis',
  'obligations',
  'calendar',
  'documents',
  'financing',
  'applications',
  'analyst',
  'actions',
  'counterparties',
  'billing',
];

export function ClientV2Shell(p: ShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const available = navigation.filter((view) => p.availableViews.includes(view));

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
        <a className="cv2-brand" href="/dashboard-next" aria-label="Prescore — обзор">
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
        <div className="cv2-nav-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav className="cv2-nav" aria-label="Разделы кабинета">
          {available.map((view) => {
            const label = pages[view][0];
            return (
              <button
                type="button"
                key={view}
                aria-current={p.view === view ? 'page' : undefined}
                onClick={() => navigate(view)}
              >
                <span className="cv2-nav-index" aria-hidden="true">
                  {String(available.indexOf(view) + 1).padStart(2, '0')}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
        <div className="cv2-sidebar-footer">
          <span className="cv2-status-dot" />
          {p.readOnly ? 'Режим просмотра' : 'Защищённое рабочее пространство'}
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
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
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
          {p.onAddCompany && (
            <button type="button" className="cv2-add-company" onClick={p.onAddCompany}>
              <Plus size={16} aria-hidden="true" />
              <span>Добавить компанию</span>
            </button>
          )}
          {p.onUpload && (
            <button type="button" className="cv2-primary-action" onClick={p.onUpload}>
              Обновить данные <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          )}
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

export function ClientV2Page({
  view,
  model,
  children,
}: {
  view: string;
  model: WorkspaceModelV1 | null;
  children: ReactNode;
}) {
  const page = Object.hasOwn(pages, view) ? pages[view as Page] : null;
  if (view === 'home') {
    return <section className="cv2-page cv2-page-home" data-client-page={view}>{children}</section>;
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
        { label: 'Внешние поступления', value: value(bank.grossInflow), note: 'За выбранный период' },
        { label: 'Внешние списания', value: value(bank.grossOutflow), note: 'За выбранный период' },
        { label: 'Чистый денежный поток', value: value(bank.netCashFlow), note: 'По данным выписки' },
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
              { label: 'Подтверждённые категории', value: String(new Set(sources.filter((source) => ['READY', 'PARTIAL', 'STALE'].includes(source.status)).map((source) => sourceLabel(source.source))).size), note: 'По карте источников Atlas' },
            ];
          })()
        : view === 'obligations' && model?.full
          ? [{ label: 'Опубликованные обязательства', value: String(model.full.report.analysisV3?.portfolio.length ?? 0), note: 'По доступным источникам кредитного портфеля' }]
          : null;

  return (
    <section className="cv2-page" data-client-page={view}>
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
