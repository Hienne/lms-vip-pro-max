import {
  authV1Endpoints,
  pathAdminEndpoints as e,
  type AnyEndpoint,
  type SavePathCommand,
} from '@lms/contracts';
import { FakeBackend, type FakeReply } from '../backend/fake-backend';
import { SEED_PASSWORD, SEED_TEAMS } from '../backend/seed';

describe('the paths of the Nhóm in the mock backend', () => {
  let backend: FakeBackend;
  beforeEach(() => {
    backend = new FakeBackend();
  });

  const call = (
    endpoint: AnyEndpoint,
    username: string,
    params: Record<string, string> = {},
    body?: unknown,
    query: Record<string, string> = {},
  ): FakeReply => {
    const login = backend.handle(authV1Endpoints.login, {
      token: null,
      params: {},
      query: {},
      body: { username, password: SEED_PASSWORD },
    })?.body.data as { accessToken: string };
    return backend.handle(endpoint, {
      token: login.accessToken,
      params,
      query,
      body,
    }) as FakeReply;
  };
  const code = (reply: FakeReply) => reply.body.messageCode;
  const create = (teamId: number) =>
    call(
      e.create,
      'quantri',
      {},
      {
        teamId,
        name: 'Lộ trình mới',
        description: null,
      },
    );
  const save = (body: SavePathCommand) =>
    call(e.save, 'quantri', { pathId: '102' }, body);

  it('lists every Nhóm of the Ban, with or without a path', () => {
    const rows = e.teams.response.parse(call(e.teams, 'quantri').body.data);
    expect(rows).toHaveLength(SEED_TEAMS.length);
    expect(
      rows.filter((row) => row.path).map((row) => row.path?.status),
    ).toEqual(['published', 'draft']);
  });

  it('refuses a learner', () => {
    expect(code(call(e.teams, 'hocvien'))).toBe('CORE-ACCESS_DENIED');
  });

  it('creates one draft for a Nhóm and refuses a second', () => {
    const path = e.create.response.parse(create(1).body.data);
    expect(path).toMatchObject({ teamId: 1, status: 'draft', stages: [] });
    expect(code(create(1))).toBe('LEARNING-DUPLICATE');
  });

  it('keeps the ids of the stages it knows and refuses a stale version', () => {
    const path = e.path.response.parse(
      call(e.path, 'quantri', { pathId: '102' }).body.data,
    );
    const [first, second] = path.stages;
    const command = {
      expectedVersion: path.rowVersion,
      name: path.name,
      description: path.description,
      stages: [second, { ...first, stageId: null }].map((stage) => ({
        ...stage,
        dueDays: 5,
        courses: [],
      })),
    };
    const saved = e.save.response.parse(save(command).body.data);
    expect(saved.stages[0].stageId).toBe(second.stageId);
    expect(saved.stages[1].stageId).not.toBe(first.stageId);
    expect(saved.rowVersion).toBe(path.rowVersion + 1);
    expect(code(save(command))).toBe('LEARNING-CONFLICT');
  });

  it('searches the courses a path may use, for the manager of the Nhóm only', () => {
    const search = (user: string) =>
      call(e.courses, user, {}, undefined, { teamId: '7', q: 'EOD' });
    const page = e.courses.response.parse(search('quantri').body.data);
    expect(page.items.map((course) => course.title)).toEqual([
      'Vận hành cuối ngày EOD/COB',
    ]);
    expect(code(search('hocvien'))).toBe('CORE-ACCESS_DENIED');
  });

  it('filters and pages the people of a path, gives it and takes it back', () => {
    const learners = (query: Record<string, string>) =>
      e.learners.response.parse(
        call(e.learners, 'quantri', { pathId: '101' }, undefined, query).body
          .data,
      );
    expect(learners({ size: '5', page: '2' })).toMatchObject({
      totalElements: 12,
      items: [{ userId: '100011' }, { userId: '100012' }],
    });
    expect(learners({ state: 'active', overdue: 'true' }).items).toMatchObject([
      { userId: '100001' },
    ]);

    const withdraw = (userId: string) =>
      call(
        e.withdraw,
        'quantri',
        { pathId: '101', userId },
        { reason: 'Nhầm' },
      );
    expect(e.withdraw.response.parse(withdraw('100001').body.data)).toBeNull();
    expect(code(withdraw('100001'))).toBe('CORE-STATE_CONFLICT');
    const give = (user: string) =>
      call(e.give, user, { pathId: '101' }, { userIds: ['100001', '100002'] });
    expect(give('quantri').body.data).toEqual({ given: 1 });
    expect(give('quantri').body.data).toEqual({ given: 0 });
    expect(code(give('hocvien'))).toBe('CORE-ACCESS_DENIED');
  });

  it('previews a change of a published path without saving it, and refuses a broken one', () => {
    const at = { pathId: '101' };
    const path = e.path.response.parse(call(e.path, 'quantri', at).body.data);
    const command = (
      courses: SavePathCommand['stages'][number]['courses'],
    ) => ({
      expectedVersion: path.rowVersion,
      name: 'Tên mới',
      description: null,
      stages: path.stages.map((stage) => ({ ...stage, courses })),
    });
    const kept = path.stages[0].courses;
    const preview = (courses: typeof kept) =>
      e.preview.response.parse(
        call(e.preview, 'quantri', at, command(courses)).body.data,
      );
    expect(preview(kept)).toMatchObject({ affectedLearners: 0, problems: [] });
    expect(
      preview([...kept, { ...kept[0], courseId: 2, required: true }]),
    ).toEqual({
      affectedLearners: 2,
      requiredAdded: 1,
      requiredRemoved: 0,
      problems: [],
    });
    expect(preview([]).problems).toMatchObject([
      { field: 'stages[0].courses', code: 'REQUIRED' },
    ]);
    expect(code(call(e.save, 'quantri', at, command([])))).toBe(
      'LEARNING-PATH_NOT_PUBLISHABLE',
    );
    expect(call(e.path, 'quantri', at).body.data).toEqual(path);

    const saved = call(e.save, 'quantri', at, command(kept));
    expect(e.save.response.parse(saved.body.data)).toMatchObject({
      name: 'Tên mới',
      status: 'published',
    });
    expect(code(call(e.preview, 'quantri', at, command(kept)))).toBe(
      'LEARNING-CONFLICT',
    );
  });

  it('answers every publishing problem at its stage or course, then publishes and retires', () => {
    const publish = (expectedVersion: number) =>
      call(e.publish, 'quantri', { pathId: '102' }, { expectedVersion });
    const refused = publish(1);
    expect(code(refused)).toBe('LEARNING-PATH_NOT_PUBLISHABLE');
    expect(refused.body.errors?.map((error) => error.field)).toEqual([
      'stages[1].courses',
      'stages[0].courses[1]',
    ]);

    const stage = (stageId: number, courseId: number) => ({
      stageId,
      name: 'Chặng',
      description: null,
      dueDays: null,
      courses: [{ courseId, required: true }],
    });
    save({
      expectedVersion: 1,
      name: 'BA Tiền gửi',
      description: null,
      stages: [stage(202, 1), stage(203, 2)],
    });
    const published = e.publish.response.parse(publish(2).body.data);
    expect(published.status).toBe('published');
    const archived = call(
      e.archive,
      'quantri',
      { pathId: '102' },
      { expectedVersion: published.rowVersion },
    );
    expect(e.archive.response.parse(archived.body.data).status).toBe(
      'archived',
    );
  });
});
