import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import { PageQuerySchema, PageSchema } from '../http/page';
import {
  LearnerProfileAttemptSchema,
  LearnerProfileCourseSchema,
  LearnerProfileCoursesQuerySchema,
  LearnerProfileSchema,
} from './learner-profile.schema';

const PROFILE = '/api/v1/reports/learners/{userId}';
const personParams = z.object({ userId: z.string().min(1) });

/**
 * Hồ sơ học tập: everything one person studies, read-only. The server compares the caller's report
 * grants with the person's **present** unit and Nhóm, unlike the learning reports, which follow the
 * ones at enrolment. Without a report grant it answers 403; for an unknown code and for someone out
 * of scope it answers the same `LEARNING-NOT_FOUND`.
 */
export const learnerProfileEndpoints = {
  overview: defineEndpoint({
    method: 'get',
    path: PROFILE,
    params: personParams,
    response: LearnerProfileSchema,
  }),
  /** Each figure of `overview` is the number of rows its filter returns. */
  courses: defineEndpoint({
    method: 'get',
    path: `${PROFILE}/courses`,
    params: personParams,
    query: LearnerProfileCoursesQuerySchema,
    response: PageSchema(LearnerProfileCourseSchema),
  }),
  /** Newest first; the server offers no other order. */
  attempts: defineEndpoint({
    method: 'get',
    path: `${PROFILE}/attempts`,
    params: personParams,
    query: PageQuerySchema.omit({ sort: true }),
    response: PageSchema(LearnerProfileAttemptSchema),
  }),
} as const;
