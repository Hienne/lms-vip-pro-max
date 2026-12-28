import { capturedFollowUp as captured } from './course-follow-up.captured';
import { courseFollowUpEndpoints as e } from './course-follow-up.endpoints';

describe('courseFollowUpEndpoints', () => {
  it('declare the backend paths and methods, served by the backend', () => {
    const base = '/api/v1/instructor/courses/{courseId}/follow-up';
    expect(
      Object.entries(e).map(([key, endpoint]) => [
        key,
        endpoint.method,
        endpoint.path,
        endpoint.served,
      ]),
    ).toEqual([
      ['overview', 'get', base, undefined],
      ['learners', 'get', `${base}/learners`, undefined],
      ['lessons', 'get', `${base}/lessons`, undefined],
      ['questions', 'get', `${base}/questions`, undefined],
      ['remind', 'post', `${base}/remind`, undefined],
      ['extend', 'post', `${base}/extend`, undefined],
    ]);
  });

  it('parses the captured answers without losing a field', () => {
    for (const key of [
      'overview',
      'learners',
      'lessons',
      'questions',
    ] as const) {
      expect(e[key].response.parse(captured[key]), key).toEqual(captured[key]);
    }
  });

  it('refuses an extension without a reason or without people', () => {
    const learners = [{ userId: '000004', shownDueAt: '2027-01-31T10:00:00Z' }];
    const accepts = (over: object) =>
      e.extend.body.safeParse({
        learners,
        dueAt: '2027-02-28T10:00:00Z',
        reason: 'Nghỉ ốm',
        ...over,
      }).success;
    expect(accepts({})).toBe(true);
    expect(accepts({ reason: '  ' })).toBe(false);
    expect(accepts({ learners: [] })).toBe(false);
  });
});
