import { computed, inject, Injectable, signal } from '@angular/core';
import {
  courseFollowUpEndpoints,
  type FollowUpLesson,
  type FollowUpLessons,
} from '@lms/contracts';
import { tap } from 'rxjs';
import { serverData } from '../../../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../../../core/http/endpoint-client';
import { CourseFollowUpStore } from '../../../data-access/course-follow-up.store';

/** One place people stand at: a lesson, or the Bài kiểm tra cuối khóa (no lesson id). */
export interface StopRow {
  readonly id: number;
  readonly lessonId: number | null;
  readonly title: string;
  readonly chapterTitle: string | null;
  readonly stopped: number;
  /** How those people stand there, e.g. "3 đang dở, 1 chưa đạt". */
  readonly detail: string;
}

const detailOf = ({ opened, notOpened, failed }: FollowUpLesson): string =>
  [
    [opened, 'đang dở'],
    [notOpened, 'chưa mở'],
    [failed, 'chưa đạt'],
  ]
    .filter(([count]) => count)
    .map(([count, label]) => `${count} ${label}`)
    .join(', ');

const rowsOf = (stops: FollowUpLessons): readonly StopRow[] => [
  ...stops.lessons.map((lesson) => ({
    id: lesson.lessonId,
    lessonId: lesson.lessonId,
    title: lesson.title,
    chapterTitle: lesson.chapterTitle,
    stopped: lesson.stopped,
    detail: detailOf(lesson),
  })),
  ...(stops.stoppedAtFinalExam === null
    ? []
    : [
        {
          id: 0,
          lessonId: null,
          title: 'Bài kiểm tra cuối khóa',
          chapterTitle: null,
          stopped: stops.stoppedAtFinalExam,
          detail: '',
        },
      ]),
];

/** Where people stand in one version of the course. */
@Injectable()
export class LessonStopsStore {
  private readonly client = inject(EndpointClient);
  private readonly page = inject(CourseFollowUpStore);

  private readonly state = {
    revisionId: signal<number | undefined>(undefined),
    showAll: signal(false),
  };

  private readonly stopsData = serverData(
    ({ courseId, revisionId }: { courseId: number; revisionId?: number }) =>
      this.client
        .call(courseFollowUpEndpoints.lessons, {
          params: { courseId },
          query: revisionId ? { revisionId } : {},
        })
        .pipe(tap(({ revisions }) => this.page.offerRevisions(revisions))),
    {
      params: () => {
        const courseId = this.page.courseId$();
        return courseId === undefined
          ? undefined
          : { courseId, revisionId: this.state.revisionId() };
      },
    },
  );

  // Selectors
  readonly stops$ = this.stopsData.value;
  readonly loadError$ = this.stopsData.error;
  readonly isLoading$ = this.stopsData.isLoading;
  readonly showAll$ = this.state.showAll.asReadonly();
  readonly idleDays$ = computed(() => this.page.overview$()?.idleDays);
  /** Every lesson in course order, or only where somebody stands, most people first. */
  readonly rows$ = computed(() => {
    const stops = this.stops$();
    if (!stops) return [];
    const rows = rowsOf(stops);
    return this.showAll$()
      ? rows
      : rows
          .filter(({ stopped }) => stopped > 0)
          .sort((a, b) => b.stopped - a.stopped);
  });
  /** People standing in the versions not shown here. */
  readonly elsewhere$ = computed(() => {
    const stops = this.stops$();
    return (stops?.revisions ?? [])
      .filter(({ id }) => id !== stops?.revisionId)
      .reduce((sum, { stopped }) => sum + stopped, 0);
  });

  // Setters
  private setRevisionId(id: number | undefined): void {
    this.state.revisionId.set(id);
  }

  private setShowAll(all: boolean): void {
    this.state.showAll.set(all);
  }

  // Commands
  chooseRevision(value: string): void {
    this.setRevisionId(Number(value) || undefined);
  }

  toggleAll(all: boolean): void {
    this.setShowAll(all);
  }

  showPeople({ lessonId, title }: StopRow): void {
    const revisionId = this.stops$()?.revisionId;
    if (revisionId) this.page.showStopped({ revisionId, lessonId, title });
  }

  retry(): void {
    this.stopsData.reload();
  }
}
