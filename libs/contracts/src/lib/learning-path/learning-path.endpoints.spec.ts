import { capturedLearningPaths as captured } from './learning-path.captured';
import { learningPathEndpoints as e } from './learning-path.endpoints';

describe('learningPathEndpoints', () => {
  it('declare the backend paths and methods, served by the backend', () => {
    expect(
      Object.entries(e).map(([key, endpoint]) => [
        key,
        endpoint.method,
        endpoint.path,
        endpoint.served,
      ]),
    ).toEqual([
      ['paths', 'get', '/api/v1/me/learning/paths', undefined],
      ['path', 'get', '/api/v1/me/learning/paths/{pathId}', undefined],
    ]);
  });

  it.each([
    ['list', e.paths, captured.list],
    ['path of a learner under way', e.path, captured.learning],
    ['path of a new learner', e.path, captured.fresh],
    ['path of a new member of a Nhóm', e.path, captured.own],
    ['path between two stages', e.path, captured.betweenStages],
  ] as const)(
    'parses the captured %s without losing a field',
    (_, endpoint, data) => {
      expect(endpoint.response.parse(data)).toEqual(data);
    },
  );

  it('gives every captured course either an action or a reason', () => {
    for (const path of [
      captured.learning,
      captured.fresh,
      captured.own,
      captured.betweenStages,
    ]) {
      for (const course of path.stages.flatMap((s) => [...s.courses])) {
        expect(course.action === null).toBe(course.blockedReason !== null);
      }
    }
  });

  it('refuses a state it does not know', () => {
    expect(
      e.path.response.safeParse({ ...captured.fresh, state: 'overdue' })
        .success,
    ).toBe(false);
  });
});
