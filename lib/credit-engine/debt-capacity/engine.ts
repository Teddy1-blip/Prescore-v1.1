import {DEBT_CAPACITY_VERSION,DEBT_CAPACITY_METHODOLOGY,type DebtCapacityInputV1,type DebtCapacityPolicyV1,type DebtCapacityStatus,type DebtCapacityV1,type DebtCapacityViewV1,type DebtCapacityAmountV1,type DebtServiceAnchorV1,type DebtCapacityRangeV1,type DebtCapacityDualCeilingV1,type DebtCapacityCoverageRatiosV1,type DebtCapacityRateStressTestV1,type DebtCapacityUnsecuredV1,type DebtCapacitySecuredV1,type DebtCapacityGroupContextAdjustmentV1} from '../contracts/debt-capacity.ts';
import {DEBT_CAPACITY_POLICY,validateCapacityPolicy} from './policy.ts';
import {validateCapacityInput} from './validation.ts';
import {operatingBasis} from './operating-basis.ts';
import {observedDebtService,debtServiceAnchors} from './debt-service.ts';
import {portfolioSchedule} from './portfolio.ts';
import {scenarioResults,principalEquivalent} from './scenarios.ts';
import {money,range,refs,weakest,unique,id,canonical} from './common.ts';

function round2(n:number):number{const v=Math.round((n+Number.EPSILON)*100)/100;return Object.is(v,-0)?0:v;}
function annuityPayment(principal:number,annualRatePercent:number,termMonths:number,p:DebtCapacityPolicyV1):number{
 if(principal<=0)return 0;
 const r=annualRatePercent/100/p.monthsPerYear;
 if(r===0)return money(principal/termMonths);
 return money(principal*r/(-Math.expm1(-termMonths*Math.log1p(r))));
}

function extractProfitabilityBasis(x:DebtCapacityInputV1){
 const fin=x.financialAnalysis;
 const period=fin?.latestAnnual??fin?.latestInterim??null;
 if(!period)return null;
 const rawMonths=period.snapshot?.period?.monthsCovered;
 const months=rawMonths&&rawMonths>0&&rawMonths<=12?rawMonths:12;
 const annualize=(v:number)=>months===12?v:(v*12)/months;
 const read=(key:string)=>{const m=period.amounts[key];return m&&m.status!=='UNKNOWN'&&m.status!=='NOT_APPLICABLE'&&typeof m.value==='number'&&Number.isFinite(m.value)?m.value:null;};
 const opProfit=read('OPERATING_PROFIT');
 const interest=read('INTEREST_EXPENSE');
 const pretax=read('PROFIT_BEFORE_TAX');
 const netProfit=read('NET_PROFIT');
 const revenue=read('REVENUE');
 let annualProxyEbitda:number|null=null;
 let basis:DebtCapacityDualCeilingV1['profitabilityCeiling']['basis']='UNAVAILABLE';
 if(opProfit!==null){annualProxyEbitda=annualize(opProfit);basis='OPERATING_PROFIT_2200';}
 else if(pretax!==null){annualProxyEbitda=annualize(pretax+Math.abs(interest??0));basis='PROXY_EBITDA_2300_2330';}
 else if(netProfit!==null){annualProxyEbitda=annualize(netProfit+Math.abs(interest??0));basis='PROXY_EBITDA_2400_2330';}
 const annualOpProfit=opProfit!==null?annualize(opProfit):null;
 const annualRevenue=revenue!==null&&revenue>0?annualize(revenue):null;
 const operatingMargin=annualProxyEbitda!==null&&annualRevenue?round2(annualProxyEbitda/annualRevenue):null;
 return {
  annualProxyEbitda,
  annualOpProfit,
  annualInterest:interest!==null?Math.abs(annualize(interest)):null,
  monthlyOperatingProfit:annualOpProfit!==null?money(annualOpProfit/12):null,
  monthlyProxyEbitda:annualProxyEbitda!==null?money(annualProxyEbitda/12):null,
  operatingMargin,
  basis,
  isInterim:months<12,
 };
}

function computeDualCeiling(x:DebtCapacityInputV1,turnover:DebtCapacityRangeV1,existingAnchor:number,numeric:boolean,p:DebtCapacityPolicyV1):{headline:DebtCapacityRangeV1;dualCeiling:DebtCapacityDualCeilingV1;monthlyProxyEbitda:number|null;annualOpProfit:number|null;annualInterest:number|null}{
 const prof=extractProfitabilityBasis(x);
 if(!prof||prof.monthlyProxyEbitda===null){
  const warnings=numeric?['CAPACITY_WITHOUT_BFO_MARGIN']:[];
  return {
   headline:turnover,
   dualCeiling:{
    turnoverCeiling:turnover,
    profitabilityCeiling:{prudential:null,maximumPolicy:null,monthlyOperatingProfit:null,monthlyProxyEbitda:null,operatingMargin:null,basis:'UNAVAILABLE'},
    bindingCeiling:numeric&&turnover.state!=='UNKNOWN'?'TURNOVER':'UNKNOWN',
    warnings,
   },
   monthlyProxyEbitda:null,
   annualOpProfit:null,
   annualInterest:null,
  };
 }
 const warnings:string[]=prof.isInterim?['PROFITABILITY_ANNUALIZED_FROM_INTERIM_BFO']:[];
 if(!numeric||turnover.prudential===null||turnover.maximumPolicy===null){
  return {
   headline:turnover,
   dualCeiling:{
    turnoverCeiling:turnover,
    profitabilityCeiling:{prudential:null,maximumPolicy:null,monthlyOperatingProfit:prof.monthlyOperatingProfit,monthlyProxyEbitda:prof.monthlyProxyEbitda,operatingMargin:prof.operatingMargin,basis:prof.basis},
    bindingCeiling:'UNKNOWN',
    warnings,
   },
   monthlyProxyEbitda:prof.monthlyProxyEbitda,
   annualOpProfit:prof.annualOpProfit,
   annualInterest:prof.annualInterest,
  };
 }
 if(prof.monthlyProxyEbitda<=0){
  warnings.push('NEGATIVE_OPERATING_PROFIT_CAPS_CAPACITY');
  const capped=range(0,0);
  return {
   headline:capped,
   dualCeiling:{
    turnoverCeiling:turnover,
    profitabilityCeiling:{prudential:0,maximumPolicy:0,monthlyOperatingProfit:prof.monthlyOperatingProfit,monthlyProxyEbitda:prof.monthlyProxyEbitda,operatingMargin:prof.operatingMargin,basis:prof.basis},
    bindingCeiling:'NEGATIVE_PROFITABILITY',
    warnings,
   },
   monthlyProxyEbitda:prof.monthlyProxyEbitda,
   annualOpProfit:prof.annualOpProfit,
   annualInterest:prof.annualInterest,
  };
 }
 const profPr=money(Math.max(0,prof.monthlyProxyEbitda*p.profitabilityPrudentialDebtServiceShare-existingAnchor));
 const profMx=money(Math.max(0,prof.monthlyProxyEbitda*p.profitabilityMaximumDebtServiceShare-existingAnchor));
 const finalPr=money(Math.min(turnover.prudential,profPr));
 const finalMx=money(Math.min(turnover.maximumPolicy,profMx));
 const binding:DebtCapacityDualCeilingV1['bindingCeiling']=profPr<turnover.prudential||profMx<turnover.maximumPolicy?'PROFITABILITY':profPr===turnover.prudential&&profMx===turnover.maximumPolicy?'BOTH_EQUAL':'TURNOVER';
 if(binding==='PROFITABILITY')warnings.push('PROFITABILITY_CEILING_BINDS_BELOW_TURNOVER');
 return {
  headline:range(finalPr,finalMx),
  dualCeiling:{
   turnoverCeiling:turnover,
   profitabilityCeiling:{prudential:profPr,maximumPolicy:profMx,monthlyOperatingProfit:prof.monthlyOperatingProfit,monthlyProxyEbitda:prof.monthlyProxyEbitda,operatingMargin:prof.operatingMargin,basis:prof.basis},
   bindingCeiling:binding,
   warnings,
  },
  monthlyProxyEbitda:prof.monthlyProxyEbitda,
  annualOpProfit:prof.annualOpProfit,
  annualInterest:prof.annualInterest,
 };
}

function computeStressAndCoverage(
 x:DebtCapacityInputV1,
 headline:DebtCapacityRangeV1,
 existingAnchor:number,
 operatingAmount:number|null,
 monthlyProxyEbitda:number|null,
 annualOpProfit:number|null,
 annualInterest:number|null,
 numeric:boolean,
 p:DebtCapacityPolicyV1,
):{coverageRatios:DebtCapacityCoverageRatiosV1;rateStressTest:DebtCapacityRateStressTestV1;unsecuredCapacity:DebtCapacityUnsecuredV1;securedCapacity:DebtCapacitySecuredV1;groupContextAdjustment:DebtCapacityGroupContextAdjustmentV1|null}{
 const explicitScenario=x.scenarios?.[0];
 const baseRate=explicitScenario?explicitScenario.annualRatePercent:p.defaultStressAnnualRatePercent;
 const termMonths=explicitScenario?explicitScenario.termMonths:p.defaultStressTermMonths;
 const rateSource:DebtCapacityRateStressTestV1['rateSource']=explicitScenario?'EXPLICIT_SCENARIO':'POLICY_DEFAULT_BENCHMARK';

 const cfNumerator=monthlyProxyEbitda!==null&&monthlyProxyEbitda>0
  ?monthlyProxyEbitda
  :operatingAmount!==null&&operatingAmount>0?money(operatingAmount*p.maximumTotalDebtServiceRatio):null;
 const cfStatus:DebtCapacityCoverageRatiosV1['proFormaDscr']['status']=monthlyProxyEbitda!==null&&monthlyProxyEbitda>0
  ?'KNOWN'
  :cfNumerator!==null?'PARTIAL':'UNKNOWN';
 const cfBasis=monthlyProxyEbitda!==null&&monthlyProxyEbitda>0
  ?'MONTHLY_PROXY_EBITDA_FROM_BFO'
  :cfNumerator!==null?'CONSERVATIVE_OPERATING_CASH_FLOW_PROXY':'UNAVAILABLE';

 const dscrFor=(newPayment:number|null):number|null=>{
  if(!numeric||cfNumerator===null||newPayment===null)return null;
  const totalService=existingAnchor+newPayment;
  return totalService>0?round2(cfNumerator/totalService):null;
 };

 const basePrincipalPr=numeric&&headline.prudential!==null?principalEquivalent(headline.prudential,baseRate,termMonths,p):null;
 const basePrincipalMx=numeric&&headline.maximumPolicy!==null?principalEquivalent(headline.maximumPolicy,baseRate,termMonths,p):null;

 const shockLabels:Array<{label:'BASE'|'PLUS_200_BPS'|'PLUS_400_BPS';shockBps:number}>=[
  {label:'BASE',shockBps:p.stressRateShocksBps[0]??0},
  {label:'PLUS_200_BPS',shockBps:p.stressRateShocksBps[1]??200},
  {label:'PLUS_400_BPS',shockBps:p.stressRateShocksBps[2]??400},
 ];
 const stressScenarios=shockLabels.map(({label,shockBps})=>{
  const shockedRate=round2(baseRate+shockBps/100);
  const maxPrincipalPr=numeric&&headline.prudential!==null?principalEquivalent(headline.prudential,shockedRate,termMonths,p):null;
  const maxPrincipalMx=numeric&&headline.maximumPolicy!==null?principalEquivalent(headline.maximumPolicy,shockedRate,termMonths,p):null;
  const stressedPayPr=basePrincipalPr!==null?annuityPayment(basePrincipalPr,shockedRate,termMonths,p):null;
  const stressedPayMx=basePrincipalMx!==null?annuityPayment(basePrincipalMx,shockedRate,termMonths,p):null;
  return {
   label,
   shockBps,
   annualRatePercent:shockedRate,
   termMonths,
   monthlyPaymentPrudential:headline.prudential,
   monthlyPaymentMaximumPolicy:headline.maximumPolicy,
   maxPrincipalPrudential:maxPrincipalPr,
   maxPrincipalMaximumPolicy:maxPrincipalMx,
   proFormaDscrPrudential:dscrFor(stressedPayPr),
   proFormaDscrMaximumPolicy:dscrFor(stressedPayMx),
  };
 });

 let icrVal:number|null=null;
 let icrStatus:DebtCapacityCoverageRatiosV1['proFormaIcr']['status']='UNKNOWN';
 if(annualOpProfit!==null){
  const newAnnualInterest=basePrincipalPr!==null?basePrincipalPr*(baseRate/100):0;
  const totalAnnualInterest=(annualInterest??0)+newAnnualInterest;
  if(totalAnnualInterest>0){icrVal=round2(annualOpProfit/totalAnnualInterest);icrStatus=annualInterest!==null?'KNOWN':'PARTIAL';}
  else{icrStatus='NOT_APPLICABLE';}
 }

 const coverageRatios:DebtCapacityCoverageRatiosV1={
  proFormaDscr:{prudential:dscrFor(headline.prudential),maximumPolicy:dscrFor(headline.maximumPolicy),status:cfStatus,basis:cfBasis},
  proFormaIcr:{value:icrVal,status:icrStatus,basis:annualOpProfit!==null?'OPERATING_PROFIT_2200_OVER_EXISTING_AND_NEW_INTEREST':'OPERATING_PROFIT_2200_UNAVAILABLE'},
 };
 const rateStressTest:DebtCapacityRateStressTestV1={baseAnnualRatePercent:baseRate,termMonths,rateSource,scenarios:stressScenarios};
 const unsecuredCapacity:DebtCapacityUnsecuredV1={
  monthlyIncrementalDebtServiceCapacity:headline,
  maxPrincipalPrudential:basePrincipalPr,
  maxPrincipalMaximumPolicy:basePrincipalMx,
 };

 const col=x.collateralProfile;
 let securedCapacity:DebtCapacitySecuredV1;
 if(col&&typeof col.marketValue==='number'&&Number.isFinite(col.marketValue)&&col.marketValue>0){
  const assetType=col.assetType??'OTHER';
  const appliedLtv=typeof col.ltvOverride==='number'&&Number.isFinite(col.ltvOverride)&&col.ltvOverride>0&&col.ltvOverride<=1?col.ltvOverride:p.collateralLtvByAssetType[assetType];
  const discounted=money(col.marketValue*appliedLtv);
  const securedTerm=Math.max(termMonths,36);
  const securedMonthlyPr=numeric&&cfNumerator!==null?money(Math.max(0,cfNumerator/(p.securedDscrFloor+0.15)-existingAnchor)):numeric?headline.prudential:null;
  const securedMonthlyMx=numeric&&cfNumerator!==null?money(Math.max(0,cfNumerator/p.securedDscrFloor-existingAnchor)):numeric?headline.maximumPolicy:null;
  const cfCapPr=securedMonthlyPr!==null?principalEquivalent(securedMonthlyPr,baseRate,securedTerm,p):null;
  const cfCapMx=securedMonthlyMx!==null?principalEquivalent(securedMonthlyMx,baseRate,securedTerm,p):null;
  const maxPr=cfCapPr!==null?money(Math.min(discounted,cfCapPr)):null;
  const maxMx=cfCapMx!==null?money(Math.min(discounted,cfCapMx)):null;
  const binding:DebtCapacitySecuredV1['bindingConstraint']=!numeric||cfCapMx===null||cfCapPr===null?'ZERO_CASH_FLOW':cfCapMx<=0?'ZERO_CASH_FLOW':cfCapMx<discounted?'CASH_FLOW_DSCR':'COLLATERAL_LTV';
  securedCapacity={
   available:true,
   assetType,
   marketValue:money(col.marketValue),
   appliedLtv,
   collateralDiscountedValue:discounted,
   cashFlowCappedPrincipalPrudential:cfCapPr,
   cashFlowCappedPrincipalMaximumPolicy:cfCapMx,
   maxPrincipalPrudential:maxPr,
   maxPrincipalMaximumPolicy:maxMx,
   bindingConstraint:binding,
   warnings:unique(['COLLATERAL_VALUATION_SELF_DECLARED_UNVERIFIED',...(binding==='ZERO_CASH_FLOW'?['COLLATERAL_CANNOT_OVERRIDE_ZERO_CASH_FLOW']:[]),...(binding==='CASH_FLOW_DSCR'?['SECURED_LIMIT_CAPPED_BY_DSCR']:[])]),
  };
 }else{
  securedCapacity={available:false,assetType:null,marketValue:null,appliedLtv:null,collateralDiscountedValue:null,cashFlowCappedPrincipalPrudential:null,cashFlowCappedPrincipalMaximumPolicy:null,maxPrincipalPrudential:null,maxPrincipalMaximumPolicy:null,bindingConstraint:'NOT_PROVIDED',warnings:[]};
 }

 const gc=x.groupContext;
 const hasGroup=Boolean(gc&&([gc.entityCount,gc.totalGroupRevenue,gc.totalGroupEbitda,gc.otherEntitiesDebt].some(v=>typeof v==='number'&&Number.isFinite(v))));
 let groupContextAdjustment:DebtCapacityGroupContextAdjustmentV1|null=null;
 if(hasGroup&&gc){
  const ebitda=typeof gc.totalGroupEbitda==='number'&&Number.isFinite(gc.totalGroupEbitda)?gc.totalGroupEbitda:null;
  const otherDebt=typeof gc.otherEntitiesDebt==='number'&&Number.isFinite(gc.otherEntitiesDebt)?Math.max(0,gc.otherEntitiesDebt):null;
  const currentDebt=x.creditPortfolio?.summary.fundedDebt.value??0;
  const totalGroupDebt=(otherDebt??0)+currentDebt;
  const monthlyGroupEbitda=ebitda!==null?money(ebitda/12):null;
  const debtToEbitda=ebitda!==null&&ebitda>0?round2(totalGroupDebt/ebitda):null;
  const estOtherMonthlyService=otherDebt!==null?annuityPayment(otherDebt,baseRate,termMonths,p):0;
  const indicativeAdd=monthlyGroupEbitda!==null&&monthlyGroupEbitda>0
   ?money(Math.max(0,monthlyGroupEbitda*p.profitabilityPrudentialDebtServiceShare-existingAnchor-estOtherMonthlyService))
   :null;
  groupContextAdjustment={
   verificationStatus:'SELF_DECLARED_UNVERIFIED',
   entityCount:typeof gc.entityCount==='number'&&Number.isFinite(gc.entityCount)?Math.max(1,Math.trunc(gc.entityCount)):null,
   totalGroupRevenue:typeof gc.totalGroupRevenue==='number'&&Number.isFinite(gc.totalGroupRevenue)?money(gc.totalGroupRevenue):null,
   totalGroupEbitda:ebitda!==null?money(ebitda):null,
   otherEntitiesDebt:otherDebt!==null?money(otherDebt):null,
   indicativeMonthlyGroupEbitda:monthlyGroupEbitda,
   indicativeGroupDebtToEbitda:debtToEbitda,
   indicativeAdditionalGroupHeadroomMonthly:indicativeAdd,
   warnings:['GROUP_CONTEXT_SELF_DECLARED_NOT_VERIFIED','DOES_NOT_REPLACE_SINGLE_INN_CAPACITY'],
  };
 }

 return {coverageRatios,rateStressTest,unsecuredCapacity,securedCapacity,groupContextAdjustment};
}

export function capacityView(basis:DebtCapacityAmountV1,anchor:DebtServiceAnchorV1,eligible:boolean,p:DebtCapacityPolicyV1=DEBT_CAPACITY_POLICY):DebtCapacityViewV1{
 const ready=eligible&&basis.value!==null&&anchor.value!==null,pr=ready?money(basis.value!*p.prudentialTotalDebtServiceRatio):null,mx=ready?money(basis.value!*p.maximumTotalDebtServiceRatio):null;
 return {kind:anchor.kind,operatingBasis:anchor.kind==='RECURRING'?'CENTRAL':'CONSERVATIVE',operatingAmount:basis.value,existingDebtServiceAnchor:canonical(anchor),prudentialTotalMonthlyDebtService:pr,maximumPolicyMonthlyDebtService:mx,incrementalHeadroom:range(pr===null?null:money(Math.max(0,pr-anchor.value!)),mx===null?null:money(Math.max(0,mx-anchor.value!))),confidence:ready?weakest(basis.confidence,anchor.confidence):'UNKNOWN',references:refs([...basis.references,...anchor.references]),calculationBasis:'MAX_ZERO_OPERATING_BASIS_TIMES_POLICY_RATIO_MINUS_EXISTING_SERVICE',warnings:unique([...basis.warnings,...anchor.warnings,...(!ready?['CAPACITY_NOT_NUMERIC']:[]),...(mx!==null&&anchor.value!>=mx?['NO_ADDITIONAL_HEADROOM_UNDER_METHODOLOGY']:[])])};
}
export function compareCapacityViews(a:DebtCapacityViewV1,b:DebtCapacityViewV1){const min=(x:number|null,y:number|null)=>x===null?y:y===null?x:Math.min(x,y);return range(min(a.incrementalHeadroom.prudential,b.incrementalHeadroom.prudential),min(a.incrementalHeadroom.maximumPolicy,b.incrementalHeadroom.maximumPolicy));}
export function buildDebtCapacity(x:DebtCapacityInputV1,p:DebtCapacityPolicyV1=DEBT_CAPACITY_POLICY):DebtCapacityV1{
 validateCapacityPolicy(p);validateCapacityInput(x);
 const op=operatingBasis(x,p),observed=observedDebtService(x,p),schedule=portfolioSchedule(x,p),anchors=debtServiceAnchors(observed,schedule),a=x.creditAssessment;
 let status:DebtCapacityStatus=a.status==='NOT_RATABLE_GLOBAL_STOP'?'NOT_RATABLE_GLOBAL_STOP':a.status==='INSUFFICIENT_DATA'||op.fullMonthCount<p.minimumFullMonthsForNumericCapacity||op.centralOperatingBasis.value===null||anchors.nearTerm.value===null?'INSUFFICIENT_DATA':a.status==='PARTIAL'||!op.complete||!!x.creditPortfolio&&!schedule.complete||observed.value===null?'PARTIAL':'CALCULATED';
 const numeric=status==='CALCULATED'||status==='PARTIAL',recurring=capacityView(op.centralOperatingBasis,anchors.recurring,numeric,p),near=capacityView(op.conservativeOperatingBasis,anchors.nearTerm,numeric,p),turnoverHeadline=compareCapacityViews(recurring,near);
 const existingAnchor=Math.max(recurring.existingDebtServiceAnchor.value??0,near.existingDebtServiceAnchor.value??0);
 const {headline,dualCeiling,monthlyProxyEbitda,annualOpProfit,annualInterest}=computeDualCeiling(x,turnoverHeadline,existingAnchor,numeric,p);
 if(numeric&&headline.state==='UNKNOWN')status='INSUFFICIENT_DATA';
 const usedViews=[recurring,near].filter(v=>v.incrementalHeadroom.state!=='UNKNOWN');const confidence=numeric?weakest(a.confidence,...usedViews.map(v=>v.confidence)):'UNKNOWN';
 const comparable=status==='CALCULATED'&&a.comparable&&op.complete;
 const provisionalWarnings=numeric&&op.fullMonthCount<p.preferredFullMonths?['PROVISIONAL_SHORT_BANK_HISTORY']:[];
 const warnings=unique(['DEBT_CAPACITY_SHADOW_PRE_CALIBRATION','NOT_BANK_APPROVAL','NOT_PRODUCT_RECOMMENDATION',...a.warnings,...a.limitations.flatMap(l=>l.reasonCodes),...op.warnings,...observed.warnings,...schedule.warnings,...dualCeiling.warnings,...provisionalWarnings,...(status!=='CALCULATED'?['CAPACITY_NOT_COMPLETE']:[]),...(x.bankMetrics?.liquidity.averageDailyBalance.warnings??[])]);
 const references=refs(usedViews.flatMap(v=>v.references)),annual=range(headline.prudential===null?null:money(headline.prudential*p.monthsPerYear),headline.maximumPolicy===null?null:money(headline.maximumPolicy*p.monthsPerYear));
 const scenarios=scenarioResults(x,headline,confidence,references,p);
 const {coverageRatios,rateStressTest,unsecuredCapacity,securedCapacity,groupContextAdjustment}=computeStressAndCoverage(x,headline,existingAnchor,op.centralOperatingBasis.value,monthlyProxyEbitda,annualOpProfit,annualInterest,numeric,p);
 return finalizeCapacity(x,{status,confidence,comparable,operatingBasis:op,observedDebtServiceBasis:observed,portfolioScheduledDebtService30d:schedule,recurringView:recurring,nearTerm30dView:near,headlineCapacity:{monthlyIncrementalDebtServiceCapacity:headline,annualizedIncrementalDebtServiceCapacity:annual,references,calculationBasis:'MIN_TURNOVER_AND_PROFITABILITY_HEADROOM;ANNUAL_IS_PAYMENT_HEADROOM_NOT_PRINCIPAL'},dualCeiling,coverageRatios,rateStressTest,unsecuredCapacity,securedCapacity,groupContextAdjustment,scenarioResults:scenarios,warnings},p);
}
type CapacityParts=Pick<DebtCapacityV1,'status'|'confidence'|'comparable'|'operatingBasis'|'observedDebtServiceBasis'|'portfolioScheduledDebtService30d'|'recurringView'|'nearTerm30dView'|'headlineCapacity'|'dualCeiling'|'coverageRatios'|'rateStressTest'|'unsecuredCapacity'|'securedCapacity'|'groupContextAdjustment'|'scenarioResults'|'warnings'>;
export function finalizeCapacity(x:DebtCapacityInputV1,parts:CapacityParts,p:DebtCapacityPolicyV1=DEBT_CAPACITY_POLICY):DebtCapacityV1{
 const {status,confidence,comparable,operatingBasis:op,headlineCapacity,scenarioResults:scenarios,warnings}=parts,a=x.creditAssessment,pf=x.creditPortfolio;
 return {...(x.bankMetrics?.conflicts?{bankConflict:{groupCount:x.bankMetrics.conflicts.groups.length,undisputedOperatingReceipts:x.bankMetrics.conflicts.undisputedOperatingReceipts,sourceIds:unique(x.bankMetrics.conflicts.groups.flatMap(g=>g.variants.flatMap(v=>v.observations.map(t=>t.sourceId)))),confidence:"UNKNOWN" as const,calculationBasis:"Undisputed subtotal of supplied classified transactions; NOT full receipts or accounting revenue; unresolved variants excluded"}}:{}),version:DEBT_CAPACITY_VERSION,policyVersion:p.version,policyFingerprint:id('debt-capacity-policy',p),methodology:DEBT_CAPACITY_METHODOLOGY,mode:'SHADOW',companyInn:a.companyInn,asOfDate:x.asOfDate,...parts,creditAssessmentReference:{version:a.version,policyVersion:a.policyVersion,policyFingerprint:a.policyFingerprint,status:a.status,confidence:a.confidence,comparable:a.comparable},readinessReference:canonical(a.readinessReference),indexReference:canonical(a.indexReference),portfolioReference:pf?{portfolioId:pf.portfolioId,version:pf.version,asOfDate:pf.asOfDate}:null,liquidityDiagnostics:canonical(x.bankMetrics?.liquidity??{}),summary:{status,confidence,comparable,headroomState:headlineCapacity.monthlyIncrementalDebtServiceCapacity.state,fullMonthCount:op.fullMonthCount,scenarioCount:scenarios.length,monthlyIncrementalDebtServiceCapacity:{...headlineCapacity.monthlyIncrementalDebtServiceCapacity},warnings:[...warnings]}};
}
