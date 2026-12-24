import { z } from 'zod';

/** The server's bounds on a path and its stages. */
export const PATH_LIMITS = {
  name: 255,
  description: 2000,
  stages: 50,
  stageCourses: 50,
  stageDays: 365,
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
    })
    .nullable(),
});
export type TeamPath = z.infer<typeof TeamPathSchema>;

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

/** Publishing and retiring act on the version that was read. */
export const ChangePathStatusCommandSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
});
