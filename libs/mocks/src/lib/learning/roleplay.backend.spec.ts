import {
  authV1Endpoints,
  courseEndpoints,
  CourseDetailSchema,
  learnerEndpoints,
  type AnyEndpoint,
  type CourseDetail,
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

  const flowOf = (detail: CourseDetail) =>
    detail.chapters
      .flatMap((c) => c.lessons)
      .flatMap((l) => l.blocks)
      .find((b) => b.block.blockType === 'flow')!.block;

  it('keeps the flow and its Kịch bản in a new draft', () => {
    const draft = CourseDetailSchema.parse(
      call(courseEndpoints.openDraft, login('giangvien'), { courseId: '1' })
        .body.data,
    );
    expect(flowOf(draft).flow).toEqual(NAPAS_FLOW);
    expect(flowOf(draft).hasRoleplay).toBe(true);
    expect(flowOf(draft).roleplay).toEqual(NAPAS_ROLEPLAY);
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
});
