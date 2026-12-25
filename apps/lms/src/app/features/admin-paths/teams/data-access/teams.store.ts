import {
  computed,
  effect,
  inject,
  Injectable,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  pathAdminEndpoints,
  type CreatePathCommand,
  type TeamPath,
} from '@lms/contracts';
import { serverData } from '../../../../core/data-access/server-data';
import { serverMutation } from '../../../../core/data-access/server-mutation';
import { EndpointClient } from '../../../../core/http/endpoint-client';

/** "Lộ trình của nhóm": the Nhóm the caller manages and the state of each path. */
@Injectable()
export class PathTeamsStore {
  private readonly client = inject(EndpointClient);
  private readonly router = inject(Router);

  private readonly state = {
    /** The Nhóm the create form is open for. */
    creatingId: signal<number | undefined>(undefined),
  };

  private readonly data = serverData(() =>
    this.client.call(pathAdminEndpoints.teams),
  );

  private readonly createMutation = serverMutation(
    (command: CreatePathCommand) =>
      this.client.call(pathAdminEndpoints.create, { body: command }),
    {
      errors: 'alert',
      onSuccess: ({ pathId }) => {
        this.setCreatingId(undefined);
        void this.router.navigate(['/admin/paths', pathId]);
      },
    },
  );

  /** The path to open when it is the only thing the list could offer. */
  private readonly onlyPathId = computed(() => {
    const teams = this.data.value();
    const path = teams?.length === 1 ? teams[0].path : null;
    return path && path.status !== 'archived' ? path.pathId : undefined;
  });

  readonly teams$ = computed(() => this.data.value() ?? []);
  readonly isEmpty$ = computed(() => this.data.value()?.length === 0);
  /** The Nhóm by unit, in the server's order. The unit is named only when the caller manages Nhóm of several. */
  readonly units$ = computed(() => {
    const units = new Map<number, TeamPath[]>();
    for (const team of this.teams$()) {
      units.set(team.orgId, [...(units.get(team.orgId) ?? []), team]);
    }
    return Array.from(units, ([orgId, teams]) => ({
      orgId,
      title: units.size > 1 ? teams[0].orgName : 'Nhóm bạn quản lý',
      teams,
    }));
  });
  /** Stays true while the only path opens, so the list never flashes. */
  readonly isLoading$ = computed(
    () => this.data.isLoading() || this.onlyPathId() !== undefined,
  );
  readonly error$ = this.data.error;
  readonly creating$ = computed(() =>
    this.teams$().find((team) => team.teamId === this.state.creatingId()),
  );
  readonly isCreating$ = this.createMutation.isPending;
  readonly createError$ = this.createMutation.error;

  constructor() {
    // The router is imperative: nothing else can turn "one path" into a navigation. The URL is
    // replaced so that Back leaves the screen instead of returning here.
    effect(() => {
      const id = this.onlyPathId();
      if (id === undefined) return;
      untracked(
        () =>
          void this.router.navigate(['/admin/paths', id], { replaceUrl: true }),
      );
    });
  }

  private setCreatingId(teamId: number | undefined): void {
    this.state.creatingId.set(teamId);
  }

  startCreate(teamId: number): void {
    this.createMutation.reset();
    this.setCreatingId(teamId);
  }

  /** After a refusal the list is read again: someone else may have created the path. */
  cancelCreate(): void {
    this.setCreatingId(undefined);
    if (this.createError$()) this.data.reload();
  }

  create(name: string): void {
    const teamId = this.state.creatingId();
    if (teamId === undefined || this.isCreating$()) return;
    this.createMutation.run({ teamId, name, description: null });
  }

  retry(): void {
    this.data.reload();
  }
}
