import { EnvelopeSchema } from '../http/envelope';
import { capturedLearnerProfile as captured } from './learner-profile.captured';
import { learnerProfileEndpoints as e } from './learner-profile.endpoints';

describe('learnerProfileEndpoints', () => {
  it('only read, from the backend', () => {
    const base = '/api/v1/reports/learners/{userId}';
    expect(
      Object.entries(e).map(([key, { method, path, served }]) => [
        key,
        method,
        path,
        served,
      ]),
    ).toEqual([
      ['overview', 'get', base, undefined],
      ['courses', 'get', `${base}/courses`, undefined],
      ['attempts', 'get', `${base}/attempts`, undefined],
    ]);
  });

  it.each([
    ['overview', e.overview, captured.overview],
    ['overview of someone without a unit', e.overview, captured.withoutUnit],
    ['courses', e.courses, captured.courses],
    ['attempts', e.attempts, captured.attempts],
  ] as const)('parses the captured %s without losing a field', (_, e, data) => {
    expect(e.response.parse(data)).toEqual(data);
  });

  it('reads the refusal as an error envelope', () => {
    expect(EnvelopeSchema.parse(captured.notFound)).toMatchObject({
      status: 'ERROR',
      messageCode: 'LEARNING-NOT_FOUND',
    });
  });
});
