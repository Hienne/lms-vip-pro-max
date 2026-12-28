import {
  authV1Endpoints,
  learningPathEndpoints as e,
  type AnyEndpoint,
} from '@lms/contracts';
import { FakeBackend, type FakeReply } from '../backend/fake-backend';
import { SEED_PASSWORD } from '../backend/seed';

describe('the learning paths of the mock backend', () => {
  let backend: FakeBackend;
  beforeEach(() => {
    backend = new FakeBackend();
  });

  const call = (
    endpoint: AnyEndpoint,
    username: string,
    params: Record<string, string> = {},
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
      body: undefined,
    }) as FakeReply;
  };

  it('lists the paths of the caller, parsed by the contract', () => {
    const paths = e.paths.response.parse(call(e.paths, 'hocvien').body.data);
    expect(paths.map((path) => [path.pathId, path.currentStageName])).toEqual([
      [1, 'Làm quen với Ban'],
    ]);
  });

  it('answers a path as the caller sees it', () => {
    const next = (username: string) =>
      e.path.response.parse(call(e.path, username, { pathId: '1' }).body.data)
        .nextCourseId;
    expect(next('hocvien')).toBe(4);
    expect(next('hocvien.tichhop')).toBeNull();
  });

  it('does not find a path that is not there', () => {
    expect(call(e.path, 'hocvien', { pathId: '9' }).body.messageCode).toBe(
      'LEARNING-NOT_FOUND',
    );
  });
});
