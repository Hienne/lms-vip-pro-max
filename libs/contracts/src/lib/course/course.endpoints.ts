import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import { PageSchema } from '../http/page';
import {
  AssetContentQuerySchema,
  ChangeCourseStateCommandSchema,
  CopyCourseCommandSchema,
  CourseCardSchema,
  CourseDetailSchema,
  CourseListQuerySchema,
  CourseSchema,
  CourseShareSchema,
  CreateCourseCommandSchema,
  LearningAssetSchema,
  SaveDraftCommandSchema,
  SaveLessonCommandSchema,
  SaveStructureCommandSchema,
  ShareCourseCommandSchema,
} from './course.schema';
import { PublishCourseCommandSchema } from './course-publish.schema';
import { RoleplayResultsSchema } from './roleplay-results.schema';

const courseParams = z.object({ courseId: z.number().int() });
const revisionParams = courseParams.extend({ revisionId: z.number().int() });

/** The backend's course authoring endpoints (/api/v1/courses, /instructor, /learning-assets). */
export const courseEndpoints = {
  /** Courses the caller owns or may manage, with the number of people assigned. */
  instructorCourses: defineEndpoint({
    method: 'get',
    path: '/api/v1/instructor/courses',
    query: CourseListQuerySchema,
    response: PageSchema(CourseCardSchema),
  }),
  /** Creates the course and its first draft; the server decides the owner. */
  createCourse: defineEndpoint({
    method: 'post',
    path: '/api/v1/courses',
    body: CreateCourseCommandSchema,
    response: CourseDetailSchema,
  }),
  /** The content tree for authoring; without `revisionId`, the latest revision. Editors only. */
  getCourse: defineEndpoint({
    method: 'get',
    path: '/api/v1/courses/{courseId}',
    params: courseParams,
    query: z.object({ revisionId: z.number().int().positive().optional() }),
    response: CourseDetailSchema,
  }),
  /** Reuses the open draft, or clones the published revision into a new one. */
  openDraft: defineEndpoint({
    method: 'post',
    path: '/api/v1/courses/{courseId}/draft',
    params: courseParams,
    response: CourseDetailSchema,
  }),
  /** Saves the whole draft at once. The app saves its parts instead (`saveLesson`, `saveStructure`). */
  saveDraft: defineEndpoint({
    method: 'put',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}',
    params: revisionParams,
    body: SaveDraftCommandSchema,
    response: CourseDetailSchema,
  }),
  /** Saves one lesson of the draft; two people saving different lessons do not refuse each other. */
  saveLesson: defineEndpoint({
    method: 'put',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/lessons/{lessonId}',
    params: revisionParams.extend({ lessonId: z.number().int() }),
    body: SaveLessonCommandSchema,
    response: CourseDetailSchema,
  }),
  /** Saves everything of the draft but the content of its lessons. */
  saveStructure: defineEndpoint({
    method: 'put',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/structure',
    params: revisionParams,
    body: SaveStructureCommandSchema,
    response: CourseDetailSchema,
  }),
  /**
   * Checks and freezes the revision; learners' progress is kept. With `assignments` and
   * `shareOrgIds` the same call assigns and shares, all or nothing.
   */
  publish: defineEndpoint({
    method: 'post',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/publish',
    params: revisionParams,
    body: PublishCourseCommandSchema,
    response: CourseDetailSchema,
  }),
  /** Pause or archive; learning history is kept. */
  changeState: defineEndpoint({
    method: 'patch',
    path: '/api/v1/courses/{courseId}/state',
    params: courseParams,
    body: ChangeCourseStateCommandSchema,
    response: CourseSchema,
  }),
  /** A new course with a new code, its content cloned into a draft. */
  copyCourse: defineEndpoint({
    method: 'post',
    path: '/api/v1/courses/{courseId}/copy',
    params: courseParams,
    body: CopyCourseCommandSchema,
    response: CourseDetailSchema,
  }),
  /** Content managers only. */
  shares: defineEndpoint({
    method: 'get',
    path: '/api/v1/courses/{courseId}/shares',
    params: courseParams,
    response: z.array(CourseShareSchema),
  }),
  /** Revoking a share does not remove past assignments. */
  share: defineEndpoint({
    method: 'put',
    path: '/api/v1/courses/{courseId}/shares',
    params: courseParams,
    body: ShareCourseCommandSchema,
    response: CourseShareSchema,
  }),
  /** How learners did in one Kịch bản, over every revision; for people who may edit the course. */
  roleplayResults: defineEndpoint({
    method: 'get',
    path: '/api/v1/courses/{courseId}/roleplays/{key}/results',
    params: courseParams.extend({ key: z.string() }),
    response: RoleplayResultsSchema,
  }),
  /** The file itself after a permission check (supports Range for video and PDF). */
  getAssetContent: defineEndpoint({
    method: 'get',
    path: '/api/v1/learning-assets/{assetId}/content',
    params: z.object({ assetId: z.number().int() }),
    query: AssetContentQuerySchema,
    responseType: 'blob',
    response: z.instanceof(Blob),
  }),
} as const;
