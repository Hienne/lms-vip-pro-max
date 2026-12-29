import { z } from 'zod';
import { BackendDateTimeSchema } from '../http/datetime';
import { AccountStatusSchema } from '../identity/identity.schema';

/** One count per course, in its current cycle. `overdue` overlaps `inProgress` and `notStarted`. */
export const LearnerProfileCountsSchema = z.object({
  courses: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  inProgress: z.number().int().nonnegative(),
  notStarted: z.number().int().nonnegative(),
  overdue: z.number().int().nonnegative(),
});
export type LearnerProfileCounts = z.infer<typeof LearnerProfileCountsSchema>;

/** Who the person is now, and the figures of everything they studied. */
export const LearnerProfileSchema = z.object({
  generatedAt: BackendDateTimeSchema,
  userId: z.string(),
  fullName: z.string(),
  orgName: z.string().nullable(),
  teamName: z.string().nullable(),
  accountStatus: AccountStatusSchema,
  counts: LearnerProfileCountsSchema,
});
export type LearnerProfile = z.infer<typeof LearnerProfileSchema>;
