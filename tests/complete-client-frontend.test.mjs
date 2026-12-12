import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createWorkspaceRuntime} from './fixtures/workspace-runtime.mjs';
import {businessCatalog,loadBusiness} from '../lib/credit-engine/credit-lab/business-corpus.mjs';
import {buildCanonicalCreditAnalysis} from '../lib/credit-engine/production/orchestrator.ts';
import {publicCanonicalModel} from '../lib/credit-engine/production/public-model.ts';
import {projectWorkspaceBasic,WORKSPACE_MODEL_V1} from '../lib/workspace/model.ts';
import {buildClientReportModel} from '../lib/credit-engine/client-report/adapter.ts';
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#x27;');
function workspace(input){const c=buildCanonicalCreditAnalysis(input);return {version:WORKSPACE_MODEL_V1,state:'READY_FULL',analysisId:c.analysisId,access:{role:'OWNER',readOnly:false},entitlement:'FULL',fullAvailability:'READY',basic:projectWorkspaceBasic(input.analysis),full:{report:publicCanonicalModel(c.model,c),canonical:{prescoreIndex:c.prescoreIndex,financingReadiness:c.financingReadiness,creditAssessment:c.creditAssessment,debtCapacity:c.debtCapacity,productSelection:c.productSelection,recommendations:c.recommendationSet,actionPlan:c.actionPlan,explainability:c.explainability,expertise:null}}};}
test('complete CLIENT routing, evidence guard and canonical coverage stay intact',async t=>{
 const rt=await createWorkspaceRuntime();try{
 await t.test('internal contribution and modifier bindings never render as client evidence',()=>{const m=workspace(loadBusiness('CL-RU-BUS-001').input),c=m.full.canonical.explainability.claims.find(c=>c.claimKind!=='INDEX_CONTRIBUTION');c.valueBindings.push({bindingCode:'contextModifierPercent',rawValue:654321,unit:'PERCENT',formattedValueRu:'INTERNAL_MODIFIER_SENTINEL',sourceReferenceIds:[],canonicalPath:[]});const {Evidence}=rt.load('app/components/workspace/credit-depth.tsx');const html=renderToStaticMarkup(React.createElement(Evidence,{model:m,claimIds:[c.claimId]}));assert.ok(!html.includes('INTERNAL_MODIFIER_SENTINEL'));});
 await t.test('all new deep links and readonly gates resolve',()=>{const {resolveClientView,clientAvailableViews}=rt.load('app/components/workspace/client.tsx');for(const view of ['banking','analysis','obligations','financing','applications','documents','analyst','upload'])assert.equal(resolveClientView(view),view);assert.equal(resolveClientView('unknown'),'home');assert.ok(!clientAvailableViews({},true).includes('upload'));assert.ok(!clientAvailableViews({report:false},false).includes('banking'));});
 }finally{await rt.close();}
});
test('public financial/reconciliation extension copies values and excludes raw sources and formulas',()=>{
 for(const entry of businessCatalog()){const c=buildCanonicalCreditAnalysis(loadBusiness(entry.caseId).input),before=JSON.stringify(c),p=publicCanonicalModel(c.model,c);assert.equal(JSON.stringify(c),before);
  for(const [i,h]of (p.financialAnalysis?.history??[]).entries())for(const g of h.groups)for(const metric of g.metrics){const original=c.financialAnalysis.history[i][g.key][metric.key];for(const key of ['value','unit','status','confidence','origin','periodFrom','periodTo','asOf'])assert.deepEqual(metric[key],original[key]);}
  assert.deepEqual(p.reconciliation.findings.map(f=>f.outcome),c.reconciliation.findings.map(f=>f.outcome));
  assert.doesNotMatch(JSON.stringify({financial:p.financialAnalysis,reconciliation:p.reconciliation}),/rawValue|rawLabel|contentHash|calculationBasis|confirmedScale|accountNumber|contractNumber|policyFingerprint/);
  const free=publicCanonicalModel(buildClientReportModel(c,{entitlement:'FREE'}),c);assert.equal(free.financialAnalysis,undefined);assert.equal(free.reconciliation,undefined);
 }
});
test('CLIENT ledger module introduces no analytical formulas, legacy fields or network side effects',()=>{
 const s=fs.readFileSync('app/components/workspace/banking-ledger.tsx','utf8');assert.doesNotMatch(s,/analysis\.(?:score|grade|readiness|factors)|estimatedLimit|stressLimit|baseMonthlyPaymentCapacity|UnifiedRiskContext|compareCreditPortfolio|fetch\(|\/engine|\?\?\s*0|\|\|\s*0/);
});

test('four explicit source sets preserve bank results and reveal only existing financial/portfolio outputs',async()=>{
 const {analyzeBankStatements}=await import('../lib/prescore.ts');
 const {statementFixture}=await import('./fixtures/block1-statements.mjs');
 const {bank}=await import('./fixtures/debt-capacity/builders.mjs');
 const {profile,snapshot,source,bki,row,inn,date}=await import('./fixtures/credit-lab/builders.mjs');
 for(const [name,financial,credit,legal]of [['BANK_ONLY',false,false,false],['BANK_BFO',true,false,false],['BANK_BKI',false,true,false],['FULL_SOURCE_SET',true,true,true]]){
  const a=analyzeBankStatements([{fileName:'coverage.txt',text:statementFixture({inn})}]);a.id=name;a.periodFrom='2025-07-01';a.periodTo=date;a.metricsV2=bank();a.sourceManifest.bankStatements=[source('BANK_STATEMENT',{sourceId:'cap-bank',periodFrom:a.periodFrom,periodTo:date})];a.debtPaymentObservationsV1=[];a.creditPortfolioV1=undefined;
  if(financial){const s=snapshot();a.sourceManifest.bfo=s.source;a.financialStatementsV2=[s];}
  if(credit){a.creditHistory=bki({obligations:[row({overdueAmount:0,maxDelinquencyDays:0,monthlyPayment:100000,nextPaymentAmount:100000,nextPaymentDate:'2026-07-15'})]});a.sourceManifest.bki=source('BKI');}
  const m=workspace({analysis:a,...(legal?{companyProfile:profile()}:{})});assert.notEqual(m.basic.bankingFacts.operatingInflow.value,null,name);assert.equal(Boolean(m.full.report.financialAnalysis?.history.length),financial,name);assert.equal(Boolean(m.full.report.analysisV3.portfolio.length),credit,name);
 }
});
