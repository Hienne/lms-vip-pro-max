import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import {
  RoleplayAnswerBodySchema,
  RoleplayAnswerSchema,
  RoleplayPlaySchema,
} from './roleplay-play.schema';

const params = z.object({
  lessonId: z.number().int(),
  blockId: z.number().int(),
});

export const roleplayEndpoints = {
  /** The Vai, the context and the decisions of a `flow` block, without the answer key. */
  play: defineEndpoint({
    method: 'get',
    path: '/api/v1/me/lessons/{lessonId}/blocks/{blockId}/roleplay',
    params,
    response: RoleplayPlaySchema,
  }),
  /** Grades one action on the server. Safe to repeat: the first answer to a decision stays. */
  answer: defineEndpoint({
    method: 'post',
    path: '/api/v1/me/lessons/{lessonId}/blocks/{blockId}/roleplay/answers',
    params,
    body: RoleplayAnswerBodySchema,
    response: RoleplayAnswerSchema,
  }),
} as const;
