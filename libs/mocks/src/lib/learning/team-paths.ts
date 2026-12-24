import {
  ChangePathStatusCommandSchema,
  CreatePathCommandSchema,
  SavePathCommandSchema,
  type FieldError,
  type ManagedCourse,
  type ManagedPath,
  type Page,
  type PathCourseOption,
  type PathEditPreview,
  type SavePathCommand,
  type TeamPath,
} from '@lms/contracts';
import type { FakeRequest } from '../backend/fake-backend';
import { refuse, refuseFields } from './learning-reply';
import { PathLearners } from './path-learners';

/** A Nhóm as the paths need it; `managedTeams` of the directory lists those of the caller. */
export type ManagedTeam = Omit<TeamPath, 'path'>;

/** The Ban's courses; one was paused after paths had taken it. */
const courses: readonly Omit<ManagedCourse & PathCourseOption, 'required'>[] = [
  {
    courseId: 1,
    code: 'FE-DEMO-C1',
    title: 'Tổng quan hệ thống Core Banking',
    programName: 'Nền tảng nghiệp vụ Core Banking',
    issue: null,
  },
  {
    courseId: 2,
    code: 'FE-DEMO-C2',
    title: 'Quy trình quản lý thay đổi',
    programName: 'Vận hành hệ thống Core Banking',
    issue: null,
  },
  {
    courseId: 3,
    code: 'FE-DEMO-C3',
    title: 'Vận hành cuối ngày EOD/COB',
    programName: 'Vận hành hệ thống Core Banking',
    issue: null,
  },
  {
    courseId: 5,
    code: 'FE-DEMO-C5',
    title: 'Phân hệ tiền gửi',
    programName: 'Nền tảng nghiệp vụ Core Banking',
    issue: null,
  },
  {
    courseId: 6,
    code: 'FE-DEMO-C6',
    title: 'An toàn thông tin',
    programName: 'An toàn thông tin',
    issue: 'paused',
  },
];

const inPath = (courseId: number, required: boolean): ManagedCourse => {
  const { code, title, issue } =
    courses.find((course) => course.courseId === courseId) ??
    refuse('invalidReference');
  return { courseId, code, title, required, issue };
};

/** One published and one draft path, so the list shows each state a Nhóm can start from. */
const seededPaths: readonly Omit<ManagedPath, 'teamName' | 'orgName'>[] = [
  {
    pathId: 101,
    teamId: 2,
    name: 'BA CIF: 60 ngày đầu',
    description: null,
    status: 'published',
    rowVersion: 3,
    stages: [
      {
        stageId: 201,
        name: 'Nền tảng CIF',
        description: null,
        dueDays: 14,
        courses: [inPath(1, true), inPath(6, false)],
      },
    ],
  },
  {
    pathId: 102,
    teamId: 7,
    name: 'BA Tiền gửi',
    description: 'Cho cán bộ BA và QC mới của nhóm.',
    status: 'draft',
    rowVersion: 1,
    stages: [
      {
        stageId: 202,
        name: 'Tuần đầu',
        description: 'Làm quen với phân hệ tiền gửi.',
        dueDays: 7,
        courses: [inPath(1, true), inPath(6, true)],
      },
      {
        stageId: 203,
        name: 'Nghiệp vụ chính',
        description: null,
        dueDays: 30,
        courses: [inPath(5, false)],
      },
    ],
  },
];

type SentStage = SavePathCommand['stages'][number];

const requiredCourses = (stages: readonly SentStage[]) =>
  stages
    .flatMap((stage) => stage.courses)
    .filter((course) => course.required)
    .map((course) => course.courseId);

/** What a stage asks of its learners, without the texts. */
const obligations = (stages: readonly SentStage[]) =>
  JSON.stringify(
    stages.map(({ stageId, dueDays, courses }) => [
      stageId,
      dueDays,
      courses.map(({ courseId, required }) => [courseId, required]),
    ]),
  );

const missingRequired = (stages: readonly SentStage[]): FieldError[] =>
  stages.length
    ? stages.flatMap((stage, i) =>
        stage.courses.some((course) => course.required)
          ? []
          : [
              {
                field: `stages[${i}].courses`,
                code: 'REQUIRED',
                message: 'Chặng cần ít nhất một khóa bắt buộc.',
              },
            ],
      )
    : [
        {
          field: 'stages',
          code: 'REQUIRED',
          message: 'Lộ trình cần ít nhất một chặng.',
        },
      ];

/** The management side of the learning paths: one path per Nhóm, saved as a whole. */
export class TeamPaths {
  private paths = [...seededPaths];
  private nextId = 1000;
  private readonly followers = new PathLearners();

  constructor(
    private readonly managedTeams: (
      request: FakeRequest,
    ) => readonly ManagedTeam[],
  ) {}

  teams(request: FakeRequest): TeamPath[] {
    return this.managedTeams(request).map((team) => {
      const path =
        this.livePath(team.teamId) ??
        this.paths.find((row) => row.teamId === team.teamId);
      return {
        ...team,
        path: path
          ? {
              pathId: path.pathId,
              name: path.name,
              status: path.status,
              ...this.followers.counts(path.pathId),
            }
          : null,
      };
    });
  }

  courses(request: FakeRequest): Page<PathCourseOption> {
    this.team(request, Number(request.query['teamId']));
    const q = (request.query['q'] ?? '').trim().toLowerCase();
    const page = Number(request.query['page'] ?? 0);
    const size = Number(request.query['size'] ?? 20);
    const found = courses
      .filter(
        (course) =>
          !course.issue &&
          `${course.code} ${course.title}`.toLowerCase().includes(q),
      )
      .map(({ courseId, code, title, programName }) => ({
        courseId,
        code,
        title,
        programName,
      }));
    return {
      items: found.slice(page * size, (page + 1) * size),
      page,
      size,
      totalElements: found.length,
      totalPages: Math.ceil(found.length / size),
    };
  }

  path(request: FakeRequest): ManagedPath {
    const id = Number(request.params['pathId']);
    const path =
      this.paths.find((row) => row.pathId === id) ?? refuse('learningNotFound');
    const team = this.team(request, path.teamId);
    return { ...path, teamName: team.teamName, orgName: team.orgName };
  }

  create(request: FakeRequest): ManagedPath {
    const parsed = CreatePathCommandSchema.safeParse(request.body);
    if (!parsed.success) return refuse('validationFailed');
    const { teamId, name, description } = parsed.data;
    const team = this.team(request, teamId);
    if (this.livePath(teamId)) return refuse('learningDuplicate');
    const path = {
      pathId: this.nextId++,
      teamId,
      name,
      description,
      status: 'draft' as const,
      rowVersion: 0,
      stages: [],
    };
    this.paths.push(path);
    return { ...path, teamName: team.teamName, orgName: team.orgName };
  }

  save(request: FakeRequest): ManagedPath {
    const current = this.path(request);
    const parsed = SavePathCommandSchema.safeParse(request.body);
    if (!parsed.success) return refuse('validationFailed');
    const { expectedVersion, name, description, stages } = parsed.data;
    if (expectedVersion !== current.rowVersion)
      return refuse('learningConflict');
    if (current.status === 'archived') return refuse('stateConflict');
    const known = new Set(current.stages.map((stage) => stage.stageId));
    if (stages.some((s) => s.stageId !== null && !known.has(s.stageId))) {
      return refuse('invalidReference');
    }
    const problems =
      current.status === 'published' ? missingRequired(stages) : [];
    if (problems.length) return refuseFields('pathNotPublishable', problems);
    const saved: ManagedPath = {
      ...current,
      name,
      description,
      rowVersion: current.rowVersion + 1,
      stages: stages.map((stage) => ({
        ...stage,
        stageId: stage.stageId ?? this.nextId++,
        courses: stage.courses.map((course) =>
          inPath(course.courseId, course.required),
        ),
      })),
    };
    return this.keep(saved);
  }

  /** Every follower counts as affected once a stage changes; only the server knows who really is. */
  preview(request: FakeRequest): PathEditPreview {
    const current = this.path(request);
    const parsed = SavePathCommandSchema.safeParse(request.body);
    if (!parsed.success) return refuse('validationFailed');
    const { expectedVersion, stages } = parsed.data;
    if (expectedVersion !== current.rowVersion)
      return refuse('learningConflict');
    const before = requiredCourses(current.stages);
    const after = requiredCourses(stages);
    return {
      affectedLearners:
        obligations(stages) === obligations(current.stages)
          ? 0
          : this.followers.counts(current.pathId).activeLearners,
      requiredAdded: after.filter((id) => !before.includes(id)).length,
      requiredRemoved: before.filter((id) => !after.includes(id)).length,
      problems: current.status === 'published' ? missingRequired(stages) : [],
    };
  }

  publish(request: FakeRequest): ManagedPath {
    const current = this.readVersion(request);
    if (current.status === 'published') return refuse('stateConflict');
    if (current.status === 'archived' && this.livePath(current.teamId)) {
      return refuse('learningDuplicate');
    }
    const problems: FieldError[] = [
      ...missingRequired(current.stages),
      ...current.stages.flatMap((stage, i) =>
        stage.courses.flatMap((course, j) =>
          course.issue
            ? [
                {
                  field: `stages[${i}].courses[${j}]`,
                  code: course.issue.toUpperCase(),
                  message: 'Khóa đang tạm dừng.',
                },
              ]
            : [],
        ),
      ),
    ];
    if (problems.length) return refuseFields('pathNotPublishable', problems);
    return this.changeStatus(current, 'published');
  }

  archive(request: FakeRequest): ManagedPath {
    const current = this.readVersion(request);
    if (current.status !== 'published') return refuse('stateConflict');
    return this.changeStatus(current, 'archived');
  }

  learners(request: FakeRequest) {
    return this.followers.list(this.path(request), request);
  }

  give(request: FakeRequest) {
    return this.followers.give(this.path(request), request);
  }

  withdraw(request: FakeRequest) {
    return this.followers.withdraw(this.path(request), request);
  }

  /** The path to publish or retire, refused when the caller read an older version. */
  private readVersion(request: FakeRequest): ManagedPath {
    const current = this.path(request);
    const parsed = ChangePathStatusCommandSchema.safeParse(request.body);
    if (!parsed.success) return refuse('validationFailed');
    return parsed.data.expectedVersion === current.rowVersion
      ? current
      : refuse('learningConflict');
  }

  private changeStatus(
    path: ManagedPath,
    status: ManagedPath['status'],
  ): ManagedPath {
    return this.keep({ ...path, status, rowVersion: path.rowVersion + 1 });
  }

  private keep(path: ManagedPath): ManagedPath {
    this.paths = this.paths.map((row) =>
      row.pathId === path.pathId ? path : row,
    );
    return path;
  }

  private livePath(teamId: number) {
    return this.paths.find(
      (row) => row.teamId === teamId && row.status !== 'archived',
    );
  }

  private team(request: FakeRequest, teamId: number): ManagedTeam {
    return (
      this.managedTeams(request).find((team) => team.teamId === teamId) ??
      refuse('accessDenied')
    );
  }
}
