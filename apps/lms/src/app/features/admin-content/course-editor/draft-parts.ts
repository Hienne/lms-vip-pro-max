import type {
  CourseDetail,
  SaveLessonCommand,
  SaveStructureCommand,
} from '@lms/contracts';
import {
  emptyDraftValue,
  keepRowKeys,
  lessonContent,
  sameDraft,
  toDraftContent,
  toDraftValue,
  type CourseDraftValue,
  type LessonValue,
} from './course-draft';

// A draft is saved in parts, so people working on different parts do not refuse each other: each
// lesson against its own version, and the structure (course information, chapters, the order of
// the lessons, the completion rule) against the structure's. The form holds every part with the
// version it began from. Content is never merged: a part is the author's or the server's, whole.

/** The parts of a form that a save has to send. */
export interface DirtyParts {
  readonly structure: boolean;
  /** The keys of the lessons that are new or changed. */
  readonly lessons: ReadonlySet<string>;
}

interface SavedParts {
  readonly structureVersion: number;
  readonly structure: string;
  readonly lessons: ReadonlyMap<
    number | undefined,
    { readonly version: number | undefined; readonly content: string }
  >;
}

export const lessonsOf = (value: CourseDraftValue): readonly LessonValue[] =>
  value.chapters.flatMap((chapter) => chapter.lessons);

export const lessonByKey = (
  value: CourseDraftValue,
  key: string,
): LessonValue | undefined => lessonsOf(value).find((l) => l.key === key);

/** `value` with one lesson replaced, wherever it sits now. */
export const withLesson = (
  value: CourseDraftValue,
  key: string,
  change: (lesson: LessonValue) => LessonValue,
): CourseDraftValue => ({
  ...value,
  chapters: value.chapters.map((chapter) =>
    chapter.lessons.some((l) => l.key === key)
      ? {
          ...chapter,
          lessons: chapter.lessons.map((l) => (l.key === key ? change(l) : l)),
        }
      : chapter,
  ),
});

/** The structure as text, to compare two; a new row never equals a saved one. */
const structureContent = (value: CourseDraftValue): string =>
  JSON.stringify([
    toDraftContent({ ...value, chapters: [] }),
    value.chapters.map((chapter) => [
      chapter.id ?? null,
      chapter.title.trim(),
      chapter.lessons.map((lesson) => lesson.id ?? null),
    ]),
  ]);

const savedParts = new WeakMap<CourseDetail, SavedParts>();

/** Kept per detail: the form is compared with it on every keystroke. */
function partsOf(detail: CourseDetail): SavedParts {
  const known = savedParts.get(detail);
  if (known) return known;
  const value = toDraftValue(detail);
  const parts: SavedParts = {
    structureVersion: value.structureVersion ?? 0,
    structure: structureContent(value),
    lessons: new Map(
      lessonsOf(value).map((lesson) => [
        lesson.id,
        { version: lesson.version, content: lessonContent(lesson) },
      ]),
    ),
  };
  savedParts.set(detail, parts);
  return parts;
}

/**
 * What the author changed in `form`. `detail` is the server's draft; a part that began from another
 * version than the server's is one the author changed, or it would have been taken from there.
 */
export function dirtyParts(
  form: CourseDraftValue,
  detail: CourseDetail | undefined,
): DirtyParts {
  if (!detail)
    return {
      structure: !sameDraft(form, emptyDraftValue()),
      lessons: new Set(),
    };
  const saved = partsOf(detail);
  return {
    structure:
      (form.structureVersion ?? 0) !== saved.structureVersion ||
      structureContent(form) !== saved.structure,
    lessons: new Set(
      lessonsOf(form)
        .filter((lesson) => {
          const server = lesson.id ? saved.lessons.get(lesson.id) : undefined;
          return (
            !server ||
            server.version !== lesson.version ||
            server.content !== lessonContent(lesson)
          );
        })
        .map((lesson) => lesson.key),
    ),
  };
}

export const isDirty = ({ structure, lessons }: DirtyParts): boolean =>
  structure || lessons.size > 0;

/**
 * `form` over a newer draft of the server: the parts in `dirty` stay as the author has them, with
 * the version they began from, and every other part becomes the server's. A changed lesson that
 * is gone from the server keeps the author's structure too, so it is never dropped in silence.
 */
export function overLatest(
  form: CourseDraftValue,
  dirty: DirtyParts,
  latest: CourseDetail,
): CourseDraftValue {
  const server = keepRowKeys(form, toDraftValue(latest));
  const serverRows = new Map(lessonsOf(server).map((l) => [l.id, l]));
  const settled = (lesson: LessonValue): LessonValue => {
    const row = lesson.id ? serverRows.get(lesson.id) : undefined;
    return row &&
      (!dirty.lessons.has(lesson.key) ||
        lessonContent(lesson) === lessonContent(row))
      ? row
      : lesson;
  };
  const mine = new Map(
    lessonsOf(form).flatMap((l) => (l.id ? [[l.id, l] as const] : [])),
  );
  const wouldDrop = lessonsOf(form).some(
    (l) => l.id && dirty.lessons.has(l.key) && !serverRows.has(l.id),
  );
  const keepsStructure =
    wouldDrop ||
    (dirty.structure && structureContent(form) !== structureContent(server));
  const { chapters, ...rest } = keepsStructure ? form : server;
  return {
    ...rest,
    chapters: chapters.map((chapter) => ({
      ...chapter,
      lessons: chapter.lessons.map((lesson) => {
        const own = keepsStructure ? lesson : mine.get(lesson.id ?? 0);
        return own ? settled(own) : lesson;
      }),
    })),
  };
}

/** The form after the server's draft was read again: `before` is the draft it was held against. */
export function rebase(
  form: CourseDraftValue,
  before: CourseDetail,
  latest: CourseDetail,
): CourseDraftValue {
  if (before.revision.id !== latest.revision.id)
    return keepRowKeys(form, toDraftValue(latest));
  const dirty = dirtyParts(form, before);
  const next = overLatest(form, dirty, latest);
  if (!dirty.structure || next.structureVersion !== form.structureVersion)
    return next;
  return { ...next, removedLessons: removedFrom(form, before) };
}

/** The lessons the author removed, each with the version they saw when they removed it. */
function removedFrom(
  form: CourseDraftValue,
  detail: CourseDetail,
): NonNullable<CourseDraftValue['removedLessons']> {
  const present = new Set(lessonsOf(form).map((l) => l.id));
  const noted = new Map(
    (form.removedLessons ?? []).map((l) => [l.lessonId, l]),
  );
  return detail.chapters
    .flatMap((chapter) => chapter.lessons)
    .filter(({ lesson }) => !present.has(lesson.id))
    .map(
      ({ lesson }) =>
        noted.get(lesson.id) ?? {
          lessonId: lesson.id,
          expectedVersion: lesson.rowVersion,
        },
    );
}

/** The part a save sent. */
export type SavedPart = 'structure' | { readonly lesson: string };

/**
 * `form` with what the server gave the part just saved: the ids of its new rows and its version.
 * `sent` is the form as it was sent; an edit made since then stays, on the version just saved.
 */
export function withSaved(
  form: CourseDraftValue,
  sent: CourseDraftValue,
  saved: CourseDetail,
  part: SavedPart,
): CourseDraftValue {
  return part === 'structure'
    ? withSavedStructure(form, sent, saved)
    : withSavedLesson(form, sent, saved, part.lesson);
}

function withSavedStructure(
  form: CourseDraftValue,
  sent: CourseDraftValue,
  saved: CourseDetail,
): CourseDraftValue {
  const ids = new Map<string, number>();
  const versions = new Map<string, number>();
  // Rows are matched by place, which only the very tree that was sent makes safe.
  const place = (
    row: { readonly key: string; readonly id?: number } | undefined,
    id: number,
  ): boolean => {
    if (!row || (row.id && row.id !== id)) return false;
    ids.set(row.key, id);
    return true;
  };
  const matches =
    saved.chapters.length === sent.chapters.length &&
    saved.chapters.every(({ chapter, lessons }, ci) => {
      const row = sent.chapters[ci];
      return (
        place(row, chapter.id) &&
        lessons.length === row.lessons.length &&
        lessons.every(({ lesson }, li) => {
          versions.set(row.lessons[li].key, lesson.rowVersion);
          return place(row.lessons[li], lesson.id);
        })
      );
    });
  if (!matches) return form;
  const { removedLessons: _removed, ...rest } = form;
  return {
    ...rest,
    structureVersion: saved.revision.structureVersion ?? 0,
    chapters: form.chapters.map((chapter) => ({
      ...chapter,
      ...(!chapter.id && ids.has(chapter.key)
        ? { id: ids.get(chapter.key) }
        : {}),
      lessons: chapter.lessons.map((lesson) =>
        !lesson.id && ids.has(lesson.key)
          ? {
              ...lesson,
              id: ids.get(lesson.key),
              version: versions.get(lesson.key),
            }
          : lesson,
      ),
    })),
  };
}

function withSavedLesson(
  form: CourseDraftValue,
  sent: CourseDraftValue,
  saved: CourseDetail,
  key: string,
): CourseDraftValue {
  const was = lessonByKey(sent, key);
  const row = saved.chapters
    .flatMap((chapter) => chapter.lessons)
    .find(({ lesson }) => lesson.id === was?.id);
  if (!was || !row) return form;
  const blockIds = new Map(
    was.blocks.length === row.blocks.length
      ? was.blocks.map((block, bi) => [block.key, row.blocks[bi].block.id])
      : [],
  );
  const sentBodies = new Map(was.blocks.map((b) => [b.key, b.body]));
  const texts = new Map(
    lessonsOf(toDraftValue(saved))
      .flatMap((l) => l.blocks)
      .filter((b) => b.blockType === 'text')
      .map((b) => [b.id, b]),
  );
  return withLesson(form, key, (lesson) => ({
    ...lesson,
    version: row.lesson.rowVersion,
    blocks: lesson.blocks.map((block) => {
      const id = block.id ?? blockIds.get(block.key);
      const stored = id ? texts.get(id) : undefined;
      // Others may type in a text while its lesson is saved: the server's is the newer one.
      return stored && block.body === sentBodies.get(block.key)
        ? {
            ...block,
            id,
            body: stored.body,
            bodyFormat: stored.bodyFormat,
            assets: stored.assets,
          }
        : { ...block, ...(id ? { id } : {}) };
    }),
  }));
}

// ---- parts → server ----------------------------------------------------------------------------

/** The structure of `form` over `detail`, the draft the server holds: it carries no lesson content. */
export function toSaveStructureCommand(
  form: CourseDraftValue,
  detail: CourseDetail,
): SaveStructureCommand {
  const { chapters, ...info } = toDraftContent(form);
  return {
    ...info,
    expectedStructureVersion: form.structureVersion ?? 0,
    chapters: form.chapters.map(({ id: chapterId, lessons }, ci) => ({
      ...(chapterId ? { chapterId } : {}),
      title: chapters[ci].title,
      lessons: lessons.map(({ id: lessonId }, li) => {
        if (lessonId) return { lessonId };
        const { title, lessonType, estimatedDurationSeconds } =
          chapters[ci].lessons[li];
        return { title, lessonType, estimatedDurationSeconds };
      }),
    })),
    deletedLessons: [...removedFrom(form, detail)],
  };
}

/**
 * One lesson against the version it began from, its saved blocks with their ids. `detail` is the
 * draft the page holds: a text that is still as it was read there says so, and the server then keeps
 * what others have typed in it since.
 */
export function toSaveLessonCommand(
  lesson: LessonValue,
  detail?: CourseDetail,
): SaveLessonCommand {
  const read = new Map(
    detail?.chapters
      .flatMap((c) => c.lessons)
      .flatMap((l) => l.blocks)
      .map(({ block }) => [block.id, block]),
  );
  const [chapter] = toDraftContent({
    ...emptyDraftValue(),
    chapters: [{ key: '', title: '', lessons: [lesson] }],
  }).chapters;
  const [content] = chapter.lessons;
  return {
    expectedVersion: lesson.version ?? 0,
    lesson: {
      ...content,
      ...(lesson.id ? { lessonId: lesson.id } : {}),
      blocks: content.blocks.map((block, bi) => {
        const blockId = lesson.blocks[bi].id;
        const before = blockId ? read.get(blockId) : undefined;
        const keepText =
          block.blockType === 'text' &&
          before?.blockType === 'text' &&
          (before.body ?? '') === lesson.blocks[bi].body;
        return {
          ...(blockId ? { blockId } : {}),
          ...block,
          ...(keepText ? { keepText } : {}),
        };
      }),
    },
  };
}
