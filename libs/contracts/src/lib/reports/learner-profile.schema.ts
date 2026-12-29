import { z } from 'zod';
import { BackendDateTimeSchema } from '../http/datetime';
import { PageQuerySchema } from '../http/page';
import { AccountStatusSchema } from '../identity/identity.schema';
import { LearningStatusSchema } from '../learner/learner.schema';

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

/** `sort` takes one of `LEARNING_REPORT_SORTS`; the server's default is `enrolledAt,desc`. */
export const LearnerProfileCoursesQuerySchema = PageQuerySchema.extend({
  status: LearningStatusSchema.optional(),
  overdue: z.boolean().optional(),
});
export type LearnerProfileCoursesQuery = z.infer<
  typeof LearnerProfileCoursesQuerySchema
>;

/** One course in its current cycle, by the same rule as the learning reports. */
export const LearnerProfileCourseSchema = z.object({
  courseId: z.number().int(),
  courseCode: z.string(),
  courseTitle: z.string(),
  programName: z.string().nullable(),
  status: LearningStatusSchema,
  progressPercent: z.number(),
  assigned: z.boolean(),
  mandatory: z.boolean(),
  enrolledAt: BackendDateTimeSchema.nullable(),
  lastAccessAt: BackendDateTimeSchema.nullable(),
  completedAt: BackendDateTimeSchema.nullable(),
  dueAt: BackendDateTimeSchema.nullable(),
  overdue: z.boolean(),
  /** The Nhóm at enrolment; null when it is the present one or was not recorded. */
  enrolledTeamName: z.string().nullable(),
});
export type LearnerProfileCourse = z.infer<typeof LearnerProfileCourseSchema>;
