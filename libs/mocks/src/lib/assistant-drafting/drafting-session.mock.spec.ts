import {
  assessmentV1Endpoints,
  authV1Endpoints,
  courseEndpoints,
  draftingSessionEndpoints,
  DraftingSessionSchema,
  type AnyEndpoint,
  type CourseDetail,
  type DraftingSession,
} from '@lms/contracts';
import {
  FakeBackend,
  type FakeReply,
  type FakeRequest,
} from '../backend/fake-backend';
import { SEED_PASSWORD, SEED_USERS } from '../backend/seed';
import {
  audienceProposalFixture,
  basicsProposalFixture,
  draftingSessionFixture,
  outlineProposalFixture,
  rulesProposalFixture,
} from './drafting-session.fixtures';
import {
  DraftingSessionMock,
  publishBlockersOf,
  type DraftingCourses,
} from './drafting-session.mock';

const request = (
  body: unknown = null,
  params: Record<string, string> = {},
): FakeRequest => ({ token: null, body, params, query: {} }) as FakeRequest;

const code = (reply: FakeReply | undefined) => reply?.body.messageCode;

/** Every success is parsed by the endpoint's own response schema. */
const parsed = (endpoint: AnyEndpoint, reply: FakeReply | undefined) => {
  expect(reply?.body.status, JSON.stringify(reply?.body)).toBe('SUCCESS');
  return endpoint.response.parse(reply?.body.data);
};

const structure = {
  expectedStructureVersion: 0,
  defaultRequirement: 'mandatory',
  objectives: [],
  chapters: [],
  deletedLessons: [],
};

const confirmBody = (session: DraftingSession, step: number): unknown => {
  if (step === 1) {
    const basics = (session.steps[0].proposal ?? basicsProposalFixture) as {
      code: string;
      title: string;
    };
    return {
      course: { ownerOrgId: 1, code: basics.code, title: basics.title },
    };
  }
  if (step === 2) return { structure };
  if (step === 3)
    return {
      structure: { ...structure, programId: 1 },
      competencyId: 4,
      questions: rulesProposalFixture.questions,
    };
  return {};
};

describe('DraftingSessionMock', () => {
  let mock: DraftingSessionMock;
  beforeEach(() => (mock = new DraftingSessionMock()));

  const call = (
    endpoint: AnyEndpoint,
    body: unknown = null,
    params = {},
    owner = 'a',
  ) => mock.handle(endpoint, request(body, params), owner);

  const start = (owner = 'a'): DraftingSession =>
    DraftingSessionSchema.parse(mock.startExternal(owner, 'quy-trinh.pdf'));

  const get = (id: number, owner = 'a'): DraftingSession =>
    parsed(
      draftingSessionEndpoints.get,
      call(
        draftingSessionEndpoints.get,
        null,
        { sessionId: String(id) },
        owner,
      ),
    ) as DraftingSession;

  const stepOf = (session: DraftingSession, step: number) =>
    session.steps.find((item) => item.step === step);

  /** The Trợ lý ngoài proposes the step the session waits on. */
  const ready = (id: number): DraftingSession => {
    mock.proposeExternal('a', id);
    return get(id);
  };

  const confirm = (session: DraftingSession, step = session.currentStep) =>
    call(draftingSessionEndpoints.confirm, confirmBody(session, step), {
      sessionId: String(session.id),
      step: String(step),
    });

  it('answers only the drafting endpoints', () => {
    for (const endpoint of Object.values(draftingSessionEndpoints)) {
      expect(mock.answers(endpoint)).toBe(true);
    }
    expect(mock.answers(authV1Endpoints.login)).toBe(false);
  });

  it('waits on step 1 however often it is read, and fills when the Trợ lý ngoài proposes', () => {
    const session = start();
    expect(session).toMatchObject({
      currentStep: 1,
      sourceName: 'quy-trinh.pdf',
    });
    for (let i = 0; i < 5; i++) get(session.id);
    expect(stepOf(get(session.id), 1)).toMatchObject({
      state: 'proposing',
      proposal: null,
    });

    mock.proposeExternal('a', session.id);

    expect(stepOf(get(session.id), 1)?.state).toBe('proposed');
    expect(mock.proposeExternal('a', session.id)).toBeUndefined();
    expect(mock.proposeExternal('b', session.id)).toBeUndefined();
  });

  it('walks a session through all four steps', () => {
    let session = ready(start().id);
    expect(stepOf(session, 1)?.proposal).toEqual(basicsProposalFixture);

    session = parsed(
      draftingSessionEndpoints.confirm,
      confirm(session),
    ) as DraftingSession;
    expect(session.courseId).not.toBeNull();
    expect(session.currentStep).toBe(2);
    expect(stepOf(session, 1)?.state).toBe('confirmed');
    expect(stepOf(session, 2)?.state).toBe('proposing');

    session = ready(session.id);
    expect(stepOf(session, 2)?.proposal).toEqual(outlineProposalFixture);
    session = parsed(
      draftingSessionEndpoints.confirm,
      confirm(session),
    ) as DraftingSession;
    const outline = stepOf(session, 2);
    expect(outline?.step === 2 && outline.lessonNotes?.length).toBe(
      outlineProposalFixture.chapters.flatMap((chapter) => chapter.lessons)
        .length,
    );

    session = ready(session.id);
    expect(stepOf(session, 3)?.proposal).toEqual(rulesProposalFixture);
    session = parsed(
      draftingSessionEndpoints.confirm,
      confirm(session),
    ) as DraftingSession;

    session = ready(session.id);
    expect(stepOf(session, 4)?.proposal).toEqual(audienceProposalFixture);
    session = parsed(
      draftingSessionEndpoints.confirm,
      confirm(session),
    ) as DraftingSession;
    expect(session.status).toBe('finished');
    expect(session.steps.map((item) => item.state)).toEqual([
      'confirmed',
      'confirmed',
      'confirmed',
      'confirmed',
    ]);

    const latest = parsed(
      draftingSessionEndpoints.forCourse,
      call(draftingSessionEndpoints.forCourse, null, {
        courseId: String(session.courseId),
      }),
    );
    expect((latest as DraftingSession).id).toBe(session.id);
  });

  it('confirms step 1 once: a second confirm returns the same course', () => {
    const session = ready(start().id);
    const first = parsed(
      draftingSessionEndpoints.confirm,
      confirm(session, 1),
    ) as DraftingSession;
    const again = parsed(
      draftingSessionEndpoints.confirm,
      confirm(session, 1),
    ) as DraftingSession;
    expect(again.courseId).toBe(first.courseId);
    expect(again.steps).toHaveLength(2);
  });

  it('refuses to confirm a step that is still proposing or not current', () => {
    const session = start();
    const early = confirm(session, 1);
    expect(code(early)).toBe('CORE-VALIDATION_FAILED');
    expect(early?.body.message).toBe('Bước này chưa sẵn sàng để chốt.');
    expect(early?.body.errors).toEqual([
      {
        field: 'step',
        code: 'INVALID_STATE',
        message: 'Bước này chưa sẵn sàng để chốt.',
      },
    ]);
    expect(code(confirm(ready(session.id), 2))).toBe('CORE-VALIDATION_FAILED');
  });

  it('confirms a step 2 outline of fewer lessons than proposed: what is on the page', () => {
    let session = ready(start().id);
    session = parsed(
      draftingSessionEndpoints.confirm,
      confirm(session),
    ) as DraftingSession;
    session = ready(session.id);
    const lesson = outlineProposalFixture.chapters[0].lessons[0];

    const confirmed = call(
      draftingSessionEndpoints.confirm,
      {
        structure: {
          ...structure,
          chapters: [
            {
              title: 'Chương 1',
              lessons: [
                {
                  title: lesson.title,
                  lessonType: 'content',
                  estimatedDurationSeconds: 600,
                },
              ],
            },
          ],
        },
      },
      { sessionId: String(session.id), step: '2' },
    );

    expect(confirmed?.body.status).toBe('SUCCESS');
    expect(stepOf(get(session.id), 2)?.state).toBe('confirmed');
  });

  it('refuses kept questions without a competency or a programme, and keeps the step', () => {
    let session = ready(start().id);
    for (const step of [1, 2] as const) {
      parsed(draftingSessionEndpoints.confirm, confirm(session, step));
      session = ready(session.id);
    }
    const at = (body: unknown) =>
      call(draftingSessionEndpoints.confirm, body, {
        sessionId: String(session.id),
        step: '3',
      });
    const questions = rulesProposalFixture.questions;

    const noCompetency = at({ structure, competencyId: null, questions });
    expect(code(noCompetency)).toBe('CORE-VALIDATION_FAILED');
    expect(noCompetency?.body.errors?.[0]?.field).toBe('competencyId');
    const noProgramme = at({ structure, competencyId: 4, questions });
    expect(noProgramme?.body.errors?.[0]?.field).toBe('draft.programId');
    expect(get(session.id).currentStep).toBe(3);

    // with every question removed, only the rules are saved
    const kept = parsed(
      draftingSessionEndpoints.confirm,
      at({ structure, competencyId: null, questions: [] }),
    ) as DraftingSession;
    expect(kept.currentStep).toBe(4);
  });

  it('refuses a confirm body that does not fit the step', () => {
    const session = ready(start().id);
    const reply = call(
      draftingSessionEndpoints.confirm,
      { structure },
      {
        sessionId: String(session.id),
        step: '1',
      },
    );
    expect(code(reply)).toBe('CORE-VALIDATION_FAILED');
  });

  it('answers a taken code with LEARNING-DUPLICATE and proposes a new code', () => {
    const session = ready(start().id);
    const taken = (session.steps[0].proposal as { code: string }).code;
    mock.takeCodeOnConfirm(taken);

    const reply = confirm(session);
    expect(code(reply)).toBe('LEARNING-DUPLICATE');

    const next = get(session.id);
    const fresh = (next.steps[0].proposal as { code: string }).code;
    expect(fresh).not.toBe(taken);
    expect(stepOf(next, 1)?.notes.at(-1)).toBe(
      `Mã ${taken} đã có; trợ lý đề xuất mã ${fresh}.`,
    );
    expect(next.courseId).toBeNull();
    expect(stepOf(next, 1)?.state).toBe('proposed');
    expect(
      parsed(draftingSessionEndpoints.confirm, confirm(next)),
    ).toMatchObject({ currentStep: 2 });
  });

  it('proposes only the new code after a taken one on a step filled by hand', () => {
    const session = start();
    call(draftingSessionEndpoints.stop, null, {
      sessionId: String(session.id),
    });
    const filled = get(session.id);
    expect(stepOf(filled, 1)).toMatchObject({
      state: 'manual',
      proposal: null,
    });
    mock.takeCodeOnConfirm(basicsProposalFixture.code);

    expect(code(confirm(filled))).toBe('LEARNING-DUPLICATE');

    const next = get(session.id);
    const proposal = stepOf(next, 1)?.proposal;
    expect(Object.keys(proposal ?? {})).toEqual(['code']);
    expect((proposal as { code: string }).code).not.toBe(
      basicsProposalFixture.code,
    );
    expect(stepOf(next, 1)?.state).toBe('manual');
    // Only a proposed current step is proposed again.
    expect(
      call(draftingSessionEndpoints.proposeAgain, null, {
        sessionId: String(session.id),
        step: '1',
      })?.body.errors?.[0]?.code,
    ).toBe('INVALID_STATE');
  });

  it('proposes again only the current step, and refuses a confirmed one before it', () => {
    let session = ready(start().id);
    session = parsed(
      draftingSessionEndpoints.confirm,
      confirm(session),
    ) as DraftingSession;
    session = ready(session.id);
    const again = (step: number) =>
      call(draftingSessionEndpoints.proposeAgain, null, {
        sessionId: String(session.id),
        step: String(step),
      });

    const refused = again(1);
    expect(code(refused)).toBe('CORE-VALIDATION_FAILED');
    expect(refused?.body.errors?.[0]?.code).toBe('INVALID_STATE');
    expect(stepOf(get(session.id), 1)?.state).toBe('confirmed');
    expect(again(2)?.body.status).toBe('SUCCESS');
    expect(stepOf(get(session.id), 2)?.state).toBe('proposing');
  });

  describe('with the courses it saves into', () => {
    const marked: number[] = [];
    const saved = (lessons: number): CourseDetail =>
      ({
        course: { id: 501, code: 'AI-1' },
        revision: { title: 'Đối soát', programId: 1, level: 'basic' },
        objectives: [],
        chapters: [
          {
            chapter: { id: 1, title: 'Chương 1' },
            lessons: Array.from({ length: lessons }, (_, index) => ({
              lesson: {
                id: 10 + index,
                title: `Bài ${index}`,
                lessonType: 'content',
              },
              blocks: [],
            })),
          },
        ],
      }) as unknown as CourseDetail;
    const courses: DraftingCourses = {
      create: () =>
        ({
          status: 200,
          body: {
            status: 'SUCCESS',
            data: { course: { id: 501 }, revision: { id: 601 } },
          },
        }) as FakeReply,
      saveOutline: () => undefined,
      saveRules: () => undefined,
      detail: () => saved(3),
      markAiGenerated: (courseId) => marked.push(courseId),
    };
    const withCourses = (endpoint: AnyEndpoint, body: unknown, params = {}) =>
      mock.handle(endpoint, request(body, params), 'a', courses);
    const read = (id: number) =>
      parsed(
        draftingSessionEndpoints.get,
        withCourses(draftingSessionEndpoints.get, null, {
          sessionId: String(id),
        }),
      ) as DraftingSession;
    const readyWith = (id: number) => {
      // The mock proposes with the courses of the last call.
      read(id);
      mock.proposeExternal('a', id);
      return read(id);
    };
    const confirmWith = (session: DraftingSession) =>
      parsed(
        draftingSessionEndpoints.confirm,
        withCourses(
          draftingSessionEndpoints.confirm,
          confirmBody(session, session.currentStep),
          {
            sessionId: String(session.id),
            step: String(session.currentStep),
          },
        ),
      ) as DraftingSession;

    beforeEach(() => (marked.length = 0));

    it('marks the course AI made when the outline or questions proposal is stored', () => {
      let session = readyWith(start().id);
      session = confirmWith(session);
      expect(marked).toEqual([]);

      session = readyWith(session.id);
      expect(stepOf(session, 2)?.state).toBe('proposed');
      expect(marked).toEqual([501]);
      session = readyWith(confirmWith(session).id);
      expect(marked).toEqual([501, 501]);
    });

    it('lists what blocks publishing the saved draft, as the editor checks it', () => {
      let session = readyWith(start().id);
      for (let step = 1; step < 4; step++)
        session = readyWith(confirmWith(session).id);
      const audience = stepOf(session, 4);

      expect(
        audience?.step === 4 && audience.proposal?.publishBlockers,
      ).toEqual([
        'Mọi bài học có nội dung, đủ tệp hoặc đã chọn bài kiểm tra',
        '3 bài chưa có nội dung',
      ]);
    });
  });

  it('lists the blockers of a draft the way the editor names them', () => {
    const detail = {
      course: { id: 1, code: 'X' },
      revision: { title: '', programId: null, level: null },
      objectives: [],
      chapters: [],
    } as unknown as CourseDetail;

    expect(publishBlockersOf(detail)).toEqual([
      'Có tên khóa học và chương trình',
      'Có ít nhất 1 bài học',
      'Đã chọn mức độ khóa học',
    ]);
  });

  it('stops a proposing step into manual, which is then confirmed but not proposed again', () => {
    const session = start();
    const stopped = parsed(
      draftingSessionEndpoints.stop,
      call(draftingSessionEndpoints.stop, null, {
        sessionId: String(session.id),
      }),
    ) as DraftingSession;
    expect(stepOf(stopped, 1)?.state).toBe('manual');
    expect(stepOf(get(session.id), 1)?.state).toBe('manual');
    expect(
      code(
        call(draftingSessionEndpoints.proposeAgain, null, {
          sessionId: String(session.id),
          step: '1',
        }),
      ),
    ).toBe('CORE-VALIDATION_FAILED');
    expect(confirm(stopped, 1)?.body.status).toBe('SUCCESS');
  });

  it('keeps a session private to its owner', () => {
    const session = start();
    const reply = call(
      draftingSessionEndpoints.get,
      null,
      { sessionId: String(session.id) },
      'b',
    );
    expect(code(reply)).toBe('CORE-RESOURCE_NOT_FOUND');
    expect(
      parsed(
        draftingSessionEndpoints.forCourse,
        call(draftingSessionEndpoints.forCourse, null, { courseId: '999' }),
      ),
    ).toBeNull();
  });

  it('waits again after "Đề xuất lại" until the next proposal', () => {
    const { id } = ready(start().id);
    call(draftingSessionEndpoints.proposeAgain, null, {
      sessionId: String(id),
      step: '1',
    });
    for (let i = 0; i < 5; i++) get(id);
    expect(stepOf(get(id), 1)).toMatchObject({
      state: 'proposing',
      proposal: null,
    });
    expect(stepOf(ready(id), 1)?.state).toBe('proposed');
  });
});

describe('drafting fixtures', () => {
  it.each([1, 2, 3, 4] as const)(
    'a session at step %i parses and has its proposal',
    (step) => {
      const session = DraftingSessionSchema.parse(draftingSessionFixture(step));
      expect(session.currentStep).toBe(step);
      expect(session.steps).toHaveLength(step);
      expect(session.steps.at(-1)).toMatchObject({ step, state: 'proposed' });
      expect(session.steps.at(-1)?.proposal).not.toBeNull();
    },
  );
});

describe('FakeBackend drafting sessions', () => {
  const backend = new FakeBackend();
  const login = (username: string): string =>
    (
      backend.handle(authV1Endpoints.login, {
        token: null,
        params: {},
        query: {},
        body: { username, password: SEED_PASSWORD },
      })?.body.data as { accessToken: string }
    ).accessToken;
  /** `giangvien`: the owner of every session below. */
  const OWNER = SEED_USERS.find((user) => user.username === 'giangvien')
    ?.userId as string;
  const started = (): DraftingSession =>
    backend.draftingSessions.startExternal(OWNER, 'quy-trinh.pdf');
  const readAs = (token: string | null, id: number) =>
    backend.handle(draftingSessionEndpoints.get, {
      token,
      params: { sessionId: String(id) },
      query: {},
      body: null,
    });
  /** The session read through the backend, which hands the mock its courses, then proposed. */
  const proposedAs = (token: string, id: number): DraftingSession => {
    readAs(token, id);
    backend.draftingSessions.proposeExternal(OWNER, id);
    return parsed(
      draftingSessionEndpoints.get,
      readAs(token, id),
    ) as DraftingSession;
  };

  it('answers the drafting endpoints', () => {
    for (const endpoint of Object.values(draftingSessionEndpoints)) {
      expect(backend.answers(endpoint)).toBe(true);
    }
  });

  it('lets an instructor read a session and refuses a learner', () => {
    const { id } = started();
    expect(readAs(login('giangvien'), id)?.body.status).toBe('SUCCESS');
    const refused = readAs(login('hocvien'), id);
    expect(refused?.status).toBe(403);
    expect(code(refused)).toBe('CORE-ACCESS_DENIED');
  });

  it('makes the draft course of a confirmed step 1 through the course create, once', () => {
    const token = login('giangvien');
    const at = (
      endpoint: AnyEndpoint,
      body: unknown,
      params: Record<string, string>,
    ) => backend.handle(endpoint, { token, params, query: {}, body });
    const confirmAt = (session: DraftingSession, body: unknown) =>
      at(draftingSessionEndpoints.confirm, body, {
        sessionId: String(session.id),
        step: '1',
      });

    const first = proposedAs(token, started().id);
    const body = confirmBody(first, 1) as { course: { code: string } };
    const confirmed = parsed(
      draftingSessionEndpoints.confirm,
      confirmAt(first, body),
    ) as DraftingSession;
    const course = parsed(
      courseEndpoints.getCourse,
      at(courseEndpoints.getCourse, null, {
        courseId: String(confirmed.courseId),
      }),
    ) as { course: { code: string } };
    expect(course.course.code).toBe(body.course.code);
    expect(
      (
        parsed(
          draftingSessionEndpoints.confirm,
          confirmAt(first, body),
        ) as DraftingSession
      ).courseId,
    ).toBe(confirmed.courseId);

    // Another session confirming the code that course now has is refused like the server does.
    const second = proposedAs(token, started().id);
    const refused = confirmAt(second, body);
    expect(code(refused)).toBe('LEARNING-DUPLICATE');
    expect(refused?.body.errors?.[0]?.field).toBe('course.code');
    expect(proposedAs(token, second.id).courseId).toBeNull();
  });

  it('saves a confirmed outline with empty lessons and marks the revision AI made', () => {
    const token = login('giangvien');
    const at = (
      endpoint: AnyEndpoint,
      body: unknown,
      params: Record<string, string>,
    ) => backend.handle(endpoint, { token, params, query: {}, body });
    const ready = (id: number) => proposedAs(token, id);
    const confirmAt = (session: DraftingSession, step: number, body: unknown) =>
      at(draftingSessionEndpoints.confirm, body, {
        sessionId: String(session.id),
        step: String(step),
      });
    const first = ready(started().id);
    const created = parsed(
      draftingSessionEndpoints.confirm,
      confirmAt(first, 1, {
        course: { ownerOrgId: 1, code: 'AI-OUTLINE1', title: 'Đối soát' },
      }),
    ) as DraftingSession;
    const atStepTwo = ready(created.id);
    const courseParams = { courseId: String(created.courseId) };
    const before = parsed(
      courseEndpoints.getCourse,
      at(courseEndpoints.getCourse, null, courseParams),
    ) as { revision: { structureVersion?: number } };

    const confirmed = parsed(
      draftingSessionEndpoints.confirm,
      confirmAt(atStepTwo, 2, {
        structure: {
          ...structure,
          expectedStructureVersion: before.revision.structureVersion ?? 0,
          chapters: outlineProposalFixture.chapters.map((chapter) => ({
            title: chapter.title,
            lessons: chapter.lessons.map((lesson) => ({
              title: lesson.title,
              lessonType: 'content',
              estimatedDurationSeconds: 600,
            })),
          })),
        },
      }),
    ) as DraftingSession;

    const course = parsed(
      courseEndpoints.getCourse,
      at(courseEndpoints.getCourse, null, courseParams),
    ) as {
      revision: { aiGenerated?: boolean };
      chapters: { lessons: { lesson: { id: number }; blocks: unknown[] }[] }[];
    };
    const lessons = course.chapters.flatMap((chapter) => chapter.lessons);
    expect(lessons).toHaveLength(4);
    expect(lessons.every((lesson) => lesson.blocks.length === 0)).toBe(true);
    expect(course.revision.aiGenerated).toBe(true);
    expect(confirmed.currentStep).toBe(3);
    const outline = confirmed.steps.find((step) => step.step === 2);
    expect(
      outline?.step === 2 && outline.lessonNotes?.map((note) => note.lessonId),
    ).toEqual(lessons.map((lesson) => lesson.lesson.id));
  });

  it('creates a final exam of the kept questions only when step 3 is confirmed', () => {
    const token = login('giangvien');
    const at = (
      endpoint: AnyEndpoint,
      body: unknown,
      params: Record<string, string>,
      query: Record<string, string> = {},
    ) => backend.handle(endpoint, { token, params, query, body });
    const ready = (id: number) => proposedAs(token, id);
    const confirmAt = (session: DraftingSession, step: number, body: unknown) =>
      at(draftingSessionEndpoints.confirm, body, {
        sessionId: String(session.id),
        step: String(step),
      });
    const course = (courseId: number | null) =>
      parsed(
        courseEndpoints.getCourse,
        at(courseEndpoints.getCourse, null, { courseId: String(courseId) }),
      ) as {
        revision: {
          structureVersion?: number;
          programId: number | null;
          aiGenerated?: boolean;
        };
        finalQuizId?: number | null;
        completionRule?: { rewardPoints: number } | null;
      };
    const bank = (courseId: number | null) =>
      (
        parsed(
          assessmentV1Endpoints.questions,
          at(
            assessmentV1Endpoints.questions,
            null,
            {},
            {
              courseId: String(courseId),
            },
          ),
        ) as { items: { contentPreview: string }[] }
      ).items.map((item) => item.contentPreview);

    let session = parsed(
      draftingSessionEndpoints.confirm,
      confirmAt(ready(started().id), 1, {
        course: { ownerOrgId: 1, code: 'AI-RULES01', title: 'Đối soát' },
      }),
    ) as DraftingSession;
    session = ready(session.id);
    session = parsed(
      draftingSessionEndpoints.confirm,
      confirmAt(session, 2, {
        structure: {
          ...structure,
          expectedStructureVersion:
            course(session.courseId).revision.structureVersion ?? 0,
        },
      }),
    ) as DraftingSession;
    session = ready(session.id);
    const before = bank(session.courseId);
    expect(before).toEqual([]);

    const [kept] = rulesProposalFixture.questions;
    const confirmed = parsed(
      draftingSessionEndpoints.confirm,
      confirmAt(session, 3, {
        structure: {
          ...structure,
          programId: 1,
          rewardPoints: 25,
          expectedStructureVersion:
            course(session.courseId).revision.structureVersion ?? 0,
        },
        competencyId: 1,
        questions: [kept],
      }),
    ) as DraftingSession;

    expect(confirmed.currentStep).toBe(4);
    expect(bank(session.courseId)).toEqual([kept.content]);
    const detail = course(session.courseId);
    expect(detail.finalQuizId).toEqual(expect.any(Number));
    expect(detail.revision.aiGenerated).toBe(true);
  });

  it('refuses a token it did not issue, like every endpoint the backend serves', () => {
    expect(readAs('real-backend-token', 1)?.status).toBe(401);
  });
});
