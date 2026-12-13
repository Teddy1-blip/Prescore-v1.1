export const EXPERTISE_VERSION = 'PRESCORE-EXPERTISE-1.0.0';

export type ExpertiseItemV1 = {
  id: string;
  category: 'SUMMARY' | 'STRENGTH' | 'ATTENTION' | 'STRUCTURE' | 'CHECK';
  title: string;
  fact: string;
  interpretation: string;
  impact: string;
  limitation: string;
  nextStep: string | null;
  closure: string[];
  claimIds: string[];
  sourceReferenceIds: string[];
  affectedObjects: string[];
  confidence: string;
  knowledge: 'KNOWN' | 'PARTIAL' | 'UNKNOWN';
  asOfDate: string;
  recommendationIds: string[];
  actionIds: string[];
  factorIds: string[];
  sourceIds: string[];
  applicationStatus: 'CONFIRMED' | 'CLARIFY' | 'BLOCKS_ASSESSMENT' | 'OPTIONAL';
};

export type PrescoreExpertiseV1 = {
  version: typeof EXPERTISE_VERSION;
  asOfDate: string;
  items: ExpertiseItemV1[];
  memoIds: string[];
  strengthIds: string[];
  attentionIds: string[];
  structureIds: string[];
  checklistIds: string[];
  creditor: {
    convincing: string[];
    review: string[];
    structureLimits: string[];
    unknowns: string[];
  };
};
