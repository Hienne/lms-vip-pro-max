import { Dialog } from '@angular/cdk/dialog';
import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  ROLEPLAY_LIMITS,
  type FlowModel,
  type Roleplay,
  type RoleplayDecision,
  type RoleplayOption,
  type RoleplaySituation,
} from '@lms/contracts';
import { confirm } from '@lms/ui';
import { filter } from 'rxjs';
import {
  emptyFlow,
  stepRouteShort,
} from '../../../../../../shared/flow/flow-support';
import { roleplayProblems } from '../../../roleplay-problems';

/** One row of the decision list. */
export interface DecisionRow {
  readonly decision: RoleplayDecision;
  readonly title: string;
  readonly route: string;
  readonly open: boolean;
  /** The step it stops at was deleted from the flow. */
  readonly broken: boolean;
  readonly problems: readonly string[];
  /** The steps it may move to: its own and those without a decision. */
  readonly steps: readonly { readonly id: string; readonly label: string }[];
}

/**
 * The Kịch bản of one Mô phỏng luồng while an author writes it. The editor hands the flow and the
 * lesson form's value in, and reports `roleplay$` back. References to something deleted from the
 * flow are kept and shown as broken, so the author decides what to do with them.
 */
@Injectable()
export class RoleplayEditorStore {
  private readonly state = {
    flow: signal<FlowModel>(emptyFlow()),
    roleplay: signal<Roleplay | null>(null),
    openId: signal<string | null>(null),
    previewing: signal(false),
  };

  private readonly dialog = inject(Dialog);
  private readonly destroyRef = inject(DestroyRef);

  readonly roleplay$ = this.state.roleplay.asReadonly();
  readonly openId$ = this.state.openId.asReadonly();
  readonly previewing$ = this.state.previewing.asReadonly();
  readonly objects$ = computed(() => this.state.flow().objects);
  readonly hasSteps$ = computed(() => this.state.flow().steps.length > 0);

  private readonly problems = computed(() => {
    const roleplay = this.state.roleplay();
    return roleplay ? roleplayProblems(this.state.flow(), roleplay) : [];
  });
  /** What the Kịch bản as a whole misses: the Vai, the context, a first decision. */
  readonly wholeProblems$ = computed(() =>
    this.problems()
      .filter((p) => p.decisionId === null)
      .map((p) => sentence(p.message)),
  );
  readonly complete$ = computed(() => !this.problems().length);

  /** The decisions in the order the learner meets them; those without a step come last. */
  readonly rows$ = computed<readonly DecisionRow[]>(() => {
    const flow = this.state.flow();
    const decisions = this.state.roleplay()?.decisions ?? [];
    const taken = new Set(decisions.map((d) => d.step));
    return inFlowOrder(flow, decisions).map((decision) => {
      const at = flow.steps.findIndex((s) => s.id === decision.step);
      const step = flow.steps[at];
      return {
        decision,
        title: step ? `Bước ${at + 1}: ${step.title}` : 'Bước đã bị xóa',
        route: step ? stepRouteShort(flow, step) : '',
        open: this.state.openId() === decision.id,
        broken: !step,
        problems: this.problems()
          .filter((p) => p.decisionId === decision.id)
          .map((p) => sentence(p.message)),
        steps: flow.steps
          .map((s, i) => ({ id: s.id, label: `Bước ${i + 1}: ${s.title}` }))
          .filter((s) => s.id === decision.step || !taken.has(s.id)),
      };
    });
  });

  readonly canAddDecision$ = computed(
    () =>
      !!this.nextStep() &&
      (this.state.roleplay()?.decisions.length ?? 0) <
        ROLEPLAY_LIMITS.decisions,
  );

  /** Where a new decision starts: the first free step the Vai sends, else the first free one. */
  private readonly nextStep = computed(() => {
    const roleplay = this.state.roleplay();
    const taken = new Set(roleplay?.decisions.map((d) => d.step));
    const free = this.state.flow().steps.filter((s) => !taken.has(s.id));
    return free.find((s) => s.from === roleplay?.role) ?? free[0];
  });

  // ---- setters ----

  setFlow(flow: FlowModel): void {
    this.state.flow.set(flow);
  }

  setRoleplay(roleplay: Roleplay | null): void {
    this.state.roleplay.set(roleplay);
  }

  setOpenId(id: string | null): void {
    this.state.openId.set(id);
  }

  setPreviewing(on: boolean): void {
    this.state.previewing.set(on);
  }

  // ---- commands ----

  /** Takes what the lesson form holds, unless it is the value this store just reported. */
  load(roleplay: Roleplay | null): void {
    if (roleplay !== this.state.roleplay()) this.setRoleplay(roleplay);
  }

  start(): void {
    this.setRoleplay({
      version: 1,
      key: randomId('kb-', 20),
      role: null,
      context: '',
      decisions: [],
    });
  }

  /** "Bỏ kịch bản": asks first, since everything written is lost on the next save. */
  drop(): void {
    confirm(this.dialog, {
      title: 'Bỏ kịch bản Nhập vai?',
      message:
        'Vai, bối cảnh và mọi quyết định sẽ mất khi bạn lưu khóa học. Luồng vẫn giữ nguyên.',
      confirmLabel: 'Bỏ kịch bản',
      tone: 'danger',
    })
      .pipe(filter(Boolean), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.setOpenId(null);
        this.setRoleplay(null);
      });
  }

  setRole(id: string): void {
    this.patch({ role: id || null });
  }

  setContext(context: string): void {
    this.patch({ context });
  }

  toggle(id: string): void {
    this.setOpenId(this.state.openId() === id ? null : id);
  }

  addDecision(): void {
    const roleplay = this.state.roleplay();
    const step = this.nextStep();
    if (!roleplay || !step || !this.canAddDecision$()) return;
    const decision: RoleplayDecision = {
      id: randomId('d-', 10),
      step: step.id,
      // A step of another Đối tượng only stops for something to handle.
      situation:
        roleplay.role && step.from !== roleplay.role
          ? { title: '', text: '' }
          : null,
      prompt: '',
      options: [newOption(), newOption()],
    };
    this.setDecisions([...roleplay.decisions, decision]);
    this.setOpenId(decision.id);
  }

  removeDecision(id: string): void {
    const decisions = this.state.roleplay()?.decisions ?? [];
    this.setDecisions(decisions.filter((d) => d.id !== id));
    if (this.state.openId() === id) this.setOpenId(null);
  }

  updateDecision(
    id: string,
    change: Partial<Pick<RoleplayDecision, 'step' | 'prompt'>>,
  ): void {
    this.patchDecision(id, (decision) => ({ ...decision, ...change }));
  }

  setSituation(id: string, on: boolean): void {
    this.patchDecision(id, (decision) => ({
      ...decision,
      situation: on ? { title: '', text: '' } : null,
    }));
  }

  updateSituation(id: string, change: Partial<RoleplaySituation>): void {
    this.patchDecision(id, (decision) => ({
      ...decision,
      situation: { title: '', text: '', ...decision.situation, ...change },
    }));
  }

  addOption(id: string): void {
    this.patchDecision(id, (decision) =>
      decision.options.length < ROLEPLAY_LIMITS.options
        ? { ...decision, options: [...decision.options, newOption()] }
        : decision,
    );
  }

  removeOption(id: string, optionId: string): void {
    this.patchDecision(id, (decision) => ({
      ...decision,
      options: decision.options.filter((o) => o.id !== optionId),
    }));
  }

  updateOption(
    id: string,
    optionId: string,
    change: Partial<Omit<RoleplayOption, 'id' | 'right'>>,
  ): void {
    this.patchDecision(id, (decision) => ({
      ...decision,
      options: decision.options.map((o) =>
        o.id === optionId ? { ...o, ...change } : o,
      ),
    }));
  }

  markRight(id: string, optionId: string): void {
    this.patchDecision(id, (decision) => ({
      ...decision,
      options: decision.options.map((o) => ({
        ...o,
        right: o.id === optionId,
      })),
    }));
  }

  // ---- helpers ----

  private patch(change: Partial<Roleplay>): void {
    const roleplay = this.state.roleplay();
    if (roleplay) this.setRoleplay({ ...roleplay, ...change });
  }

  private patchDecision(
    id: string,
    change: (decision: RoleplayDecision) => RoleplayDecision,
  ): void {
    const decisions = this.state.roleplay()?.decisions ?? [];
    this.setDecisions(decisions.map((d) => (d.id === id ? change(d) : d)));
  }

  /** Stored in flow order too, so "quyết định thứ n" in a refusal counts as the list shows. */
  private setDecisions(decisions: readonly RoleplayDecision[]): void {
    this.patch({ decisions: inFlowOrder(this.state.flow(), decisions) });
  }
}

function inFlowOrder(
  flow: FlowModel,
  decisions: readonly RoleplayDecision[],
): RoleplayDecision[] {
  const place = (decision: RoleplayDecision) => {
    const at = flow.steps.findIndex((s) => s.id === decision.step);
    return at < 0 ? flow.steps.length : at;
  };
  return [...decisions].sort((a, b) => place(a) - place(b));
}

const newOption = (): RoleplayOption => ({
  id: randomId('o-', 10),
  label: '',
  target: null,
  right: false,
  consequence: '',
  why: '',
});

/**
 * Random, never counted up: learners' answers and XP are stored under these ids, so an id must not
 * come back for something else after a deletion. `getRandomValues` also works off HTTPS, unlike
 * `randomUUID`.
 */
function randomId(prefix: string, length: number): string {
  const values = crypto.getRandomValues(new Uint8Array(length));
  return prefix + Array.from(values, (v) => (v % 36).toString(36)).join('');
}

const sentence = (message: string) =>
  message.charAt(0).toUpperCase() + message.slice(1);
