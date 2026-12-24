import { computed, inject, Injectable, linkedSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  pathAdminEndpoints,
  type ManagedPath,
  type SavePathCommand,
} from '@lms/contracts';
import { map } from 'rxjs';
import { serverData } from '../../../../core/data-access/server-data';
import { serverMutation } from '../../../../core/data-access/server-mutation';
import { EndpointClient } from '../../../../core/http/endpoint-client';

/** One path in its editor: read, saved as a whole, and read again after a version conflict. */
@Injectable()
export class PathEditorStore {
  private readonly client = inject(EndpointClient);
  private readonly route = inject(ActivatedRoute);

  private readonly pathId = toSignal(
    this.route.paramMap.pipe(
      map((params) => {
        const id = Number(params.get('id'));
        return Number.isInteger(id) && id > 0 ? id : undefined;
      }),
    ),
    { initialValue: undefined },
  );

  private readonly data = serverData(
    (pathId: number) =>
      this.client.call(pathAdminEndpoints.path, { params: { pathId } }),
    { params: () => this.pathId() },
  );

  private readonly state = {
    /** The server's last word on the path: what was read, then the answer to each save. */
    path: linkedSignal<ManagedPath | undefined>(() => this.data.value()),
  };

  private readonly saveMutation = serverMutation(
    ({ pathId, command }: { pathId: number; command: SavePathCommand }) =>
      this.client.call(pathAdminEndpoints.save, {
        params: { pathId },
        body: command,
      }),
    {
      errors: 'alert',
      success: () => 'Đã lưu nháp',
      onSuccess: (path) => this.setPath(path),
    },
  );

  readonly path$ = this.state.path.asReadonly();
  readonly isEditable$ = computed(() => this.path$()?.status === 'draft');
  readonly loadError$ = this.data.error;
  readonly isNotFound$ = computed(
    () =>
      this.pathId() === undefined ||
      this.loadError$()?.messageCode === 'LEARNING-NOT_FOUND',
  );
  readonly isSaving$ = this.saveMutation.isPending;
  readonly saveError$ = this.saveMutation.error;
  /** Someone else saved the path since it was read. */
  readonly isStale$ = computed(
    () => this.saveError$()?.messageCode === 'LEARNING-CONFLICT',
  );

  private setPath(path: ManagedPath): void {
    this.state.path.set(path);
  }

  save(fields: Omit<SavePathCommand, 'expectedVersion'>): void {
    const path = this.path$();
    if (!path || this.isSaving$()) return;
    this.saveMutation.run({
      pathId: path.pathId,
      command: { expectedVersion: path.rowVersion, ...fields },
    });
  }

  /** Reads the path again; the form follows it and drops what was not saved. */
  reload(): void {
    this.saveMutation.reset();
    this.data.reload();
  }
}
