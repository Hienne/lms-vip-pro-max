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

  it('lists for each filter as many courses as its figure', () => {
    const { counts } = e.overview.response.parse(
      call(e.overview, 'quantri.ban', { userId: '000004' }).body.data,
    );
    const total = (query: Record<string, string>) =>
      e.courses.response.parse(
        call(e.courses, 'quantri.ban', { userId: '000004' }, query).body.data,
      ).totalElements;
    expect({
      courses: total({}),
      completed: total({ status: 'completed' }),
      inProgress: total({ status: 'in_progress' }),
      notStarted: total({ status: 'not_started' }),
      overdue: total({ overdue: 'true' }),
    }).toEqual(counts);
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

  it.each(Object.entries(e))('checks who is asking on %s', (_, endpoint) => {
    const params = { userId: '000004' };
    expect(call(endpoint, 'hocvien', params).status).toBe(403);
    expect(call(endpoint, 'baocao', params).body.messageCode).toBe(
      'LEARNING-NOT_FOUND',
    );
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
