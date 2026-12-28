import { computed, inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  learningPathEndpoints,
  type PathCourse,
  type PathCourseBlock,
  type PathProgressState,
  type PathStage,
  type PathStageState,
} from '@lms/contracts';
import type { IconName } from '@lms/ui';
import { catchError, map, of, throwError } from 'rxjs';
import { serverData } from '../../../../core/data-access/server-data';
import { toAppError } from '../../../../core/errors/app-error';
import { EndpointClient } from '../../../../core/http/endpoint-client';

const COURSE_STATE: Record<
  PathProgressState,
  { label: string; icon: IconName }
> = {
  not_started: { label: 'Chưa học', icon: 'minus' },
  in_progress: { label: 'Đang học', icon: 'play' },
  completed: { label: 'Hoàn thành', icon: 'circle-check' },
};

const BLOCK_LABEL: Record<PathCourseBlock, string> = {
  awaiting_assignment: 'Chờ được giao',
  not_started_yet: 'Chưa đến ngày bắt đầu',
  unavailable: 'Tạm chưa học được',
};

const STAGE_STATE: Record<PathStageState, { label: string; icon: IconName }> = {
  locked: { label: 'Chưa mở', icon: 'lock' },
  open: { label: 'Đang học', icon: 'play' },
  completed: { label: 'Hoàn thành', icon: 'circle-check' },
};

const NOT_FOUND = 'LEARNING-NOT_FOUND';

export interface PathCourseView {
  readonly id: number;
  readonly title: string;
  readonly optional: boolean;
  readonly state: PathProgressState;
  readonly icon: IconName;
  readonly status: string;
  /** Null when the learner cannot open the course now: the title is then plain text. */
  readonly link: readonly (string | number)[] | null;
}

export interface PathStageView {
  readonly id: number;
  readonly title: string;
  readonly description: string | null;
  readonly state: PathStageState;
  readonly icon: IconName;
  readonly status: string;
  readonly count: string;
  /** The deadline of a stage under way, or the days planned while it has none. */
  readonly time: string | null;
  readonly overdue: boolean;
  /** What opens a locked stage, or what an open one is waiting for. */
  readonly hint: string | null;
  readonly courses: readonly PathCourseView[];
}

const courseView = (course: PathCourse): PathCourseView => {
  const { label, icon } = COURSE_STATE[course.state];
  const blocked =
    course.state !== 'completed' && course.blockedReason
      ? BLOCK_LABEL[course.blockedReason]
      : null;
  const percent =
    course.state === 'in_progress' && course.progressPercent !== null
      ? ` · ${Math.round(course.progressPercent)}%`
      : '';
  return {
    id: course.courseId,
    title: course.title,
    optional: !course.required,
    state: course.state,
    icon: blocked ? 'circle-pause' : icon,
    status: blocked ?? label + percent,
    link: course.action ? ['/course', course.courseId] : null,
  };
};

/** Required courses that cannot be studied now, a paused one for instance: the stage stays open until they are back. */
const waitingFor = (stage: PathStage): string | null => {
  const titles = stage.courses
    .filter(
      (course) =>
        course.required &&
        course.state !== 'completed' &&
        course.blockedReason === 'unavailable',
    )
    .map((course) => `“${course.title}”`);
  return titles.length ? `Chờ khóa ${titles.join(', ')} mở lại` : null;
};

/** The server counts what is left; a stage further on only names the one before it. */
const hintOf = (
  stage: PathStage,
  index: number,
  own: boolean,
): string | null => {
  if (stage.state === 'open' && own) return waitingFor(stage);
  if (stage.state !== 'locked') return null;
  if (stage.openingSoon) return 'Chặng tiếp theo sẽ mở trong ít phút';
  return stage.remainingToUnlock === null
    ? `Mở sau khi xong chặng ${index}`
    : `Còn ${stage.remainingToUnlock} khóa bắt buộc ở chặng đang học`;
};

/** The server's deadline is the end of a day in Vietnam, so the day is read in that zone whatever the browser's is. */
const dayOf = (iso: string): string =>
  new Date(iso).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
  });

const timeOf = (stage: PathStage): string | null => {
  if (stage.dueAt !== null && stage.state !== 'completed')
    return `Hạn ${dayOf(stage.dueAt)}`;
  return stage.dueDays === null ? null : `Dự kiến ${stage.dueDays} ngày`;
};

const stageView = (
  stage: PathStage,
  index: number,
  own: boolean,
): PathStageView => ({
  id: stage.stageId,
  title: `Chặng ${index + 1} · ${stage.name}`,
  description: stage.description,
  state: stage.state,
  icon: STAGE_STATE[stage.state].icon,
  status: STAGE_STATE[stage.state].label,
  count: `${stage.requiredDone}/${stage.requiredTotal} khóa bắt buộc`,
  time: timeOf(stage),
  overdue: stage.overdue,
  hint: hintOf(stage, index, own),
  courses: stage.courses.map(courseView),
});

/** One path as the server sees it for the caller. Every state and count is the server's; this only words them. */
@Injectable()
export class PathStore {
  private readonly client = inject(EndpointClient);
  private readonly route = inject(ActivatedRoute);

  private readonly pathId = toSignal(
    this.route.paramMap.pipe(
      map((params) => {
        const id = Number(params.get('id'));
        return Number.isSafeInteger(id) && id > 0 ? id : null;
      }),
    ),
  );

  /** Null stands for a path the learner cannot see, which the server does not tell apart from an unknown one. */
  private readonly data = serverData(
    (pathId: number) =>
      this.client
        .call(learningPathEndpoints.path, { params: { pathId } })
        .pipe(
          catchError((error: unknown) =>
            toAppError(error).messageCode === NOT_FOUND
              ? of(null)
              : throwError(() => error),
          ),
        ),
    { params: () => this.pathId() ?? undefined },
  );

  readonly path$ = computed(() => this.data.value() ?? undefined);
  readonly isMissing$ = computed(
    () => this.pathId() === null || this.data.value() === null,
  );
  readonly error$ = this.data.error;
  readonly stages$ = computed(() => {
    const path = this.path$();
    return (path?.stages ?? []).map((stage, index) =>
      stageView(stage, index, path?.own ?? false),
    );
  });
  readonly count$ = computed(() => {
    const path = this.path$();
    return path
      ? `${path.requiredDone}/${path.requiredTotal} khóa bắt buộc`
      : '';
  });
  readonly next$ = computed(() => {
    const path = this.path$();
    const course = path?.stages
      .flatMap((stage) => stage.courses)
      .find((c) => c.courseId === path.nextCourseId);
    return (
      course && { title: course.title, link: ['/course', course.courseId] }
    );
  });
  readonly isCompleted$ = computed(() => this.path$()?.state === 'completed');
  /**
   * Nothing to take now because the open stage's courses only come by assignment. In a path of their own the server
   * assigns them, so there is nobody to ask.
   */
  readonly needsAssignment$ = computed(() => {
    const path = this.path$();
    return (
      path?.own === false &&
      path.nextCourseId === null &&
      path.stages.some(
        (stage) =>
          stage.state === 'open' &&
          stage.courses.some((c) => c.blockedReason === 'awaiting_assignment'),
      )
    );
  });

  retry(): void {
    this.data.reload();
  }
}
