import {
  ROLEPLAY_LIMITS,
  type FlowModel,
  type Roleplay,
  type RoleplayDecision,
} from '@lms/contracts';

export interface RoleplayProblem {
  /** The decision it is about; `null` for the Kịch bản as a whole. */
  readonly decisionId: string | null;
  readonly message: string;
}

/**
 * What a Kịch bản still misses before publishing, in the server's words. These are hints while the
 * author writes: the server checks again and decides.
 */
export function roleplayProblems(
  flow: FlowModel,
  roleplay: Roleplay,
): readonly RoleplayProblem[] {
  const exists = (id: string) => flow.objects.some((o) => o.id === id);
  const whole: string[] = [];
  if (!roleplay.role) whole.push('chưa chọn Vai cho Nhập vai.');
  else if (!exists(roleplay.role)) whole.push('Vai không còn trong luồng.');
  if (!roleplay.context.trim()) whole.push('chưa có bối cảnh cho Nhập vai.');
  if (!roleplay.decisions.length)
    whole.push('Kịch bản chưa có quyết định nào.');
  return [
    ...whole.map((message) => ({ decisionId: null, message })),
    ...roleplay.decisions.flatMap((decision, index) =>
      decisionProblems(flow, roleplay, decision, index).map((message) => ({
        decisionId: decision.id,
        message,
      })),
    ),
  ];
}

function decisionProblems(
  flow: FlowModel,
  { role }: Roleplay,
  { step: stepId, situation, options }: RoleplayDecision,
  index: number,
): string[] {
  const exists = (id: string) => flow.objects.some((o) => o.id === id);
  const at = flow.steps.findIndex((s) => s.id === stepId);
  const name =
    at < 0 ? `quyết định thứ ${index + 1}` : `quyết định ở bước ${at + 1}`;
  const problems: string[] = [];
  if (at < 0) problems.push(`${name} gắn với một bước không còn trong luồng.`);
  if (situation) {
    const where =
      at < 0 ? `Tình huống của ${name}` : `Tình huống ở bước ${at + 1}`;
    if (!situation.title.trim()) problems.push(`${where} chưa có tên.`);
    if (!situation.text.trim()) problems.push(`${where} chưa có nội dung.`);
  } else if (at >= 0 && role && exists(role) && flow.steps[at].from !== role) {
    problems.push(
      `bước ${at + 1} không do Vai thực hiện nên quyết định ở bước này cần một Tình huống.`,
    );
  }
  if (options.length < ROLEPLAY_LIMITS.minOptions)
    problems.push(
      `${name} cần ít nhất ${ROLEPLAY_LIMITS.minOptions} lựa chọn.`,
    );
  else if (!options.some((o) => o.right))
    problems.push(`${name} chưa có đáp án đúng.`);
  options.forEach((option, i) => {
    const which = `${name}, lựa chọn ${i + 1}`;
    if (!option.label.trim()) problems.push(`${which} chưa có tên.`);
    if (!option.consequence.trim()) problems.push(`${which} chưa có hậu quả.`);
    if (!option.why.trim()) problems.push(`${which} chưa có giải thích.`);
    if (option.target !== null && !exists(option.target))
      problems.push(`${which} gửi tới một đối tượng không còn trong luồng.`);
  });
  return problems;
}

/** The step and Đối tượng ids a Kịch bản points to, deleted ones included. */
export function roleplayRefs(roleplay: Roleplay | null): readonly string[] {
  if (!roleplay) return [];
  return [
    ...(roleplay.role ? [roleplay.role] : []),
    ...roleplay.decisions.flatMap((d) => [
      d.step,
      ...d.options.flatMap((o) => (o.target ? [o.target] : [])),
    ]),
  ];
}
