import { computed, effect, inject, Injectable, untracked } from '@angular/core';
import { Router } from '@angular/router';
import {
  learningPathEndpoints,
  type LearningPathSummary,
} from '@lms/contracts';
import { serverData } from '../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../core/http/endpoint-client';

/** A row of the list: what to print and where it leads. */
export interface PathRow {
  readonly id: number;
  readonly name: string;
  readonly note: string;
  readonly link: readonly (string | number)[];
}

const toRow = (path: LearningPathSummary): PathRow => ({
  id: path.pathId,
  name: path.name,
  note: [
    `${path.requiredDone}/${path.requiredTotal} khóa bắt buộc`,
    path.state === 'completed'
      ? 'Đã hoàn thành'
      : path.currentStageName && `Chặng hiện tại: ${path.currentStageName}`,
    path.audience,
  ]
    .filter(Boolean)
    .join(' · '),
  link: ['/paths', path.pathId],
});

/** "Lộ trình học": the paths the learner's unit published. A single one opens straight away. */
@Injectable()
export class PathsStore {
  private readonly client = inject(EndpointClient);
  private readonly router = inject(Router);

  private readonly data = serverData(() =>
    this.client.call(learningPathEndpoints.paths),
  );

  private readonly onlyPathId = computed(() => {
    const paths = this.data.value();
    return paths?.length === 1 ? paths[0].pathId : undefined;
  });

  readonly rows$ = computed(() => (this.data.value() ?? []).map(toRow));
  readonly isEmpty$ = computed(() => this.data.value()?.length === 0);
  /** Stays true while the only path opens, so the list never flashes. */
  readonly isLoading$ = computed(
    () => this.data.isLoading() || this.onlyPathId() !== undefined,
  );
  readonly error$ = this.data.error;

  constructor() {
    // The router is imperative: nothing else can turn "one path" into a navigation. The URL is replaced so that
    // Back leaves the paths instead of returning here.
    effect(() => {
      const id = this.onlyPathId();
      if (id === undefined) return;
      untracked(
        () => void this.router.navigate(['/paths', id], { replaceUrl: true }),
      );
    });
  }

  retry(): void {
    this.data.reload();
  }
}
