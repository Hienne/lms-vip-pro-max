import {
  computed,
  inject,
  Injectable,
  linkedSignal,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  learnerProfileEndpoints as api,
  type LearnerProfileAttempt,
} from '@lms/contracts';
import { map } from 'rxjs';
import { serverData } from '../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../core/http/endpoint-client';
import { lastPage } from './last-page';

export interface ProfileAttemptRow extends LearnerProfileAttempt {
  readonly id: number;
}

/** The exam attempts of the person whose Hồ sơ học tập is open, newest first as the server sends them. */
@Injectable()
export class ProfileAttemptsStore {
  private readonly client = inject(EndpointClient);
  private readonly userId = toSignal(
    inject(ActivatedRoute).paramMap.pipe(
      map((params) => params.get('userId') ?? ''),
    ),
    { requireSync: true },
  );

  private readonly state = {
    page: linkedSignal({ source: this.userId, computation: () => 1 }),
    pageSize: signal(20),
  };

  private readonly query = computed(() => ({
    page: this.state.page() - 1,
    size: this.state.pageSize(),
  }));

  private readonly attemptsData = serverData(
    ({
      userId,
      query,
    }: {
      userId: string;
      query: { page: number; size: number };
    }) => this.client.call(api.attempts, { params: { userId }, query }),
    { params: () => ({ userId: this.userId(), query: this.query() }) },
  );

  private readonly shown = lastPage<LearnerProfileAttempt>(this.userId, () =>
    this.attemptsData.value(),
  );

  readonly page$ = this.state.page.asReadonly();
  readonly pageSize$ = this.state.pageSize.asReadonly();
  readonly rows$ = computed((): readonly ProfileAttemptRow[] =>
    (this.shown()?.items ?? []).map((attempt) => ({
      ...attempt,
      id: attempt.attemptId,
    })),
  );
  readonly total$ = computed(() => this.shown()?.totalElements ?? 0);
  readonly isLoading$ = computed(
    () => this.attemptsData.isLoading() && !this.shown(),
  );
  readonly error$ = this.attemptsData.error;

  // Setters: the only writers of state
  private setPage(page: number): void {
    this.state.page.set(page);
  }
  private setPageSize(size: number): void {
    this.state.pageSize.set(size);
  }

  // Commands
  showPage(page: number): void {
    this.setPage(page);
  }

  changePageSize(size: number): void {
    this.setPageSize(size);
    this.showPage(1);
  }

  retry(): void {
    this.attemptsData.reload();
  }
}
