import {FINANCING_PURPOSES,REQUESTED_PRODUCTS,CASE_URGENCIES,COLLATERAL_ASSET_TYPES,type CollateralAssetType,type CollateralProfileV1,type GroupContextV1} from '../credit-engine/contracts/context.ts';
export {savedCanonicalInput} from '../credit-engine/production/saved-input.ts';

export type FinancingRequestV1={purpose:typeof FINANCING_PURPOSES[number];product:typeof REQUESTED_PRODUCTS[number];amount:number|null;termMonths:number|null;annualRatePercent:number|null;contractReference?:string;urgency?:typeof CASE_URGENCIES[number];collateralProfile?:CollateralProfileV1;groupContext?:GroupContextV1;receivedAt:string};
export function parseFinancingRequest(value:unknown,receivedAt:string):FinancingRequestV1{
 if(!value||typeof value!=='object')throw Error('Укажите параметры финансирования');
 const input=value as Record<string,unknown>;
 if(!FINANCING_PURPOSES.includes(input.purpose as never)||!REQUESTED_PRODUCTS.includes(input.product as never))throw Error('Выберите цель и продукт из списка');
 function numFrom(src:Record<string,unknown>,key:string,maximum:number,integer=false,allowNegative=false){const v=src[key];if(v==null||v==='')return null;if(typeof v!=='number'||!Number.isFinite(v)||(!allowNegative&&v<0)||v>maximum||(allowNegative&&v<-maximum)||integer&&!Number.isInteger(v))throw Error('Проверьте сумму, срок и ставку');return v;}
 const urgency=input.urgency??'UNKNOWN';
 if(!CASE_URGENCIES.includes(urgency as never))throw Error('Выберите срочность из списка');
 const amount=numFrom(input,'amount',1e15),termMonths=numFrom(input,'termMonths',600,true),annualRatePercent=numFrom(input,'annualRatePercent',1000);
 if(termMonths!==null&&termMonths<1)throw Error('Срок должен быть не меньше одного месяца');
 if(annualRatePercent!==null&&termMonths===null)throw Error('Для сценария со ставкой укажите срок');
 const reference=input.contractReference;
 if(reference!=null && (typeof reference!=='string' || reference.length>160 || /[\x00-\x1f]/.test(reference)))throw Error('Проверьте реестровый номер контракта');
 let collateralProfile:CollateralProfileV1|undefined;
 if(input.collateralProfile!=null){
  if(typeof input.collateralProfile!=='object')throw Error('Проверьте параметры залога');
  const cp=input.collateralProfile as Record<string,unknown>;
  const marketValue=numFrom(cp,'marketValue',1e15);
  const assetType=cp.assetType==null||cp.assetType===''?undefined:String(cp.assetType);
  if(assetType!==undefined&&!COLLATERAL_ASSET_TYPES.includes(assetType as CollateralAssetType))throw Error('Выберите тип залога из списка');
  const ltvOverride=numFrom(cp,'ltvOverride',1);
  if(ltvOverride!==null&&ltvOverride<=0)throw Error('Проверьте коэффициент LTV');
  if(marketValue!==null||assetType!==undefined||ltvOverride!==null){
   collateralProfile={marketValue,...(assetType?{assetType:assetType as CollateralAssetType}:{}),...(ltvOverride!==null?{ltvOverride}:{})};
  }
 }
 let groupContext:GroupContextV1|undefined;
 if(input.groupContext!=null){
  if(typeof input.groupContext!=='object')throw Error('Проверьте параметры группы компаний');
  const gc=input.groupContext as Record<string,unknown>;
  const entityCount=numFrom(gc,'entityCount',10000,true);
  if(entityCount!==null&&entityCount<1)throw Error('Количество компаний в группе должно быть не меньше 1');
  const totalGroupRevenue=numFrom(gc,'totalGroupRevenue',1e15);
  const totalGroupEbitda=numFrom(gc,'totalGroupEbitda',1e15,false,true);
  const otherEntitiesDebt=numFrom(gc,'otherEntitiesDebt',1e15);
  if(entityCount!==null||totalGroupRevenue!==null||totalGroupEbitda!==null||otherEntitiesDebt!==null){
   groupContext={entityCount,totalGroupRevenue,totalGroupEbitda,otherEntitiesDebt};
  }
 }
 return {...(typeof reference==='string'&&reference.trim()?{contractReference:reference.trim()}:{}),...(collateralProfile?{collateralProfile}:{}),...(groupContext?{groupContext}:{}),purpose:input.purpose as FinancingRequestV1['purpose'],product:input.product as FinancingRequestV1['product'],amount,termMonths,annualRatePercent,urgency:urgency as typeof CASE_URGENCIES[number],receivedAt};
}
