'use client';

import { useEffect, useState } from 'react';
import type {
  AdminBrokerApplicationRow,
  AdminClientCompanyRow,
  AdminClientSummary,
} from '../api/admin/clients/route';
import { ClientWorkspaceView } from '../components/workspace/client';
import { ThemeCustomizer } from '../components/workspace/theme-customizer';
import './admin-clients.css';

const BROKER_STATUSES = [
  'Отправлена',
  'В работе у поддержки',
  'Передана в банки',
  'Есть предложение',
  'Закрыта',
] as const;

type ClientsPayload = {
  clients: AdminClientSummary[];
  applications: AdminBrokerApplicationRow[];
  totals: { clients: number; companies: number; applications: number };
};

function statusTagClass(status: string): string {
  if (['Есть предложение', 'Одобрена', 'Выдана'].includes(status)) return 'cadm-tag cadm-tag-positive';
  if (['Передана в банки', 'В работе у поддержки', 'Отправлена в банк'].includes(status)) return 'cadm-tag cadm-tag-accent';
  if (['Отправлена', 'Новая'].includes(status)) return 'cadm-tag cadm-tag-warning';
  return 'cadm-tag';
}

function clientCabinetHref(email: string, company?: Pick<AdminClientCompanyRow, 'dossierId' | 'analysisId'>): string {
  const params = new URLSearchParams({ client: email });
  if (company?.dossierId) params.set('dossierId', company.dossierId);
  if (company?.analysisId) params.set('analysisId', company.analysisId);
  return `/admin/client?${params.toString()}`;
}

function money(amount: number): string {
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(amount)} ₽`;
}

export function AdminClientsHome() {
  const [tab, setTab] = useState<'clients' | 'applications'>('clients');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'with-applications'>('all');
  const [data, setData] = useState<ClientsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [commentByApp, setCommentByApp] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const qs = new URLSearchParams();
    if (search.trim()) qs.set('search', search.trim());
    if (filter === 'with-applications') qs.set('filter', 'with-applications');
    fetch(`/api/admin/clients?${qs.toString()}`, { signal: controller.signal, cache: 'no-store' })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || 'Не удалось загрузить клиентов');
        return body as ClientsPayload;
      })
      .then((payload) => {
        if (!controller.signal.aborted) setData(payload);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Ошибка загрузки');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [search, filter, revision]);

  async function updateStatus(app: AdminBrokerApplicationRow, nextStatus: string) {
    setBusyId(app.id);
    setNotice('');
    setError('');
    try {
      const comment = (commentByApp[app.id] ?? '').trim();
      const response = await fetch('/api/workspace', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-prescore-client-email': app.ownerEmail,
        },
        body: JSON.stringify({ id: app.id, status: nextStatus, comment }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Статус не обновлён');
      setNotice(`Статус заявки «${app.product}» обновлён на «${nextStatus}».`);
      setCommentByApp((prev) => ({ ...prev, [app.id]: '' }));
      setRevision((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить статус');
    } finally {
      setBusyId('');
    }
  }

  const flatRows: Array<{ client: AdminClientSummary; company: AdminClientCompanyRow | null }> = [];
  for (const client of data?.clients ?? []) {
    if (client.companies.length === 0) {
      flatRows.push({ client, company: null });
    } else {
      for (const company of client.companies) {
        flatRows.push({ client, company });
      }
    }
  }

  return (
    <div className="cadm-app">
      <header className="cadm-topbar">
        <div className="cadm-topbar-left">
          <a className="cadm-brand" href="/admin">
            prescore<span>.</span>
          </a>
          <span className="cadm-role-tag">ADMIN · КАБИНЕТЫ КЛИЕНТОВ</span>
        </div>
        <div className="cadm-topbar-right">
          <ThemeCustomizer variant="dark-bar" />
          <a className="cadm-link" href="/prescore-control">
            Системная консоль
          </a>
          <a className="cadm-link" href="/dashboard">
            Мой ЛК
          </a>
          <a className="cadm-link" href="/logout">
            Выйти
          </a>
        </div>
      </header>

      <main className="cadm-main">
        <section className="cadm-header">
          <div>
            <span className="cadm-eyebrow">УПРАВЛЕНИЕ КЛИЕНТАМИ И ЗАЯВКАМИ</span>
            <h1>Все клиенты и компании</h1>
            <p>Открывайте полноценный ЛК любого клиента в Carbon V2, загружайте документы и управляйте брокерскими заявками.</p>
          </div>
          <button type="button" className="cadm-btn" onClick={() => setRevision((n) => n + 1)}>
            Обновить список
          </button>
        </section>

        <section className="cadm-kpis" aria-label="Сводка по клиентам">
          <article>
            <span>Клиенты</span>
            <strong>{data?.totals.clients ?? '—'}</strong>
          </article>
          <article>
            <span>Компании и досье</span>
            <strong>{data?.totals.companies ?? '—'}</strong>
          </article>
          <article>
            <span>Заявки брокера</span>
            <strong>{data?.totals.applications ?? '—'}</strong>
          </article>
        </section>

        <nav className="cadm-tabs" aria-label="Разделы админки">
          <button type="button" aria-current={tab === 'clients' ? 'page' : undefined} onClick={() => setTab('clients')}>
            Все клиенты и компании ({flatRows.length})
          </button>
          <button type="button" aria-current={tab === 'applications' ? 'page' : undefined} onClick={() => setTab('applications')}>
            Все заявки брокера ({data?.applications.length ?? 0})
          </button>
        </nav>

        <div className="cadm-toolbar">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по email клиента, ИНН или названию компании…"
            aria-label="Поиск по клиентам"
          />
          {tab === 'clients' && (
            <select
              aria-label="Фильтр клиентов"
              value={filter}
              onChange={(e) => setFilter(e.target.value as 'all' | 'with-applications')}
            >
              <option value="all">Все клиенты</option>
              <option value="with-applications">Есть заявки</option>
            </select>
          )}
        </div>

        {notice && <p role="status" className="ws-notice">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        {loading && !data && <p role="status">Загружаем клиентов…</p>}

        {tab === 'clients' && data && (
          <div className="cadm-table-wrap">
            <table className="cadm-table">
              <thead>
                <tr>
                  <th>Клиент (email)</th>
                  <th>Компания и ИНН</th>
                  <th>Источники</th>
                  <th>Заявки</th>
                  <th>Активность</th>
                  <th>Действие</th>
                </tr>
              </thead>
              <tbody>
                {flatRows.length === 0 ? (
                  <tr>
                    <td colSpan={6}>Клиенты по заданному фильтру не найдены.</td>
                  </tr>
                ) : (
                  flatRows.map(({ client, company }, idx) => (
                    <tr key={`${client.email}:${company?.companyInn || idx}`}>
                      <td>
                        <strong>{client.email}</strong>
                        <small>{client.tier} · {client.role}</small>
                      </td>
                      <td>
                        {company ? (
                          <>
                            <strong>{company.companyName}</strong>
                            <small>ИНН {company.companyInn}</small>
                          </>
                        ) : (
                          <small>Компаний пока нет</small>
                        )}
                      </td>
                      <td>{company ? company.sourceCount : 0}</td>
                      <td>
                        {company && company.applicationCount > 0 ? (
                          <>
                            <strong>{company.applicationCount}</strong>
                            {company.latestApplicationStatus && (
                              <span className={statusTagClass(company.latestApplicationStatus)}>
                                {company.latestApplicationStatus}
                              </span>
                            )}
                          </>
                        ) : (
                          <small>0</small>
                        )}
                      </td>
                      <td>
                        <small>
                          {(company?.updatedAt || client.lastActiveAt)
                            ? new Date(company?.updatedAt || client.lastActiveAt).toLocaleString('ru-RU')
                            : '—'}
                        </small>
                      </td>
                      <td>
                        <a
                          className="cadm-btn cadm-btn-primary"
                          href={clientCabinetHref(client.email, company ?? undefined)}
                        >
                          Открыть ЛК клиента
                        </a>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'applications' && data && (
          <div className="cadm-table-wrap">
            <table className="cadm-table">
              <thead>
                <tr>
                  <th>Клиент и компания</th>
                  <th>Продукт, сумма и срок</th>
                  <th>Письменная связь и пакет</th>
                  <th>Статус</th>
                  <th>Управление статусом</th>
                  <th>ЛК клиента</th>
                </tr>
              </thead>
              <tbody>
                {data.applications.length === 0 ? (
                  <tr>
                    <td colSpan={6}>Заявок пока нет.</td>
                  </tr>
                ) : (
                  data.applications.map((app) => (
                    <tr key={app.id}>
                      <td>
                        <strong>{app.companyName}</strong>
                        <small>{app.ownerEmail}{app.companyInn ? ` · ИНН ${app.companyInn}` : ''}</small>
                        <small>{app.createdAt ? new Date(app.createdAt).toLocaleString('ru-RU') : ''}</small>
                      </td>
                      <td>
                        <strong>{app.product}</strong>
                        <small>{money(app.amount)}{app.termMonths ? ` · ${app.termMonths} мес.` : ''}</small>
                      </td>
                      <td>
                        <strong>{app.contactChannel || 'Чат в кабинете'}</strong>
                        {app.contactValue && <small>{app.contactValue}</small>}
                        <small>{app.attachedPackage || 'Пакет досье'}</small>
                        {app.comment && <small>Комментарий: {app.comment}</small>}
                      </td>
                      <td>
                        <span className={statusTagClass(app.status)}>{app.status}</span>
                      </td>
                      <td>
                        <div style={{ display: 'grid', gap: 6, minWidth: 200 }}>
                          <select
                            aria-label={`Статус заявки ${app.id}`}
                            disabled={busyId === app.id}
                            value={BROKER_STATUSES.includes(app.status as typeof BROKER_STATUSES[number]) ? app.status : ''}
                            onChange={(e) => {
                              if (e.target.value) void updateStatus(app, e.target.value);
                            }}
                          >
                            <option value="" disabled>Сменить статус…</option>
                            {BROKER_STATUSES.map((st) => (
                              <option key={st} value={st}>{st}</option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Комментарий / предложение (опц.)"
                            value={commentByApp[app.id] ?? ''}
                            onChange={(e) => setCommentByApp((prev) => ({ ...prev, [app.id]: e.target.value }))}
                          />
                        </div>
                      </td>
                      <td>
                        <a
                          className="cadm-btn"
                          href={clientCabinetHref(app.ownerEmail, {
                            dossierId: app.dossierId,
                            analysisId: app.analysisId,
                          })}
                        >
                          Открыть ЛК
                        </a>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}

export function AdminClientWorkspace({ clientEmail }: { clientEmail: string }) {
  const [clients, setClients] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/clients', { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: ClientsPayload | null) => {
        if (!controller.signal.aborted && payload?.clients) {
          setClients(payload.clients.map((c) => c.email));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const normalized = clientEmail.trim().toLowerCase();
  const options = clients.includes(normalized) ? clients : [normalized, ...clients];

  return (
    <div>
      <div className="cadm-impersonation-bar" role="region" aria-label="Панель администратора">
        <div>
          Админ-режим · ЛК клиента: <strong>{normalized}</strong>
        </div>
        <div className="cadm-bar-controls">
          <select
            aria-label="Переключить клиента"
            value={normalized}
            onChange={(e) => {
              if (e.target.value) {
                location.assign(`/admin/client?client=${encodeURIComponent(e.target.value)}`);
              }
            }}
          >
            {options.map((email) => (
              <option key={email} value={email}>
                {email}
              </option>
            ))}
          </select>
          <a href="/admin">← Все клиенты</a>
        </div>
      </div>
      <ClientWorkspaceView key={normalized} presentation="v2" asClient={normalized} adminMode />
    </div>
  );
}
