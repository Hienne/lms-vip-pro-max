import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import {
  CreatePathCommandSchema,
  ManagedPathSchema,
  SavePathCommandSchema,
  TeamPathSchema,
} from './path-admin.schema';

const PATHS = '/api/v1/learning-paths';
const pathParams = z.object({ pathId: z.number().int() });

/**
 * Lộ trình của nhóm, for whoever manages learning for the Nhóm; anyone else, an OWN scope included,
 * gets `CORE-ACCESS_DENIED`. A second draft or published path answers `LEARNING-DUPLICATE`, a stale
 * `expectedVersion` `LEARNING-CONFLICT`, and a path of a whole unit `LEARNING-NOT_FOUND`.
 */
export const pathAdminEndpoints = {
  teams: defineEndpoint({
    method: 'get',
    path: `${PATHS}/teams`,
    response: z.array(TeamPathSchema),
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
} as const;
