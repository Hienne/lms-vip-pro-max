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
  pathAdminEndpoints,
  PathLearnerStateSchema,
  type Page,
  type PathLearner,
  type PathLearnerState,
} from '@lms/contracts';
import { PAGE_SIZE_OPTIONS } from '@lms/ui';
import { map } from 'rxjs';
import { invalidation } from '../../../../core/data-access/invalidation';
import { serverData } from '../../../../core/data-access/server-data';
import { serverMutation } from '../../../../core/data-access/server-mutation';
import { EndpointClient } from '../../../../core/http/endpoint-client';

const PAGE_SIZE = 20;

export type LearnerStateFilter = 'all' | PathLearnerState;

interface LearnerFilters {
  readonly q: string;
  readonly state: LearnerStateFilter;
  readonly overdueOnly: boolean;
}

const NO_FILTERS: LearnerFilters = { q: '', state: 'all', overdueOnly: false };

const stateFrom = (value: unknown): LearnerStateFilter => {
  const state = PathLearnerStateSchema.safeParse(value);
  return state.success ? state.data : 'all';
};

const pageSizeFrom = (value: unknown): number => {
  const size = Number(value);
  return PAGE_SIZE_OPTIONS.includes(size) ? size : PAGE_SIZE;
};

const pageFrom = (value: unknown): number => {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 ? page : 1;
};

/** The choices a shared or reloaded URL carries; an unknown value is dropped, not an error. */
const filtersFrom = (params: Params): LearnerFilters => ({
  q: typeof params['q'] === 'string' ? params['q'].slice(0, 100) : '',
  state: stateFrom(params['state']),
  overdueOnly: params['overdue'] === 'true',
});

/** The people of one path: who is where, given the path or taken off it. The server decides every figure. */
@Injectable()
export class PathLearnersStore {
  private readonly client = inject(EndpointClient);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly initial = this.route.snapshot.queryParams;

  private readonly state = {
    filters: signal<LearnerFilters>(filtersFrom(this.initial)),
    /** One-based, as the page controls count. */
    page: signal(pageFrom(this.initial['page'])),
    pageSize: signal(pageSizeFrom(this.initial['size'])),
    giving: signal(false),
    withdrawing: signal<PathLearner | undefined>(undefined),
    /** The last page the server sent: the table stays while the next one loads. */
    shown: linkedSignal<
      Page<PathLearner> | undefined,
      Page<PathLearner> | undefined
    >({
      source: (): Page<PathLearner> | undefined => this.learnersData.value(),
      computation: (next, previous) => next ?? previous?.value,
    }),
  };

  private readonly pathId = toSignal(
    this.route.paramMap.pipe(
      map((params) => {
        const id = Number(params.get('id'));
        return Number.isInteger(id) && id > 0 ? id : undefined;
      }),
    ),
    { initialValue: undefined },
  );

  private readonly changes = invalidation();

  private readonly pathData = serverData(
    (pathId: number) =>
      this.client.call(pathAdminEndpoints.path, { params: { pathId } }),
    { params: () => this.pathId() },
  );

  private readonly learnersData = serverData(
    ({ pathId, q, state, overdueOnly, page, size }: LearnersQuery) =>
      this.client.call(pathAdminEndpoints.learners, {
        params: { pathId },
        query: {
          page: page - 1,
          size,
          ...(q ? { q } : {}),
          ...(state !== 'all' ? { state } : {}),
          ...(overdueOnly ? { overdue: true } : {}),
        },
      }),
    {
      params: (): LearnersQuery | undefined => {
        const pathId = this.pathId();
        return pathId === undefined
          ? undefined
          : {
              pathId,
              ...this.state.filters(),
              page: this.state.page(),
              size: this.state.pageSize(),
            };
      },
      reloadOn: this.changes,
    },
  );

  private readonly giveMutation = serverMutation(
    (command: { pathId: number; userIds: string[] }) =>
      this.client.call(pathAdminEndpoints.give, {
        params: { pathId: command.pathId },
        body: { userIds: command.userIds },
      }),
    {
      errors: 'alert',
      success: (_, { given }) =>
        given
          ? `Đã giao lộ trình cho ${given} người`
          : 'Những người này đang theo lộ trình rồi',
      onSuccess: () => this.setGiving(false),
      invalidates: this.changes,
    },
  );

  private readonly withdrawMutation = serverMutation(
    (command: { pathId: number; userId: string; reason: string }) =>
      this.client.call(pathAdminEndpoints.withdraw, {
        params: { pathId: command.pathId, userId: command.userId },
        body: { reason: command.reason },
      }),
    {
      errors: 'alert',
      success: () => 'Đã thu hồi lộ trình',
      onSuccess: () => this.setWithdrawing(undefined),
      invalidates: this.changes,
    },
  );

  readonly filters$ = this.state.filters.asReadonly();
  readonly page$ = this.state.page.asReadonly();
  readonly pageSize$ = this.state.pageSize.asReadonly();
  readonly giving$ = this.state.giving.asReadonly();
  readonly withdrawing$ = this.state.withdrawing.asReadonly();

  readonly pathId$ = this.pathId;
  readonly path$ = this.pathData.value;
  readonly loadError$ = this.pathData.error;
  readonly isNotFound$ = computed(
    () =>
      this.pathId() === undefined ||
      this.loadError$()?.messageCode === 'LEARNING-NOT_FOUND',
  );
  readonly canGive$ = computed(() => this.path$()?.status === 'published');
  readonly isDraft$ = computed(() => this.path$()?.status === 'draft');

  readonly rows$ = computed(() =>
    (this.state.shown()?.items ?? []).map((row) => ({
      ...row,
      id: row.userId,
      progress: `${row.requiredDone}/${row.requiredTotal} khóa bắt buộc`,
    })),
  );
  readonly total$ = computed(() => this.state.shown()?.totalElements ?? 0);
  readonly isListLoading$ = computed(
    () => this.learnersData.isLoading() && this.state.shown() === undefined,
  );
  readonly listError$ = this.learnersData.error;
  readonly hasFilters$ = computed(() => {
    const { q, state, overdueOnly } = this.state.filters();
    return q !== '' || state !== 'all' || overdueOnly;
  });

  readonly isGiving$ = this.giveMutation.isPending;
  readonly giveError$ = this.giveMutation.error;
  readonly isWithdrawing$ = this.withdrawMutation.isPending;
  readonly withdrawError$ = this.withdrawMutation.error;

  private setFilters(filters: LearnerFilters): void {
    this.state.filters.set(filters);
  }

  private setPage(page: number): void {
    this.state.page.set(page);
  }

  private setPageSize(size: number): void {
    this.state.pageSize.set(size);
  }

  private setGiving(giving: boolean): void {
    this.state.giving.set(giving);
  }

  private setWithdrawing(learner: PathLearner | undefined): void {
    this.state.withdrawing.set(learner);
  }

  search(q: string): void {
    this.filter({ q: q.trim().slice(0, 100) });
  }

  filterState(value: string): void {
    this.filter({ state: stateFrom(value) });
  }

  filterOverdue(overdueOnly: boolean): void {
    this.filter({ overdueOnly });
  }

  clearFilters(): void {
    this.filter(NO_FILTERS);
  }

  goToPage(page: number): void {
    this.setPage(page);
    this.syncUrl();
  }

  changePageSize(size: number): void {
    this.setPageSize(pageSizeFrom(size));
    this.goToPage(1);
  }

  startGive(): void {
    this.giveMutation.reset();
    this.setGiving(true);
  }

  cancelGive(): void {
    this.setGiving(false);
  }

  give(userIds: string[]): void {
    const pathId = this.pathId();
    if (pathId === undefined || this.isGiving$()) return;
    this.giveMutation.run({ pathId, userIds });
  }

  startWithdraw(learner: PathLearner): void {
    this.withdrawMutation.reset();
    this.setWithdrawing(learner);
  }

  /** After a refusal the list is read again: the person may have left or been withdrawn meanwhile. */
  cancelWithdraw(): void {
    this.setWithdrawing(undefined);
    if (this.withdrawError$()) this.learnersData.reload();
  }

  withdraw(reason: string): void {
    const pathId = this.pathId();
    const userId = this.state.withdrawing()?.userId;
    if (pathId === undefined || !userId || this.isWithdrawing$()) return;
    this.withdrawMutation.run({ pathId, userId, reason });
  }

  retry(): void {
    this.pathData.reload();
  }

  retryList(): void {
    this.learnersData.reload();
  }

  private filter(change: Partial<LearnerFilters>): void {
    this.setFilters({ ...this.state.filters(), ...change });
    this.goToPage(1);
  }

  /** Writes the choices to the query string without a history entry; defaults are left out. */
  private syncUrl(): void {
    const { q, state, overdueOnly } = this.state.filters();
    const page = this.state.page();
    const size = this.state.pageSize();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: q || null,
        state: state === 'all' ? null : state,
        overdue: overdueOnly ? 'true' : null,
        page: page > 1 ? page : null,
        size: size === PAGE_SIZE ? null : size,
      },
      replaceUrl: true,
    });
  }
}

interface LearnersQuery extends LearnerFilters {
  readonly pathId: number;
  readonly page: number;
  readonly size: number;
}
