import { computed, Injectable, signal } from '@angular/core';
import type {
  FlowModel,
  Roleplay,
  RoleplayAnswer,
  RoleplayAnswerBody,
  RoleplayPlay,
} from '@lms/contracts';
import { of, type Observable } from 'rxjs';
import type { RoleplayGrader } from '../../../../../../shared/flow/flow-roleplay/roleplay-grader';
import { emptyFlow } from '../../../../../../shared/flow/flow-support';
import { roleplayProblems } from '../../../roleplay-problems';

export type RoleplayPreviewMode = 'watch' | 'play';

/**
 * "Xem thử" of a Kịch bản as it stands in the form. It grades from the answers the author wrote, so
 * nothing is sent or stored: no answer, no progress, no XP.
 */
@Injectable()
export class RoleplayPreviewStore implements RoleplayGrader {
  private readonly state = {
    flow: signal<FlowModel>(emptyFlow()),
    roleplay: signal<Roleplay | null>(null),
    mode: signal<RoleplayPreviewMode>('play'),
    reviewAt: signal<number | null>(null),
    /** The decisions answered right since the preview opened. */
    solved: signal<ReadonlySet<string>>(new Set()),
  };

  readonly flow$ = this.state.flow.asReadonly();
  readonly mode$ = this.state.mode.asReadonly();
  readonly reviewStep$ = this.state.reviewAt.asReadonly();

  /** What stops it from being played: the same list that stops publishing. */
  readonly problems$ = computed(() => {
    const roleplay = this.state.roleplay();
    return roleplay
      ? roleplayProblems(this.state.flow(), roleplay).map(
          ({ message }) => message.charAt(0).toUpperCase() + message.slice(1),
        )
      : [];
  });

  /** The questions as a learner gets them, without the answers. */
  readonly play$ = computed((): RoleplayPlay | null => {
    const roleplay = this.state.roleplay();
    if (!roleplay?.role || this.problems$().length) return null;
    return {
      role: roleplay.role,
      context: roleplay.context,
      decisions: roleplay.decisions.map((decision) => ({
        ...decision,
        options: decision.options.map(({ id, label, target }) => ({
          id,
          label,
          target,
        })),
      })),
    };
  });

  // ---- setters ----

  setScript(flow: FlowModel, roleplay: Roleplay): void {
    this.state.flow.set(flow);
    this.state.roleplay.set(roleplay);
  }

  setMode(mode: RoleplayPreviewMode): void {
    this.state.mode.set(mode);
  }

  setReviewAt(step: number | null): void {
    this.state.reviewAt.set(step);
  }

  addSolved(decisionId: string): void {
    this.state.solved.update((solved) => new Set([...solved, decisionId]));
  }

  // ---- commands ----

  switchTo(mode: RoleplayPreviewMode): void {
    this.setReviewAt(null);
    this.setMode(mode);
  }

  reviewStep(step: number): void {
    this.setReviewAt(step);
    this.setMode('watch');
  }

  answer(body: RoleplayAnswerBody): Observable<RoleplayAnswer> {
    const decisions = this.state.roleplay()?.decisions ?? [];
    const option = decisions
      .find((d) => d.id === body.decisionId)
      ?.options.find((o) => o.id === body.optionId);
    // The screen only offers options of the Kịch bản it was given.
    if (!option) throw new Error(`No option ${body.optionId} in the preview`);
    const { right, consequence, why } = option;
    if (right) this.addSolved(body.decisionId);
    const finished = decisions.every((d) => this.state.solved().has(d.id));
    return of({ right, consequence, why, finished });
  }
}
