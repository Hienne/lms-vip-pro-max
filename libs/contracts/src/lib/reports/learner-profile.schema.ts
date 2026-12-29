import { z } from 'zod';
import { BackendDateTimeSchema } from '../http/datetime';
import { AttemptStatusSchema } from '../assessment/assessment-sql.schema';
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

/** One path as its learner sees it. No current stage once it is done, or until the next one opens. */
export const LearnerProfilePathSchema = z.object({
  pathId: z.number().int(),
  name: z.string(),
  state: LearningStatusSchema,
  stagesDone: z.number().int(),
  stagesTotal: z.number().int(),
  currentStageName: z.string().nullable(),
  currentStageDueAt: BackendDateTimeSchema.nullable(),
  overdue: z.boolean(),
  requiredDone: z.number().int(),
  requiredTotal: z.number().int(),
});
export type LearnerProfilePath = z.infer<typeof LearnerProfilePathSchema>;

/** Who the person is now, and the figures of everything they studied. */
export const LearnerProfileSchema = z.object({
  generatedAt: BackendDateTimeSchema,
  userId: z.string(),
  fullName: z.string(),
  orgName: z.string().nullable(),
  teamName: z.string().nullable(),
  accountStatus: AccountStatusSchema,
  counts: LearnerProfileCountsSchema,
  /** The Lộ trình học they follow or have finished; those they may only look at are left out. */
  paths: z.array(LearnerProfilePathSchema),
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

/** One exam attempt. A running or voided one has a state only: its result fields are null. */
export const LearnerProfileAttemptSchema = z.object({
  attemptId: z.number().int(),
  quizTitle: z.string(),
  courseTitle: z.string().nullable(),
  attemptNo: z.number().int(),
  status: AttemptStatusSchema,
  startedAt: BackendDateTimeSchema,
  submittedAt: BackendDateTimeSchema.nullable(),
  correctCount: z.number().int().nullable(),
  totalQuestions: z.number().int(),
  scorePercent: z.number().nullable(),
  passed: z.boolean().nullable(),
});
export type LearnerProfileAttempt = z.infer<typeof LearnerProfileAttemptSchema>;
