import {
  Component,
  effect,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';
import type { FlowModel, LessonBlock } from '@lms/contracts';
import { ErrorState, Segmented, Skeleton } from '@lms/ui';
import { FlowPlayer } from '../../../../../shared/flow/flow-player/flow-player';
import { FlowRoleplay } from '../../../../../shared/flow/flow-roleplay/flow-roleplay';
import { ROLEPLAY_GRADER } from '../../../../../shared/flow/flow-roleplay/roleplay-grader';
import { FlowBlockStore } from './data-access/flow-block.store';

/**
 * A `flow` block in the lesson: the Mô phỏng luồng played back step by step and, when the author
 * wrote a Kịch bản, a switch to Nhập vai. Leaving Nhập vai ends the run.
 */
@Component({
  selector: 'app-flow-block',
  imports: [ErrorState, FlowPlayer, FlowRoleplay, Segmented, Skeleton],
  providers: [
    FlowBlockStore,
    { provide: ROLEPLAY_GRADER, useExisting: FlowBlockStore },
  ],
  templateUrl: './flow-block.html',
  styleUrl: './flow-block.scss',
})
export class FlowBlock {
  readonly block = input.required<LessonBlock>();
  readonly flow = input.required<FlowModel>();
  /** The server counts every decision of the Kịch bản as solved, again on each replay. */
  readonly finished = output<void>();

  protected readonly store = inject(FlowBlockStore);
  protected readonly modes = [
    { value: 'watch' as const, label: 'Xem luồng' },
    { value: 'play' as const, label: 'Nhập vai' },
  ];

  constructor() {
    effect(() => {
      const block = this.block();
      untracked(() => this.store.load(block));
    });
    effect(() => {
      if (this.store.finishes$()) untracked(() => this.finished.emit());
    });
  }
}
