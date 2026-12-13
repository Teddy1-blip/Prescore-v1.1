export { id, stable, validDate } from "../risk/common.ts";
import { stable } from "../risk/common.ts";

export const same = (a: unknown, b: unknown) => stable(a) === stable(b);
export const confidenceRank = (s: string) => ["UNKNOWN", "LOW", "MEDIUM", "HIGH"].indexOf(s);
export const contextKey = (x: { subjectKey?: string; portfolioObligationId?: string }) =>
  x.subjectKey ?? x.portfolioObligationId ?? "";
