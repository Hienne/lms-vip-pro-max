import {
  inject,
  Injectable,
  linkedSignal,
  signal,
  type WritableSignal,
} from '@angular/core';
import {
  roleplayEndpoints,
  type LessonBlock,
  type RoleplayAnswerBody,
} from '@lms/contracts';
import { tap } from 'rxjs';
import { serverData } from '../../../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../../../core/http/endpoint-client';
import type { RoleplayGrader } from '../../../../../../shared/flow/flow-roleplay/roleplay-grader';

export type FlowBlockMode = 'watch' | 'play';

interface Place {
  readonly lessonId: number;
  readonly blockId: number;
}

/** Which mode a Mô phỏng luồng block is in, its Nhập vai questions, and the server as the grader. */
@Injectable()
export class FlowBlockStore implements RoleplayGrader {
  private readonly client = inject(EndpointClient);

  private readonly state: {
    readonly place: WritableSignal<Place | undefined>;
    readonly mode: WritableSignal<FlowBlockMode>;
    readonly reviewAt: WritableSignal<number | null>;
    readonly finishes: WritableSignal<number>;
  } = {
    place: signal<Place | undefined>(undefined, {
      equal: (a, b) => a?.blockId === b?.blockId && a?.lessonId === b?.lessonId,
    }),
    /** Every block opens on "Xem luồng". */
    mode: linkedSignal<Place | undefined, FlowBlockMode>({
      source: () => this.state.place(),
      computation: () => 'watch',
    }),
    /** The step "Xem luồng" opens on after a run; the switch itself never asks for one. */
    reviewAt: signal(null),
    /** Goes up with each answer after which the server counts every decision as solved. */
    finishes: signal(0),
  };

  private readonly playData = serverData(
    (params: Place) => this.client.call(roleplayEndpoints.play, { params }),
    {
      params: () =>
        this.state.mode() === 'play' ? this.state.place() : undefined,
    },
  );

  readonly mode$ = this.state.mode.asReadonly();
  readonly reviewStep$ = this.state.reviewAt.asReadonly();
  readonly finishes$ = this.state.finishes.asReadonly();
  readonly play$ = this.playData.value;
  readonly playError$ = this.playData.error;

  setPlace(place: Place): void {
    this.state.place.set(place);
  }

  setMode(mode: FlowBlockMode): void {
    this.state.mode.set(mode);
  }

  setReviewAt(step: number | null): void {
    this.state.reviewAt.set(step);
  }

  countFinish(): void {
    this.state.finishes.update((n) => n + 1);
  }

  /** The switch above the block; leaving Nhập vai ends the run. */
  switchTo(mode: FlowBlockMode): void {
    this.setReviewAt(null);
    this.setMode(mode);
  }

  /** From the end of a run to one of its steps in "Xem luồng". */
  reviewStep(step: number): void {
    this.setReviewAt(step);
    this.setMode('watch');
  }

  load(block: Pick<LessonBlock, 'id' | 'lessonId'>): void {
    if (block.id !== this.state.place()?.blockId) this.setReviewAt(null);
    this.setPlace({ lessonId: block.lessonId, blockId: block.id });
  }

  retryPlay(): void {
    this.playData.reload();
  }

  answer(body: RoleplayAnswerBody) {
    // Only a block on screen can be answered, so its place is known.
    const params = this.state.place() as Place;
    return this.client.call(roleplayEndpoints.answer, { params, body }).pipe(
      tap(({ finished }) => {
        if (finished) this.countFinish();
      }),
    );
  }
}
