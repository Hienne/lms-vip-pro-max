import { computed, inject, Injectable, signal } from '@angular/core';
import {
  courseEndpoints,
  type FlowModel,
  type Roleplay,
  type RoleplayDecision,
  type RoleplayDecisionResult,
} from '@lms/contracts';
import { serverData } from '../../../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../../../core/http/endpoint-client';
import { emptyFlow } from '../../../../../../shared/flow/flow-support';

export interface DecisionResultRow {
  readonly id: string;
  readonly title: string;
  readonly answered: number;
  /** "25%", or "—" when nobody has answered. */
  readonly rightFirst: string;
  /** "Gửi lại lệnh (2 người)", or "—" when nobody was wrong. */
  readonly commonWrong: string;
}

interface Subject {
  readonly courseId: number;
  readonly flow: FlowModel;
  readonly roleplay: Roleplay;
}

/** The totals of one Kịch bản, read from the server and named with the Kịch bản in the form. */
@Injectable()
export class RoleplayResultsStore {
  private readonly client = inject(EndpointClient);

  private readonly state = {
    subject: signal<Subject | null>(null),
  };

  private readonly results = serverData(
    (params: { courseId: number; key: string }) =>
      this.client.call(courseEndpoints.roleplayResults, { params }),
    {
      params: () => {
        const subject = this.state.subject();
        return subject
          ? { courseId: subject.courseId, key: subject.roleplay.key }
          : undefined;
      },
    },
  );

  readonly isLoading$ = this.results.isLoading;
  readonly error$ = this.results.error;
  readonly isEmpty$ = computed(
    () => this.results.value()?.decisions.length === 0,
  );

  /** One row per decision of the form, in the order it lists them; none until the server answers. */
  readonly rows$ = computed((): readonly DecisionResultRow[] => {
    const results = this.results.value()?.decisions;
    if (!results?.length) return [];
    const { flow, roleplay } = this.state.subject() ?? {
      flow: emptyFlow(),
      roleplay: null,
    };
    return (roleplay?.decisions ?? []).map((decision) => {
      const result = results.find((r) => r.decisionId === decision.id);
      return {
        id: decision.id,
        title: titleOf(flow, decision),
        answered: result?.answered ?? 0,
        rightFirst: result ? `${result.rightFirstPercent}%` : '—',
        commonWrong: wrongOf(decision, result),
      };
    });
  });

  setSubject(subject: Subject): void {
    this.state.subject.set(subject);
  }

  retry(): void {
    this.results.reload();
  }
}

function titleOf(flow: FlowModel, decision: RoleplayDecision): string {
  const at = flow.steps.findIndex((s) => s.id === decision.step);
  return at < 0 ? 'Bước đã bị xóa' : `Bước ${at + 1}: ${flow.steps[at].title}`;
}

function wrongOf(
  { options }: RoleplayDecision,
  result: RoleplayDecisionResult | undefined,
): string {
  const wrong = result?.commonWrong;
  if (!wrong) return '—';
  const label =
    options.find((o) => o.id === wrong.optionId)?.label ?? 'Lựa chọn đã bỏ';
  return `${label} (${wrong.people} người)`;
}
