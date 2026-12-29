import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import { PageSchema } from '../http/page';
import {
  FollowUpExtendCommandSchema,
  FollowUpExtendResultSchema,
  FollowUpLearnerSchema,
  FollowUpLearnersQuerySchema,
  FollowUpLessonsSchema,
  FollowUpOverviewSchema,
  FollowUpQuestionsSchema,
  FollowUpRemindCommandSchema,
  FollowUpRemindResultSchema,
} from './course-follow-up.schema';

const FOLLOW_UP = '/api/v1/instructor/courses/{courseId}/follow-up';
const courseParams = z.object({ courseId: z.number().int() });

/**
 * Theo dõi khóa học, for whoever manages the course; anyone else gets `CORE-ACCESS_DENIED` (403).
 * It covers every learner of the course, people of a Ban it is shared with included, so it reads
 * wider than the learning reports. The two POST calls answer 200 with one result per person; a
 * paused, archived or unpublished course refuses both as a whole with `LEARNING-NOT_AVAILABLE`.
 */
export const courseFollowUpEndpoints = {
  overview: defineEndpoint({
    method: 'get',
    path: FOLLOW_UP,
    params: courseParams,
    response: FollowUpOverviewSchema,
  }),
  /** `sort` takes `dueAt` (default), `lastActivityAt`, `progressPercent`; an empty value sorts last. */
  learners: defineEndpoint({
    method: 'get',
    path: `${FOLLOW_UP}/learners`,
    params: courseParams,
    query: FollowUpLearnersQuerySchema,
    response: PageSchema(FollowUpLearnerSchema),
  }),
  /** One version at a time, the published one unless `revisionId` names another. */
  lessons: defineEndpoint({
    method: 'get',
    path: `${FOLLOW_UP}/lessons`,
    params: courseParams,
    query: z.object({ revisionId: z.number().int().positive().optional() }),
    response: FollowUpLessonsSchema,
  }),
  /** Highest wrong share first, over every version and attempt of the course's quizzes. */
  questions: defineEndpoint({
    method: 'get',
    path: `${FOLLOW_UP}/questions`,
    params: courseParams,
    query: z.object({
      quizId: z.number().int().positive().optional(),
      page: z.number().int().nonnegative().optional(),
      size: z.number().int().min(1).max(100).optional(),
    }),
    response: FollowUpQuestionsSchema,
  }),
  /** At most one notice per obligation and day, shared with "Nhắc học" of Giao học. */
  remind: defineEndpoint({
    method: 'post',
    path: `${FOLLOW_UP}/remind`,
    params: courseParams,
    body: FollowUpRemindCommandSchema,
    response: FollowUpRemindResultSchema,
  }),
  /** Moves only the chosen people's due dates, and only to a later, future one. */
  extend: defineEndpoint({
    method: 'post',
    path: `${FOLLOW_UP}/extend`,
    params: courseParams,
    body: FollowUpExtendCommandSchema,
    response: FollowUpExtendResultSchema,
  }),
} as const;
