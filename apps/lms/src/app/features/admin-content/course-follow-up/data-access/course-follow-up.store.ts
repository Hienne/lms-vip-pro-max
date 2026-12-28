import {
  computed,
  inject,
  Injectable,
  linkedSignal,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, type Params } from '@angular/router';
import {
  courseFollowUpEndpoints,
  FOLLOW_UP_LIMITS,
  FollowUpFilterSchema,
  type FollowUpExtendCommand,
  type FollowUpFilter,
  type FollowUpLearner,
  type FollowUpLearnersQuery,
  type FollowUpPersonResult,
  type FollowUpRevision,
  type Page,
} from '@lms/contracts';
import { PAGE_SIZE_OPTIONS, type DataTableSort } from '@lms/ui';
import { map } from 'rxjs';
import { invalidation } from '../../../../core/data-access/invalidation';
import { serverData } from '../../../../core/data-access/server-data';
import { serverMutation } from '../../../../core/data-access/server-mutation';
import { EndpointClient } from '../../../../core/http/endpoint-client';
import { InstructorFeedbackChanged } from '../../../../core/learning/instructor-feedback-changed';
import { LONG_REASON } from './follow-up-copy';

const PAGE_SIZE = 20;

export type LearnerFilter = 'all' | FollowUpFilter;

/** The people standing at one place of one version, as the lesson table counted them. */
export interface StopFilter {
  readonly revisionId: number;
  /** Null for the Bài kiểm tra cuối khóa. */
  readonly lessonId: number | null;
  readonly title: string;
}

interface LearnerFilters {
  readonly state: LearnerFilter;
  readonly q: string;
  readonly teamId: number | undefined;
  readonly revisionId: number | undefined;
  readonly stop: StopFilter | undefined;
}

/** What the last reminder or extension did, person by person. */
export interface ActionSummary {
  readonly title: string;
  readonly note: string;
  readonly refused: readonly {
    readonly userId: string;
    readonly name: string;
    readonly reason: string;
  }[];
}

const positive = (value: unknown): number | undefined => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
};

const stateFrom = (value: unknown): LearnerFilter => {
  if (value === 'all') return 'all';
  const state = FollowUpFilterSchema.safeParse(value);
  return state.success ? state.data : 'attention';
};

/** The choices a reloaded URL carries. The search is left out: it may hold a name or staff code. */
const filtersFrom = (params: Params): LearnerFilters => ({
  state: stateFrom(params['state']),
  q: '',
  teamId: positive(params['team']),
  revisionId: positive(params['version']),
  stop: undefined,
});

const summaryOf = (
  results: readonly FollowUpPersonResult[],
  done: string,
  refused: string,
  note = '',
): ActionSummary => {
  const missed = results.flatMap(({ code, userId, fullName }) =>
    code === 'DONE'
      ? []
      : [{ userId, name: fullName ?? userId, reason: LONG_REASON[code] }],
  );
  const reached = results.length - missed.length;
  return {
    title: [
      ...(reached ? [`Đã ${done} ${reached} người.`] : []),
      ...(missed.length
        ? [`${missed.length} người chưa được ${refused}.`]
        : []),
    ].join(' '),
    note: reached ? note : '',
    refused: missed,
  };
};

/**
 * One course's learners for its instructor: the figures, the filtered list, and reminding or
 * extending chosen people. The server decides every state, right and result.
 */
@Injectable()
export class CourseFollowUpStore {
  private readonly client = inject(EndpointClient);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly initial = this.route.snapshot.queryParams;

  private readonly state = {
    filters: signal<LearnerFilters>(filtersFrom(this.initial)),
    sort: signal<DataTableSort>({ key: 'dueAt', dir: 'asc' }),
    /** One-based, as the page controls count. */
    page: signal(positive(this.initial['page']) ?? 1),
    pageSize: signal(
      PAGE_SIZE_OPTIONS.find((n) => n === positive(this.initial['size'])) ??
        PAGE_SIZE,
    ),
    /** Chosen people by staff code, kept while paging and dropped when a filter changes. */
    selected: signal<ReadonlyMap<string, FollowUpLearner>>(new Map()),
    extending: signal<readonly FollowUpLearner[]>([]),
    summary: signal<ActionSummary | undefined>(undefined),
    revisions: signal<readonly FollowUpRevision[]>([]),
    /** The last page the server sent: the table stays while the next one loads. */
    shown: linkedSignal<
      Page<FollowUpLearner> | undefined,
      Page<FollowUpLearner> | undefined
    >({
      source: (): Page<FollowUpLearner> | undefined =>
        this.learnersData.value(),
      computation: (next, previous) => next ?? previous?.value,
    }),
  };

  readonly courseId$ = toSignal(
    this.route.paramMap.pipe(map((params) => positive(params.get('id')))),
    { initialValue: undefined },
  );

  private readonly changes = invalidation();

  private readonly overviewData = serverData(
    (courseId: number) =>
      this.client.call(courseFollowUpEndpoints.overview, {
        params: { courseId },
      }),
    {
      params: () => this.courseId$(),
      // Answering a waiting question lowers its count here too.
      reloadOn: [this.changes, inject(InstructorFeedbackChanged)],
    },
  );

  private readonly learnersData = serverData(
    ({ courseId, query }: LearnersRequest) =>
      this.client.call(courseFollowUpEndpoints.learners, {
        params: { courseId },
        query,
      }),
    { params: () => this.learnersRequest(), reloadOn: this.changes },
  );

  private readonly remindMutation = serverMutation(
    (command: { courseId: number; userIds: string[] }) =>
      this.client.call(courseFollowUpEndpoints.remind, {
        params: { courseId: command.courseId },
        body: { userIds: command.userIds },
      }),
    {
      errors: 'toast',
      onSuccess: ({ results, emailExpected, withoutEmail }) => {
        const missing = withoutEmail
          ? `, ${withoutEmail} người chưa có email`
          : '';
        this.finish(
          summaryOf(
            results,
            'nhắc',
            'nhắc',
            emailExpected === null
              ? 'Học viên nhận thông báo trong ứng dụng.'
              : `Học viên nhận thông báo trong ứng dụng. ${emailExpected} người sẽ nhận thêm email${missing}.`,
          ),
        );
      },
      invalidates: this.changes,
    },
  );

  private readonly extendMutation = serverMutation(
    (command: { courseId: number; body: FollowUpExtendCommand }) =>
      this.client.call(courseFollowUpEndpoints.extend, {
        params: { courseId: command.courseId },
        body: command.body,
      }),
    {
      errors: 'alert',
      onSuccess: ({ results }) => {
        this.setExtending([]);
        this.finish(summaryOf(results, 'gia hạn cho', 'gia hạn'));
      },
      invalidates: this.changes,
    },
  );

  // Selectors
  readonly overview$ = this.overviewData.value;
  readonly loadError$ = this.overviewData.error;
  readonly isForbidden$ = computed(
    () => this.loadError$()?.kind === 'forbidden',
  );
  readonly isNotFound$ = computed(
    () =>
      this.courseId$() === undefined ||
      this.loadError$()?.messageCode === 'LEARNING-NOT_FOUND',
  );
  readonly hasLearners$ = computed(
    () => (this.overview$()?.counts.learners ?? 0) > 0,
  );

  readonly filters$ = this.state.filters.asReadonly();
  readonly sort$ = this.state.sort.asReadonly();
  readonly page$ = this.state.page.asReadonly();
  readonly pageSize$ = this.state.pageSize.asReadonly();
  readonly rows$ = computed(() =>
    (this.state.shown()?.items ?? []).map((row) => ({
      ...row,
      id: row.userId,
      name: row.fullName ?? row.userId,
      selectable: !row.remindBlockedBy || !row.extendBlockedBy,
    })),
  );
  readonly total$ = computed(() => this.state.shown()?.totalElements ?? 0);
  readonly isListLoading$ = computed(
    () => this.learnersData.isLoading() && this.state.shown() === undefined,
  );
  readonly listError$ = this.learnersData.error;
  /** A filter beyond the state, which has its own always-visible control. */
  readonly hasFilters$ = computed(() => {
    const { q, teamId, revisionId, stop } = this.state.filters();
    return q !== '' || !!teamId || !!revisionId || !!stop;
  });

  readonly selectedIds$ = computed(
    () => new Set(this.state.selected().keys()) as ReadonlySet<string>,
  );
  readonly selectedCount$ = computed(() => this.state.selected().size);
  readonly isOverLimit$ = computed(
    () => this.selectedCount$() > FOLLOW_UP_LIMITS.learners,
  );
  private readonly selectableRows = computed(() =>
    this.rows$().filter((row) => row.selectable),
  );
  readonly allSelected$ = computed(
    () =>
      this.selectableRows().length > 0 &&
      this.selectableRows().every((row) => this.selectedIds$().has(row.userId)),
  );
  readonly someSelected$ = computed(
    () =>
      !this.allSelected$() &&
      this.selectableRows().some((row) => this.selectedIds$().has(row.userId)),
  );

  /** The versions to choose from; one version needs no choice. */
  readonly revisions$ = this.state.revisions.asReadonly();

  readonly summary$ = this.state.summary.asReadonly();
  readonly isReminding$ = this.remindMutation.isPending;
  readonly extending$ = this.state.extending.asReadonly();
  readonly isExtending$ = this.extendMutation.isPending;
  readonly extendError$ = this.extendMutation.error;

  private readonly learnersRequest = computed(
    (): LearnersRequest | undefined => {
      const courseId = this.courseId$();
      if (courseId === undefined) return undefined;
      const { state, q, teamId, revisionId, stop } = this.state.filters();
      const sort = this.state.sort();
      const version = stop?.revisionId ?? revisionId;
      return {
        courseId,
        query: {
          page: this.state.page() - 1,
          size: this.state.pageSize(),
          sort: `${sort.key},${sort.dir}`,
          ...(state === 'all' ? {} : { state }),
          ...(q ? { q } : {}),
          ...(teamId ? { teamId } : {}),
          ...(version ? { revisionId: version } : {}),
          ...(stop?.lessonId ? { stoppedLessonId: stop.lessonId } : {}),
          ...(stop && stop.lessonId === null
            ? { stoppedAtFinalExam: true }
            : {}),
        },
      };
    },
  );

  // Setters
  private setFilters(filters: LearnerFilters): void {
    this.state.filters.set(filters);
  }

  private setSort(sort: DataTableSort): void {
    this.state.sort.set(sort);
  }

  private setPage(page: number): void {
    this.state.page.set(page);
  }

  private setPageSize(size: number): void {
    this.state.pageSize.set(size);
  }

  private setSelected(selected: ReadonlyMap<string, FollowUpLearner>): void {
    this.state.selected.set(selected);
  }

  private setExtending(people: readonly FollowUpLearner[]): void {
    this.state.extending.set(people);
  }

  private setSummary(summary: ActionSummary | undefined): void {
    this.state.summary.set(summary);
  }

  private setRevisions(revisions: readonly FollowUpRevision[]): void {
    this.state.revisions.set(revisions);
  }

  // Commands
  /** The lesson table reads the versions people learn; the list offers the same ones. */
  offerRevisions(revisions: readonly FollowUpRevision[]): void {
    this.setRevisions(revisions);
  }

  filterState(state: LearnerFilter): void {
    this.filter({ state, stop: undefined });
  }

  search(q: string): void {
    this.filter({ q: q.trim().slice(0, 100) });
  }

  filterTeam(value: string): void {
    this.filter({ teamId: positive(value) });
  }

  filterRevision(value: string): void {
    this.filter({ revisionId: positive(value), stop: undefined });
  }

  /** Everyone counted at that place, whatever the other filters were. */
  showStopped(stop: StopFilter): void {
    this.filter({
      state: 'all',
      q: '',
      teamId: undefined,
      revisionId: undefined,
      stop,
    });
  }

  clearFilters(): void {
    this.filter({
      q: '',
      teamId: undefined,
      revisionId: undefined,
      stop: undefined,
    });
  }

  sortBy(sort: DataTableSort): void {
    this.setSort(sort);
    this.goToPage(1);
  }

  goToPage(page: number): void {
    this.setPage(page);
    this.syncUrl();
  }

  changePageSize(size: number): void {
    this.setPageSize(size);
    this.goToPage(1);
  }

  toggle(person: FollowUpLearner, on: boolean): void {
    this.choose([person], on);
  }

  togglePage(on: boolean): void {
    this.choose(this.selectableRows(), on);
  }

  clearSelection(): void {
    this.setSelected(new Map());
  }

  remind(person: FollowUpLearner): void {
    this.remindPeople([person.userId]);
  }

  remindSelected(): void {
    this.remindPeople([...this.state.selected().keys()]);
  }

  startExtend(person: FollowUpLearner): void {
    this.openExtend([person]);
  }

  startExtendSelected(): void {
    this.openExtend([...this.state.selected().values()]);
  }

  cancelExtend(): void {
    this.setExtending([]);
  }

  extend(dueAt: string, reason: string): void {
    const courseId = this.courseId$();
    const people = this.state.extending();
    if (courseId === undefined || !people.length || this.isExtending$()) return;
    this.extendMutation.run({
      courseId,
      body: {
        learners: people.map(({ userId, dueAt: shownDueAt }) => ({
          userId,
          shownDueAt,
        })),
        dueAt,
        reason,
      },
    });
  }

  dismissSummary(): void {
    this.setSummary(undefined);
  }

  retry(): void {
    this.overviewData.reload();
  }

  retryList(): void {
    this.learnersData.reload();
  }

  private remindPeople(userIds: string[]): void {
    const courseId = this.courseId$();
    if (courseId === undefined || !userIds.length || this.isReminding$())
      return;
    this.setSummary(undefined);
    this.remindMutation.run({ courseId, userIds });
  }

  private openExtend(people: readonly FollowUpLearner[]): void {
    this.extendMutation.reset();
    this.setSummary(undefined);
    this.setExtending(people);
  }

  private finish(summary: ActionSummary): void {
    this.clearSelection();
    this.setSummary(summary);
  }

  private choose(people: readonly FollowUpLearner[], on: boolean): void {
    const next = new Map(this.state.selected());
    for (const person of people) {
      if (on) next.set(person.userId, person);
      else next.delete(person.userId);
    }
    this.setSelected(next);
  }

  private filter(change: Partial<LearnerFilters>): void {
    this.setFilters({ ...this.state.filters(), ...change });
    this.clearSelection();
    this.goToPage(1);
  }

  /** Writes the choices to the query string without a history entry: never the search or a name. */
  private syncUrl(): void {
    const { state, teamId, revisionId } = this.state.filters();
    const page = this.state.page();
    const size = this.state.pageSize();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        state: state === 'attention' ? null : state,
        team: teamId ?? null,
        version: revisionId ?? null,
        page: page > 1 ? page : null,
        size: size === PAGE_SIZE ? null : size,
      },
      replaceUrl: true,
    });
  }
}

interface LearnersRequest {
  readonly courseId: number;
  readonly query: FollowUpLearnersQuery;
}
