import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import {
  BlockMarkSchema,
  CollaboratorCandidateSchema,
  CourseCollaboratorSchema,
  CreateLiveTextSchema,
  EditingCommandSchema,
  EditingEventSchema,
  EditingTicketSchema,
  OpenedLiveTextSchema,
  PreparedPublishSchema,
  SavedLiveHtmlSchema,
  SaveLiveHtmlSchema,
} from './editing.schema';

const courseParams = z.object({ courseId: z.number().int() });
const personParams = courseParams.extend({ userId: z.string() });
const draftParams = courseParams.extend({ revisionId: z.number().int() });
const blockParams = draftParams.extend({ blockId: z.number().int() });

/** Several people writing one draft; the mockup has no equivalent. */
export const editingEndpoints = {
  /** One ticket for the draft's channel. Only people who may write the course get one. */
  ticket: defineEndpoint({
    method: 'post',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/editing/tickets',
    params: draftParams,
    response: EditingTicketSchema,
  }),
  /**
   * Takes, renews or takes over the "Đang sửa" mark of a Mô phỏng luồng block. Somebody else holding
   * it is an answer, not a refusal. Only people who manage the course may take over.
   */
  takeMark: defineEndpoint({
    method: 'post',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/blocks/{blockId}/editing',
    params: blockParams,
    body: z.object({ takeOver: z.boolean() }),
    response: BlockMarkSchema,
  }),
  /** Gives up one's own mark; somebody else's stays. */
  releaseMark: defineEndpoint({
    method: 'delete',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/blocks/{blockId}/editing',
    params: blockParams,
    response: z.null(),
  }),
  /** The live text of a text block, or what this page makes it from. */
  text: defineEndpoint({
    method: 'get',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/blocks/{blockId}/text',
    params: blockParams,
    response: OpenedLiveTextSchema,
  }),
  /** Makes the live text once: when another page was first, the answer is that page's text. */
  createText: defineEndpoint({
    method: 'post',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/blocks/{blockId}/text',
    params: blockParams,
    body: CreateLiveTextSchema,
    response: OpenedLiveTextSchema,
  }),
  /** Saves the HTML of a live text up to a number; an older number changes nothing. */
  saveTextHtml: defineEndpoint({
    method: 'put',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/blocks/{blockId}/text/html',
    params: blockParams,
    body: SaveLiveHtmlSchema,
    response: SavedLiveHtmlSchema,
  }),
  /** Stops all typing for at most 30 seconds, so that a publish holds everything typed before. */
  preparePublish: defineEndpoint({
    method: 'post',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/publish/prepare',
    params: draftParams,
    response: PreparedPublishSchema,
  }),
  resumeEditing: defineEndpoint({
    method: 'delete',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/publish/prepare',
    params: draftParams,
    response: z.null(),
  }),
  /** The people invited to write the course; for them and for who manages it. */
  collaborators: defineEndpoint({
    method: 'get',
    path: '/api/v1/courses/{courseId}/collaborators',
    params: courseParams,
    response: z.array(CourseCollaboratorSchema),
  }),
  /** At most 20 people of the course's unit who can be invited. */
  collaboratorCandidates: defineEndpoint({
    method: 'get',
    path: '/api/v1/courses/{courseId}/collaborators/candidates',
    params: courseParams,
    query: z.object({ q: z.string().optional() }),
    response: z.array(CollaboratorCandidateSchema),
  }),
  inviteCollaborator: defineEndpoint({
    method: 'post',
    path: '/api/v1/courses/{courseId}/collaborators',
    params: courseParams,
    body: z.object({ userId: z.string() }),
    response: z.array(CourseCollaboratorSchema),
  }),
  /** Removes somebody, or leaves the course when it is oneself. */
  removeCollaborator: defineEndpoint({
    method: 'delete',
    path: '/api/v1/courses/{courseId}/collaborators/{userId}',
    params: personParams,
    response: z.null(),
  }),
} as const;

export const editingSocket = {
  path: '/api/v1/courses/editing/socket',
  request: EditingCommandSchema,
  response: EditingEventSchema,
} as const;

/** Why the server closed the channel, beyond the standard codes. */
export const EDITING_CLOSE = {
  sessionEnded: 4401,
  notAllowed: 4403,
  draftGone: 4409,
} as const;
