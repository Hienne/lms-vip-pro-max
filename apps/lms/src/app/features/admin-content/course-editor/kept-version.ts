import { COURSE_LIMITS, type CourseDetail } from '@lms/contracts';
import {
  lessonContent,
  newKey,
  toDraftValue,
  type ChapterValue,
  type CourseDraftValue,
  type LessonValue,
} from './course-draft';
import { dirtyParts, lessonsOf, overLatest } from './draft-parts';
import { randomId } from './random-id';

// What an author typed while somebody else saved the same draft. The server refuses the later save,
// so the page keeps the author's version apart and lets them add its lessons to the newer draft.
// Content is never merged: a lesson both people changed ends up as two lessons.

/** An author's version of a draft that was refused, and what they changed in it. */
export interface KeptVersion {
  readonly value: CourseDraftValue;
  /** The keys of the lessons that are new or differ from the draft the author began from. */
  readonly lessons: readonly string[];
  /** What else they changed, in words: it is not carried over with the lessons. */
  readonly others: readonly string[];
}

/** The draft an author's version began from; its parts carry their own versions. */
export interface DraftBase {
  readonly revisionId: number;
}

/** A version kept when the session ended. */
export interface KeptWork extends KeptVersion {
  /** `null` for a course that was not stored yet. */
  readonly base: DraftBase | null;
}

export const baseOf = (detail: CourseDetail | undefined): DraftBase | null =>
  detail ? { revisionId: detail.revision.id } : null;

/**
 * Kept work put back over the draft as it is now, or `null` when somebody has since changed one of
 * the parts the author had changed.
 */
export function restored(
  work: KeptWork,
  current: CourseDetail | undefined,
): CourseDraftValue | null {
  if (work.base?.revisionId !== current?.revision.id) return null;
  if (!current) return work.value;
  const saved = new Map(
    lessonsOf(toDraftValue(current)).map((l) => [l.id, l.version]),
  );
  const changed = lessonsOf(work.value).filter((l) =>
    work.lessons.includes(l.key),
  );
  const structure = work.others.length > 0 || changed.some((l) => !l.id);
  if (
    changed.some((l) => l.id && saved.get(l.id) !== l.version) ||
    (structure &&
      work.value.structureVersion !== (current.revision.structureVersion ?? 0))
  )
    return null;
  return overLatest(
    work.value,
    { structure, lessons: new Set(work.lessons) },
    current,
  );
}

const COURSE_FIELDS: readonly {
  readonly label: string;
  readonly of: (value: CourseDraftValue) => unknown;
}[] = [
  { label: 'tên khóa học', of: (v) => v.title.trim() },
  { label: 'mô tả', of: (v) => v.summary.trim() },
  { label: 'chương trình', of: (v) => [v.programId, v.moduleId] },
  { label: 'cấp độ', of: (v) => v.level },
  { label: 'tính chất bắt buộc', of: (v) => v.defaultRequirement },
  { label: 'ảnh bìa', of: (v) => [v.coverAssetId, v.coverIcon] },
  {
    label: 'mục tiêu',
    of: (v) => v.objectives.map((o) => o.trim()).filter(Boolean),
  },
  { label: 'điểm thưởng', of: (v) => v.rewardPoints },
  { label: 'bài kiểm tra cuối khóa', of: (v) => v.finalQuizId },
];

/** The chapters and the order of the saved lessons in them; a new lesson is not a reordering. */
const structureOf = (value: CourseDraftValue) =>
  value.chapters.map((chapter) => [
    chapter.id,
    chapter.title.trim(),
    chapter.lessons.map((lesson) => lesson.id).filter(Boolean),
  ]);

/** What the author changed in `value` since `base`, the draft the server held when they began. */
export function keptVersion(
  base: CourseDetail | undefined,
  value: CourseDraftValue,
): KeptVersion {
  if (!base) return { value, lessons: [], others: [] };
  const from = toDraftValue(base);
  const changed = (of: (v: CourseDraftValue) => unknown) =>
    JSON.stringify(of(from)) !== JSON.stringify(of(value));
  return {
    value,
    lessons: [...dirtyParts(value, base).lessons],
    others: [
      ...COURSE_FIELDS.filter((field) => changed(field.of)).map((f) => f.label),
      ...(changed(structureOf) ? ['chương và thứ tự bài'] : []),
    ],
  };
}

const COPY_MARK = ' (bản của tôi)';

/** `lesson` as a row that was never saved, with a title and Kịch bản keys the course does not use. */
function asNewLesson(
  { id: _id, version: _version, lastEdit: _edit, ...lesson }: LessonValue,
  taken: { titles: ReadonlySet<string>; roleplays: Set<string> },
): LessonValue {
  const title = lesson.title.trim();
  return {
    ...lesson,
    key: newKey(),
    title: taken.titles.has(title)
      ? title.slice(0, COURSE_LIMITS.title - COPY_MARK.length) + COPY_MARK
      : title,
    blocks: lesson.blocks.map(({ id: _blockId, ...block }) => {
      const { roleplay } = block;
      const key =
        roleplay && taken.roleplays.has(roleplay.key)
          ? randomId('kb-', 20)
          : roleplay?.key;
      if (key) taken.roleplays.add(key);
      return {
        ...block,
        key: newKey(),
        roleplay: roleplay && key ? { ...roleplay, key } : null,
      };
    }),
  };
}

/**
 * `current` with the lessons the author changed added as new ones: each after the lesson it came
 * from, or at the end of its chapter, or in a chapter of its own when that chapter is gone. A
 * lesson that is already in the draft as the author wrote it is not added again.
 */
export function withKeptLessons(
  current: CourseDraftValue,
  kept: KeptVersion,
): CourseDraftValue {
  const changed = new Set(kept.lessons);
  const present = new Set(lessonsOf(current).map(lessonContent));
  const taken = {
    titles: new Set(lessonsOf(current).map((l) => l.title.trim())),
    roleplays: new Set(
      lessonsOf(current).flatMap((l) =>
        l.blocks.flatMap((b) => (b.roleplay ? [b.roleplay.key] : [])),
      ),
    ),
  };
  return kept.value.chapters.reduce((draft, chapter) => {
    const mine = chapter.lessons.filter(
      (l) => changed.has(l.key) && !present.has(lessonContent(l)),
    );
    if (!mine.length) return draft;
    const home =
      draft.chapters.find((c) => c.id && c.id === chapter.id) ??
      draft.chapters.find((c) => c.title.trim() === chapter.title.trim());
    const base: ChapterValue = home ?? {
      key: newKey(),
      title: chapter.title,
      lessons: [],
    };
    const lessons = mine.reduce<readonly LessonValue[]>((rows, lesson) => {
      const row = asNewLesson(lesson, taken);
      const at = rows.findIndex(
        (r) =>
          (lesson.id && r.id === lesson.id) ||
          r.title.trim() === lesson.title.trim(),
      );
      return at < 0
        ? [...rows, row]
        : [...rows.slice(0, at + 1), row, ...rows.slice(at + 1)];
    }, base.lessons);
    const filled = { ...base, lessons };
    return {
      ...draft,
      chapters: home
        ? draft.chapters.map((c) => (c === home ? filled : c))
        : [...draft.chapters, filled],
    };
  }, current);
}
