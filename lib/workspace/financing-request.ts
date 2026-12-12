import {FINANCING_PURPOSES,REQUESTED_PRODUCTS,CASE_URGENCIES} from '../credit-engine/contracts/context.ts';
export {savedCanonicalInput} from '../credit-engine/production/saved-input.ts';

export type FinancingRequestV1={purpose:typeof FINANCING_PURPOSES[number];product:typeof REQUESTED_PRODUCTS[number];amount:number|null;termMonths:number|null;annualRatePercent:number|null;contractReference?:string;urgency?:typeof CASE_URGENCIES[number];receivedAt:string};
export function parseFinancingRequest(value:unknown,receivedAt:string):FinancingRequestV1{
 if(!value||typeof value!=='object')throw Error('Укажите параметры финансирования');
 const input=value as Record<string,unknown>;
 if(!FINANCING_PURPOSES.includes(input.purpose as never)||!REQUESTED_PRODUCTS.includes(input.product as never))throw Error('Выберите цель и продукт из списка');
 function number(key:string,maximum:number,integer=false){const v=input[key];if(v==null||v==='')return null;if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>maximum||integer&&!Number.isInteger(v))throw Error('Проверьте сумму, срок и ставку');return v;}
 const urgency=input.urgency??'UNKNOWN';
 if(!CASE_URGENCIES.includes(urgency as never))throw Error('Выберите срочность из списка');
 const amount=number('amount',1e12),termMonths=number('termMonths',600,true),annualRatePercent=number('annualRatePercent',1000);
 if(termMonths!==null&&termMonths<1)throw Error('Срок должен быть не меньше одного месяца');
 if(annualRatePercent!==null&&termMonths===null)throw Error('Для сценария со ставкой укажите срок');
 const reference=input.contractReference;
 if(reference!=null && (typeof reference!=='string' || reference.length>160 || /[\x00-\x1f]/.test(reference)))throw Error('Проверьте реестровый номер контракта');
 return {...(typeof reference==='string'&&reference.trim()?{contractReference:reference.trim()}:{}),purpose:input.purpose as FinancingRequestV1['purpose'],product:input.product as FinancingRequestV1['product'],amount,termMonths,annualRatePercent,urgency:urgency as typeof CASE_URGENCIES[number],receivedAt};
}
