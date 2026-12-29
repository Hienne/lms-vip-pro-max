import { TestBed } from '@angular/core/testing';
import {
  courseEndpoints,
  type CourseDetail,
  type SaveDraftCommand,
} from '@lms/contracts';
import { MockBackend } from '../../../core/dev/mock-api/mock-api.interceptor';
import {
  toDraftContent,
  toDraftValue,
  type CourseDraftValue,
  type DraftContent,
} from './course-draft';
import { lessonsOf, toSaveLessonCommand } from './draft-parts';

interface RecordedCalls {
  readonly lastCall: (endpoint: unknown) =>
    | {
        readonly params?: Readonly<Record<string, string>>;
        readonly token?: string | null;
      }
    | undefined;
}

/** The course of the page as the in-memory server holds it, read with the page's own sign-in. */
export function storedCourse(
  screen: RecordedCalls,
  courseId?: number,
): CourseDetail {
  const read = screen.lastCall(courseEndpoints.getCourse);
  const reply = TestBed.inject(MockBackend).handle(courseEndpoints.getCourse, {
    params: {
      courseId: courseId
        ? String(courseId)
        : (read?.params?.['courseId'] ?? ''),
    },
    query: {},
    body: null,
    token: read?.token ?? null,
  });
  return reply?.body.data as CourseDetail;
}

/** What the server holds of the page's course, in the words of a command and without row ids. */
export const savedDraft = (screen: RecordedCalls): DraftContent =>
  toDraftContent(toDraftValue(storedCourse(screen)));

/** The whole draft in one command, as the pages of the release before this one saved it. */
export function wholeDraft(
  value: CourseDraftValue,
  expectedVersion: number,
): SaveDraftCommand {
  const content = toDraftContent(value);
  const lessons = new Map(
    lessonsOf(value).map((l) => [l, toSaveLessonCommand(l).lesson]),
  );
  return {
    expectedVersion,
    ...content,
    chapters: value.chapters.map(({ id: chapterId, title, lessons: rows }) => ({
      ...(chapterId ? { chapterId } : {}),
      title: title.trim(),
      lessons: rows.flatMap((row) => lessons.get(row) ?? []),
    })),
  };
}
