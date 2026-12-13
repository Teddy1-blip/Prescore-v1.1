export const FINANCING_PURPOSES = [
  "WORKING_CAPITAL",
  "CONTRACT_EXECUTION",
  "REFINANCING",
  "INVESTMENT",
  "EQUIPMENT",
  "SEASONAL_NEED",
  "LIQUIDITY_GAP",
  "OTHER",
  "UNKNOWN",
] as const;

export const REQUESTED_PRODUCTS = [
  "TERM_LOAN",
  "CREDIT_LINE",
  "REVOLVING_CREDIT_LINE",
  "OVERDRAFT",
  "BANK_GUARANTEE",
  "FACTORING",
  "LEASING",
  "OTHER",
  "UNKNOWN",
] as const;

export const CASE_URGENCIES = [
  "IMMEDIATE",
  "WITHIN_30_DAYS",
  "WITHIN_60_DAYS",
  "LATER",
  "UNKNOWN",
] as const;

export const COLLATERAL_ASSET_TYPES = [
  "REAL_ESTATE",
  "EQUIPMENT",
  "VEHICLES",
  "INVENTORY",
  "SECURITIES",
  "OTHER",
] as const;

export type CollateralAssetType = typeof COLLATERAL_ASSET_TYPES[number];

export type CollateralProfileV1 = {
  marketValue: number | null;
  assetType?: CollateralAssetType;
  ltvOverride?: number | null;
};

export type GroupContextV1 = {
  entityCount?: number | null;
  totalGroupRevenue?: number | null;
  totalGroupEbitda?: number | null;
  otherEntitiesDebt?: number | null;
};
