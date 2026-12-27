import { computed, inject, Injectable, signal } from '@angular/core';
import { pathAdminEndpoints } from '@lms/contracts';
import { serverData } from '../../../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../../../core/http/endpoint-client';
import { PathLearnersStore } from '../../../data-access/learners.store';

export const CANDIDATES_PAGE_SIZE = 10;

/** The search for people the path can be given to; the server decides who they are. */
@Injectable()
export class CandidatesStore {
  private readonly client = inject(EndpointClient);
  private readonly learners = inject(PathLearnersStore);

  private readonly state = {
    query: signal(''),
    /** One-based, as the page controls count. */
    page: signal(1),
  };

  private readonly data = serverData(
    (query: { pathId: number; q: string; page: number }) =>
      this.client.call(pathAdminEndpoints.learners, {
        params: { pathId: query.pathId },
        query: {
          assignable: true,
          q: query.q || undefined,
          page: query.page - 1,
          size: CANDIDATES_PAGE_SIZE,
        },
      }),
    {
      params: () => {
        const pathId = this.learners.pathId$();
        return pathId === undefined
          ? undefined
          : { pathId, q: this.state.query(), page: this.state.page() };
      },
    },
  );

  readonly query$ = this.state.query.asReadonly();
  readonly page$ = this.state.page.asReadonly();
  readonly people$ = computed(() => this.data.value()?.items ?? []);
  readonly total$ = computed(() => this.data.value()?.totalElements ?? 0);
  readonly isLoading$ = this.data.isLoading;
  readonly error$ = this.data.error;

  private setQuery(query: string): void {
    this.state.query.set(query);
  }

  private setPage(page: number): void {
    this.state.page.set(page);
  }

  search(query: string): void {
    this.setQuery(query.trim().slice(0, 100));
    this.setPage(1);
  }

  goToPage(page: number): void {
    this.setPage(page);
  }

  retry(): void {
    this.data.reload();
  }
}
