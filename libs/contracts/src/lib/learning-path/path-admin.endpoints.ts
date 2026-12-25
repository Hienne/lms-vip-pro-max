import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import { PageQuerySchema, PageSchema } from '../http/page';
import {
  ChangePathStatusCommandSchema,
  CreatePathCommandSchema,
  GivePathCommandSchema,
  ManagedPathSchema,
  PathCourseOptionSchema,
  PathEditPreviewSchema,
  PathLearnerSchema,
  PathLearnerStateSchema,
  SavePathCommandSchema,
  TeamPathSchema,
  WithdrawPathCommandSchema,
} from './path-admin.schema';

const PATHS = '/api/v1/learning-paths';
const pathParams = z.object({ pathId: z.number().int() });

/**
 * Lộ trình của nhóm, for whoever manages learning for the Nhóm; anyone else, an OWN scope included,
 * gets `CORE-ACCESS_DENIED`. A second draft or published path answers `LEARNING-DUPLICATE`, a stale
 * `expectedVersion` `LEARNING-CONFLICT`, and a path of a whole unit `LEARNING-NOT_FOUND`. A save
 * with a course that cannot be used answers `LEARNING-INVALID_REFERENCE` and a publish with
 * something missing `LEARNING-PATH_NOT_PUBLISHABLE`, both with every problem in the field errors:
 * `stages`, `stages[i].courses` or `stages[i].courses[j]`.
 */
export const pathAdminEndpoints = {
  teams: defineEndpoint({
    method: 'get',
    path: `${PATHS}/teams`,
    response: z.array(TeamPathSchema),
  }),
  /** Active, published courses of the Ban that holds the Nhóm; `q` matches code and title. */
  courses: defineEndpoint({
    method: 'get',
    path: `${PATHS}/courses`,
    query: PageQuerySchema.pick({ page: true, size: true }).extend({
      teamId: z.number().int(),
      q: z.string().optional(),
    }),
    response: PageSchema(PathCourseOptionSchema),
  }),
  create: defineEndpoint({
    method: 'post',
    path: PATHS,
    body: CreatePathCommandSchema,
    response: ManagedPathSchema,
  }),
  path: defineEndpoint({
    method: 'get',
    path: `${PATHS}/{pathId}`,
    params: pathParams,
    response: ManagedPathSchema,
  }),
  /**
   * Saves a draft, or a published path: then followers get the new version within minutes, except in stages they
   * finished, and a tree that breaks a publishing rule is refused. A retired path answers `CORE-STATE_CONFLICT`.
   */
  save: defineEndpoint({
    method: 'put',
    path: `${PATHS}/{pathId}`,
    params: pathParams,
    body: SavePathCommandSchema,
    response: ManagedPathSchema,
  }),
  /**
   * What the same `save` would do, without storing anything; a stale version is refused as there. What would block the
   * save comes in `problems`, not as a refusal.
   */
  preview: defineEndpoint({
    method: 'post',
    path: `${PATHS}/{pathId}/preview`,
    params: pathParams,
    body: SavePathCommandSchema,
    response: PathEditPreviewSchema,
  }),
  /** Publishes a draft or a retired path; everyone in the Nhóm at that moment has no obligation. */
  publish: defineEndpoint({
    method: 'post',
    path: `${PATHS}/{pathId}/publish`,
    params: pathParams,
    body: ChangePathStatusCommandSchema,
    response: ManagedPathSchema,
  }),
  archive: defineEndpoint({
    method: 'post',
    path: `${PATHS}/{pathId}/archive`,
    params: pathParams,
    body: ChangePathStatusCommandSchema,
    response: ManagedPathSchema,
  }),
  /**
   * Followers first, then by name; the filters add up. `assignable` keeps those the path can be given to now, and `q`
   * matches name and staff code.
   */
  learners: defineEndpoint({
    method: 'get',
    path: `${PATHS}/{pathId}/learners`,
    params: pathParams,
    query: PageQuerySchema.pick({ page: true, size: true }).extend({
      state: PathLearnerStateSchema.optional(),
      overdue: z.boolean().optional(),
      assignable: z.boolean().optional(),
      q: z.string().max(100).optional(),
    }),
    response: PageSchema(PathLearnerSchema),
  }),
  /**
   * All or nobody: `LEARNING-INVALID_REFERENCE` names each person who is not in the Nhóm or cannot study at
   * `userIds[i]`. Someone withdrawn before goes on with the stages and due dates they had.
   */
  give: defineEndpoint({
    method: 'post',
    path: `${PATHS}/{pathId}/learners`,
    params: pathParams,
    body: GivePathCommandSchema,
    response: z.object({ given: z.number().int().nonnegative() }),
  }),
  /** Only for someone who follows the path; otherwise `CORE-STATE_CONFLICT`. */
  withdraw: defineEndpoint({
    method: 'post',
    path: `${PATHS}/{pathId}/learners/{userId}/withdraw`,
    params: pathParams.extend({ userId: z.string() }),
    body: WithdrawPathCommandSchema,
    response: z.null(),
  }),
} as const;
