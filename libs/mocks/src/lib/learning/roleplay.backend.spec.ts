import {
  authV1Endpoints,
  courseEndpoints,
  CourseDetailSchema,
  learnerEndpoints,
  LearnerCourseSchema,
  RoleplayAnswerSchema,
  roleplayEndpoints,
  RoleplayPlaySchema,
  RoleplayResultsSchema,
  type AnyEndpoint,
  type EnrollmentDetail,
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

  it('completes a block that requires the run once every decision is solved', () => {
    const token = login('giangvien');
    const at1 = { courseId: '1' };
    const { revision } = CourseDetailSchema.parse(
      call(courseEndpoints.openDraft, token, at1).body.data,
    );
    const draft = { ...at1, revisionId: `${revision.id}` };
    const saved = CourseDetailSchema.parse(
      call(courseEndpoints.saveDraft, token, draft, {
        expectedVersion: revision.rowVersion,
        programId: revision.programId,
        moduleId: revision.moduleId,
        title: revision.title,
        summary: revision.summary,
        level: revision.level,
        defaultRequirement: 'optional',
        objectives: [],
        rewardPoints: 0,
        chapters: [
          {
            title: 'Chương 1',
            lessons: [
              {
                title: 'Bài 1',
                lessonType: 'content',
                estimatedDurationSeconds: 60,
                blocks: [
                  {
                    blockType: 'flow',
                    title: 'NAPAS',
                    completionMode: 'roleplay',
                    isRequired: true,
                    assets: [],
                    steps: [],
                    flow: NAPAS_FLOW,
                    roleplay: NAPAS_ROLEPLAY,
                  },
                ],
              },
            ],
          },
        ],
      }).body.data,
    );
    call(courseEndpoints.publish, token, draft, {
      expectedVersion: saved.revision.rowVersion,
    });
    const { id } = call(learnerEndpoints.enroll, token, at1).body.data as {
      id: number;
    };

    const block = flowOf(saved);
    const progress = () => {
      const detail = call(learnerEndpoints.enrollment, token, {
        enrollmentId: `${id}`,
      }).body.data as EnrollmentDetail;
      return [
        detail.blocks.find((b) => b.blockId === block.id)?.status,
        detail.enrollment.status,
      ];
    };
    const at = { lessonId: `${block.lessonId}`, blockId: `${block.id}` };
    for (const decision of NAPAS_ROLEPLAY.decisions) {
      expect(progress()).toEqual(['not_started', 'not_started']);
      call(roleplayEndpoints.answer, token, at, {
        decisionId: decision.id,
        optionId: decision.options.find((o) => o.right)!.id,
      });
    }
    expect(progress()).toEqual(['completed', 'completed']);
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

    call(roleplayEndpoints.answer, token, at, {
      decisionId: decision.id,
      optionId: decision.options.find((o) => o.right)!.id,
    });
    const results = RoleplayResultsSchema.parse(
      call(courseEndpoints.roleplayResults, login('giangvien'), {
        courseId: '1',
        key: NAPAS_ROLEPLAY.key,
      }).body.data,
    );
    expect(results.decisions).toEqual([
      {
        decisionId: decision.id,
        answered: 1,
        rightFirstPercent: 0,
        commonWrong: { optionId: wrong.id, people: 1 },
      },
    ]);
  });
});
