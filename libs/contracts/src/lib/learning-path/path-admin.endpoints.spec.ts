import { capturedPathAdmin as captured } from './path-admin.captured';
import { pathAdminEndpoints as e } from './path-admin.endpoints';

describe('pathAdminEndpoints', () => {
  it('declare the backend paths and methods, served by the backend', () => {
    expect(
      Object.entries(e).map(([key, endpoint]) => [
        key,
        endpoint.method,
        endpoint.path,
        endpoint.served,
      ]),
    ).toEqual([
      ['teams', 'get', '/api/v1/learning-paths/teams', undefined],
      ['courses', 'get', '/api/v1/learning-paths/courses', undefined],
      ['create', 'post', '/api/v1/learning-paths', undefined],
      ['path', 'get', '/api/v1/learning-paths/{pathId}', undefined],
      ['save', 'put', '/api/v1/learning-paths/{pathId}', undefined],
      ['preview', 'post', '/api/v1/learning-paths/{pathId}/preview', undefined],
      ['publish', 'post', '/api/v1/learning-paths/{pathId}/publish', undefined],
      ['archive', 'post', '/api/v1/learning-paths/{pathId}/archive', undefined],
      [
        'learners',
        'get',
        '/api/v1/learning-paths/{pathId}/learners',
        undefined,
      ],
      ['give', 'post', '/api/v1/learning-paths/{pathId}/learners', undefined],
      [
        'withdraw',
        'post',
        '/api/v1/learning-paths/{pathId}/learners/{userId}/withdraw',
        undefined,
      ],
    ]);
  });

  it('parses the captured answers without losing a field', () => {
    expect(e.teams.response.parse(captured.teams)).toEqual(captured.teams);
    expect(e.path.response.parse(captured.path)).toEqual(captured.path);
    expect(e.courses.response.parse(captured.courses)).toEqual(
      captured.courses,
    );
    expect(e.preview.response.parse(captured.preview)).toEqual(
      captured.preview,
    );
    expect(e.learners.response.parse(captured.learners)).toEqual(
      captured.learners,
    );
  });

  it('refuses a due date that is not a timestamp', () => {
    const [learner] = captured.learners.items;
    const answer = (dueAt: string) => ({
      ...captured.learners,
      items: [{ ...learner, dueAt }],
    });
    const accepts = (dueAt: string) =>
      e.learners.response.safeParse(answer(dueAt)).success;
    expect(['2026-12-22T16:59:59Z', '22/12/2026'].map(accepts)).toEqual([
      true,
      false,
    ]);
  });

  it('holds a stage to the limits of the server', () => {
    const save = (dueDays: number | null) =>
      e.save.body.safeParse({
        expectedVersion: 0,
        name: 'BA Tiền gửi',
        description: null,
        stages: [
          {
            stageId: null,
            name: 'Tuần đầu',
            description: null,
            dueDays,
            courses: [{ courseId: 1, required: true }],
          },
        ],
      }).success;
    expect([null, 0, 1, 365, 366].map(save)).toEqual([
      true,
      false,
      true,
      true,
      false,
    ]);
  });
});
