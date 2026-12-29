import type { CourseDetail } from '@lms/contracts';
import { courseDetailFixtures } from '@lms/mocks';
import {
  newBlock,
  newLesson,
  toDraftValue,
  type CourseDraftValue,
  type LessonValue,
} from './course-draft';
import {
  dirtyParts,
  isDirty,
  lessonsOf,
  rebase,
  toSaveLessonCommand,
  toSaveStructureCommand,
  withLesson,
  withSaved,
} from './draft-parts';

const eod = courseDetailFixtures.find((d) => d.course.code === 'VH-301');
if (!eod) throw new Error('fixture VH-301 is gone');
const before: CourseDetail = eod;

/** The draft after somebody else's save, `change` made on a copy. */
function later(change: (detail: CourseDetail) => void): CourseDetail {
  const copy = structuredClone(before);
  change(copy);
  return copy;
}
/** They saved the lesson at `index` of the first chapter. */
const theyWrote = (index: number, title: string) =>
  later((d) => {
    const { lesson } = d.chapters[0].lessons[index];
    lesson.title = title;
    lesson.rowVersion += 1;
  });
/** They saved the structure. */
const theyArranged = (change: (detail: CourseDetail) => void) =>
  later((d) => {
    change(d);
    d.revision.structureVersion = (d.revision.structureVersion ?? 0) + 1;
  });

const form = (): CourseDraftValue => toDraftValue(before);
const lessonAt = (value: CourseDraftValue, index: number) =>
  value.chapters[0].lessons[index];
const retitled = (value: CourseDraftValue, index: number, title: string) =>
  withLesson(value, lessonAt(value, index).key, (l) => ({ ...l, title }));
const without = (value: CourseDraftValue, index: number): CourseDraftValue => ({
  ...value,
  chapters: value.chapters.map((c, ci) =>
    ci ? c : { ...c, lessons: c.lessons.filter((_, li) => li !== index) },
  ),
});
const withAdded = (value: CourseDraftValue, lesson: LessonValue) => ({
  ...value,
  chapters: value.chapters.map((c, ci) =>
    ci ? c : { ...c, lessons: [...c.lessons, lesson] },
  ),
});

describe('dirtyParts', () => {
  it('finds nothing in the draft as it was read', () => {
    expect(isDirty(dirtyParts(form(), before))).toBe(false);
  });

  it('tells a changed lesson from a changed structure', () => {
    const value = retitled(form(), 0, 'Bài tôi sửa');
    expect(dirtyParts(value, before)).toEqual({
      structure: false,
      lessons: new Set([lessonAt(value, 0).key]),
    });
    expect(dirtyParts({ ...form(), title: 'Tên khác' }, before)).toEqual({
      structure: true,
      lessons: new Set(),
    });
    const moved = form();
    const [first, ...others] = moved.chapters[0].lessons;
    const chapter = { ...moved.chapters[0], lessons: [...others, first] };
    expect(
      dirtyParts(
        { ...moved, chapters: [chapter, ...moved.chapters.slice(1)] },
        before,
      ),
    ).toEqual({ structure: true, lessons: new Set() });
  });

  it('counts a new lesson in both', () => {
    const lesson = newLesson(9);
    const dirty = dirtyParts(withAdded(form(), lesson), before);
    expect(dirty.structure).toBe(true);
    expect(dirty.lessons).toEqual(new Set([lesson.key]));
  });
});

describe('rebase', () => {
  it('takes the server’s draft when the author changed nothing', () => {
    const latest = theyWrote(0, 'Bài của đồng nghiệp');
    const next = rebase(form(), before, latest);

    expect(lessonAt(next, 0).title).toBe('Bài của đồng nghiệp');
    expect(isDirty(dirtyParts(next, latest))).toBe(false);
  });

  it('keeps the lesson the author changed and takes the others', () => {
    const latest = theyWrote(1, 'Bài của đồng nghiệp');
    const next = rebase(retitled(form(), 0, 'Bài tôi sửa'), before, latest);

    expect(lessonAt(next, 0).title).toBe('Bài tôi sửa');
    expect(lessonAt(next, 1).title).toBe('Bài của đồng nghiệp');
    expect(dirtyParts(next, latest).lessons).toEqual(
      new Set([lessonAt(next, 0).key]),
    );
  });

  it('keeps the version a changed lesson began from, so its save is refused', () => {
    const latest = theyWrote(0, 'Bài của đồng nghiệp');
    const next = rebase(retitled(form(), 0, 'Bài tôi sửa'), before, latest);

    expect(lessonAt(next, 0).title).toBe('Bài tôi sửa');
    expect(toSaveLessonCommand(lessonAt(next, 0)).expectedVersion).toBe(
      before.chapters[0].lessons[0].lesson.rowVersion,
    );
  });

  it('takes a new order around a changed lesson, which keeps its key', () => {
    const latest = theyArranged((d) => {
      d.chapters[0].lessons = [...d.chapters[0].lessons].reverse();
    });
    const mine = retitled(form(), 0, 'Bài tôi sửa');
    const next = rebase(mine, before, latest);

    const moved = next.chapters[0].lessons.at(-1);
    expect(moved).toMatchObject({
      title: 'Bài tôi sửa',
      key: lessonAt(mine, 0).key,
    });
    expect(dirtyParts(next, latest).structure).toBe(false);
  });

  it('keeps the author’s structure and its version while taking the lessons saved meanwhile', () => {
    const latest = theyWrote(1, 'Bài của đồng nghiệp');
    const next = rebase({ ...form(), title: 'Tên của tôi' }, before, latest);

    expect(next.title).toBe('Tên của tôi');
    expect(lessonAt(next, 1).title).toBe('Bài của đồng nghiệp');
    expect(dirtyParts(next, latest)).toEqual({
      structure: true,
      lessons: new Set(),
    });
  });

  it('never drops a changed lesson that somebody deleted', () => {
    const latest = theyArranged((d) => {
      d.chapters[0].lessons = d.chapters[0].lessons.slice(1);
    });
    const next = rebase(retitled(form(), 0, 'Bài tôi sửa'), before, latest);

    expect(lessonsOf(next).map((l) => l.title)).toContain('Bài tôi sửa');
    expect(toSaveStructureCommand(next, latest).expectedStructureVersion).toBe(
      before.revision.structureVersion ?? 0,
    );
  });

  it('deletes a lesson only at the version the author saw', () => {
    const { lesson } = before.chapters[0].lessons[0];
    const latest = theyWrote(0, 'Bài vừa được sửa');
    const next = rebase(without(form(), 0), before, latest);

    expect(toSaveStructureCommand(next, latest).deletedLessons).toEqual([
      { lessonId: lesson.id, expectedVersion: lesson.rowVersion },
    ]);
  });
});

describe('withSaved', () => {
  const lesson: LessonValue = {
    ...newLesson(9),
    blocks: [{ ...newBlock('text'), body: 'Nội dung' }],
  };
  /** The server's answer to a structure that added `lesson`: it exists, still empty. */
  const added = theyArranged((d) => {
    const [row] = d.chapters[0].lessons;
    d.chapters[0].lessons = [
      ...d.chapters[0].lessons,
      {
        ...row,
        lesson: {
          ...row.lesson,
          id: 880001,
          rowVersion: 0,
          title: lesson.title,
        },
        blocks: [],
      },
    ];
  });

  it('gives a new lesson its id, and leaves only its content to save', () => {
    const sent = withAdded(form(), lesson);
    const next = rebase(
      withSaved(sent, sent, added, 'structure'),
      before,
      added,
    );

    expect(lessonAt(next, -1 + next.chapters[0].lessons.length)).toMatchObject({
      key: lesson.key,
      id: 880001,
      version: 0,
    });
    expect(dirtyParts(next, added)).toEqual({
      structure: false,
      lessons: new Set([lesson.key]),
    });
  });

  it('keeps what was typed while the save ran', () => {
    const sent = retitled(form(), 0, 'Đã gửi');
    const typed = retitled(sent, 0, 'Gõ tiếp');
    const saved = theyWrote(0, 'Đã gửi');
    const next = rebase(
      withSaved(typed, sent, saved, { lesson: lessonAt(sent, 0).key }),
      before,
      saved,
    );

    expect(lessonAt(next, 0).title).toBe('Gõ tiếp');
    expect(toSaveLessonCommand(lessonAt(next, 0)).expectedVersion).toBe(
      saved.chapters[0].lessons[0].lesson.rowVersion,
    );
  });
});

describe('the commands', () => {
  it('sends the structure without any lesson content', () => {
    const command = toSaveStructureCommand(
      withAdded(form(), { ...newLesson(9), title: 'Bài mới' }),
      before,
    );
    const lessons = command.chapters[0].lessons;

    expect(lessons[0]).toEqual({
      lessonId: before.chapters[0].lessons[0].lesson.id,
    });
    expect(lessons.at(-1)).toMatchObject({
      title: 'Bài mới',
      lessonType: 'content',
    });
    expect(JSON.stringify(command)).not.toContain('blocks');
    expect(command.deletedLessons).toEqual([]);
  });

  it('sends a lesson with the ids of its saved blocks, and none for a new block', () => {
    const [first] = before.chapters[0].lessons;
    const value = lessonAt(form(), 0);
    const { lesson } = toSaveLessonCommand({
      ...value,
      blocks: [...value.blocks, newBlock('text')],
    });

    expect(lesson.lessonId).toBe(first.lesson.id);
    expect(lesson.blocks.map((b) => b.blockId)).toEqual([
      ...first.blocks.map((b) => b.block.id),
      undefined,
    ]);
  });
});
