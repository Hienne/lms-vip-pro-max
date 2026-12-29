import { courseEndpoints, type CourseDetail } from '@lms/contracts';
import {
  concatMap,
  defer,
  EMPTY,
  from,
  last,
  type MonoTypeOperatorFunction,
  type Observable,
  of,
  switchMap,
  tap,
} from 'rxjs';
import type { EndpointClient } from '../../../../core/http/endpoint-client';
import type { CourseDraftValue, LessonValue } from '../course-draft';
import {
  dirtyParts,
  lessonByKey,
  lessonsOf,
  toSaveLessonCommand,
  toSaveStructureCommand,
  withSaved,
  type SavedPart,
} from '../draft-parts';

/** The page's form, as the saves read and update it. */
export interface DraftForm {
  readonly value: () => CourseDraftValue;
  readonly update: (
    change: (value: CourseDraftValue) => CourseDraftValue,
  ) => void;
}

/** What the saves need from the editor's store. */
export interface DraftSaverHost {
  readonly form: () => DraftForm | null;
  readonly detail: () => CourseDetail | undefined;
  /** Takes the draft a save answered with: the form then follows it. */
  readonly accept: (latest: CourseDetail) => void;
  /** Handles a save the server refused because somebody else saved the same part first. */
  readonly noteRefused: (
    part: SavedPart,
  ) => MonoTypeOperatorFunction<CourseDetail>;
  /** A lesson that waits for a file is not saved: its block would have no asset. */
  readonly waitsForFile: (lesson: LessonValue) => boolean;
}

/** What to save: everything changed, or only the lesson with this key. */
export type SaveScope = 'all' | { readonly lesson: string };

/**
 * Saves the changed parts of a draft one after the other: the structure first, because it creates
 * the new lessons, then each lesson. A part that is refused stops the rest; what was saved stays.
 */
export class DraftSaver {
  /** The version each own save moved a lesson to, by lesson and the version it was sent with. */
  private readonly moved = new Map<string, number>();

  constructor(
    private readonly client: EndpointClient,
    private readonly host: DraftSaverHost,
  ) {}

  /** Answers the draft as the server holds it at the end. */
  save(scope: SaveScope): Observable<CourseDetail> {
    return defer(() => {
      const form = this.host.form();
      const detail = this.host.detail();
      if (!form || !detail) return EMPTY;
      const structure =
        scope === 'all'
          ? dirtyParts(form.value(), detail).structure
          : !lessonByKey(form.value(), scope.lesson)?.id;
      return (structure ? this.saveStructure(form, detail) : of(detail)).pipe(
        switchMap((saved) =>
          from(
            scope === 'all'
              ? lessonsOf(form.value()).map((l) => l.key)
              : [scope.lesson],
          ).pipe(
            concatMap((key) => this.saveLesson(form, key)),
            last(null, saved),
          ),
        ),
      );
    });
  }

  /**
   * The version a lesson opened at `version` is on now, when only this page has moved it since; the
   * same version when somebody else did, so that saving it is refused.
   */
  versionNow(lessonId: number, version: number): number {
    const next = this.moved.get(`${lessonId}:${version}`);
    return next === undefined ? version : this.versionNow(lessonId, next);
  }

  /** The structure as `sent` was saved another way (a step of the assistant was confirmed). */
  structureSaved(sent: CourseDraftValue, saved: CourseDetail): void {
    this.host.form()?.update((v) => withSaved(v, sent, saved, 'structure'));
    this.host.accept(saved);
  }

  saveStructureOnly(): Observable<CourseDetail> {
    return defer(() => {
      const form = this.host.form();
      const detail = this.host.detail();
      return form && detail ? this.saveStructure(form, detail) : EMPTY;
    });
  }

  private saveStructure(
    form: DraftForm,
    detail: CourseDetail,
  ): Observable<CourseDetail> {
    const sent = form.value();
    return this.client
      .call(courseEndpoints.saveStructure, {
        params: { courseId: detail.course.id, revisionId: detail.revision.id },
        body: toSaveStructureCommand(sent, detail),
      })
      .pipe(
        tap((saved) => this.structureSaved(sent, saved)),
        this.host.noteRefused('structure'),
      );
  }

  private saveLesson(form: DraftForm, key: string): Observable<CourseDetail> {
    return defer(() => {
      const sent = form.value();
      const detail = this.host.detail();
      const lesson = lessonByKey(sent, key);
      if (
        !lesson?.id ||
        !detail ||
        !dirtyParts(sent, detail).lessons.has(key) ||
        this.host.waitsForFile(lesson)
      )
        return EMPTY;
      const lessonId = lesson.id;
      const body = toSaveLessonCommand(lesson, detail);
      return this.client
        .call(courseEndpoints.saveLesson, {
          params: {
            courseId: detail.course.id,
            revisionId: detail.revision.id,
            lessonId,
          },
          body,
        })
        .pipe(
          tap((saved) => {
            form.update((v) => withSaved(v, sent, saved, { lesson: key }));
            const row = lessonByKey(form.value(), key);
            if (row?.version !== undefined)
              this.moved.set(
                `${lessonId}:${body.expectedVersion}`,
                row.version,
              );
            this.host.accept(saved);
          }),
          this.host.noteRefused({ lesson: key }),
        );
    });
  }
}
