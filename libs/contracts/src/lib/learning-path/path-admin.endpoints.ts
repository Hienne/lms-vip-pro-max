import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import { PageQuerySchema, PageSchema } from '../http/page';
import {
  ChangePathStatusCommandSchema,
  CreatePathCommandSchema,
  ManagedPathSchema,
  PathCourseOptionSchema,
  SavePathCommandSchema,
  TeamPathSchema,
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
  save: defineEndpoint({
    method: 'put',
    path: `${PATHS}/{pathId}`,
    params: pathParams,
    body: SavePathCommandSchema,
    response: ManagedPathSchema,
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
} as const;
