import {
  authV1Endpoints,
  courseEndpoints,
  CourseDetailSchema,
  learnerEndpoints,
  LearnerCourseSchema,
  RoleplayAnswerSchema,
  roleplayEndpoints,
  RoleplayPlaySchema,
  type AnyEndpoint,
  type LearnerCourseDetail,
} from '@lms/contracts';
import { FakeBackend, type FakeReply } from '../backend/fake-backend';
import { SEED_PASSWORD } from '../backend/seed';
import { NAPAS_FLOW, NAPAS_ROLEPLAY } from './flow.fixtures';

describe('the Kịch bản in the mock backend', () => {
  let backend: FakeBackend;
  beforeEach(() => (backend = new FakeBackend()));

  const call = (
    endpoint: AnyEndpoint,
    token: string | null,
    params: Record<string, string> = {},
    body?: unknown,
  ): FakeReply =>
    backend.handle(endpoint, { token, params, query: {}, body }) as FakeReply;

  const login = (username: string): string =>
    (
      call(
        authV1Endpoints.login,
        null,
        {},
        { username, password: SEED_PASSWORD },
      ).body.data as { accessToken: string }
    ).accessToken;

  const flowOf = (detail: LearnerCourseDetail) =>
    detail.chapters
      .flatMap((c) => c.lessons)
      .flatMap((l) => l.blocks)
      .find((b) => b.block.blockType === 'flow')!.block;

  it('keeps the flow and its Kịch bản in a new draft', () => {
    const draft = CourseDetailSchema.parse(
      call(courseEndpoints.openDraft, login('giangvien'), { courseId: '1' })
        .body.data,
    );
    const authored = draft.chapters
      .flatMap((c) => c.lessons)
      .flatMap((l) => l.blocks)
      .find((b) => b.block.blockType === 'flow')!.block;
    expect(flowOf(draft).flow).toEqual(NAPAS_FLOW);
    expect(flowOf(draft).hasRoleplay).toBe(true);
    expect(authored.roleplay).toEqual(NAPAS_ROLEPLAY);
  });

  it('tells a learner only that it exists', () => {
    const reply = call(learnerEndpoints.course, login('hocvien'), {
      courseId: '1',
    });
    const text = JSON.stringify(reply.body);
    expect(text).toContain('"hasRoleplay":true');
    expect(text).not.toContain(NAPAS_ROLEPLAY.key);
    expect(text).not.toContain(NAPAS_ROLEPLAY.decisions[0].options[0].why);
  });

  it('plays without the key and grades the chosen option only', () => {
    const token = login('hocvien');
    const { content } = LearnerCourseSchema.parse(
      call(learnerEndpoints.course, token, { courseId: '1' }).body.data,
    );
    const block = flowOf(content);
    const at = { lessonId: `${block.lessonId}`, blockId: `${block.id}` };
    const play = RoleplayPlaySchema.parse(
      call(roleplayEndpoints.play, token, at).body.data,
    );
    expect(play.decisions).toHaveLength(NAPAS_ROLEPLAY.decisions.length);

    const [decision] = NAPAS_ROLEPLAY.decisions;
    const wrong = decision.options.find((o) => !o.right)!;
    const answer = RoleplayAnswerSchema.parse(
      call(roleplayEndpoints.answer, token, at, {
        decisionId: decision.id,
        optionId: wrong.id,
      }).body.data,
    );
    expect(answer).toEqual({
      right: false,
      consequence: wrong.consequence,
      why: wrong.why,
      finished: false,
    });
  });
});
