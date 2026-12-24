import {
  CreatePathCommandSchema,
  SavePathCommandSchema,
  type ManagedPath,
  type TeamPath,
} from '@lms/contracts';
import type { FakeRequest } from '../backend/fake-backend';
import { refuse } from './learning-reply';

/** A Nhóm as the paths need it; `managedTeams` of the directory lists those of the caller. */
export type ManagedTeam = Omit<TeamPath, 'path'>;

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
      { stageId: 201, name: 'Nền tảng CIF', description: null, dueDays: 14 },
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
      },
      { stageId: 203, name: 'Nghiệp vụ chính', description: null, dueDays: 30 },
    ],
  },
];

/** The management side of the learning paths: one path per Nhóm, saved as a whole. */
export class TeamPaths {
  private paths = [...seededPaths];
  private nextId = 1000;

  constructor(
    private readonly managedTeams: (
      request: FakeRequest,
    ) => readonly ManagedTeam[],
  ) {}

  teams(request: FakeRequest): TeamPath[] {
    return this.managedTeams(request).map((team) => {
      const path = this.paths.find((row) => row.teamId === team.teamId);
      return {
        ...team,
        path: path
          ? { pathId: path.pathId, name: path.name, status: path.status }
          : null,
      };
    });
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
    if (this.paths.some((row) => row.teamId === teamId)) {
      return refuse('learningDuplicate');
    }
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
    if (current.status !== 'draft') return refuse('stateConflict');
    const known = new Set(current.stages.map((stage) => stage.stageId));
    if (stages.some((s) => s.stageId !== null && !known.has(s.stageId))) {
      return refuse('invalidReference');
    }
    const saved: ManagedPath = {
      ...current,
      name,
      description,
      rowVersion: current.rowVersion + 1,
      stages: stages.map((stage) => ({
        ...stage,
        stageId: stage.stageId ?? this.nextId++,
      })),
    };
    this.paths = this.paths.map((row) =>
      row.pathId === saved.pathId ? saved : row,
    );
    return saved;
  }

  private team(request: FakeRequest, teamId: number): ManagedTeam {
    return (
      this.managedTeams(request).find((team) => team.teamId === teamId) ??
      refuse('accessDenied')
    );
  }
}
