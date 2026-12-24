import { z } from 'zod';
import { BackendDateTimeSchema } from '../http/datetime';
import { FieldErrorSchema } from '../http/envelope';

/** The server's bounds on a path and its stages. */
export const PATH_LIMITS = {
  name: 255,
  description: 2000,
  stages: 50,
  stageCourses: 50,
  stageDays: 365,
  givenLearners: 100,
  withdrawReason: 500,
} as const;

export const TeamPathStatusSchema = z.enum(['draft', 'published', 'archived']);
export type TeamPathStatus = z.infer<typeof TeamPathStatusSchema>;

/** One Nhóm the caller manages. */
export const TeamPathSchema = z.object({
  teamId: z.number().int(),
  teamName: z.string(),
  orgId: z.number().int(),
  orgName: z.string(),
  /** The draft or published path, else the last archived one; null when the Nhóm never had any. */
  path: z
    .object({
      pathId: z.number().int(),
      name: z.string(),
      status: TeamPathStatusSchema,
      /** People who follow the path now. */
      activeLearners: z.number().int().nonnegative(),
      /** Those among them with a stage past its due date. */
      overdueLearners: z.number().int().nonnegative(),
    })
    .nullable(),
});
export type TeamPath = z.infer<typeof TeamPathSchema>;

/** `existing` was in the Nhóm when the path was published and has no obligation. */
export const PathLearnerStateSchema = z.enum([
  'existing',
  'active',
  'completed',
  'left',
  'withdrawn',
]);
export type PathLearnerState = z.infer<typeof PathLearnerStateSchema>;

/** One person of a path, with the figures they see on their own map. */
export const PathLearnerSchema = z.object({
  userId: z.string(),
  fullName: z.string(),
  state: PathLearnerStateSchema,
  /** Null when every stage is done, or when the person does not follow the path. */
  currentStageName: z.string().nullable(),
  requiredDone: z.number().int().nonnegative(),
  requiredTotal: z.number().int().nonnegative(),
  /** Of the current stage; null without a deadline or before the stage opens. */
  dueAt: BackendDateTimeSchema.nullable(),
  /** The open stage is done and the server opens the next one within minutes, as the learner's map says. */
  openingSoon: z.boolean(),
  overdue: z.boolean(),
  /** Why the path ended, such as the reason of a withdrawal. */
  endReason: z.string().nullable(),
});
export type PathLearner = z.infer<typeof PathLearnerSchema>;

/** Why a course cannot be assigned; a path keeps a course that got one after it was added. */
export const PathCourseIssueSchema = z.enum([
  'paused',
  'archived',
  'unpublished',
  'catalog_unavailable',
  'other_org',
]);
export type PathCourseIssue = z.infer<typeof PathCourseIssueSchema>;

export const ManagedCourseSchema = z.object({
  courseId: z.number().int(),
  code: z.string(),
  title: z.string(),
  required: z.boolean(),
  /** Null when the course can be assigned. */
  issue: PathCourseIssueSchema.nullable(),
});
export type ManagedCourse = z.infer<typeof ManagedCourseSchema>;

/** A course of the Ban that a path may use, whichever Nhóm owns it (ADR 0006). */
export const PathCourseOptionSchema = z.object({
  courseId: z.number().int(),
  code: z.string(),
  title: z.string(),
  programName: z.string(),
});
export type PathCourseOption = z.infer<typeof PathCourseOptionSchema>;

export const ManagedStageSchema = z.object({
  stageId: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  /** Null when the stage has no due date. */
  dueDays: z.number().int().positive().nullable(),
  courses: z.array(ManagedCourseSchema),
});
export type ManagedStage = z.infer<typeof ManagedStageSchema>;

/** A path as its editor reads it, stages in order. */
export const ManagedPathSchema = z.object({
  pathId: z.number().int(),
  teamId: z.number().int(),
  teamName: z.string(),
  orgName: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: TeamPathStatusSchema,
  /** Sent back as `expectedVersion`. */
  rowVersion: z.number().int().nonnegative(),
  stages: z.array(ManagedStageSchema),
});
export type ManagedPath = z.infer<typeof ManagedPathSchema>;

const NameSchema = z.string().trim().min(1).max(PATH_LIMITS.name);
const DescriptionSchema = z.string().max(PATH_LIMITS.description).nullable();

export const CreatePathCommandSchema = z.object({
  teamId: z.number().int(),
  name: NameSchema,
  description: DescriptionSchema,
});
export type CreatePathCommand = z.infer<typeof CreatePathCommandSchema>;

/** The whole tree in one save: array order is stage order, and a stage left out is removed. */
export const SavePathCommandSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
  name: NameSchema,
  description: DescriptionSchema,
  stages: z
    .array(
      z.object({
        /** Null for a new stage; an existing one keeps its id. */
        stageId: z.number().int().nullable(),
        name: NameSchema,
        description: DescriptionSchema,
        /** Null for a stage without a due date. */
        dueDays: z.number().int().min(1).max(PATH_LIMITS.stageDays).nullable(),
        /** In order; a course is in the path once. */
        courses: z
          .array(
            z.object({ courseId: z.number().int(), required: z.boolean() }),
          )
          .max(PATH_LIMITS.stageCourses),
      }),
    )
    .max(PATH_LIMITS.stages),
});
export type SavePathCommand = z.infer<typeof SavePathCommandSchema>;

/** What a save would do to the people who follow the path; nothing is stored. */
export const PathEditPreviewSchema = z.object({
  /** Followers with a stage they have not finished that the edit changes. */
  affectedLearners: z.number().int().nonnegative(),
  /** Counts a course that turns from optional to required too. */
  requiredAdded: z.number().int().nonnegative(),
  requiredRemoved: z.number().int().nonnegative(),
  /** Why the save would be refused, placed like the field errors of the save itself. */
  problems: z.array(FieldErrorSchema),
});
export type PathEditPreview = z.infer<typeof PathEditPreviewSchema>;

/** Publishing and retiring act on the version that was read. */
export const ChangePathStatusCommandSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
});

/** People of the Nhóm to give the path to; those who follow or finished it stay as they are. */
export const GivePathCommandSchema = z.object({
  userIds: z.array(z.string().min(1)).min(1).max(PATH_LIMITS.givenLearners),
});
export type GivePathCommand = z.infer<typeof GivePathCommandSchema>;

export const WithdrawPathCommandSchema = z.object({
  reason: z.string().trim().min(1).max(PATH_LIMITS.withdrawReason),
});
