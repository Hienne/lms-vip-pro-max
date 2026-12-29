import {
  authV1Endpoints,
  identityEndpoints,
  learnerProfileEndpoints as e,
  learningReportEndpoints,
  type AnyEndpoint,
} from '@lms/contracts';
import { FakeBackend, type FakeReply } from '../backend/fake-backend';
import { SEED_PASSWORD } from '../backend/seed';

describe('the learner profile of the mock backend', () => {
  let backend: FakeBackend;
  beforeEach(() => (backend = new FakeBackend()));

  const login = (username: string): string =>
    (
      backend.handle(authV1Endpoints.login, {
        token: null,
        params: {},
        query: {},
        body: { username, password: SEED_PASSWORD },
      })!.body.data as { accessToken: string }
    ).accessToken;

  const call = (
    endpoint: AnyEndpoint,
    username: string,
    params: Record<string, string>,
    query: Record<string, string> = {},
    body?: unknown,
  ): FakeReply =>
    backend.handle(endpoint, {
      token: login(username),
      params,
      query,
      body,
    }) as FakeReply;

  it('counts what the learning report counts for the same person', () => {
    const profile = e.overview.response.parse(
      call(e.overview, 'quantri.ban', { userId: '000004' }).body.data,
    );
    const { counts } = learningReportEndpoints.summary.response.parse(
      call(
        learningReportEndpoints.summary,
        'quantri.ban',
        {},
        { userId: '000004' },
      ).body.data,
    );
    expect(profile.counts).toEqual({
      courses: counts.enrollments,
      completed: counts.completed,
      inProgress: counts.inProgress,
      notStarted: counts.notStarted,
      overdue: counts.overdue,
    });
  });

  it('answers the same for an unknown code and for someone out of scope', () => {
    // `baocao` reports on Nhóm 1; the learner is in Nhóm 7.
    const refusals = ['000004', 'NOPE'].map((userId) => {
      const { status, body } = call(e.overview, 'baocao', { userId });
      return [status, body.status, body.messageCode, body.message, body.data];
    });
    expect(refusals[0][2]).toBe('LEARNING-NOT_FOUND');
    expect(refusals[1]).toEqual(refusals[0]);
    expect(call(e.overview, 'baocao', { userId: '000006' }).body.status).toBe(
      'SUCCESS',
    );
  });

  it('refuses a learner with 403', () => {
    expect(call(e.overview, 'hocvien', { userId: '000004' }).status).toBe(403);
  });

  it('still opens a locked account, with its status', () => {
    call(
      identityEndpoints.setUserStatus,
      'super.admin',
      { userId: '000004' },
      {},
      { status: 'locked' },
    );
    expect(
      call(e.overview, 'quantri.ban', { userId: '000004' }).body.data,
    ).toMatchObject({ accountStatus: 'locked' });
  });
});
