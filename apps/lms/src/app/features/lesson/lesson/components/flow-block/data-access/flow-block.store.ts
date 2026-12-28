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
  } = {
    place: signal<Place | undefined>(undefined, {
      equal: (a, b) => a?.blockId === b?.blockId && a?.lessonId === b?.lessonId,
    }),
    /** Every block opens on "Xem luồng". */
    mode: linkedSignal<Place | undefined, FlowBlockMode>({
      source: () => this.state.place(),
      computation: () => 'watch',
    }),
  };

  private readonly playData = serverData(
    (params: Place) => this.client.call(roleplayEndpoints.play, { params }),
    {
      params: () =>
        this.state.mode() === 'play' ? this.state.place() : undefined,
    },
  );

  readonly mode$ = this.state.mode.asReadonly();
  readonly play$ = this.playData.value;
  readonly playError$ = this.playData.error;

  setPlace(place: Place): void {
    this.state.place.set(place);
  }

  setMode(mode: FlowBlockMode): void {
    this.state.mode.set(mode);
  }

  load(block: Pick<LessonBlock, 'id' | 'lessonId'>): void {
    this.setPlace({ lessonId: block.lessonId, blockId: block.id });
  }

  retryPlay(): void {
    this.playData.reload();
  }

  answer(body: RoleplayAnswerBody) {
    // Only a block on screen can be answered, so its place is known.
    const params = this.state.place() as Place;
    return this.client.call(roleplayEndpoints.answer, { params, body });
  }
}
