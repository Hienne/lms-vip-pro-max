import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import {
  ConfirmDraftingStepCommandSchema,
  DraftingSessionSchema,
  DraftingStepNumberSchema,
} from './drafting-session.schema';

const sessionParams = z.object({ sessionId: z.number().int() });
const stepParams = sessionParams.extend({ step: DraftingStepNumberSchema });

/**
 * Drafting sessions a Trợ lý ngoài drives: `/api/v1/assistant/drafting-sessions`, instructors and
 * admins with the assistant function only. The Trợ lý ngoài starts a session and proposes its steps
 * over MCP, so the app has no endpoint for either. No mockup file: the backend (corebanking-academy
 * `CourseDraftingController`) is the spec, and the backend serves every endpoint here.
 */
export const draftingSessionEndpoints = {
  /** The caller's session; another user's id is not found. Polled while a step is `proposing`. */
  get: defineEndpoint({
    method: 'get',
    path: '/api/v1/assistant/drafting-sessions/{sessionId}',
    params: sessionParams,
    response: DraftingSessionSchema,
  }),
  /** The latest session of a course, or null: how the editor resumes after a reload. */
  forCourse: defineEndpoint({
    method: 'get',
    path: '/api/v1/assistant/drafting-sessions/course/{courseId}',
    params: z.object({ courseId: z.number().int() }),
    response: DraftingSessionSchema.nullable(),
  }),
  /**
   * Confirms the current step with the page's values (body by step: `{course}`, `{structure}`,
   * `{structure, competencyId, questions}`, `{}`) and starts the next one. A taken course code is
   * `LEARNING-DUPLICATE`, and the session then proposes a new code (a code-only step 1 proposal
   * when the author filled the step). A step 1 course for another unit than the session's is field
   * `course.ownerOrgId` code `OWNER_MISMATCH`.
   */
  confirm: defineEndpoint({
    method: 'post',
    path: '/api/v1/assistant/drafting-sessions/{sessionId}/steps/{step}/confirm',
    params: stepParams,
    body: ConfirmDraftingStepCommandSchema,
    response: DraftingSessionSchema,
  }),
  /**
   * Asks for the session's current step again ("Đề xuất lại") once it is `proposed`: it goes back to
   * waiting for the Trợ lý ngoài. Any other step or state is `INVALID_STATE`; other steps and the
   * course stay. One step is proposed again a limited number of times
   * (`ASSISTANT-JOB_RATE_LIMITED`); a finished or manual session refuses.
   */
  proposeAgain: defineEndpoint({
    method: 'post',
    path: '/api/v1/assistant/drafting-sessions/{sessionId}/steps/{step}/propose-again',
    params: stepParams,
    response: DraftingSessionSchema,
  }),
  /** Stops the running step: it keeps what exists (`proposed`), or becomes `manual`. */
  stop: defineEndpoint({
    method: 'post',
    path: '/api/v1/assistant/drafting-sessions/{sessionId}/stop',
    params: sessionParams,
    response: DraftingSessionSchema,
  }),
} as const;
