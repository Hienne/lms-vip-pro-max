import { z } from 'zod';
import { FlowIdSchema } from './flow-model.schema';

/**
 * Nhập vai: the Kịch bản an author writes on a `flow` block. It holds the answer key, so it is part
 * of the author's course tree only; a learner's block says `hasRoleplay` and nothing more. A save
 * accepts an unfinished one, publishing does not. The backend enforces every rule; see
 * `docs/api/LEARNING.md` → "Nhập vai".
 */
export const ROLEPLAY_LIMITS = {
  decisions: 30,
  options: 5,
  minOptions: 2,
  text: 1000,
  prompt: 300,
  label: 200,
  situationTitle: 120,
} as const;

/** One action the Vai may take, with what it causes and why. */
export const RoleplayOptionSchema = z.strictObject({
  id: FlowIdSchema,
  label: z.string().max(ROLEPLAY_LIMITS.label),
  /** The Đối tượng the work goes to; `null`: the Vai works on its own. */
  target: FlowIdSchema.nullable(),
  right: z.boolean(),
  consequence: z.string().max(ROLEPLAY_LIMITS.text),
  why: z.string().max(ROLEPLAY_LIMITS.text),
});
export type RoleplayOption = z.infer<typeof RoleplayOptionSchema>;

/** Tình huống: what goes wrong at the step before it runs. */
export const RoleplaySituationSchema = z.strictObject({
  title: z.string().max(ROLEPLAY_LIMITS.situationTitle),
  text: z.string().max(ROLEPLAY_LIMITS.text),
});
export type RoleplaySituation = z.infer<typeof RoleplaySituationSchema>;

/** Quyết định của Vai: the flow stops before `step` and asks. */
export const RoleplayDecisionSchema = z.strictObject({
  id: FlowIdSchema,
  step: FlowIdSchema,
  situation: RoleplaySituationSchema.nullable(),
  prompt: z.string().max(ROLEPLAY_LIMITS.prompt),
  options: z.array(RoleplayOptionSchema).max(ROLEPLAY_LIMITS.options),
});
export type RoleplayDecision = z.infer<typeof RoleplayDecisionSchema>;

export const RoleplaySchema = z.strictObject({
  version: z.literal(1),
  /** Made once by the editor and kept through saves, revisions and copies. */
  key: z.string().regex(/^[a-z0-9-]{8,40}$/),
  /** The Vai; `null` until the author picks one. */
  role: FlowIdSchema.nullable(),
  context: z.string().max(ROLEPLAY_LIMITS.text),
  decisions: z.array(RoleplayDecisionSchema).max(ROLEPLAY_LIMITS.decisions),
});
export type Roleplay = z.infer<typeof RoleplaySchema>;
