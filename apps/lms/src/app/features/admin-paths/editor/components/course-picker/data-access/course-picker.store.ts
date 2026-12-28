import { computed, inject, Injectable, signal } from '@angular/core';
import { pathAdminEndpoints } from '@lms/contracts';
import { serverData } from '../../../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../../../core/http/endpoint-client';
import { PathEditorStore } from '../../../data-access/editor.store';

export const PICKER_PAGE_SIZE = 10;

/** The search for courses the Nhóm's path may use; the server decides which those are. */
@Injectable()
export class CoursePickerStore {
  private readonly client = inject(EndpointClient);
  private readonly editor = inject(PathEditorStore);

  private readonly state = {
    query: signal(''),
    /** One-based, as the page controls count. */
    page: signal(1),
  };

  private readonly data = serverData(
    (query: { teamId: number; q: string; page: number }) =>
      this.client.call(pathAdminEndpoints.courses, {
        query: {
          teamId: query.teamId,
          q: query.q || undefined,
          page: query.page - 1,
          size: PICKER_PAGE_SIZE,
        },
      }),
    {
      params: () => {
        const teamId = this.editor.path$()?.teamId;
        return teamId === undefined
          ? undefined
          : { teamId, q: this.state.query(), page: this.state.page() };
      },
    },
  );

  readonly query$ = this.state.query.asReadonly();
  readonly page$ = this.state.page.asReadonly();
  readonly courses$ = computed(() => this.data.value()?.items ?? []);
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
    this.setQuery(query.trim());
    this.setPage(1);
  }

  goToPage(page: number): void {
    this.setPage(page);
  }

  retry(): void {
    this.data.reload();
  }
}
