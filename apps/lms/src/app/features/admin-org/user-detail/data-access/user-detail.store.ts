import { computed, inject, Injectable, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  identityEndpoints,
  learnerEndpoints,
  type XpAdjustmentResult,
} from '@lms/contracts';
import type { TabItem } from '@lms/ui';
import { map } from 'rxjs';
import { serverMutation } from '../../../../core/data-access/server-mutation';
import { serverData } from '../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../core/http/endpoint-client';
import { SessionStore } from '../../../../core/session/session.store';
import { scopeLabel } from '../../../../shared/status/scope-label';
import { UserEditorStore } from '../../data-access/user-editor.store';

export type UserDetailTab = 'info' | 'grants' | 'xp';

/**
 * The user page (the mockup's `userDetail`): one user from the backend with the tab being read.
 */
@Injectable()
export class UserDetailStore {
  private readonly client = inject(EndpointClient);
  private readonly route = inject(ActivatedRoute);
  private readonly editor = inject(UserEditorStore);
  private readonly session = inject(SessionStore);

  private readonly state = {
    tab: signal<UserDetailTab>('info'),
    lastAdjustment: signal<XpAdjustmentResult | undefined>(undefined),
  };

  private readonly userId = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('id') ?? undefined)),
  );

  /** The viewed user; the editor's token reloads it in place after an edit or a grant. */
  private readonly detailData = serverData(
    (userId: string) =>
      this.client.call(identityEndpoints.getUser, { params: { userId } }),
    { params: () => this.userId(), reloadOn: this.editor.changes },
  );

  /** A correction of the learner's XP; the server enforces who may and which values are valid. */
  private readonly adjustMutation = serverMutation(
    (input: { readonly amount: number; readonly reason: string }) =>
      this.client.call(learnerEndpoints.adjustXp, {
        body: { userId: this.userId() ?? '', ...input },
      }),
    {
      errors: 'alert',
      success: () => 'Đã ghi điều chỉnh XP',
      onSuccess: (result) => this.state.lastAdjustment.set(result),
    },
  );

  readonly tab$ = this.state.tab.asReadonly();
  readonly isAdjustingXp$ = this.adjustMutation.isPending;
  readonly adjustXpError$ = this.adjustMutation.error;
  readonly lastAdjustment$ = this.state.lastAdjustment.asReadonly();
  /** Display only: the XP tab is offered to global admins; the server decides every correction. */
  readonly canAdjustXp$ = computed(
    () => this.editor.me$()?.scopeSummary === 'global',
  );
  /** Display only: "Hồ sơ học tập" is a report, and the server decides who may be opened. */
  readonly canOpenReports$ = computed(() =>
    this.session.menus$().includes('REPORTING'),
  );
  readonly detail$ = this.detailData.value;
  readonly isLoading$ = this.detailData.isLoading;
  readonly loadError$ = this.detailData.error;

  readonly isSelf$ = computed(
    () => this.detail$()?.user.userId === this.editor.me$()?.userId,
  );

  /** One row per grant, with the scope worded and whether the caller may revoke it. */
  readonly grants$ = computed(() =>
    (this.detail$()?.roleGrants ?? []).map((grant) => ({
      ...grant,
      scopeText: scopeLabel(grant.scope, {
        orgName: grant.orgName,
        teamName: grant.teamName,
      }),
    })),
  );

  readonly tabs$ = computed((): readonly TabItem[] => [
    { id: 'info', label: 'Thông tin' },
    { id: 'grants', label: 'Vai trò & quyền', count: this.grants$().length },
    ...(this.canAdjustXp$() ? [{ id: 'xp', label: 'Điều chỉnh XP' }] : []),
  ]);

  // Setters: the only writers of state
  private setTab(tab: UserDetailTab): void {
    this.state.tab.set(tab);
  }

  // Commands
  selectTab(tab: string): void {
    this.setTab(tab as UserDetailTab);
  }

  adjustXp(amount: number, reason: string): void {
    this.state.lastAdjustment.set(undefined);
    this.adjustMutation.run({ amount, reason });
  }

  retryLoad(): void {
    this.detailData.reload();
  }
}
