import {
  afterRenderEffect,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import type { FlowModel } from '@lms/contracts';
import { Button, Card, Icon } from '@lms/ui';
import { FlowCanvas } from '../flow-canvas/flow-canvas';
import { FlowPlayerBar } from '../flow-player-bar/flow-player-bar';
import { FlowPlayerStore } from './data-access/flow-player.store';

/**
 * Plays a Mô phỏng luồng back: the 3D scene with the player bar under it and the step list beside it
 * (under it on narrow screens). Without WebGL the numbered list stands in for the scene. The step list
 * is the accessible content; the canvas is `aria-hidden`.
 */
@Component({
  selector: 'app-flow-player',
  imports: [FlowCanvas, FlowPlayerBar, Button, Card, Icon],
  providers: [FlowPlayerStore],
  templateUrl: './flow-player.html',
  styleUrl: './flow-player.scss',
})
export class FlowPlayer {
  readonly flow = input.required<FlowModel>();
  /** Opens on this step, with focus on it; `null` starts as usual. */
  readonly startAt = input<number | null>(null);

  protected readonly store = inject(FlowPlayerStore);
  private readonly canvas = viewChild(FlowCanvas);
  private readonly items = viewChildren<string, ElementRef<HTMLElement>>(
    'item',
    { read: ElementRef },
  );

  constructor() {
    // The document is an input; the store owns playback over it.
    effect(() => {
      const flow = this.flow();
      untracked(() => this.store.setFlow(flow));
    });
    afterRenderEffect(() => {
      const at = this.startAt();
      if (at === null) return;
      untracked(() => {
        this.store.seek(at);
        this.items()[at]?.nativeElement.focus();
      });
    });
  }

  protected reframe(): void {
    this.canvas()?.fit();
  }
}
