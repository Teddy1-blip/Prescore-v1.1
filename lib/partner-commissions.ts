import { financingOffers, fundingKindLabels, productTermsDate } from "./financing-offers.ts";

export type PartnerCommission = {
  id: string;
  bank: string;
  product: string;
  kind: string;
  rate: number;
  cap?: number;
  rateLabel: string;
  rateAvailable: boolean;
};

export const subscriptionPrice = 6_500;
export const referralShare = 0.3;
export const recurringReferralPayment = subscriptionPrice * referralShare;
export const curatorShare = 0.1;
export const recurringCuratorPayment = subscriptionPrice * curatorShare;
export const commissionTermsDate = productTermsDate;

export const partnerCommissions: PartnerCommission[] = financingOffers.map((offer) => ({
  id: offer.id,
  bank: offer.provider,
  product: offer.products.join(" / "),
  kind: fundingKindLabels[offer.kind],
  rate: offer.commissionRate ?? 0,
  cap: offer.commissionCap,
  rateLabel: offer.commissionLabel,
  rateAvailable: offer.commissionRate != null,
}));

const publishedCommissionRates = partnerCommissions.filter((item) => item.rateAvailable && item.rate > 0).map((item) => item.rate);

export const averagePartnerCommissionRate = publishedCommissionRates.length
  ? publishedCommissionRates.reduce((sum, rate) => sum + rate, 0) / publishedCommissionRates.length
  : 0;

export function calculateAveragePartnerForecast(amount: number) {
  if (!Number.isFinite(amount)) return 0;
  return Math.max(0, amount) * averagePartnerCommissionRate;
}

export function calculatePotentialCommission(amount: number, rate: number, cap?: number) {
  if (!Number.isFinite(amount) || !Number.isFinite(rate)) return 0;
  const result = Math.max(0, amount) * Math.max(0, rate);
  const final = cap == null ? result : Math.min(result, Math.max(0, cap));
  return Object.is(final, -0) ? 0 : final;
}

export type CommissionProductCategory = "CREDIT" | "FACTORING" | "LEASING" | "GUARANTEE";

export type CommissionTierBracket = {
  fromRub: number;
  toRub: number | null;
  ratePct: number;
};

export type AppliedCommissionTierV1 = {
  fromRub: number;
  toRub: number | null;
  amountInTierRub: number;
  ratePct: number;
  commissionRub: number;
};

export type TieredCommissionResultV1 = {
  dealAmountRub: number;
  productCategory: CommissionProductCategory;
  effectiveRatePct: number;
  totalCommissionRub: number;
  partnerSharePct: number;
  partnerPayoutRub: number;
  platformMarginRub: number;
  tiersApplied: AppliedCommissionTierV1[];
};

const TIERED_COMMISSION_SCHEDULE: Record<CommissionProductCategory, readonly CommissionTierBracket[]> = {
  CREDIT: [
    { fromRub: 0, toRub: 10_000_000, ratePct: 2.0 },
    { fromRub: 10_000_000, toRub: 50_000_000, ratePct: 1.5 },
    { fromRub: 50_000_000, toRub: 200_000_000, ratePct: 1.0 },
    { fromRub: 200_000_000, toRub: null, ratePct: 0.7 },
  ],
  FACTORING: [
    { fromRub: 0, toRub: 20_000_000, ratePct: 1.2 },
    { fromRub: 20_000_000, toRub: 100_000_000, ratePct: 0.9 },
    { fromRub: 100_000_000, toRub: null, ratePct: 0.6 },
  ],
  LEASING: [
    { fromRub: 0, toRub: 15_000_000, ratePct: 1.8 },
    { fromRub: 15_000_000, toRub: 75_000_000, ratePct: 1.3 },
    { fromRub: 75_000_000, toRub: null, ratePct: 0.8 },
  ],
  GUARANTEE: [
    { fromRub: 0, toRub: 10_000_000, ratePct: 1.0 },
    { fromRub: 10_000_000, toRub: 50_000_000, ratePct: 0.75 },
    { fromRub: 50_000_000, toRub: null, ratePct: 0.5 },
  ],
};

function normZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

function roundRub(n: number): number {
  return normZero(Math.round(n));
}

function round3(n: number): number {
  return normZero(Math.round((n + Number.EPSILON) * 1000) / 1000);
}

export function resolveCommissionProductCategory(productLabel: string | null | undefined): CommissionProductCategory {
  const s = String(productLabel ?? "").toLocaleLowerCase("ru-RU");
  if (/факторинг|factoring/.test(s)) return "FACTORING";
  if (/лизинг|leasing/.test(s)) return "LEASING";
  if (/гаранти|guarantee|бг\b/.test(s)) return "GUARANTEE";
  return "CREDIT";
}

export function calculateTieredPartnerCommission(
  dealAmountRub: number,
  productOrCategory: CommissionProductCategory | string = "CREDIT",
  partnerSharePct = 50,
): TieredCommissionResultV1 {
  const category: CommissionProductCategory =
    productOrCategory === "CREDIT" ||
    productOrCategory === "FACTORING" ||
    productOrCategory === "LEASING" ||
    productOrCategory === "GUARANTEE"
      ? productOrCategory
      : resolveCommissionProductCategory(productOrCategory);

  const safeShare = Number.isFinite(partnerSharePct) ? Math.max(0, Math.min(100, partnerSharePct)) : 50;
  const safeAmount = Number.isFinite(dealAmountRub) && dealAmountRub > 0 ? roundRub(dealAmountRub) : 0;

  if (safeAmount <= 0) {
    return {
      dealAmountRub: 0,
      productCategory: category,
      effectiveRatePct: 0,
      totalCommissionRub: 0,
      partnerSharePct: normZero(safeShare),
      partnerPayoutRub: 0,
      platformMarginRub: 0,
      tiersApplied: [],
    };
  }

  const brackets = TIERED_COMMISSION_SCHEDULE[category];
  const tiersApplied: AppliedCommissionTierV1[] = [];
  let totalCommission = 0;

  for (const b of brackets) {
    if (safeAmount <= b.fromRub) break;
    const upper = b.toRub === null ? safeAmount : Math.min(safeAmount, b.toRub);
    const slice = Math.max(0, upper - b.fromRub);
    if (slice <= 0) continue;
    const tierComm = roundRub(slice * (b.ratePct / 100));
    totalCommission += tierComm;
    tiersApplied.push({
      fromRub: b.fromRub,
      toRub: b.toRub,
      amountInTierRub: roundRub(slice),
      ratePct: b.ratePct,
      commissionRub: tierComm,
    });
  }

  const totalCommissionRub = roundRub(totalCommission);
  const partnerPayoutRub = roundRub(totalCommissionRub * (safeShare / 100));
  const platformMarginRub = roundRub(Math.max(0, totalCommissionRub - partnerPayoutRub));
  const effectiveRatePct = round3((totalCommissionRub / safeAmount) * 100);

  return {
    dealAmountRub: safeAmount,
    productCategory: category,
    effectiveRatePct,
    totalCommissionRub,
    partnerSharePct: normZero(safeShare),
    partnerPayoutRub,
    platformMarginRub,
    tiersApplied,
  };
}

