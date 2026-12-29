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
  learnerProfileEndpoints as api,
  LEARNING_REPORT_SORTS,
  LearningStatusSchema,
  type LearnerProfileCourse,
  type LearnerProfileCoursesQuery,
  type Page,
} from '@lms/contracts';
import { PAGE_SIZE_OPTIONS, type DataTableSort } from '@lms/ui';
import { map } from 'rxjs';
import { z } from 'zod';
import { serverData } from '../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../core/http/endpoint-client';
import { profileOrigin } from './profile-origin';

const FilterSchema = z.enum([
  'all',
  'overdue',
  ...LearningStatusSchema.options,
]);
export type CourseFilter = z.infer<typeof FilterSchema>;

const PAGE_SIZE = 20;
const DEFAULT_SORT = 'enrolledAt,desc';

/** What the URL may carry; a value it cannot hold falls back to the default, never to an error. */
const UrlSchema = z.object({
  filter: FilterSchema.catch('all'),
  sort: z
    .string()
    .refine((value) => {
      const [key, dir] = value.split(',');
      return (
        (LEARNING_REPORT_SORTS as readonly string[]).includes(key) &&
        (dir === 'asc' || dir === 'desc')
      );
    })
    .catch(DEFAULT_SORT),
  page: z.coerce.number().int().positive().catch(1),
  size: z.coerce
    .number()
    .refine((size) => PAGE_SIZE_OPTIONS.includes(size))
    .catch(PAGE_SIZE),
});

export interface ProfileCourseRow extends LearnerProfileCourse {
  readonly id: number;
}

/**
 * The courses of the person whose Hồ sơ học tập is open. The server filters, sorts, pages and decides
 * what is overdue; the choices live in the URL, so a reload shows the same list.
 */
@Injectable()
export class ProfileCoursesStore {
  private readonly client = inject(EndpointClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly origin = profileOrigin(this.router);

  private readonly initial = UrlSchema.parse(this.route.snapshot.queryParams);
  private readonly userId = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('userId') ?? '')),
    { requireSync: true },
  );

  private readonly state = {
    filter: signal(this.initial.filter),
    sort: signal(this.initial.sort),
    page: signal(this.initial.page),
    pageSize: signal(this.initial.size),
    /** The last page the server sent for this person: the table stays while the next one loads. */
    shown: linkedSignal<
      { userId: string; next: Page<LearnerProfileCourse> | undefined },
      { userId: string; page: Page<LearnerProfileCourse> | undefined }
    >({
      source: () => ({
        userId: this.userId(),
        next: this.coursesData.value(),
      }),
      computation: ({ userId, next }, previous) => ({
        userId,
        page:
          next ??
          (previous?.value.userId === userId ? previous.value.page : undefined),
      }),
    }),
  };

  private readonly query = computed((): LearnerProfileCoursesQuery => {
    const filter = this.state.filter();
    return {
      ...(filter === 'overdue'
        ? { overdue: true }
        : filter === 'all'
          ? {}
          : { status: filter }),
      sort: this.state.sort(),
      page: this.state.page() - 1,
      size: this.state.pageSize(),
    };
  });

  private readonly coursesData = serverData(
    ({
      userId,
      query,
    }: {
      userId: string;
      query: LearnerProfileCoursesQuery;
    }) => this.client.call(api.courses, { params: { userId }, query }),
    { params: () => ({ userId: this.userId(), query: this.query() }) },
  );

  readonly filter$ = this.state.filter.asReadonly();
  readonly page$ = this.state.page.asReadonly();
  readonly pageSize$ = this.state.pageSize.asReadonly();
  readonly sort$ = computed((): DataTableSort => {
    const [key, dir] = this.state.sort().split(',');
    return { key, dir: dir === 'asc' ? 'asc' : 'desc' };
  });
  readonly rows$ = computed((): readonly ProfileCourseRow[] =>
    (this.state.shown().page?.items ?? []).map((course) => ({
      ...course,
      id: course.courseId,
    })),
  );
  readonly total$ = computed(() => this.state.shown().page?.totalElements ?? 0);
  readonly isLoading$ = computed(
    () => this.coursesData.isLoading() && !this.state.shown().page,
  );
  readonly error$ = this.coursesData.error;

  // Commands: a changed choice starts again at the first page and is written to the URL
  filterBy(value: string): void {
    this.state.filter.set(FilterSchema.catch('all').parse(value));
    this.showPage(1);
  }

  sortBy({ key, dir }: DataTableSort): void {
    this.state.sort.set(UrlSchema.shape.sort.parse(`${key},${dir}`));
    this.showPage(1);
  }

  changePageSize(size: number): void {
    this.state.pageSize.set(UrlSchema.shape.size.parse(size));
    this.showPage(1);
  }

  showPage(page: number): void {
    this.state.page.set(page);
    this.syncUrl();
  }

  retry(): void {
    this.coursesData.reload();
  }

  /** Replaces the history entry, whose state keeps the way back to the report. */
  private syncUrl(): void {
    const unless = <T>(value: T, standard: T) =>
      value === standard ? null : value;
    const queryParams: Params = {
      filter: unless(this.state.filter(), 'all'),
      sort: unless(this.state.sort(), DEFAULT_SORT),
      page: unless(this.state.page(), 1),
      size: unless(this.state.pageSize(), PAGE_SIZE),
    };
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      replaceUrl: true,
      state: this.origin.state,
    });
  }
}
