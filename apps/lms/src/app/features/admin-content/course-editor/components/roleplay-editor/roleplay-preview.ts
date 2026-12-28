import { Component, effect, inject, input, untracked } from '@angular/core';
import type { FlowModel, Roleplay } from '@lms/contracts';
import { Alert, Segmented } from '@lms/ui';
import { FlowPlayer } from '../../../../../shared/flow/flow-player/flow-player';
import { FlowRoleplay } from '../../../../../shared/flow/flow-roleplay/flow-roleplay';
import { ROLEPLAY_GRADER } from '../../../../../shared/flow/flow-roleplay/roleplay-grader';
import { RoleplayPreviewStore } from './data-access/roleplay-preview.store';

/** "Xem thử": the learner's Nhập vai screen over the unsaved Kịch bản, or what it still misses. */
@Component({
  selector: 'app-roleplay-preview',
  imports: [Alert, FlowPlayer, FlowRoleplay, Segmented],
  providers: [
    RoleplayPreviewStore,
    { provide: ROLEPLAY_GRADER, useExisting: RoleplayPreviewStore },
  ],
  templateUrl: './roleplay-preview.html',
  styleUrl: './roleplay-preview.scss',
})
export class RoleplayPreview {
  readonly flow = input.required<FlowModel>();
  readonly roleplay = input.required<Roleplay>();

  protected readonly store = inject(RoleplayPreviewStore);
  protected readonly modes = [
    { value: 'watch' as const, label: 'Xem luồng' },
    { value: 'play' as const, label: 'Nhập vai' },
  ];

  constructor() {
    effect(() => {
      const flow = this.flow();
      const roleplay = this.roleplay();
      untracked(() => this.store.setScript(flow, roleplay));
    });
  }
}
