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
      query: {},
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
      })),
    };
    const saved = e.save.response.parse(save(command).body.data);
    expect(saved.stages[0].stageId).toBe(second.stageId);
    expect(saved.stages[1].stageId).not.toBe(first.stageId);
    expect(saved.rowVersion).toBe(path.rowVersion + 1);
    expect(code(save(command))).toBe('LEARNING-CONFLICT');
  });
});
