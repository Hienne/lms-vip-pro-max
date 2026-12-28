import { z } from 'zod';

/** How one decision went. Totals only: the server sends no name and no user id. */
export const RoleplayDecisionResultSchema = z.strictObject({
  decisionId: z.string(),
  /** People who answered, each counted once across enrolments and revisions. */
  answered: z.number().int().nonnegative(),
  /** Of those, how many were right on their very first answer. */
  rightFirstPercent: z.number().int().min(0).max(100),
  /** `null` when nobody was wrong. The option may be gone from the Kịch bản by now. */
  commonWrong: z
    .strictObject({ optionId: z.string(), people: z.number().int().positive() })
    .nullable(),
});
export type RoleplayDecisionResult = z.infer<
  typeof RoleplayDecisionResultSchema
>;

export const RoleplayResultsSchema = z.strictObject({
  /** A decision nobody has answered is not listed. */
  decisions: z.array(RoleplayDecisionResultSchema),
});
export type RoleplayResults = z.infer<typeof RoleplayResultsSchema>;
