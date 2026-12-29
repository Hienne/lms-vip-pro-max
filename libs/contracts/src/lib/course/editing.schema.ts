import { z } from 'zod';

/** A single-use ticket that opens the live channel of one draft. */
export const EditingTicketSchema = z.object({
  ticket: z.string().min(1),
  expiresAt: z.iso.datetime({ offset: true }),
});
export type EditingTicket = z.infer<typeof EditingTicketSchema>;

/** Somebody who has the draft open, all their pages together. */
export const EditingPersonSchema = z.object({
  name: z.string(),
  /** The person who receives the message. */
  me: z.boolean(),
  /** The ids of the lessons they have open. */
  lessons: z.array(z.number().int()),
});
export type EditingPerson = z.infer<typeof EditingPersonSchema>;

/** A Mô phỏng luồng block somebody is editing. */
export const EditingMarkSchema = z.object({
  block: z.number().int(),
  lesson: z.number().int(),
  name: z.string(),
  /** The person who receives the message. */
  me: z.boolean(),
});
export type EditingMark = z.infer<typeof EditingMarkSchema>;

/** The answer to asking for a block: who holds it now, which may be somebody else. */
export const BlockMarkSchema = z.object({
  mine: z.boolean(),
  name: z.string(),
  expiresAt: z.iso.datetime({ offset: true }),
  canTakeOver: z.boolean(),
});
export type BlockMark = z.infer<typeof BlockMarkSchema>;

/** Somebody invited to write a course they do not manage. */
export const CourseCollaboratorSchema = z.object({
  userId: z.string(),
  fullName: z.string(),
  teamName: z.string().nullable(),
  me: z.boolean(),
  /** False once they lost the role, were locked or moved to another unit: they write nothing. */
  active: z.boolean(),
  invitedAt: z.iso.datetime({ offset: true }),
});
export type CourseCollaborator = z.infer<typeof CourseCollaboratorSchema>;

export const CollaboratorCandidateSchema = CourseCollaboratorSchema.pick({
  userId: true,
  fullName: true,
  teamName: true,
});
export type CollaboratorCandidate = z.infer<typeof CollaboratorCandidateSchema>;

const LiveTextProblemSchema = z.enum(['long', 'images']);
/** Why the HTML of a live text is not saved: over the length limit, or too many images. */
export type LiveTextProblem = z.infer<typeof LiveTextProblemSchema>;

/** The live text of one block: Yjs data in base64, which only the editor reads. */
export const LiveDocumentSchema = z.object({
  /** Changes when the text is dropped and made again; an older copy must not be merged into it. */
  documentId: z.string(),
  schemaVersion: z.number().int(),
  /** The number of the last change in this answer. */
  number: z.number().int(),
  /** The saved HTML holds every change up to this number. */
  htmlNumber: z.number().int(),
  problem: LiveTextProblemSchema.nullish(),
  state: z.string(),
  changes: z.array(z.string()),
});
export type LiveDocument = z.infer<typeof LiveDocumentSchema>;

/** `live: false`: the block is saved by version. No `document`: this page makes it from `body`. */
export const OpenedLiveTextSchema = z.object({
  live: z.boolean(),
  document: LiveDocumentSchema.nullish(),
  body: z.string().nullish(),
  bodyFormat: z.string().nullish(),
  blockVersion: z.number().int().nullish(),
});
export type OpenedLiveText = z.infer<typeof OpenedLiveTextSchema>;

export const CreateLiveTextSchema = z.object({
  schemaVersion: z.number().int(),
  blockVersion: z.number().int(),
  state: z.string(),
});
export type CreateLiveText = z.infer<typeof CreateLiveTextSchema>;

export const SaveLiveHtmlSchema = z.object({
  schemaVersion: z.number().int(),
  number: z.number().int(),
  html: z.string(),
  /** Everything up to `number` in one piece, sent now and then in place of the single changes. */
  state: z.string().optional(),
});
export type SaveLiveHtml = z.infer<typeof SaveLiveHtmlSchema>;

export const SavedLiveHtmlSchema = z.object({
  htmlNumber: z.number().int(),
  problem: LiveTextProblemSchema.nullish(),
});
export type SavedLiveHtml = z.infer<typeof SavedLiveHtmlSchema>;

/** The draft takes no text for a moment: these texts must be saved before it can be published. */
export const PreparedPublishSchema = z.object({
  stopsUntil: z.iso.datetime({ offset: true }),
  late: z.array(
    z.object({
      blockId: z.number().int(),
      lessonId: z.number().int(),
      lessonTitle: z.string(),
      number: z.number().int(),
      problem: LiveTextProblemSchema.nullish(),
    }),
  ),
});
export type PreparedPublish = z.infer<typeof PreparedPublishSchema>;

/** What a page says on the channel. */
export const EditingCommandSchema = z.discriminatedUnion('t', [
  /** The lesson it has open, or none. */
  z.object({ t: z.literal('at'), lesson: z.number().int().nullable() }),
  /** Follow a live text; the page already holds every change up to `from`. */
  z.object({
    t: z.literal('text'),
    block: z.number().int(),
    from: z.number().int(),
  }),
  z.object({ t: z.literal('close'), block: z.number().int() }),
  z.object({
    t: z.literal('edit'),
    block: z.number().int(),
    document: z.string(),
    schema: z.number().int(),
    /** The page's own number of this change, repeated in the answer. */
    seq: z.number().int(),
    change: z.string(),
  }),
  /** Where the cursor is, base64; empty when it left the text. */
  z.object({
    t: z.literal('cursor'),
    block: z.number().int(),
    cursor: z.string().max(1000),
  }),
]);
export type EditingCommand = z.infer<typeof EditingCommandSchema>;

const KnownEventSchema = z.discriminatedUnion('t', [
  /** The channel is open; `version` is the draft's `rowVersion` now. */
  z.object({ t: z.literal('hello'), version: z.number().int() }),
  z.object({
    t: z.literal('people'),
    people: z.array(EditingPersonSchema),
  }),
  /** Every block being edited, all of them each time. */
  z.object({ t: z.literal('marks'), marks: z.array(EditingMarkSchema) }),
  /** Somebody saved; the content is read from the course API. */
  z.object({ t: z.literal('saved'), version: z.number().int() }),
  /** The server may have missed messages: everything has to be read again. */
  z.object({ t: z.literal('reload') }),
  /** The changes of a live text this page does not have; `gone` when the text is no more. */
  z.object({
    t: z.literal('text'),
    block: z.number().int(),
    gone: z.boolean().optional(),
    document: z.string().optional(),
    schema: z.number().int().optional(),
    number: z.number().int().optional(),
    html: z.number().int().optional(),
    problem: LiveTextProblemSchema.optional(),
    state: z.string().optional(),
    changes: z.array(z.string()).optional(),
  }),
  z.object({
    t: z.literal('stored'),
    block: z.number().int(),
    seq: z.number().int(),
    /** The number the server gave the change. */
    number: z.number().int(),
  }),
  z.object({
    t: z.literal('refused'),
    block: z.number().int(),
    seq: z.number().int(),
    reason: z.enum(['off', 'gone', 'stopped', 'schema', 'size']),
  }),
  z.object({
    t: z.literal('cursor'),
    block: z.number().int(),
    /** One page of somebody; `name` is the server's. */
    from: z.string(),
    name: z.string(),
    cursor: z.string(),
  }),
  /** Somebody published the draft; the channel closes after this. */
  z.object({
    t: z.literal('published'),
    name: z.string(),
    me: z.boolean(),
  }),
  /** The channel is alive. */
  z.object({ t: z.literal('beat') }),
]);
const KNOWN: ReadonlySet<string> = new Set(
  KnownEventSchema.options.map((option) => option.shape.t.value),
);

/** A newer backend may say more than this page knows; that is ignored, not a broken channel. */
export const EditingEventSchema = z.union([
  KnownEventSchema,
  z
    .object({ t: z.string().refine((t) => !KNOWN.has(t)) })
    .transform(() => ({ t: 'unknown' as const })),
]);
export type EditingEvent = z.infer<typeof EditingEventSchema>;
