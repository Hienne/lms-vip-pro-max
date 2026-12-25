import { z } from 'zod';
import { BackendDateTimeSchema } from '../http/datetime';

/** A course or a whole path, for the caller. A course completed in any cycle or revision is `completed`. */
export const PathProgressStateSchema = z.enum([
  'not_started',
  'in_progress',
  'completed',
]);
export type PathProgressState = z.infer<typeof PathProgressStateSchema>;

/** `locked` never closes a course the learner can reach another way: the course's `action` says so. */
export const PathStageStateSchema = z.enum(['locked', 'open', 'completed']);
export type PathStageState = z.infer<typeof PathStageStateSchema>;

/** What the learner can do now: study it, or join it themselves. */
export const PathCourseActionSchema = z.enum(['study', 'enroll']);
export type PathCourseAction = z.infer<typeof PathCourseActionSchema>;

export const PathCourseBlockSchema = z.enum([
  'awaiting_assignment',
  'not_started_yet',
  'unavailable',
]);
export type PathCourseBlock = z.infer<typeof PathCourseBlockSchema>;

export const LearningPathSummarySchema = z.object({
  pathId: z.number().int(),
  name: z.string(),
  /** The position the path is for, as text; display only. */
  audience: z.string().nullable(),
  state: PathProgressStateSchema,
  requiredDone: z.number().int().nonnegative(),
  requiredTotal: z.number().int().nonnegative(),
  /** Null once every stage is completed. */
  currentStageName: z.string().nullable(),
  /** The caller follows or has finished this path; false for a path they can only look at. */
  own: z.boolean(),
});
export type LearningPathSummary = z.infer<typeof LearningPathSummarySchema>;

export const PathCourseSchema = z.object({
  courseId: z.number().int(),
  title: z.string(),
  /** Required in this path; independent of the course's own default requirement. */
  required: z.boolean(),
  state: PathProgressStateSchema,
  /** Null until the course is started. */
  progressPercent: z.number().min(0).max(100).nullable(),
  completedAt: BackendDateTimeSchema.nullable(),
  action: PathCourseActionSchema.nullable(),
  /** Set exactly when `action` is null. */
  blockedReason: PathCourseBlockSchema.nullable(),
});
export type PathCourse = z.infer<typeof PathCourseSchema>;

export const PathStageSchema = z.object({
  stageId: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  /** Days planned for the stage; the caller's deadline is `dueAt`. */
  dueDays: z.number().int().positive().nullable(),
  state: PathStageStateSchema,
  requiredDone: z.number().int().nonnegative(),
  requiredTotal: z.number().int().nonnegative(),
  /** Required courses left in the open stage; only on the first locked stage after it. */
  remainingToUnlock: z.number().int().positive().nullable(),
  /** Everything before it is done; the server opens it within minutes. Only in a path of the caller's own. */
  openingSoon: z.boolean(),
  /** Set only on a stage already opened for the caller in a path of their own. */
  openedAt: BackendDateTimeSchema.nullable(),
  /** End of a day in Vietnam time; null without a deadline. */
  dueAt: BackendDateTimeSchema.nullable(),
  /** Past `dueAt` and not completed. The learner can still go on. */
  overdue: z.boolean(),
  courses: z.array(PathCourseSchema),
});
export type PathStage = z.infer<typeof PathStageSchema>;

export const LearningPathSchema = z.object({
  pathId: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  audience: z.string().nullable(),
  state: PathProgressStateSchema,
  requiredDone: z.number().int().nonnegative(),
  requiredTotal: z.number().int().nonnegative(),
  /** The course to take next in the open stage; null when none can be opened now. */
  nextCourseId: z.number().int().nullable(),
  /** The caller follows or has finished this path; false for a path they can only look at. */
  own: z.boolean(),
  stages: z.array(PathStageSchema),
});
export type LearningPath = z.infer<typeof LearningPathSchema>;
