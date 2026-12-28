import {
  afterRenderEffect,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';
import type { FlowModel, RoleplayPlay } from '@lms/contracts';
import { Alert, Button, Card, Icon, OptionCard, type IconName } from '@lms/ui';
import { FlowCanvas } from '../flow-canvas/flow-canvas';
import {
  FlowRoleplayStore,
  type RoleplayLogEntry,
} from './data-access/flow-roleplay.store';

const LOG_MARK: Record<
  RoleplayLogEntry['kind'],
  { readonly icon: IconName; readonly label: string }
> = {
  step: { icon: 'arrow-right', label: 'Bước' },
  situation: { icon: 'triangle-alert', label: 'Tình huống' },
  wrong: { icon: 'circle-x', label: 'Chưa đúng' },
  right: { icon: 'circle-check', label: 'Đúng' },
};

let nextId = 0;

/**
 * Nhập vai: the learner handles the flow as its Vai. The panel shows one moment of the run (the
 * context, a running step, a question, what an action caused, the end); the log keeps what happened
 * so far where there is no 3D; the scene shows it otherwise. Native controls only, so it plays by
 * keyboard: a click in the scene is a shortcut to an option. The host provides a `ROLEPLAY_GRADER`.
 */
@Component({
  selector: 'app-flow-roleplay',
  imports: [Alert, Button, Card, FlowCanvas, Icon, OptionCard],
  providers: [FlowRoleplayStore],
  templateUrl: './flow-roleplay.html',
  styleUrl: './flow-roleplay.scss',
})
export class FlowRoleplay {
  readonly flow = input.required<FlowModel>();
  readonly play = input.required<RoleplayPlay>();
  /** A step to look at again in "Xem luồng": its place in the flow. */
  readonly review = output<number>();

  protected readonly store = inject(FlowRoleplayStore);
  protected readonly logMark = LOG_MARK;
  protected readonly uid = `flow-roleplay-${nextId++}`;
  private readonly host =
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private shown: string | undefined;

  constructor() {
    effect(() => {
      const flow = this.flow();
      const play = this.play();
      untracked(() => this.store.load(flow, play));
    });
    // The new heading takes focus on each change, but never from something else on the page: a
    // running step may end while the learner is writing a note.
    afterRenderEffect(() => {
      const scene = this.store.scene$();
      const first = this.shown === undefined;
      if (scene === this.shown) return;
      this.shown = scene;
      const focused = document.activeElement;
      if (first || (focused !== document.body && !this.host.contains(focused)))
        return;
      this.host.querySelector<HTMLElement>('.flow-roleplay__heading')?.focus();
    });
  }
}
