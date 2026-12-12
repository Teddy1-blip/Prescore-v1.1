import {adaptCheckoBfo} from '../credit-engine/financial-analysis/checko-bfo-adapter.ts';
import {checkedBody} from '../external/checko.ts';
import {paymentFacts,settlementState,type LoggedSettlementEvent,type PaymentFact,type SettlementEvent} from './settlement-events.ts';
import {settlementPositions} from './settlement-positions.ts';
import {canConfirmBureauReview,readBureau} from './bureau-review.ts';
import {ledgerObservations} from './ledger-observations.ts';
import {dossierDecisions} from './dossier-decisions.ts';
import {verifiedCreditDocument} from './contract-portfolio.ts';
import type {SourceEnvelope} from '../credit-engine/contracts/sources.ts';
import type {CreditHistoryReport} from '../credit-history.ts';
import type {FinancialStatementSnapshot} from '../credit-engine/contracts/financial-statements.ts';
import type {AnalysisResult} from '../prescore.ts';
import type {QueryExecutor} from '../db/compatibility.ts';
import type {LedgerBalance} from './ledger-import.ts';
import {buildFinancialAnalysis} from '../credit-engine/financial-analysis/engine.ts';
import {projectStatement,validStatementPeriod,statementCodes,type StatementField,type StatementMatrix} from './statement-matrix.ts';
import {activeFinancialSnapshots,currentFinancialSnapshots,economicPeriodKey} from '../credit-engine/financial-analysis/source-selection.ts';
import {publicFinancialAnalysis} from '../credit-engine/client-report/source-detail.ts';
import {buildCreditPortfolio} from '../credit-engine/credit-portfolio/resolver.ts';
import {adaptUploadedBki} from '../credit-engine/credit-portfolio/bki-adapter.ts';
import {sourcePeriodAudit} from './source-period-audit.ts';
import {bankAccountRegister} from './bank-account-registry.ts';
import {autoFinancialFromReview} from './reviewed-financial.ts';

export type Account51Summary={from:string;to:string;opening:number|null;closing:number|null;inflow:number;outflow:number;entries:number;requiresReview:boolean};
export type CounterpartyCheck={inn:string;fetchedAt:string;cases:number|null;enforcements:number|null};
export type PrivateSource={financialHistory?:FinancialStatementSnapshot[];counterpartyCheck?:CounterpartyCheck;manualDebt?:import('./manual-debt.ts').ManualDebt;calendarSheet?:string[][];sheetEntries?:Record<string,import('./calendar-entry.ts').CalendarEntry>;settlementEvent?:SettlementEvent;bankPayments?:PaymentFact[];bankXlsxReview?:{version:string;totalOperations:number;accounts:number;warnings:string[];verifiedForAnalysis?:boolean;appliedToAnalysis?:boolean;sheets:import('./bank-sources-adapter.ts').StoredBankXlsxSheet[]};questionnaireReview?:{version:string;sheets:{name:string;fields:import('../document-poc/bank-questionnaire.ts').QuestionnaireField[];issues:string[]}[]};account51?:Account51Summary;account51Operations?:import('./account51-card.ts').Account51Entry[];relationship?:import("../credit-history.ts").CreditSubjectRelationship;ocr?:import("./dossier-ocr.ts").OcrProgress;publicProfile?:import("../company-profile.ts").CompanyProfileData;envelope:SourceEnvelope; snapshot?:FinancialStatementSnapshot; bki?:CreditHistoryReport; ledger?:LedgerBalance[]; calendar?:import("./calendar-entry.ts").CalendarEntry; review?:import("../document-poc/review-fields.ts").DocumentReview; verified?:Record<string,{value:string;page:number;fragment:string}>};
export type SourceRow={id:string;kind:string;documentId:string|null;payload:PrivateSource};
export async function dossierSources(db:QueryExecutor,owner:string,id:string){
  const result=await db.query(`SELECT s.source_id AS id,s.source_type AS kind,s.document_id AS "documentId",s.payload
    FROM dossier_sources s JOIN company_dossiers d ON d.id=s.dossier_id WHERE d.owner_email=$1 AND d.id=$2 ORDER BY s.received_at,s.source_id`,[owner,id]);
  const indexed=new Map((result.rows as SourceRow[]).map(row=>[row.id,row]));
  const versions=await db.query(`SELECT a.payload FROM analyses a JOIN company_dossiers d ON d.owner_email=a.owner_email AND d.company_inn=a.company_inn
    WHERE d.id=$1 AND d.owner_email=$2 AND a.archive_state='ACTIVE' ORDER BY a.created_at,a.id`,[id,owner]);
  function add(source:PrivateSource,kind:string){
    const key=source.envelope.sourceId;
    if(!indexed.has(key))indexed.set(key,{id:key,kind,documentId:null,payload:source});
  }
  for(const version of versions.rows){
    const analysis=JSON.parse(String(version.payload)) as AnalysisResult;
    const bySource=new Map<string,typeof analysis.transactions>();
    for(const t of analysis.transactions??[]){if(t.sourceId){const list=bySource.get(t.sourceId)??[];list.push(t);bySource.set(t.sourceId,list);}}
    for(const source of analysis.sourceManifest?.bankStatements??[]){
      add({envelope:source},'BANK_STATEMENT');
      const stored=indexed.get(source.sourceId)!;
      stored.payload={...stored.payload,bankPayments:[...(stored.payload.bankPayments??[]),...paymentFacts(bySource.get(source.sourceId)??[])]};
    }
    for(const snapshot of analysis.financialStatementsV2??[]){
      add({envelope:snapshot.source,snapshot},snapshot.sourceType);
      const stored=indexed.get(snapshot.sourceId)!;
      if(stored.payload.snapshot?.snapshotId!==snapshot.snapshotId){
        const history=stored.payload.financialHistory??=[];
        if(!history.some(s=>s.snapshotId===snapshot.snapshotId))stored.payload.financialHistory=[...history,snapshot];
      }
    }
    if(analysis.creditHistory && analysis.sourceManifest?.bki)add({envelope:analysis.sourceManifest.bki,bki:analysis.creditHistory},'BKI');
  }
  const profiles=[...indexed.values()].flatMap(row=>row.payload.publicProfile??[]);
  const capped=profiles.filter(p=>p.financialStatementsV2?.length===6&&p.sourceManifest?.bfo);
  if(capped.length){
    const cached=(await db.query('SELECT raw_payload,fetched_at FROM checko_profiles WHERE inn=$1 AND fetched_at=ANY($2::text[])',
      [capped[0].inn,capped.map(p=>p.fetchedAt)])).rows[0];
    const profile=capped.find(p=>p.fetchedAt===cached?.fetched_at);
    if(profile&&typeof cached?.raw_payload==='string'){
      try{
        const receipt=JSON.parse(cached.raw_payload);
        if(receipt.retrievedAt===profile.fetchedAt&&receipt.responses?.finances){
          checkedBody('finances',receipt.responses.finances,profile.inn);
          const complete=adaptCheckoBfo(receipt.responses.finances,profile.sourceManifest!.bfo!);
          const known=new Set(profile.financialStatementsV2!.map(s=>s.snapshotId));
          profile.financialStatementsV2=[...profile.financialStatementsV2!,...complete.filter(s=>!known.has(s.snapshotId))];
        }
      }catch{/* An unreadable legacy receipt cannot replace the saved statements. */}
    }
  }
  return [...indexed.values()];
}
export function sourceProjection(rows:SourceRow[],inn:string,includeFull=true,includeDecisions=true){
  const profiles=rows.flatMap(row=>row.payload.publicProfile??[]).filter(profile=>profile.inn===inn);
  const uploaded=rows.flatMap(row=>{
    if(row.payload.envelope.companyInn!==inn)return [];
    if(row.payload.snapshot)return [row];
    if(row.kind==='BFO_REVIEW'&&row.payload.review){
      const autoSnapshot=autoFinancialFromReview(row.payload,inn);
      if(autoSnapshot)return [{...row,payload:{...row.payload,snapshot:autoSnapshot,envelope:autoSnapshot.source}}];
    }
    return [];
  });
  const manifest={financialUploads:uploaded.filter(r=>r.payload.envelope.provider!=='CHECKO').map(r=>r.payload.envelope)};
  const manifests=[manifest,...profiles.map(profile=>profile.sourceManifest),...uploaded.filter(r=>r.payload.envelope.provider==='CHECKO').map(r=>({bfo:r.payload.envelope}))];
  const snapshots=[...profiles.flatMap(p=>p.financialStatementsV2??[]),...uploaded.flatMap(r=>[r.payload.snapshot!,...(r.payload.financialHistory??[])])]
    .filter(s=>s.companyInn===inn&&s.accountingStandard==='RAS'&&s.currency==='RUB');
  const candidates=currentFinancialSnapshots(snapshots,manifests).filter(s=>s.source.status==='READY');
  const selected=activeFinancialSnapshots(candidates,manifests);
  const documentIds=new Map(uploaded.map(row=>[row.payload.envelope.sourceId,row.documentId]));
  const evidence=(s:FinancialStatementSnapshot)=>projectStatement(s,documentIds.get(s.sourceId)??null);
  const matrix:StatementMatrix={inn,through:new Date().toISOString().slice(0,10),interim:includeFull,
    periods:selected.filter(s=>validStatementPeriod(s.period)&&(includeFull||s.period.kind==='ANNUAL')).map(s=>{
      const chosen=evidence(s), values=chosen.values, assets=values.ASSETS_TOTAL, liabilities=values.BALANCE_TOTAL;
      return {id:s.snapshotId,period:s.period,selected:chosen,
        difference:assets&&liabilities?assets.value-liabilities.value:null,
        alternatives:candidates.filter(other=>other.snapshotId!==s.snapshotId&&economicPeriodKey(other)===economicPeriodKey(s)).map(evidence)};
    })};
  const financialAnalysis=selected.length?buildFinancialAnalysis(selected):undefined;
  const financial=publicFinancialAnalysis({financialAnalysis});
  const visiblePeriods=new Map(matrix.periods.map(p=>[p.id,p]));
  for(const trend of financial?.trends??[]){
    const period=visiblePeriods.get(trend.currentId),prior=visiblePeriods.get(trend.previousId??'');
    const field=trend.absolute.key as StatementField;
    if(!period||!prior?.period.asOf||!Object.hasOwn(statementCodes,field)||!period.selected.values[field]||!prior.selected.values[field])continue;
    if(typeof trend.absolute.value==='number'&&['COMPARABLE_ANNUAL_YOY','COMPARABLE_INTERIM_YOY'].includes(trend.comparability)){
      (period.changes??={})[field]={value:trend.absolute.value,previousDate:prior.period.asOf};
    }
  }
  const bki=rows.flatMap(r=>r.payload.bki?.affectsCompanyDebt?[adaptUploadedBki(r.payload.bki,{companyInn:inn,source:r.payload.envelope})]:[]);
  const documents=rows.flatMap(row=>verifiedCreditDocument(row,inn)??[]);
  const ledger=ledgerObservations(rows,inn);
  const relevant=rows.filter(r=>r.payload.snapshot||r.payload.bki?.affectsCompanyDebt||r.payload.publicProfile||r.kind==='DEBT_LEDGER'||r.payload.manualDebt||verifiedCreditDocument(r,inn));
  const asOf=[...ledger.map(o=>o.observedAt??''),...documents.map(d=>d.observedAt),...rows.flatMap(r=>r.payload.bki?.affectsCompanyDebt&&r.payload.bki.reportDate?[r.payload.bki.reportDate]:[])].sort().at(-1);
  const portfolio=(bki.length||documents.length||ledger.length)&&asOf?buildCreditPortfolio({companyInn:inn,asOfDate:asOf,creditHistorySnapshots:bki,documents,observations:ledger}):null;
  const informationDate=[...relevant.map(r=>r.payload.envelope.receivedAt.slice(0,10)),...(asOf?[asOf]:[])].sort().at(-1);
  const decisionPortfolio=includeFull&&includeDecisions&&informationDate?buildCreditPortfolio({companyInn:inn,asOfDate:informationDate,creditHistorySnapshots:bki,documents,observations:ledger}):null;
  const history:LoggedSettlementEvent[]=rows.flatMap(r=>r.payload.settlementEvent?[{...r.payload.settlementEvent,id:r.id,recordedAt:r.payload.envelope.receivedAt}]:[]);
  const bankPayments=new Map<string,PaymentFact|null>();
  for(const p of rows.flatMap(r=>r.payload.bankPayments??[])){
    const prior=bankPayments.get(p.id);
    if(prior===undefined)bankPayments.set(p.id,p);
    else if(prior&&(prior.amount!==p.amount||prior.inn!==p.inn||prior.date!==p.date||prior.direction!==p.direction))bankPayments.set(p.id,null);
  }
  const payments=[...bankPayments.values()].filter((p):p is PaymentFact=>p!==null);
  const periodAudit=sourcePeriodAudit(rows,inn);
  return {
    periodAudit,
    bankAccountRegister:bankAccountRegister(rows,inn,periodAudit),
    settlements:settlementPositions(rows).map(p=>settlementState(p,history,payments)),
    cards51:rows.flatMap(r=>r.payload.account51?[{...r.payload.account51,id:r.id,name:r.payload.envelope.fileName??"Карточка 51"}]:[]),
    bankXlsxReviews:rows.flatMap(r=>r.payload.bankXlsxReview?[{id:r.id,name:r.payload.envelope.fileName??'Банковская XLSX',...r.payload.bankXlsxReview,sheets:r.payload.bankXlsxReview.sheets.map(({entries:_entries,...summary})=>summary)}]:[]),
    questionnaireReviews:rows.flatMap(r=>r.payload.questionnaireReview?[{id:r.id,name:r.payload.envelope.fileName??'Банковская анкета',...r.payload.questionnaireReview}]:[]),
    sources:rows.filter(r=>!r.payload.settlementEvent&&(includeFull||!r.payload.counterpartyCheck)).map(r=>({id:r.id,kind:r.kind,documentId:r.documentId,name:r.payload.envelope.fileName??r.payload.envelope.sourceName??r.kind,received:r.payload.envelope.receivedAt,
      status:r.payload.envelope.status,from:r.payload.envelope.periodFrom,to:r.payload.envelope.periodTo})),
    bureauReports:rows.flatMap(r=>r.payload.bki?[{id:r.id,source:r.payload.bki.source,date:r.payload.bki.reportDate,companyDebt:r.payload.bki.affectsCompanyDebt,
      obligations:r.payload.bki.obligations.map(o=>({creditor:o.creditor,product:o.product,status:o.status,principal:o.outstandingPrincipal,total:o.totalOutstanding,overdue:o.overdueAmount,reference:o.sourcePageHint}))}]:[]),
    reviews:rows.flatMap(r=>r.payload.review?[{id:r.id,name:r.payload.envelope.fileName,documentId:r.documentId,...r.payload.review,
      bureauPreview:canConfirmBureauReview(r.payload.review.status)&&r.payload.ocr?(()=>{try{return readBureau(r.payload.ocr!.pages.map(p=>p.text).join('\n\f\n'),r.payload.envelope.fileName??'',inn,r.payload.relationship??'Компания-заёмщик').obligations.map(o=>({creditor:o.creditor,contract:o.accountNumber,total:o.totalOutstanding,principal:o.outstandingPrincipal,reference:o.sourcePageHint}));}catch{return undefined;}})():undefined,
      bureauPages:r.kind==='BKI'&&r.payload.ocr&&!r.payload.bki?r.payload.ocr.pages.map(p=>({page:p.page,text:p.text})):undefined,ocr:r.payload.ocr?{through:r.payload.ocr.through,total:r.payload.ocr.total,layout:r.payload.ocr.layout,version:r.payload.ocr.version}:null,verified:r.payload.verified??{}}]:[]),
    counterpartyChecks:includeFull?rows.flatMap(r=>r.payload.counterpartyCheck?[r.payload.counterpartyCheck]:[]).sort((a,b)=>b.fetchedAt.localeCompare(a.fetchedAt)):[],
    sheets:includeFull?rows.flatMap(r=>r.payload.calendarSheet?[{id:r.id,name:r.payload.envelope.fileName??'График',rows:r.payload.calendarSheet,confirmed:Object.keys(r.payload.sheetEntries??{}).map(Number)}]:[]):[],
    calendar:rows.flatMap(r=>r.payload.calendar?[r.payload.calendar]:Object.values(r.payload.sheetEntries??{})).sort((a,b)=>a.date.localeCompare(b.date)),
    matrix,financial,claims:informationDate&&decisionPortfolio?dossierDecisions(relevant,inn,financialAnalysis,decisionPortfolio,informationDate):[],
    schedule:portfolio?.obligations.flatMap(o=>o.schedule.filter(e=>e.dueDate).map(e=>({id:e.scheduledEventId,obligationId:o.obligationId,exposure:o.exposureClass,status:e.status,date:e.dueDate!,type:e.type,amount:e.amount.value,creditor:o.identity.creditorName.value,contract:o.identity.contractNumber.value,sourceIds:o.sourceIds})))??[],
    lines:selected.map(s=>({id:s.snapshotId,sourceId:s.sourceId,rows:[...Object.values(s.balance),...Object.values(s.income)].filter(v=>v.rawCode&&v.rawValue!=null).map(v=>({code:v.rawCode!,raw:v.rawValue!,scale:s.confirmedScale}))})),
    portfolioAsOf:asOf??null,
    obligations:portfolio?.obligations.map(o=>({id:o.obligationId,creditor:o.identity.creditorName.value,contract:o.identity.contractNumber.value,type:o.type,exposure:o.exposureClass,principalDate:o.currentPosition.principalOutstanding.observedAt,overdue:o.currentPosition.overdueAmount.value,overdueDate:o.currentPosition.overdueAmount.observedAt,nextDate:o.currentPosition.nextPaymentDate.value,nextAmount:o.currentPosition.nextPaymentAmount.value,scheduledAmount:o.currentTerms.scheduledPaymentAmount.value,frequency:o.currentTerms.scheduledPaymentFrequency.value,requiresReview:o.warnings.length>0,principal:o.currentPosition.principalOutstanding.value,original:o.currentTerms.originalAmount.value,limit:o.currentTerms.creditLimit.value,rate:o.currentTerms.annualRate.value,maturity:o.currentTerms.maturityDate.value,sourceIds:o.sourceIds}))??[],
    ledger:rows.flatMap(r=>(r.payload.ledger??[]).map(line=>({...line,kind:r.kind,sourceId:r.id})))
  };
}
