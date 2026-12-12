'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { WorkspaceModelV1 } from '../../../lib/workspace/model';
import type { Deal, StoredAnalysis } from './client-operations';
import { CompanyReportButton } from './company-report-button';
import { ApplicationForm, type RequestInput } from './approved/application-form';
import { liveView } from './approved/adapter';
import { pages } from './approved/types';
import { date } from './presentation';
import { sourceLabel } from './credit-depth';
import { ClientV2Page, ClientV2Shell } from './client-v2-shell';
import './approved/client.css';

type Workspace = {
  presentation?: 'v2';
  workspacePath?: string;
  view: string;
  choose: (v: string, section?: string) => void;
  availableViews: string[];
  selected?: StoredAnalysis;
  dossier?: { id: string; inn: string };
  analyses: StoredAnalysis[];
  companies?: { id: string; inn: string }[];
  model: WorkspaceModelV1 | null;
  retry: () => void;
  locked: boolean;
  renderPage: boolean;
  onAddCompany?: () => void;
  buyerBalances?: ReturnType<typeof liveView>['buyerBalances'];
  deals: Deal[];
  select: (id: string) => void;
  add: (input: Omit<Deal, 'id'>) => Promise<void>;
  context: ReactNode;
  children: ReactNode;
};

type ContentProps = Pick<Workspace, 'view' | 'renderPage' | 'choose' | 'availableViews'> & {
  model: Workspace['model'];
  retry: Workspace['retry'];
  dossierInn?: string;
  data: ReturnType<typeof liveView>;
  readOnly: boolean;
  reportAction?: ReactNode;
  open?: (product?: string) => void;
};

const ScreenContext = createContext<ContentProps | null>(null);

export function useApplyApplication(): ((product?: string) => void) | undefined {
  return useContext(ScreenContext)?.open;
}

export function ClientShell(p: Workspace) {
  const [month, setMonth] = useState('');
  const [application, setApplication] = useState<string | null>(null);
  const months = p.model?.basic.bankingFacts.monthly ?? [];

  useEffect(() => {
    function sync() {
      setMonth(new URLSearchParams(location.search).get('bankMonth') ?? '');
      setApplication(null);
    }
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [p.selected?.id]);

  const period = months.some((m) => m.month === month) ? month : '';
  const chooseMonth = (v: string) => {
    setMonth(v);
    const u = new URL(location.href);
    if (v) u.searchParams.set('bankMonth', v);
    else u.searchParams.delete('bankMonth');
    history.pushState(null, '', u);
  };

  const company =
    p.model?.basic.analysis.company.name ||
    p.selected?.companyName ||
    (p.dossier?.inn ? 'ИНН ' + p.dossier.inn : 'Кабинет компании');
  const companyInn = p.model?.basic.analysis.company.inn || p.selected?.companyInn || p.dossier?.inn;
  const attachedSources = [
    ...new Set(
      (p.model?.basic.sources.availability ?? [])
        .filter((s) => ['READY', 'PARTIAL', 'STALE'].includes(s.status))
        .map((s) => sourceLabel(s.source)),
    ),
  ];
  const data = { ...liveView(p.model, company, period), buyerBalances: p.buyerBalances };
  const synthetic = (inn: string, name: string) => inn.startsWith('009111') || /синтетическ|учебн/i.test(name);
  const allDirectory = p.companies ?? [];
  const nameOf = (inn: string) => p.analyses.find((a) => a.companyInn === inn)?.companyName || '';
  const directory = allDirectory.filter((d) => d.id === p.dossier?.id || !synthetic(d.inn, nameOf(d.inn)));
  const options = directory.map((d) => ({ id: 'dossier:' + d.id, label: nameOf(d.inn) || 'ИНН ' + d.inn }));
  for (const a of p.analyses.filter(
    (a) =>
      (a.historyPurpose !== 'QA' || a.id === p.selected?.id) &&
      !allDirectory.some((d) => d.inn === a.companyInn) &&
      (a.id === p.selected?.id || !synthetic(a.companyInn, a.companyName)),
  )) {
    options.push({ id: a.id, label: a.companyName + ' · ' + date(a.periodTo) });
  }
  if (!p.dossier && !p.selected) options.unshift({ id: '', label: 'Выберите компанию' });

  const open =
    (p.selected || p.dossier) && !p.locked && p.availableViews.includes('applications')
      ? (product = '') => setApplication(product)
      : undefined;

  const screen: ContentProps = {
    view: p.view,
    renderPage: p.renderPage,
    model: p.model,
    retry: p.retry,
    dossierInn: companyInn,
    availableViews: p.availableViews,
    choose: p.choose,
    data,
    open,
    readOnly: p.locked,
    reportAction:
      p.view === 'home' && p.dossier && !p.locked && p.model?.full?.revisionAvailable ? (
        <CompanyReportButton dossierId={p.dossier.id} model={p.model} label="Открыть отчёт PDF" />
      ) : undefined,
  };

  async function save(v: RequestInput) {
    if ((!p.selected && !p.dossier) || !open) throw Error('Запись недоступна');
    const id = p.selected?.id ?? '';
    await p.add({
      analysisId: id,
      dossierId: p.dossier?.id,
      companyInn,
      companyName: company,
      product: v.product,
      amount: v.amount,
      termMonths: v.termMonths,
      contactChannel: v.contactChannel,
      contactValue: v.contactValue,
      comment: v.comment,
      attachedPackage: v.attachedPackage,
      consentAt: v.consentAt,
      noCallsBrokerFlow: true,
      status: 'Отправлена',
      owner: 'Поддержка Prescore',
      nextAction: v.next,
    });
    p.choose('applications');
  }

  const periods = [
    {
      id: '',
      label: p.model
        ? date(p.model.basic.analysis.period.from) + ' — ' + date(p.model.basic.analysis.period.to)
        : p.dossier
          ? 'По источникам компании'
          : 'Период выписки',
    },
    ...months.map((r) => ({ id: r.month, label: r.month })),
  ];

  const onCompany = (id: string) => {
    const item = directory.find((d) => 'dossier:' + d.id === id);
    if (item) {
      if (item.id !== p.dossier?.id) {
        const path = p.workspacePath ?? '/dashboard';
        const currentClient = new URLSearchParams(location.search).get('client');
        const nextParams = new URLSearchParams({
          ...(currentClient ? { client: currentClient } : {}),
          dossierId: item.id,
          view: p.view,
        });
        location.assign(path + '?' + nextParams.toString());
      }
    } else if (id) p.select(id);
  };

  const applicationForm =
    application !== null && open ? (
      <ApplicationForm
        product={application}
        company={company}
        companyInn={companyInn}
        attachedSources={attachedSources}
        close={() => setApplication(null)}
        save={save}
      />
    ) : null;

  return (
    <ScreenContext.Provider value={screen}>
      <ClientV2Shell
        view={p.view}
        choose={p.choose}
        availableViews={p.availableViews}
        company={company}
        companyId={p.dossier ? 'dossier:' + p.dossier.id : p.selected?.id ?? ''}
        companies={options}
        onCompany={onCompany}
        onAddCompany={p.onAddCompany}
        period={period}
        periods={periods}
        onPeriod={chooseMonth}
        context={p.context}
        readOnly={p.locked}
        onUpload={p.availableViews.includes('documents') ? () => p.choose('documents') : undefined}
      >
        {p.children}
        {applicationForm}
      </ClientV2Shell>
    </ScreenContext.Provider>
  );
}

export function LivePage({ children }: { children: ReactNode }) {
  const c = useContext(ScreenContext);
  if (!c?.renderPage || !Object.hasOwn(pages, c.view)) return <>{children}</>;
  return (
    <ClientV2Page
      view={c.view}
      model={c.model}
      data={c.data}
      dossierInn={c.dossierInn}
      choose={c.choose}
      availableViews={c.availableViews}
      retry={c.retry}
      readOnly={c.readOnly}
      reportAction={c.reportAction}
      onApply={c.open}
    >
      {children}
    </ClientV2Page>
  );
}
