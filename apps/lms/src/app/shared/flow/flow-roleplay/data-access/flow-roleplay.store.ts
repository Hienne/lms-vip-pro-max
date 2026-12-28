import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  signal,
} from '@angular/core';
import type {
  FlowModel,
  FlowStep,
  RoleplayAnswer,
  RoleplayAnswerBody,
  RoleplayPlay,
} from '@lms/contracts';
import { serverMutation } from '../../../../core/data-access/server-mutation';
import {
  emptyFlow,
  FLOW_REDUCED_MOTION,
  FLOW_WEBGL,
  stepRouteShort,
} from '../../flow-support';
import { ROLEPLAY_GRADER } from '../roleplay-grader';

/** How long a step of the flow stays on screen before the next one. */
export const ROLEPLAY_STEP_MS = 2800;

/**
 * One run of Nhập vai:
 * `intro → running → asking → (wrong → asking)* → right → running … → done`.
 */
export type RoleplayPhase =
  | 'intro'
  | 'running'
  | 'asking'
  | 'wrong'
  | 'right'
  | 'done';

export interface RoleplayLogEntry {
  readonly id: number;
  readonly kind: 'step' | 'situation' | 'wrong' | 'right';
  readonly title: string;
  readonly text: string;
}

/** One action of the decision on screen. */
export interface RoleplayOptionRow {
  readonly id: string;
  readonly label: string;
  /** "Gửi tới Sổ cái", "Tự xử lý", or "Đã thử". */
  readonly tag: string;
  readonly tried: boolean;
}

/** An action the learner took and what came of it. */
export interface RoleplayOutcome {
  readonly label: string;
  readonly target: string | null;
  readonly answer: RoleplayAnswer;
}

const EMPTY_PLAY: RoleplayPlay = { role: '', context: '', decisions: [] };

/**
 * A run of Nhập vai over one Mô phỏng luồng. It owns where the learner is and what was tried; the
 * grader says what an action causes. The flow stops only at the steps that carry a decision.
 */
@Injectable()
export class FlowRoleplayStore {
  private readonly state = {
    flow: signal<FlowModel>(emptyFlow()),
    play: signal<RoleplayPlay>(EMPTY_PLAY),
    phase: signal<RoleplayPhase>('intro'),
    index: signal(0),
    selectedId: signal<string | null>(null),
    /** The wrong options of the decision on screen. */
    tried: signal<readonly string[]>([]),
    outcome: signal<RoleplayOutcome | null>(null),
    /** Per decision of this run: whether the first action was right. */
    firstRight: signal<Readonly<Record<string, boolean>>>({}),
    log: signal<readonly RoleplayLogEntry[]>([]),
    /** The Đối tượng clicked when several actions go to it: only those are listed. */
    narrowedTo: signal<string | null>(null),
    sceneFailed: signal(false),
  };

  private readonly grader = inject(ROLEPLAY_GRADER);
  private readonly reducedMotion = inject(FLOW_REDUCED_MOTION);
  private readonly webgl = inject(FLOW_WEBGL);
  private timer: ReturnType<typeof setTimeout> | undefined;

  private readonly answerMutation = serverMutation(
    (body: RoleplayAnswerBody) => this.grader.answer(body),
    { errors: 'alert', onSuccess: (answer) => this.settle(answer) },
  );

  readonly flow$ = this.state.flow.asReadonly();
  readonly phase$ = this.state.phase.asReadonly();
  readonly context$ = computed(() => this.state.play().context);
  readonly selectedId$ = this.state.selectedId.asReadonly();
  readonly outcome$ = this.state.outcome.asReadonly();
  readonly log$ = this.state.log.asReadonly();
  readonly isAnswering$ = this.answerMutation.isPending;
  readonly answerError$ = this.answerMutation.error;
  readonly reducedMotion$ = computed(() => this.reducedMotion);

  readonly roleName$ = computed(() => this.nameOf(this.state.play().role));
  readonly total$ = computed(() => this.state.play().decisions.length);
  readonly step$ = computed(
    (): FlowStep | null => this.state.flow().steps[this.state.index()] ?? null,
  );
  readonly route$ = computed(() => {
    const step = this.step$();
    return step ? stepRouteShort(this.state.flow(), step) : '';
  });
  readonly decision$ = computed(
    () =>
      this.state.play().decisions.find((d) => d.step === this.step$()?.id) ??
      null,
  );
  readonly prompt$ = computed(
    () => this.decision$()?.prompt || 'Bạn làm gì tiếp?',
  );
  /** "2/3": the place of the decision on screen in the order of the flow. */
  readonly counter$ = computed(() => {
    const steps = this.state.flow().steps.slice(0, this.state.index() + 1);
    const asked = new Set(this.state.play().decisions.map((d) => d.step));
    return `${steps.filter((s) => asked.has(s.id)).length}/${this.total$()}`;
  });
  readonly showScene$ = computed(() => this.webgl && !this.state.sceneFailed());
  readonly roleId$ = computed(() => this.state.play().role);
  /** The Đối tượng of the scene, the Vai tagged as the learner's. */
  readonly objects$ = computed(() =>
    this.state
      .flow()
      .objects.map((o) =>
        o.id === this.roleId$() ? { ...o, name: `${o.name} (bạn)` } : o,
      ),
  );
  /** What moves in the scene: the running step, the action taken, or the step a Tình huống holds. */
  readonly active$ = computed((): FlowStep | null => {
    const step = this.step$();
    const outcome = this.state.outcome();
    switch (this.phase$()) {
      case 'running':
        return step;
      case 'wrong':
      case 'right':
        return outcome
          ? {
              id: `action-${this.state.log().length}`,
              from: this.roleId$(),
              to: outcome.target === this.roleId$() ? null : outcome.target,
              title: outcome.label,
              description: null,
            }
          : null;
      case 'asking':
        return step && this.decision$()?.situation
          ? { ...step, id: `held-${step.id}`, to: null }
          : null;
      default:
        return null;
    }
  });
  /** The receivers of the actions still open; clicking one selects it. */
  readonly pickable$ = computed((): readonly string[] => {
    if (this.phase$() !== 'asking') return [];
    const open = (this.decision$()?.options ?? []).filter(
      (o) => !this.state.tried().includes(o.id),
    );
    return [...new Set(open.map((o) => o.target ?? this.roleId$()))];
  });
  /** "2 việc với Sổ cái." while the list is narrowed to one receiver. */
  readonly narrowed$ = computed(() => {
    const id = this.state.narrowedTo();
    return id
      ? `${this.options$().length} việc với ${this.nameOf(id)}. Chọn một việc.`
      : null;
  });
  readonly options$ = computed((): readonly RoleplayOptionRow[] => {
    const narrowedTo = this.state.narrowedTo();
    const options = (this.decision$()?.options ?? []).filter(
      (o) => !narrowedTo || (o.target ?? this.roleId$()) === narrowedTo,
    );
    return options.map((option) => {
      const tried = this.state.tried().includes(option.id);
      return {
        id: option.id,
        label: option.label,
        tag: tried
          ? 'Đã thử'
          : option.target === null || option.target === this.state.play().role
            ? 'Tự xử lý'
            : `Gửi tới ${this.nameOf(option.target)}`,
        tried,
      };
    });
  });
  readonly canAnswer$ = computed(
    () => this.state.selectedId() !== null && !this.isAnswering$(),
  );
  readonly rightFirst$ = computed(
    () => Object.values(this.state.firstRight()).filter(Boolean).length,
  );
  /** The steps whose first action was wrong in this run, in the order of the flow. */
  readonly review$ = computed(() =>
    this.state.flow().steps.flatMap((step, index) => {
      const decision = this.state
        .play()
        .decisions.find((d) => d.step === step.id);
      return decision && this.state.firstRight()[decision.id] === false
        ? [{ index, label: `Bước ${index + 1}: ${step.title}` }]
        : [];
    }),
  );
  /** Changes whenever the panel shows something new to read; focus follows it. */
  readonly scene$ = computed(
    () =>
      `${this.phase$()}:${this.phase$() === 'running' ? '' : this.state.index()}`,
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clearTimer());
  }

  // ---- setters ----

  setFlow(flow: FlowModel): void {
    this.state.flow.set(flow);
  }

  setPlay(play: RoleplayPlay): void {
    this.state.play.set(play);
  }

  setPhase(phase: RoleplayPhase): void {
    this.state.phase.set(phase);
  }

  setIndex(index: number): void {
    this.state.index.set(index);
  }

  setSelectedId(id: string | null): void {
    this.state.selectedId.set(id);
  }

  setTried(tried: readonly string[]): void {
    this.state.tried.set(tried);
  }

  setOutcome(outcome: RoleplayOutcome | null): void {
    this.state.outcome.set(outcome);
  }

  setFirstRight(firstRight: Readonly<Record<string, boolean>>): void {
    this.state.firstRight.set(firstRight);
  }

  setLog(log: readonly RoleplayLogEntry[]): void {
    this.state.log.set(log);
  }

  setNarrowedTo(objectId: string | null): void {
    this.state.narrowedTo.set(objectId);
  }

  setSceneFailed(failed: boolean): void {
    this.state.sceneFailed.set(failed);
  }

  // ---- commands ----

  /** A click on a Đối tượng: selects its action, or narrows the list when several go there. */
  pick(objectId: string | null): void {
    if (!objectId || !this.pickable$().includes(objectId)) return;
    if (this.isAnswering$()) return;
    const open = (this.decision$()?.options ?? []).filter(
      (o) =>
        (o.target ?? this.roleId$()) === objectId &&
        !this.state.tried().includes(o.id),
    );
    this.setNarrowedTo(open.length > 1 ? objectId : null);
    this.setSelectedId(open.length === 1 ? open[0].id : null);
  }

  showAllOptions(): void {
    this.setNarrowedTo(null);
  }

  /** The scene could not start or was lost: the log takes its place. */
  sceneFailed(): void {
    this.setSceneFailed(true);
  }

  /**
   * Takes the flow and its Kịch bản. The lesson page reads its content again during study (a new
   * session, a returning tab), so only a real change ends the run in progress.
   */
  load(flow: FlowModel, play: RoleplayPlay): void {
    const now = [this.state.flow(), this.state.play()];
    if (JSON.stringify([flow, play]) === JSON.stringify(now)) return;
    this.clearTimer();
    this.setFlow(flow);
    this.setPlay(play);
    this.setPhase('intro');
  }

  /** "Bắt đầu" and "Chơi lại". */
  start(): void {
    this.setFirstRight({});
    this.setLog([]);
    this.enter(0);
  }

  /** "Bước tiếp", or the timer: from a step that just ran to the one after it. */
  next(): void {
    if (this.phase$() !== 'running') return;
    this.enter(this.state.index() + 1);
  }

  select(optionId: string): void {
    if (this.phase$() !== 'asking' || this.isAnswering$()) return;
    if (this.state.tried().includes(optionId)) return;
    this.setSelectedId(optionId);
  }

  /** "Thực hiện": asks the grader. A failure leaves the choice, so the same button sends it again. */
  answer(): void {
    const decision = this.decision$();
    const optionId = this.state.selectedId();
    if (this.phase$() !== 'asking' || !decision || !optionId) return;
    if (this.isAnswering$()) return;
    this.answerMutation.run({ decisionId: decision.id, optionId });
  }

  /** "Thử lại bước này". */
  retry(): void {
    if (this.phase$() !== 'wrong') return;
    this.setSelectedId(null);
    this.setNarrowedTo(null);
    this.setOutcome(null);
    this.setPhase('asking');
  }

  /** "Đi tiếp": after a Tình huống the step it held up runs; otherwise the decision was the step. */
  proceed(): void {
    if (this.phase$() !== 'right') return;
    if (this.decision$()?.situation) this.runStep();
    else this.enter(this.state.index() + 1);
  }

  // ---- helpers ----

  /** Arrives at a step: asks when it carries a decision, plays it when it does not. */
  private enter(index: number): void {
    this.clearTimer();
    this.answerMutation.reset();
    this.setSelectedId(null);
    this.setTried([]);
    this.setNarrowedTo(null);
    this.setOutcome(null);
    if (index >= this.state.flow().steps.length) {
      this.setPhase('done');
      return;
    }
    this.setIndex(index);
    const decision = this.decision$();
    if (!decision) {
      this.runStep();
      return;
    }
    if (decision.situation)
      this.push('situation', decision.situation.title, decision.situation.text);
    this.setPhase('asking');
  }

  private runStep(): void {
    this.push('step', this.step$()?.title ?? '', this.route$());
    this.setPhase('running');
    this.clearTimer();
    if (!this.reducedMotion)
      this.timer = setTimeout(() => this.next(), ROLEPLAY_STEP_MS);
  }

  private settle(answer: RoleplayAnswer): void {
    const decision = this.decision$();
    const option = decision?.options.find(
      (o) => o.id === this.state.selectedId(),
    );
    if (!decision || !option || this.phase$() !== 'asking') return;
    const firstRight = this.state.firstRight();
    if (firstRight[decision.id] === undefined)
      this.setFirstRight({ ...firstRight, [decision.id]: answer.right });
    this.setOutcome({ label: option.label, target: option.target, answer });
    this.push(
      answer.right ? 'right' : 'wrong',
      option.label,
      answer.consequence,
    );
    if (!answer.right) this.setTried([...this.state.tried(), option.id]);
    this.setPhase(answer.right ? 'right' : 'wrong');
  }

  private push(
    kind: RoleplayLogEntry['kind'],
    title: string,
    text: string,
  ): void {
    const log = this.state.log();
    this.setLog([...log, { id: log.length, kind, title, text }]);
  }

  private nameOf(id: string): string {
    return this.state.flow().objects.find((o) => o.id === id)?.name ?? id;
  }

  private clearTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }
}
