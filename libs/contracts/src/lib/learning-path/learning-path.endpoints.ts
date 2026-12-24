import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import {
  LearningPathSchema,
  LearningPathSummarySchema,
} from './learning-path.schema';

const PATHS = '/api/v1/me/learning/paths';

/**
 * Lộ trình học: the published paths of the caller's own unit with the caller's progress. Read-only. A
 * path that is a draft, archived, another unit's or unknown answers `LEARNING-NOT_FOUND`, and a role
 * other than learner `CORE-ACCESS_DENIED`.
 */
export const learningPathEndpoints = {
  paths: defineEndpoint({
    method: 'get',
    path: PATHS,
    response: z.array(LearningPathSummarySchema),
  }),
  path: defineEndpoint({
    method: 'get',
    path: `${PATHS}/{pathId}`,
    params: z.object({ pathId: z.number().int() }),
    response: LearningPathSchema,
  }),
} as const;
