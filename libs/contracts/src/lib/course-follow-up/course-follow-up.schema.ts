import { z } from 'zod';
import { BackendDateTimeSchema } from '../http/datetime';
import { PageQuerySchema, PageSchema } from '../http/page';

// Mirrors the backend's follow-up endpoints of one course (/api/v1/instructor/courses/{id}/follow-up).
// The server decides every state, figure and right; the app only shows them.

export const FOLLOW_UP_LIMITS = {
  /** People reminded or extended in one call. */
  learners: 100,
  extendReason: 500,
} as const;

/** One per person: the first that applies, so a late person who also stopped reads `overdue`. */
export const FollowUpStateSchema = z.enum([
  'overdue',
  'slow',
  'not_started',
  'not_open',
  'in_progress',
  'completed',
]);
export type FollowUpState = z.infer<typeof FollowUpStateSchema>;

/** What the list can be narrowed to; `attention` is overdue, slow and not started. */
export const FollowUpFilterSchema = z.enum([
  'attention',
  'overdue',
  'slow',
  'not_started',
  'completed',
]);
export type FollowUpFilter = z.infer<typeof FollowUpFilterSchema>;

/** `DONE`, or why nothing happened for that person. */
export const FollowUpResultCodeSchema = z.enum([
  'DONE',
  'ALREADY_REMINDED_TODAY',
  'COMPLETED',
  'NO_OBLIGATION',
  'NO_DUE_DATE',
  'NOT_OPEN_YET',
  'MANAGED_BY_PATH',
  'NOT_ALLOWED',
  'NOT_LATER',
  'CHANGED',
  'NOT_A_LEARNER',
]);
export type FollowUpResultCode = z.infer<typeof FollowUpResultCodeSchema>;

export const FollowUpOverviewSchema = z.object({
  dataAsOf: BackendDateTimeSchema,
  courseId: z.number().int(),
  courseCode: z.string(),
  courseTitle: z.string().nullable(),
  /** Null for a course that was never published. */
  publishedRevisionId: z.number().int().nullable(),
  publishedRevisionNo: z.number().int().nullable(),
  /** False while the course is paused, archived or unpublished: nobody can be reminded or extended. */
  open: z.boolean(),
  /** Days without activity before someone counts as slow and as stopped. */
  idleDays: z.number().int().positive(),
  /** `notStarted` and `overdue` can hold the same person; `notStarted` leaves out `notOpen`. */
  counts: z.object({
    learners: z.number().int().nonnegative(),
    notStarted: z.number().int().nonnegative(),
    notOpen: z.number().int().nonnegative(),
    slow: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
    completed: z.number().int().nonnegative(),
    averageProgress: z.number(),
  }),
  waitingQuestions: z.number().int().nonnegative(),
  teams: z.array(z.object({ id: z.number().int(), name: z.string() })),
});
export type FollowUpOverview = z.infer<typeof FollowUpOverviewSchema>;

export const FollowUpLearnerSchema = z.object({
  userId: z.string(),
  fullName: z.string().nullable(),
  orgName: z.string().nullable(),
  teamName: z.string().nullable(),
  revisionId: z.number().int(),
  revisionNo: z.number().int(),
  /** Learns another version than the published one. */
  olderRevision: z.boolean(),
  state: FollowUpStateSchema,
  /** The learning status of the reports, whatever the due date. */
  status: z.enum(['not_started', 'in_progress', 'completed']),
  progressPercent: z.number(),
  dueAt: BackendDateTimeSchema.nullable(),
  /** The opening date, while `state` is `not_open`. */
  opensAt: BackendDateTimeSchema.nullable(),
  lastActivityAt: BackendDateTimeSchema.nullable(),
  /** Null when the person can be reminded, else why not. */
  remindBlockedBy: FollowUpResultCodeSchema.nullable(),
  /** Null when the person's due date can be moved, else why not. */
  extendBlockedBy: FollowUpResultCodeSchema.nullable(),
});
export type FollowUpLearner = z.infer<typeof FollowUpLearnerSchema>;

export const FollowUpLearnersQuerySchema = PageQuerySchema.extend({
  state: FollowUpFilterSchema.optional(),
  q: z.string().optional(),
  teamId: z.number().int().positive().optional(),
  revisionId: z.number().int().positive().optional(),
  /** Exactly the people the lesson table counted at this lesson. */
  stoppedLessonId: z.number().int().positive().optional(),
  stoppedAtFinalExam: z.boolean().optional(),
});
export type FollowUpLearnersQuery = z.infer<typeof FollowUpLearnersQuerySchema>;

export const FollowUpRevisionSchema = z.object({
  id: z.number().int(),
  revisionNo: z.number().int(),
  published: z.boolean(),
  inProgress: z.number().int().nonnegative(),
  stopped: z.number().int().nonnegative(),
});
export type FollowUpRevision = z.infer<typeof FollowUpRevisionSchema>;

/** Where people stand now, not where they once paused. `stopped` is the sum of the three kinds. */
export const FollowUpLessonSchema = z.object({
  lessonId: z.number().int(),
  title: z.string(),
  chapterTitle: z.string(),
  lessonType: z.string(),
  required: z.boolean(),
  stopped: z.number().int().nonnegative(),
  opened: z.number().int().nonnegative(),
  notOpened: z.number().int().nonnegative(),
  /** A quiz lesson already handed in and not passed. */
  failed: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
});
export type FollowUpLesson = z.infer<typeof FollowUpLessonSchema>;

export const FollowUpLessonsSchema = z.object({
  dataAsOf: BackendDateTimeSchema,
  revisionId: z.number().int().nullable(),
  revisionNo: z.number().int().nullable(),
  /** The published version and every other one somebody still learns. */
  revisions: z.array(FollowUpRevisionSchema),
  lessons: z.array(FollowUpLessonSchema),
  /** Null when the version has no Bài kiểm tra cuối khóa. */
  stoppedAtFinalExam: z.number().int().nonnegative().nullable(),
  unknownPosition: z.number().int().nonnegative(),
});
export type FollowUpLessons = z.infer<typeof FollowUpLessonsSchema>;

/** No answer key and no name: only how often a question went wrong. */
export const FollowUpQuestionSchema = z.object({
  questionId: z.number().int(),
  questionVersion: z.number().int(),
  code: z.string().nullable(),
  contentPreview: z.string(),
  timesServed: z.number().int().positive(),
  timesCorrect: z.number().int().nonnegative(),
  timesBlank: z.number().int().nonnegative(),
  /** A blank counts as wrong. */
  wrongPercent: z.number(),
  /** False once deleted: only the copy kept in the attempts is left. */
  inBank: z.boolean(),
  bankProgramId: z.number().int().nullable(),
});
export type FollowUpQuestion = z.infer<typeof FollowUpQuestionSchema>;

export const FollowUpQuestionsSchema = z.object({
  /** Questions with fewer answers are left out. */
  minAnswers: z.number().int().positive(),
  quizzes: z.array(z.object({ id: z.number().int(), name: z.string() })),
  questions: PageSchema(FollowUpQuestionSchema),
});
export type FollowUpQuestions = z.infer<typeof FollowUpQuestionsSchema>;

export const FollowUpRemindCommandSchema = z.object({
  userIds: z.array(z.string()).min(1).max(FOLLOW_UP_LIMITS.learners),
});
export type FollowUpRemindCommand = z.infer<typeof FollowUpRemindCommandSchema>;

export const FollowUpExtendCommandSchema = z.object({
  learners: z
    .array(
      z.object({
        userId: z.string(),
        /** The due date on screen; if it moved since, the person answers `CHANGED`. */
        shownDueAt: BackendDateTimeSchema.nullable(),
      }),
    )
    .min(1)
    .max(FOLLOW_UP_LIMITS.learners),
  dueAt: z.iso.datetime({ offset: true }),
  reason: z.string().trim().min(1).max(FOLLOW_UP_LIMITS.extendReason),
});
export type FollowUpExtendCommand = z.infer<typeof FollowUpExtendCommandSchema>;

export const FollowUpPersonResultSchema = z.object({
  userId: z.string(),
  fullName: z.string().nullable(),
  code: FollowUpResultCodeSchema,
});
export type FollowUpPersonResult = z.infer<typeof FollowUpPersonResultSchema>;

export const FollowUpRemindResultSchema = z.object({
  results: z.array(FollowUpPersonResultSchema),
  /** Both null when the server sends no reminder emails. */
  emailExpected: z.number().int().nonnegative().nullable(),
  withoutEmail: z.number().int().nonnegative().nullable(),
});
export type FollowUpRemindResult = z.infer<typeof FollowUpRemindResultSchema>;

export const FollowUpExtendResultSchema = z.object({
  results: z.array(FollowUpPersonResultSchema),
});
export type FollowUpExtendResult = z.infer<typeof FollowUpExtendResultSchema>;
