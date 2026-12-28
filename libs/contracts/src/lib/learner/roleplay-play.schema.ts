import { z } from 'zod';
import {
  RoleplayDecisionSchema,
  RoleplayOptionSchema,
} from '../course/roleplay.schema';

/**
 * Nhập vai as a learner receives it. The objects are strict, so a response that carried the answer
 * key (`right`, `consequence`, `why`) would be refused instead of reaching the page.
 */
export const RoleplayPlayOptionSchema = RoleplayOptionSchema.pick({
  id: true,
  label: true,
  target: true,
}).strict();
export type RoleplayPlayOption = z.infer<typeof RoleplayPlayOptionSchema>;

export const RoleplayPlayDecisionSchema = RoleplayDecisionSchema.omit({
  options: true,
})
  .extend({ options: z.array(RoleplayPlayOptionSchema) })
  .strict();
export type RoleplayPlayDecision = z.infer<typeof RoleplayPlayDecisionSchema>;

export const RoleplayPlaySchema = z.strictObject({
  /** The Đối tượng the learner plays. */
  role: z.string(),
  context: z.string(),
  decisions: z.array(RoleplayPlayDecisionSchema),
});
export type RoleplayPlay = z.infer<typeof RoleplayPlaySchema>;

export const RoleplayAnswerBodySchema = z.object({
  decisionId: z.string(),
  optionId: z.string(),
});
export type RoleplayAnswerBody = z.infer<typeof RoleplayAnswerBodySchema>;

/** What the chosen action causes; a wrong one does not say which is right. */
export const RoleplayAnswerSchema = z.strictObject({
  right: z.boolean(),
  consequence: z.string(),
  why: z.string(),
  /** Every decision has been solved in this enrolment. */
  finished: z.boolean(),
});
export type RoleplayAnswer = z.infer<typeof RoleplayAnswerSchema>;
