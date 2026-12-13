import {DEBT_CAPACITY_POLICY_VERSION,type DebtCapacityPolicyV1} from '../contracts/debt-capacity.ts';
import {freeze,id} from '../credit-assessment/common.ts';
export const DEBT_CAPACITY_POLICY:DebtCapacityPolicyV1=freeze({
 version:DEBT_CAPACITY_POLICY_VERSION,
 minimumFullMonthsForNumericCapacity:3,
 preferredFullMonths:12,
 recentMonths:3,
 prudentialTotalDebtServiceRatio:.20,
 maximumTotalDebtServiceRatio:.25,
 profitabilityPrudentialDebtServiceShare:.50,
 profitabilityMaximumDebtServiceShare:.65,
 nearTermDays:30,
 eligiblePortfolioExposureClasses:['FUNDED_DEBT','LEASE'],
 scenarioAmortization:'ANNUITY',
 minimumEvidenceConfidence:'MEDIUM',
 rounding:'FLOOR_RUB_CENTS',
 monthsPerYear:12,
 stressRateShocksBps:[0,200,400],
 defaultStressAnnualRatePercent:22,
 defaultStressTermMonths:24,
 collateralLtvByAssetType:{REAL_ESTATE:.70,EQUIPMENT:.55,VEHICLES:.60,INVENTORY:.45,SECURITIES:.65,OTHER:.40},
 securedDscrFloor:1.20
});
export const DEBT_CAPACITY_POLICY_FINGERPRINT=id('debt-capacity-policy',DEBT_CAPACITY_POLICY);
export function validateCapacityPolicy(p:DebtCapacityPolicyV1){
 if(!p||p.version!==DEBT_CAPACITY_POLICY_VERSION)throw Error('DEBT_CAPACITY_INPUT_INVALID:POLICY');
 if(!Number.isSafeInteger(p.minimumFullMonthsForNumericCapacity)||p.minimumFullMonthsForNumericCapacity<3||p.preferredFullMonths<p.minimumFullMonthsForNumericCapacity)throw Error('DEBT_CAPACITY_INPUT_INVALID:POLICY');
 if(!(p.prudentialTotalDebtServiceRatio>0&&p.prudentialTotalDebtServiceRatio<=p.maximumTotalDebtServiceRatio&&p.maximumTotalDebtServiceRatio<=0.5))throw Error('DEBT_CAPACITY_INPUT_INVALID:POLICY');
 if(!(p.profitabilityPrudentialDebtServiceShare>0&&p.profitabilityPrudentialDebtServiceShare<=p.profitabilityMaximumDebtServiceShare&&p.profitabilityMaximumDebtServiceShare<=0.85))throw Error('DEBT_CAPACITY_INPUT_INVALID:POLICY');
 if(p.monthsPerYear!==12||p.rounding!=='FLOOR_RUB_CENTS'||!(p.securedDscrFloor>=1.0))throw Error('DEBT_CAPACITY_INPUT_INVALID:POLICY');
 if(!Array.isArray(p.stressRateShocksBps)||!p.stressRateShocksBps.length||p.stressRateShocksBps.some(b=>typeof b!=='number'||!Number.isFinite(b)||b<0))throw Error('DEBT_CAPACITY_INPUT_INVALID:POLICY');
 for(const ltv of Object.values(p.collateralLtvByAssetType??{}))if(typeof ltv!=='number'||!Number.isFinite(ltv)||ltv<=0||ltv>1)throw Error('DEBT_CAPACITY_INPUT_INVALID:POLICY');
}
