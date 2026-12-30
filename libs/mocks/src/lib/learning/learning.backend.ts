import {
  assignmentEndpoints,
  courseEndpoints,
  editingEndpoints,
  courseFollowUpEndpoints,
  gamificationEndpoints,
  learnerEndpoints,
  RoleplayAnswerBodySchema,
  roleplayEndpoints,
  type RoleplayAnswer,
  type RoleplayDecisionResult,
  type RoleplayPlay,
  learnerProfileEndpoints,
  LearningStatusSchema,
  learningReportEndpoints,
  type AccountStatus,
  type LearnerProfileAttempt,
  type LearnerProfileCourse,
  type LearnerProfilePath,
  type LearningReportEnrollmentRow,
  type LearningStatus,
  feedbackEndpoints,
  certificateEndpoints,
  learningPathEndpoints,
  pathAdminEndpoints,
  personalEndpoints,
  trainingCatalogEndpoints,
  type AnyEndpoint,
  type AssignCourseCommand,
  type AssignmentDetail,
  type AssignmentEmailSummary,
  type AssignmentRecipient,
  type AssignmentSummary,
  type BusinessModule,
  type ChangeCourseStateCommand,
  type ChapterInput,
  type CourseCard,
  type CourseDetail,
  type CourseShare,
  type LearnerCourse,
  type LessonDetail,
  type LessonInput,
  type LearnerCourseDetail,
  type LearnerFacets,
  type LearningPath,
  type LearningPathSummary,
  type CreateCourseCommand,
  type CreateGroupCommand,
  type GroupDetail,
  type LearningAsset,
  type ReplaceMembersCommand,
  type RescheduleAssignmentCommand,
  type PublishAssignment,
  type RevokeRecipientCommand,
  type SaveCatalogItemCommand,
  type SaveTrainingFieldCommand,
  type SaveDraftCommand,
  type SaveLessonCommand,
  type SaveStructureCommand,
  PublishCourseCommandSchema,
  ShareCourseCommandSchema,
  type TrainingField,
  type TrainingProgram,
} from '@lms/contracts';
import type { FakeReply, FakeRequest } from '../backend/fake-backend';
import { BACKEND_RESPONSES } from '../backend-responses';
import { envelopeError, envelopeOk } from '../envelope';
import { AssetLibrary } from './asset.backend';
import { LearnerStudy } from './learner-session.backend';
import { LearningRefused, ok, refuse, refuseField } from './learning-reply';
import { LearnerCertificates } from './learner-certificates';
import { learningPathFixtures } from './learning-path.fixtures';
import { CourseFollowUp } from './course-follow-up';
import { TeamPaths, type ManagedTeam } from './team-paths';
import { LearnerLeaderboard } from './learner-leaderboard';
import { LearnerBadges } from './learner-badges';
import { GamificationAdmin } from './gamification-admin';
import { LearnerLevel } from './learner-level';
import { LearnerStreak } from './learner-streak';
import { LearnerFeedback } from './learner-feedback';
import { LearnerNotes } from './learner-notes';
import { LearnerReminders } from './learner-reminders';
import { dashboardOf, programGroupsOf } from './learner-dashboard';
import {
  filterRows,
  groupRows,
  learningCounts,
  rowsCsv,
  sortRows,
} from './learning-reports';
import {
  LearnerEnrollments,
  type EnrollmentRecord,
} from './learner-enrollments';
import {
  businessModuleFixtures,
  libraryAssetFixtures,
  learnerAssessmentFixtures,
  learnerCourseStateFixtures,
  learnerReminderFixtures,
  learningGroupFixtures,
  lessonFeedbackSeeds,
  lessonNoteSeeds,
  seedCourseDetails,
  trainingFieldFixtures,
  trainingProgramFixtures,
} from './learning.fixtures';

/** A person as the assignment resolver needs them. */
export interface LearningPerson {
  readonly userId: string;
  readonly orgId: number | null;
  readonly teamId: number | null;
  readonly email?: string | null;
}

export interface LearningAccount extends LearningPerson {
  readonly status: AccountStatus;
}

/** What the learning service asks the identity service: who calls, and who is in the org. */
export interface LearningDirectory {
  /** The caller's staff code; refuses (401, 403) like the identity service does. */
  callerId(request: FakeRequest): string;
  people(): readonly LearningPerson[];
  /** Anyone, whatever the account status; `people` lists only the active ones. */
  account(userId: string): LearningAccount | undefined;
  /** The Nhóm whose learning the caller manages; refuses (403) a caller who manages none. */
  managedTeams(request: FakeRequest): readonly ManagedTeam[];
  /** The current name of a person, team or org, kept on the target when it is assigned. */
  nameOf(
    type: 'user' | 'team' | 'org',
    id: string | number,
  ): string | undefined;
  /** The status of a quiz in the assessment service; `undefined` when it does not exist. */
  quizStatus(quizId: number): string | undefined;
  publishLessonQuizzes(
    request: FakeRequest,
    courseId: number,
    ids: readonly number[],
  ): void;
  /** Whether the person may write courses at all: an instructor or administrator. */
  isAuthor(userId: string): boolean;
  /** Whether the caller is a system admin (an admin role with a GLOBAL grant). */
  isSystemAdmin(request: FakeRequest): boolean;
  /** Who the caller's report grants cover; refuses (403) a caller with no report grant. */
  reportScope(request: FakeRequest): (person: LearningPerson) => boolean;
  dashboardScope(
    request: FakeRequest,
  ): (course: CourseDetail['course']) => boolean;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Handler = (request: FakeRequest) => FakeReply;

const DAY = 86_400_000;
const now = () => new Date().toISOString();

const num = (value: string | undefined): number | undefined =>
  value === undefined || value === '' ? undefined : Number(value);

function paged<T>(rows: readonly T[], query: Readonly<Record<string, string>>) {
  const page = num(query['page']) ?? 0;
  const size = num(query['size']) ?? 20;
  return {
    items: rows.slice(page * size, page * size + size),
    page,
    size,
    totalElements: rows.length,
    totalPages: Math.ceil(rows.length / size),
  };
}

interface CourseRecord {
  course: Mutable<CourseDetail['course']>;
  published: CourseDetail | null;
  draft: CourseDetail | null;
}

/** The tree as a learner reads it: the Kịch bản holds the answer key, so only `hasRoleplay` stays. */
const forLearner = (detail: CourseDetail): LearnerCourseDetail => ({
  ...detail,
  chapters: detail.chapters.map((chapter) => ({
    ...chapter,
    lessons: chapter.lessons.map((lesson) => ({
      ...lesson,
      blocks: lesson.blocks.map((block) => ({
        ...block,
        block: { ...block.block, roleplay: null },
      })),
    })),
  })),
});

/**
 * The backend's learning services in memory: training catalogue, course authoring with whole-tree
 * draft saves (new row ids on every save, `rowVersion` checks), the learner's catalogue,
 * assignments and learning groups. Progress and due dates are fixed fixtures, never computed.
 */
export class LearningBackend {
  /** Rollback point for the atomic course/exam authoring endpoint in the development backend. */
  checkpointCourseWrites(): () => void {
    const courses = structuredClone(this.courses);
    const nextId = this.nextId;
    return () => {
      this.courses = courses;
      this.nextId = nextId;
    };
  }
  private nextId = 5000;
  private fields: Mutable<TrainingField>[] = trainingFieldFixtures.map((f) => ({
    ...f,
  }));
  private modules: Mutable<BusinessModule>[] = businessModuleFixtures.map(
    (m) => ({ ...m }),
  );
  private programs: Mutable<TrainingProgram>[] = trainingProgramFixtures.map(
    (p) => ({ ...p }),
  );
  private courses: CourseRecord[] = seedCourseDetails().map((detail) => ({
    course: { ...detail.course },
    published: detail.course.publishedRevisionId ? detail : null,
    draft: detail.course.publishedRevisionId ? null : detail,
  }));
  private assignments: AssignmentDetail[] = [];
  private groups: GroupDetail[] = learningGroupFixtures.map((g) => ({
    group: { ...g.group },
    members: [...g.members],
  }));
  private shares: CourseShare[] = [];
  private assets: LearningAsset[] = [];
  private enrollments = new LearnerEnrollments(
    Object.entries(learnerCourseStateFixtures).flatMap(([userId, states]) =>
      states.flatMap((state) => {
        const detail = this.courses.find(
          (c) => c.course.id === state.courseId,
        )?.published;
        return detail
          ? [
              {
                userId,
                detail,
                state,
                origin: state.dueInDays !== null ? 'assignment' : 'self',
              } as const,
            ]
          : [];
      }),
    ),
  );

  private reminders = new LearnerReminders(learnerReminderFixtures);

  private readonly board: LearnerLeaderboard;

  private readonly streaks: LearnerStreak;
  private readonly levels: LearnerLevel;
  private readonly badges: LearnerBadges;
  private readonly gamification: GamificationAdmin;

  private notes = new LearnerNotes(
    this.enrollments,
    (request) => this.directory.callerId(request),
    lessonNoteSeeds,
  );

  private feedback = new LearnerFeedback(
    this.enrollments,
    (request) => this.directory.callerId(request),
    (userId) => this.directory.nameOf('user', userId),
    lessonFeedbackSeeds,
  );

  private certificates = new LearnerCertificates(
    this.enrollments,
    (request) => this.directory.callerId(request),
    (userId) => this.directory.nameOf('user', userId),
  );

  private followUp = new CourseFollowUp();

  private teamPaths = new TeamPaths((request) =>
    this.directory.managedTeams(request),
  );

  /** Who was invited to write each course, and when; an invited person does not manage it. */
  private readonly collaborators = new Map<number, Map<string, string>>();

  /** The solved decisions of each enrolment and Kịch bản, by `enrolmentId:key`. */
  private readonly roleplaySolved = new Map<string, Set<string>>();
  /** The very first answer of each person to each decision of a course's Kịch bản. */
  private readonly roleplayFirsts: {
    readonly courseId: number;
    readonly key: string;
    readonly userId: string;
    readonly decisionId: string;
    readonly optionId: string;
    readonly right: boolean;
  }[] = [];
  private study = new LearnerStudy(this.enrollments, (request) =>
    this.directory.callerId(request),
  );

  private library = new AssetLibrary({
    callerId: (request) => this.directory.callerId(request),
    assets: this.assets,
    seeded: libraryAssetFixtures,
    used: () => this.usedAssetIds(),
    coverOfVisibleCourse: (assetId) => this.coverOfVisibleCourse(assetId),
    id: () => this.id(),
  });

  /** How many reminders the person has due: what the mock's bell shows. */
  private learningPaths(request: FakeRequest): LearningPathSummary[] {
    return (learningPathFixtures[this.directory.callerId(request)] ?? []).map(
      ({
        pathId,
        name,
        audience,
        state,
        requiredDone,
        requiredTotal,
        own,
        stages,
      }) => ({
        pathId,
        name,
        audience,
        state,
        requiredDone,
        requiredTotal,
        currentStageName:
          stages.find((stage) => stage.state === 'open')?.name ?? null,
        own,
      }),
    );
  }

  private learningPath(request: FakeRequest): LearningPath {
    const id = num(request.params['pathId']);
    return (
      learningPathFixtures[this.directory.callerId(request)]?.find(
        (path) => path.pathId === id,
      ) ?? refuse('learningNotFound')
    );
  }

  /** The course's draft holds content the assistant proposed: publishing asks for the review. */
  markAiGenerated(courseId: number): void {
    const record = this.courses.find((c) => c.course.id === courseId);
    if (record?.draft)
      record.draft = {
        ...record.draft,
        revision: { ...record.draft.revision, aiGenerated: true },
      };
  }

  /** Who owns a course and the program of its latest revision, for the quiz service. */
  courseOwnership(courseId: number | null) {
    const record = this.courses.find((c) => c.course.id === courseId);
    if (!record) return undefined;
    const detail = record.draft ?? record.published;
    return {
      ownerOrgId: record.course.ownerOrgId,
      ownerTeamId: record.course.ownerTeamId,
      ownerUserId: record.course.ownerUserId,
      programId: detail?.revision.programId ?? null,
    };
  }

  dueReminderCount(userId: string): number {
    return this.reminders.due(userId).length;
  }

  /** Rows the progress export allows; the real limit is 10,000. */
  exportRowLimit = 10_000;

  constructor(private readonly directory: LearningDirectory) {
    this.board = new LearnerLeaderboard(directory);
    this.streaks = new LearnerStreak(directory);
    this.levels = new LearnerLevel(directory);
    this.badges = new LearnerBadges(directory);
    this.gamification = new GamificationAdmin(directory);
  }

  /** The endpoints this service answers, for the fake backend's table. */
  entries(): [AnyEndpoint, Handler][] {
    const table: [AnyEndpoint, Handler][] = [
      [
        trainingCatalogEndpoints.listFields,
        (r) => this.listCatalog(r, this.fields, 'ownerOrgId'),
      ],
      [
        trainingCatalogEndpoints.createField,
        (r) => this.saveFieldModules(r, false),
      ],
      [
        trainingCatalogEndpoints.updateField,
        (r) => this.saveFieldModules(r, true),
      ],
      [
        trainingCatalogEndpoints.listPrograms,
        (r) => this.listCatalog(r, this.programs, 'ownerOrgId'),
      ],
      [
        trainingCatalogEndpoints.createProgram,
        (r) => this.createCatalog(r, this.programs),
      ],
      [
        trainingCatalogEndpoints.updateProgram,
        (r) => this.updateCatalog(r, this.programs),
      ],
      [
        trainingCatalogEndpoints.listModules,
        (r) => this.listCatalog(r, this.modules, 'fieldId'),
      ],
      [
        trainingCatalogEndpoints.createModule,
        (r) => this.createCatalog(r, this.modules),
      ],
      [
        trainingCatalogEndpoints.updateModule,
        (r) => this.updateCatalog(r, this.modules),
      ],
      [trainingCatalogEndpoints.deleteModule, (r) => this.deleteModule(r)],
      [courseEndpoints.instructorCourses, (r) => this.instructorCourses(r)],
      [courseEndpoints.createCourse, (r) => this.createCourse(r)],
      [
        courseEndpoints.getCourse,
        (r) => this.withAuthoring(r, this.getCourse(r)),
      ],
      [
        courseEndpoints.openDraft,
        (r) => this.withAuthoring(r, this.openDraft(r)),
      ],
      [courseEndpoints.saveDraft, (r) => this.saveDraft(r)],
      [
        courseEndpoints.saveLesson,
        (r) => this.withAuthoring(r, this.saveLesson(r)),
      ],
      [
        courseEndpoints.saveStructure,
        (r) => this.withAuthoring(r, this.saveStructure(r)),
      ],
      [editingEndpoints.collaborators, (r) => this.listCollaborators(r)],
      [editingEndpoints.collaboratorCandidates, (r) => this.candidates(r)],
      [editingEndpoints.inviteCollaborator, (r) => this.invite(r)],
      [editingEndpoints.removeCollaborator, (r) => this.removeCollaborator(r)],
      [courseEndpoints.publish, (r) => this.publish(r)],
      [courseEndpoints.changeState, (r) => this.changeState(r)],
      [courseEndpoints.copyCourse, (r) => this.copyCourse(r)],
      [courseEndpoints.shares, (r) => this.listShares(r)],
      [courseEndpoints.share, (r) => this.share(r)],
      [courseEndpoints.roleplayResults, (r) => this.roleplayResults(r)],
      ...this.library.entries(),
      [learnerEndpoints.catalog, (r) => this.learnerList(r, false)],
      [learnerEndpoints.myCourses, (r) => this.learnerList(r, true)],
      [learnerEndpoints.course, (r) => this.learnerCourse(r)],
      [learnerEndpoints.facets, (r) => this.facets(r)],
      [learnerEndpoints.progressSummary, (r) => this.progressSummary(r)],
      [learnerEndpoints.dashboard, (r) => this.dashboard(r)],
      [learnerEndpoints.dashboardPrograms, (r) => this.dashboardPrograms(r)],
      [learnerEndpoints.exportProgress, (r) => this.exportProgress(r)],
      [learningReportEndpoints.dashboard, (r) => this.managementDashboard(r)],
      [
        learningReportEndpoints.summary,
        (r) =>
          ok({
            dataAsOf: now(),
            timeZone: 'Asia/Ho_Chi_Minh',
            counts: learningCounts(this.reportRows(r)),
          }),
      ],
      [
        learningReportEndpoints.groups,
        (r) =>
          ok(paged(groupRows(this.reportRows(r), r.query['groupBy']), r.query)),
      ],
      [
        learningReportEndpoints.enrollments,
        (r) =>
          ok(paged(sortRows(this.reportRows(r), r.query['sort']), r.query)),
      ],
      [learningReportEndpoints.exportEnrollments, (r) => this.exportReport(r)],
      [learnerProfileEndpoints.overview, (r) => this.learnerProfile(r)],
      [learnerProfileEndpoints.courses, (r) => this.learnerProfileCourses(r)],
      [learnerProfileEndpoints.attempts, (r) => this.learnerProfileAttempts(r)],
      [
        learnerEndpoints.reminders,
        (r) => ok(this.reminders.due(this.directory.callerId(r))),
      ],
      [
        learnerEndpoints.reminderInbox,
        (r) => ok(this.reminders.inbox(this.directory.callerId(r))),
      ],
      [
        learnerEndpoints.markReminderRead,
        (r) =>
          ok(
            this.reminders.read(
              this.directory.callerId(r),
              num(r.params['reminderId']) ?? 0,
            ),
          ),
      ],
      [
        learnerEndpoints.markReminderSeen,
        (r) =>
          ok(
            this.reminders.seen(
              this.directory.callerId(r),
              num(r.params['reminderId']) ?? 0,
            ),
          ),
      ],
      [
        learnerEndpoints.deleteReminder,
        (r) =>
          ok(
            this.reminders.delete(
              this.directory.callerId(r),
              num(r.params['reminderId']) ?? 0,
            ),
          ),
      ],
      [learnerEndpoints.myPoints, (r) => ok(this.board.points(r))],
      [learnerEndpoints.myStreak, (r) => ok(this.streaks.streak(r))],
      [learnerEndpoints.weeklyActivity, (r) => ok(this.streaks.weekly(r))],
      [learnerEndpoints.myLevel, (r) => ok(this.levels.level(r))],
      [learnerEndpoints.myBadges, (r) => ok(this.badges.badges(r))],
      [gamificationEndpoints.config, (r) => ok(this.gamification.current(r))],
      [
        gamificationEndpoints.configVersions,
        (r) => ok(this.gamification.history(r)),
      ],
      [gamificationEndpoints.saveConfig, (r) => ok(this.gamification.save(r))],
      [
        gamificationEndpoints.calendar,
        (r) => ok(this.gamification.calendar(r)),
      ],
      [
        gamificationEndpoints.saveCalendar,
        (r) => ok(this.gamification.saveCalendar(r)),
      ],
      [gamificationEndpoints.badges, (r) => ok(this.gamification.badgeList(r))],
      [
        gamificationEndpoints.createBadge,
        (r) => ok(this.gamification.createBadge(r)),
      ],
      [
        gamificationEndpoints.updateBadge,
        (r) => ok(this.gamification.updateBadge(r)),
      ],
      [
        gamificationEndpoints.retireBadge,
        (r) => ok(this.gamification.retireBadge(r)),
      ],
      [gamificationEndpoints.impact, (r) => ok(this.gamification.impact(r))],
      [
        gamificationEndpoints.exportImpact,
        (r) => this.gamification.exportImpact(r),
      ],
      [learnerEndpoints.leaderboard, (r) => ok(this.board.leaderboard(r))],
      [learnerEndpoints.unitLeaderboard, (r) => ok(this.board.units(r))],
      [learnerEndpoints.myPreferences, (r) => ok(this.board.preferences(r))],
      [
        learnerEndpoints.updateMyPreferences,
        (r) => ok(this.board.updatePreferences(r)),
      ],
      [personalEndpoints.lessonNotes, (r) => ok(this.notes.notesOf(r))],
      [personalEndpoints.addNote, (r) => ok(this.notes.addNote(r))],
      [personalEndpoints.deleteNote, (r) => ok(this.notes.deleteNote(r))],
      [personalEndpoints.lessonBookmarks, (r) => ok(this.notes.bookmarksOf(r))],
      [
        personalEndpoints.toggleBookmark,
        (r) => ok(this.notes.toggleBookmark(r)),
      ],
      [
        personalEndpoints.deleteBookmark,
        (r) => ok(this.notes.deleteBookmark(r)),
      ],
      [personalEndpoints.saved, (r) => ok(this.notes.saved(r))],
      [
        feedbackEndpoints.lessonFeedback,
        (r) => ok(this.feedback.lessonFeedback(r)),
      ],
      [feedbackEndpoints.rateLesson, (r) => ok(this.feedback.rate(r))],
      [feedbackEndpoints.sendFeedback, (r) => ok(this.feedback.send(r))],
      [feedbackEndpoints.lessonComments, (r) => ok(this.feedback.comments(r))],
      [
        certificateEndpoints.certificates,
        (r) => ok(this.certificates.certificates(r)),
      ],
      [
        certificateEndpoints.certificate,
        (r) => ok(this.certificates.certificate(r)),
      ],
      [learningPathEndpoints.paths, (r) => ok(this.learningPaths(r))],
      [learningPathEndpoints.path, (r) => ok(this.learningPath(r))],
      [pathAdminEndpoints.teams, (r) => ok(this.teamPaths.teams(r))],
      [pathAdminEndpoints.path, (r) => ok(this.teamPaths.path(r))],
      [pathAdminEndpoints.create, (r) => ok(this.teamPaths.create(r))],
      [pathAdminEndpoints.save, (r) => ok(this.teamPaths.save(r))],
      [pathAdminEndpoints.courses, (r) => ok(this.teamPaths.courses(r))],
      [pathAdminEndpoints.preview, (r) => ok(this.teamPaths.preview(r))],
      [pathAdminEndpoints.publish, (r) => ok(this.teamPaths.publish(r))],
      [pathAdminEndpoints.archive, (r) => ok(this.teamPaths.archive(r))],
      [pathAdminEndpoints.learners, (r) => ok(this.teamPaths.learners(r))],
      [pathAdminEndpoints.give, (r) => ok(this.teamPaths.give(r))],
      [pathAdminEndpoints.withdraw, (r) => ok(this.teamPaths.withdraw(r))],
      [courseFollowUpEndpoints.overview, (r) => ok(this.followUp.overview(r))],
      [courseFollowUpEndpoints.learners, (r) => ok(this.followUp.learners(r))],
      [courseFollowUpEndpoints.lessons, (r) => ok(this.followUp.lessons(r))],
      [
        courseFollowUpEndpoints.questions,
        (r) => ok(this.followUp.questions(r)),
      ],
      [courseFollowUpEndpoints.remind, (r) => ok(this.followUp.remind(r))],
      [courseFollowUpEndpoints.extend, (r) => ok(this.followUp.extend(r))],
      [learnerEndpoints.enroll, (r) => this.enroll(r)],
      [learnerEndpoints.enrollment, (r) => this.enrollmentDetail(r)],
      [roleplayEndpoints.play, (r) => this.roleplayPlay(r)],
      [roleplayEndpoints.answer, (r) => this.roleplayAnswer(r)],
      [learnerEndpoints.openSession, (r) => this.study.openSession(r)],
      [learnerEndpoints.saveProgress, (r) => this.study.saveProgress(r)],
      [assignmentEndpoints.courseAssignments, (r) => this.courseAssignments(r)],
      [assignmentEndpoints.assignCourse, (r) => this.assignCourse(r)],
      [assignmentEndpoints.getAssignment, (r) => this.getAssignment(r)],
      [assignmentEndpoints.revokeRecipient, (r) => this.revokeRecipient(r)],
      [assignmentEndpoints.orgAssignments, (r) => this.orgAssignments(r)],
      [
        assignmentEndpoints.rescheduleAssignment,
        (r) => this.rescheduleAssignment(r),
      ],
      [assignmentEndpoints.remindAssignment, (r) => this.remindAssignment(r)],
      [assignmentEndpoints.revokeAssignment, (r) => this.revokeAssignment(r)],
      [assignmentEndpoints.listGroups, (r) => this.listGroups(r)],
      [assignmentEndpoints.createGroup, (r) => this.createGroup(r)],
      [assignmentEndpoints.getGroup, (r) => this.getGroup(r)],
      [assignmentEndpoints.replaceMembers, (r) => this.replaceMembers(r)],
    ];
    return table.map(([endpoint, handler]) => [
      endpoint,
      (request) => {
        try {
          this.directory.callerId(request);
          return handler(request);
        } catch (error) {
          if (error instanceof LearningRefused) return error.reply;
          throw error;
        }
      },
    ]);
  }

  private id(): number {
    return this.nextId++;
  }

  /**
   * Whether `assetId` is the cover of a published, active course; `undefined` when no draft or
   * published revision uses it as its cover.
   */
  private coverOfVisibleCourse(assetId: number): boolean | undefined {
    const covering = this.courses.filter((record) =>
      [record.published, record.draft].some(
        (detail) => detail?.revision.coverAssetId === assetId,
      ),
    );
    if (covering.length === 0) return undefined;
    return covering.some(
      (record) =>
        record.published?.revision.coverAssetId === assetId &&
        record.course.lifecycleStatus === 'active',
    );
  }

  /** The assets some draft or published tree of any course still uses. */
  private usedAssetIds(): Set<number> {
    const ids = new Set<number>();
    for (const record of this.courses) {
      for (const detail of [record.published, record.draft]) {
        const cover = detail?.revision.coverAssetId;
        if (cover) ids.add(cover);
        for (const chapter of detail?.chapters ?? []) {
          for (const lesson of chapter.lessons) {
            for (const block of lesson.blocks) {
              for (const { asset } of block.assets) ids.add(asset.id);
            }
          }
        }
      }
    }
    return ids;
  }

  // ---- training catalogue -------------------------------------------------------------------

  private saveFieldModules(request: FakeRequest, update: boolean): FakeReply {
    const fields = structuredClone(this.fields),
      modules = structuredClone(this.modules),
      nextId = this.nextId;
    try {
      const { modules: changes, ...body } =
        request.body as SaveTrainingFieldCommand;
      const reply = update
        ? this.updateCatalog({ ...request, body }, this.fields)
        : this.createCatalog({ ...request, body }, this.fields);
      const field = reply.body.data as TrainingField;
      const seen = new Set<number>();
      for (const change of changes ?? []) {
        if (change.id !== undefined) {
          const existing = this.modules.find((m) => m.id === change.id);
          if (!update || seen.has(change.id) || existing?.fieldId !== field.id)
            refuse('stateConflict');
          seen.add(change.id);
        }
        const rowRequest = {
          ...request,
          params: { id: String(change.id ?? '') },
          query: { expectedVersion: String(change.expectedVersion ?? '') },
          body: { ...change, ownerOrgId: field.ownerOrgId, fieldId: field.id },
        };
        if (change.deleted) this.deleteModule(rowRequest);
        else if (change.id) this.updateCatalog(rowRequest, this.modules);
        else this.createCatalog(rowRequest, this.modules);
      }
      return reply;
    } catch (error) {
      this.fields = fields;
      this.modules = modules;
      this.nextId = nextId;
      throw error;
    }
  }

  private deleteModule(request: FakeRequest): FakeReply {
    const id = num(request.params['id']);
    const row = this.modules.find((m) => m.id === id);
    if (!row) return refuse('resourceNotFound');
    if (row.rowVersion !== num(request.query['expectedVersion']))
      refuse('stateConflict');
    if (
      this.courses.some((course) =>
        [course.draft, course.published].some(
          (revision) => revision?.revision.moduleId === id,
        ),
      )
    )
      refuse('stateConflict');
    this.modules = this.modules.filter((m) => m.id !== id);
    return ok(null);
  }

  private listCatalog<T extends { sortNo?: number | null }>(
    request: FakeRequest,
    rows: readonly T[],
    key: 'ownerOrgId' | 'fieldId',
  ): FakeReply {
    const owner = num(request.query[key]);
    const matching = rows
      .filter((row) => (row as Record<string, unknown>)[key] === owner)
      .sort((a, b) => (a.sortNo ?? 0) - (b.sortNo ?? 0));
    return ok(paged(matching, request.query));
  }

  private createCatalog<T extends { id: number; code: string }>(
    request: FakeRequest,
    rows: T[],
  ): FakeReply {
    const command = request.body as SaveCatalogItemCommand;
    if (
      rows.some(
        (row) =>
          row.code.toLowerCase() === command.code.toLowerCase() &&
          (!Object.is(rows, this.modules) ||
            (row as unknown as BusinessModule).fieldId === command.fieldId),
      )
    ) {
      refuse('stateConflict');
    }
    const created = {
      ...command,
      id: this.id(),
      description: command.description ?? null,
      sortNo: command.sortNo ?? rows.length + 1,
      rowVersion: 0,
      createTime: now(),
      updateTime: now(),
    } as unknown as T;
    rows.push(created);
    return ok(created);
  }

  private updateCatalog<
    T extends { id: number; code: string; rowVersion: number },
  >(request: FakeRequest, rows: T[]): FakeReply {
    const row = rows.find((r) => r.id === num(request.params['id']));
    if (!row) return refuse('resourceNotFound');
    if (row.rowVersion !== num(request.query['expectedVersion']))
      refuse('stateConflict');
    const {
      ownerOrgId: _org,
      fieldId: _field,
      ...command
    } = request.body as SaveCatalogItemCommand;
    if (
      rows.some(
        (other) =>
          other.id !== row.id &&
          other.code.toLowerCase() === command.code.toLowerCase() &&
          (!Object.is(rows, this.modules) ||
            (other as unknown as BusinessModule).fieldId ===
              (row as unknown as BusinessModule).fieldId),
      )
    )
      refuse('stateConflict');
    Object.assign(row, command, {
      rowVersion: row.rowVersion + 1,
      updateTime: now(),
    });
    return ok(row);
  }

  // ---- courses ------------------------------------------------------------------------------

  private record(request: FakeRequest): CourseRecord {
    const record = this.courses.find(
      (c) => c.course.id === num(request.params['courseId']),
    );
    return record ?? refuse('resourceNotFound');
  }

  /** The revision an author works on: the draft, else the published one. */
  private latest(record: CourseRecord): CourseDetail {
    const detail = record.draft ?? record.published;
    if (!detail) return refuse('resourceNotFound');
    return { ...detail, course: { ...record.course } };
  }

  private card(record: CourseRecord, revision: CourseDetail): CourseCard {
    const lessons = revision.chapters.flatMap((c) => c.lessons);
    const people = new Set(
      this.assignments
        .filter((a) => a.assignment.courseId === record.course.id)
        .flatMap((a) =>
          a.recipients
            .filter((r) => r.status === 'active')
            .map((r) => r.userId),
        ),
    );
    const program = this.programs.find(
      (p) => p.id === revision.revision.programId,
    );
    const module = this.modules.find(
      (m) => m.id === revision.revision.moduleId,
    );
    const field = this.fields.find((f) => f.id === program?.fieldId);
    return {
      courseId: record.course.id,
      revisionId: revision.revision.id,
      code: record.course.code,
      title: revision.revision.title,
      programId: revision.revision.programId,
      moduleId: revision.revision.moduleId,
      level: revision.revision.level,
      requirement: revision.revision.defaultRequirement,
      publicationState: record.published ? 'published' : 'draft',
      lifecycleStatus: record.course.lifecycleStatus,
      lessonCount: lessons.length,
      durationSeconds: lessons.reduce(
        (sum, l) => sum + (l.lesson.estimatedDurationSeconds ?? 0),
        0,
      ),
      assignedCount: people.size,
      updateTime: record.course.updateTime,
      fieldId: field?.id ?? null,
      fieldName: field?.name ?? null,
      programName: program?.name ?? null,
      moduleName: module?.name ?? null,
      failed: false,
      bestScorePercent: null,
      rating: this.feedback.courseRating(record.course.id),
      certificateId: null,
      coverAssetId: revision.revision.coverAssetId ?? null,
    };
  }

  private matches(
    card: CourseCard,
    query: Readonly<Record<string, string>>,
  ): boolean {
    const q = query['q']?.trim().toLowerCase();
    const fieldId = num(query['fieldId']);
    return (
      (!q || `${card.code} ${card.title ?? ''}`.toLowerCase().includes(q)) &&
      (fieldId === undefined || card.fieldId === fieldId) &&
      (num(query['programId']) === undefined ||
        card.programId === num(query['programId'])) &&
      (num(query['moduleId']) === undefined ||
        card.moduleId === num(query['moduleId'])) &&
      (query['withoutModule'] !== 'true' || card.moduleName == null) &&
      (!query['level'] || card.level === query['level']) &&
      (!query['requirement'] || card.requirement === query['requirement'])
    );
  }

  private sorted(cards: CourseCard[], sort: string | undefined): CourseCard[] {
    const [field, dir] = (sort ?? 'updateTime,desc').split(',');
    const sign = dir === 'desc' ? -1 : 1;
    const value = (card: CourseCard): string | number =>
      field === 'title'
        ? (card.title ?? card.code)
        : field === 'progressPercent'
          ? (card.progressPercent ?? -1)
          : field === 'dueAt'
            ? (card.dueAt ?? '9999')
            : field === 'startedAt' ||
                field === 'lastAccessAt' ||
                field === 'completedAt'
              ? (card[field] ?? '')
              : field === 'id'
                ? (card.courseId ?? 0)
                : (card.updateTime ?? '');
    return cards.sort((a, b) => {
      const x = value(a);
      const y = value(b);
      return (
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), 'vi')) * sign
      );
    });
  }

  private instructorCourses(request: FakeRequest): FakeReply {
    const state = request.query['state'];
    const cards = this.courses
      .map((record) => ({
        ...this.card(record, this.latest(record)),
        invited: !this.manages(record, request),
      }))
      .filter((card) => this.matches(card, request.query))
      .filter(
        (card) =>
          !state ||
          card.publicationState === state ||
          card.lifecycleStatus === state,
      );
    return ok(paged(this.sorted(cards, request.query['sort']), request.query));
  }

  private createCourse(request: FakeRequest): FakeReply {
    const command = request.body as CreateCourseCommand;
    if (
      this.courses.some(
        (c) => c.course.code.toLowerCase() === command.code.toLowerCase(),
      )
    ) {
      refuse('learningDuplicate');
    }
    const courseId = this.id();
    const empty: CourseDetail = {
      course: {
        id: courseId,
        code: command.code,
        ownerOrgId: command.ownerOrgId,
        ownerTeamId: command.ownerTeamId ?? null,
        ownerUserId: this.directory.callerId(request),
        publishedRevisionId: null,
        lifecycleStatus: 'active',
        copiedFromCourseId: null,
        rowVersion: 0,
        createTime: now(),
        updateTime: now(),
      },
      revision: this.emptyRevision(courseId, 1, command.title ?? null),
      objectives: [],
      chapters: [],
      completionRule: null,
      finalQuizId: null,
    };
    // The draft is written like a save: its title wins over `title`, and the tree is stored whole.
    const detail = command.draft
      ? this.writeDraft(
          empty,
          {
            ...command.draft,
            title: command.draft.title ?? command.title,
          },
          this.callerName(request),
        )
      : empty;
    this.courses.push({
      course: { ...detail.course },
      published: null,
      draft: detail,
    });
    return ok(detail);
  }

  private emptyRevision(
    courseId: number,
    revisionNo: number,
    title: string | null,
  ) {
    return {
      id: this.id(),
      courseId,
      revisionNo,
      state: 'draft',
      basedOnRevisionId: null,
      programId: null,
      moduleId: null,
      title,
      summary: null,
      level: null,
      defaultRequirement: 'mandatory' as const,
      coverAssetId: null,
      coverIcon: null,
      coverColor: null,
      publishedAt: null,
      publishedBy: null,
      rowVersion: 0,
      createTime: now(),
      updateTime: now(),
    };
  }

  private getCourse(request: FakeRequest): FakeReply {
    const record = this.record(request);
    const revisionId = num(request.query['revisionId']);
    if (revisionId === undefined) return ok(this.latest(record));
    const detail = [record.draft, record.published].find(
      (d) => d?.revision.id === revisionId,
    );
    return detail
      ? ok({ ...detail, course: { ...record.course } })
      : refuse('resourceNotFound');
  }

  private openDraft(request: FakeRequest): FakeReply {
    const record = this.record(request);
    if (record.draft) return ok(this.latest(record));
    const base = record.published ?? refuse('resourceNotFound');
    const revisionId = this.id();
    record.draft = this.rebuild(
      {
        ...base,
        revision: {
          ...base.revision,
          id: revisionId,
          revisionNo: base.revision.revisionNo + 1,
          state: 'draft',
          basedOnRevisionId: base.revision.id,
          publishedAt: null,
          publishedBy: null,
          rowVersion: 0,
        },
      },
      this.toInput(base),
      { fromSource: true },
    );
    return ok(this.latest(record));
  }

  /** The tree of a revision as the save command spells it. */
  private toInput(detail: CourseDetail): ChapterInput[] {
    return detail.chapters.map((c) => ({
      title: c.chapter.title,
      lessons: c.lessons.map((l) => this.toLessonInput(l)),
    }));
  }

  private toLessonInput(l: LessonDetail): LessonInput {
    return {
      title: l.lesson.title,
      lessonType: l.lesson.lessonType,
      scormPackageId: l.lesson.scormPackageId ?? null,
      scormCompletionRule: l.lesson.scormCompletionRule ?? null,
      ...(l.lesson.quizId ? { quizId: l.lesson.quizId } : {}),
      estimatedDurationSeconds: l.lesson.estimatedDurationSeconds ?? 0,
      isRequired: l.lesson.isRequired ?? true,
      blocks: l.blocks.map((b) => ({
        blockType: b.block.blockType,
        title: b.block.title,
        body: b.block.body ?? undefined,
        bodyFormat: b.block.bodyFormat ?? undefined,
        completionMode: b.block.completionMode,
        completionThreshold: b.block.completionThreshold ?? undefined,
        isRequired: b.block.isRequired ?? true,
        assets: b.assets.map((a) => ({
          assetId: a.asset.id,
          usage: a.usage.usage,
          caption: a.usage.caption ?? undefined,
          altText: a.usage.altText ?? undefined,
        })),
        steps: b.steps.map((s) => ({
          title: s.title,
          description: s.description ?? undefined,
        })),
        videoChapters: b.block.videoChapters,
        transcript: b.block.transcript,
        allowSeeking: b.block.allowSeeking,
        flow: b.block.flow ?? undefined,
        roleplay: b.block.roleplay ?? undefined,
      })),
    };
  }

  /** The full name of whoever calls. */
  callerName(request: FakeRequest): string | null {
    const id = this.directory.callerId(request);
    return this.directory.nameOf('user', id) ?? null;
  }

  /** Every id the command sends is a row of this draft, sent once; otherwise nothing is saved. */
  private requireOwnRows(
    draft: CourseDetail,
    chapters: readonly ChapterInput[],
  ): void {
    const own = (
      sent: readonly (number | undefined)[],
      saved: readonly number[],
    ) => {
      const ids = sent.filter((id) => id !== undefined);
      if (
        new Set(ids).size !== ids.length ||
        ids.some((id) => !saved.includes(id))
      )
        refuse('invalidReference');
    };
    const saved = draft.chapters.flatMap((c) => c.lessons);
    const sent = chapters.flatMap((c) => c.lessons);
    own(
      chapters.map((c) => c.chapterId),
      draft.chapters.map((c) => c.chapter.id),
    );
    own(
      sent.map((l) => l.lessonId),
      saved.map((l) => l.lesson.id),
    );
    own(
      sent.flatMap((l) => l.blocks.map((b) => b.blockId)),
      saved.flatMap((l) => l.blocks.map((b) => b.block.id)),
    );
  }

  /**
   * A revision with the given tree, as the backend saves it: a row sent with its id keeps it, any
   * other gets a new one. A saved lesson keeps its version, time and last editor while its content
   * is the same; `editor` is named on the others. `fromSource` links each row to the one at the
   * same place in `base` (a cloned draft).
   */
  private rebuild(
    base: CourseDetail,
    chapters: readonly ChapterInput[],
    {
      fromSource = false,
      editor = null,
    }: { fromSource?: boolean; editor?: string | null } = {},
  ): CourseDetail {
    const revisionId = base.revision.id;
    const stamp = { rowVersion: 0, createTime: now(), updateTime: now() };
    const savedLessons = new Map(
      base.chapters.flatMap((c) => c.lessons).map((l) => [l.lesson.id, l]),
    );
    return {
      ...base,
      chapters: chapters.map((chapter, ci) => {
        const chapterId = chapter.chapterId ?? this.id();
        const sourceChapter = fromSource ? base.chapters[ci] : undefined;
        return {
          chapter: {
            id: chapterId,
            revisionId,
            title: chapter.title,
            sortNo: ci + 1,
            sourceChapterId: sourceChapter?.chapter.id ?? null,
            ...stamp,
          },
          lessons: chapter.lessons.map((lesson, li) => {
            const lessonId = lesson.lessonId ?? this.id();
            const saved = savedLessons.get(lessonId);
            const sourceLesson = sourceChapter?.lessons[li];
            const written: LessonDetail = {
              lesson: {
                id: lessonId,
                chapterId,
                title: lesson.title,
                lessonType: lesson.lessonType,
                quizId: lesson.quizId ?? null,
                scormPackageId: lesson.scormPackageId ?? null,
                scormCompletionRule:
                  lesson.lessonType === 'scorm'
                    ? (lesson.scormCompletionRule ?? 'completed_or_passed')
                    : null,
                estimatedDurationSeconds: lesson.estimatedDurationSeconds,
                isRequired: lesson.isRequired ?? true,
                sortNo: li + 1,
                sourceLessonId:
                  sourceLesson?.lesson.id ??
                  saved?.lesson.sourceLessonId ??
                  null,
                aiState: saved?.lesson.aiState,
                lastEditedBy: editor,
                ...stamp,
              },
              blocks: lesson.blocks.map((block, bi) => {
                const blockId = block.blockId ?? this.id();
                return {
                  block: {
                    id: blockId,
                    lessonId,
                    blockType: block.blockType,
                    title: block.title,
                    body: block.body ?? null,
                    bodyFormat: block.bodyFormat ?? null,
                    completionMode: block.completionMode,
                    completionThreshold: block.completionThreshold ?? null,
                    isRequired: block.isRequired ?? true,
                    sortNo: bi + 1,
                    sourceBlockId: sourceLesson?.blocks[bi]?.block.id ?? null,
                    videoChapters: block.videoChapters ?? [],
                    transcript: block.transcript ?? [],
                    allowSeeking: block.allowSeeking ?? false,
                    flow: block.flow ?? null,
                    hasRoleplay: !!block.roleplay,
                    roleplay: block.roleplay ?? null,
                    ...stamp,
                  },
                  assets: block.assets.flatMap((use, ai) => {
                    const asset = this.library.asset(use.assetId);
                    return asset
                      ? [
                          {
                            usage: {
                              id: this.id(),
                              blockId,
                              assetId: asset.id,
                              usage: use.usage,
                              caption: use.caption ?? null,
                              altText: use.altText ?? null,
                              sortNo: ai + 1,
                              ...stamp,
                            },
                            asset,
                          },
                        ]
                      : [];
                  }),
                  steps: block.steps.map((step, si) => ({
                    id: this.id(),
                    blockId,
                    title: step.title,
                    description: step.description ?? null,
                    sortNo: si + 1,
                    ...stamp,
                  })),
                };
              }),
            };
            if (!saved) return written;
            const unchanged =
              JSON.stringify(this.toLessonInput(saved)) ===
              JSON.stringify(this.toLessonInput(written));
            const { rowVersion, createTime, updateTime, lastEditedBy } =
              saved.lesson;
            return {
              ...written,
              lesson: {
                ...written.lesson,
                createTime,
                ...(unchanged
                  ? { rowVersion, updateTime, lastEditedBy }
                  : { rowVersion: rowVersion + 1 }),
              },
            };
          }),
        };
      }),
    };
  }

  /** The version of a draft, for the live channel; `undefined` once it is published or gone. */
  draftVersion(revisionId: number): number | undefined {
    return this.courses.find((c) => c.draft?.revision.id === revisionId)?.draft
      ?.revision.rowVersion;
  }

  /** The draft a channel is asked for and who asks; refuses what the server refuses. */
  draftToEdit(request: FakeRequest): {
    revisionId: number;
    name: string;
    manages: boolean;
  } {
    const { record, draft } = this.draftOf(request);
    return {
      manages: this.manages(record, request),
      revisionId: draft.revision.id,
      name: this.callerName(request) ?? '',
    };
  }

  /** The lesson and content of a stored text block of an open draft. */
  textBlock(revisionId: number, blockId: number) {
    return this.courses
      .find((c) => c.draft?.revision.id === revisionId)
      ?.draft?.chapters.flatMap((c) => c.lessons)
      .flatMap(({ lesson, blocks }) =>
        blocks.map(({ block }) => ({ lesson, block })),
      )
      .find(({ block }) => block.id === blockId && block.blockType === 'text');
  }

  /** The text of a live block; no version moves. */
  writeText(revisionId: number, blockId: number, html: string): void {
    const found = this.textBlock(revisionId, blockId);
    if (found) Object.assign(found.block, { body: html, bodyFormat: 'html' });
  }

  /** Whether a block's text is typed live, so that saving its lesson leaves it alone. */
  isLive: (blockId: number) => boolean = () => false;

  /** The lesson of a stored Mô phỏng luồng block of an open draft. */
  lessonOfFlow(revisionId: number, blockId: number): number | undefined {
    return this.courses
      .find((c) => c.draft?.revision.id === revisionId)
      ?.draft?.chapters.flatMap((c) => c.lessons)
      .find((l) =>
        l.blocks.some(
          (b) => b.block.id === blockId && b.block.blockType === 'flow',
        ),
      )?.lesson.id;
  }

  private manages(record: CourseRecord, request: FakeRequest): boolean {
    return !this.collaborators
      .get(record.course.id)
      ?.has(this.directory.callerId(request));
  }

  private managed(request: FakeRequest): CourseRecord {
    const record = this.record(request);
    return this.manages(record, request) ? record : refuse('accessDenied');
  }

  /** Adds what the caller may do with the course to an answer that holds its tree. */
  withAuthoring(request: FakeRequest, reply: FakeReply): FakeReply {
    const detail = reply.body.data as CourseDetail | null;
    if (!detail) return reply;
    const record = this.courses.find((c) => c.course.id === detail.course.id);
    const { programId, moduleId } = detail.revision;
    return ok({
      ...detail,
      authoring: {
        manages: !record || this.manages(record, request),
        programName:
          this.programs.find((p) => p.id === programId)?.name ?? null,
        moduleName: this.modules.find((m) => m.id === moduleId)?.name ?? null,
      },
    });
  }

  private listCollaborators(request: FakeRequest): FakeReply {
    const { id } = this.record(request).course;
    const caller = this.directory.callerId(request);
    return ok(
      [...(this.collaborators.get(id) ?? [])].map(([userId, invitedAt]) => ({
        ...this.nameAndTeam(userId),
        me: userId === caller,
        active: this.directory.isAuthor(userId),
        invitedAt,
      })),
    );
  }

  private nameAndTeam(userId: string) {
    const teamId = this.directory
      .people()
      .find((p) => p.userId === userId)?.teamId;
    return {
      userId,
      fullName: this.directory.nameOf('user', userId) ?? userId,
      teamName: teamId ? (this.directory.nameOf('team', teamId) ?? null) : null,
    };
  }

  private invitable(record: CourseRecord, request: FakeRequest) {
    const caller = this.directory.callerId(request);
    return this.directory
      .people()
      .filter(
        ({ userId, orgId }) =>
          orgId === record.course.ownerOrgId &&
          userId !== caller &&
          userId !== record.course.ownerUserId &&
          this.directory.isAuthor(userId) &&
          !this.collaborators.get(record.course.id)?.has(userId),
      )
      .map(({ userId }) => this.nameAndTeam(userId));
  }

  private candidates(request: FakeRequest): FakeReply {
    const q = (request.query['q'] ?? '').trim().toLowerCase();
    return ok(
      this.invitable(this.managed(request), request)
        .filter((p) => `${p.userId} ${p.fullName}`.toLowerCase().includes(q))
        .slice(0, 20),
    );
  }

  private invite(request: FakeRequest): FakeReply {
    const record = this.managed(request);
    const { userId } = request.body as { userId: string };
    const { id } = record.course;
    const invited = this.collaborators.get(id) ?? new Map<string, string>();
    if (!invited.has(userId)) {
      if (!this.invitable(record, request).some((p) => p.userId === userId))
        refuse('invalidReference');
      this.collaborators.set(id, invited.set(userId, now()));
    }
    return this.listCollaborators(request);
  }

  private removeCollaborator(request: FakeRequest): FakeReply {
    const userId = request.params['userId'] ?? '';
    const record =
      userId === this.directory.callerId(request)
        ? this.record(request)
        : this.managed(request);
    this.collaborators.get(record.course.id)?.delete(userId);
    return ok(null);
  }

  private draftOf(request: FakeRequest): {
    record: CourseRecord;
    draft: CourseDetail;
  } {
    const record = this.record(request);
    const draft = record.draft;
    if (!draft || draft.revision.id !== num(request.params['revisionId'])) {
      return refuse('learningConflict');
    }
    return { record, draft };
  }

  private saveDraft(request: FakeRequest): FakeReply {
    this.managed(request);
    const { record, draft } = this.draftOf(request);
    const command = request.body as SaveDraftCommand;
    if (command.expectedVersion !== draft.revision.rowVersion)
      refuse('learningConflict');
    record.draft = this.writeDraft(draft, command, this.callerName(request));
    record.course.updateTime = now();
    return ok(this.latest(record));
  }

  /** One lesson, checked against its own version; an unchanged lesson moves nothing. */
  private saveLesson(request: FakeRequest): FakeReply {
    const { record, draft } = this.draftOf(request);
    const command = request.body as SaveLessonCommand;
    const lessonId = num(request.params['lessonId']);
    const saved = draft.chapters
      .flatMap((c) => c.lessons)
      .find((l) => l.lesson.id === lessonId);
    if (!saved) return refuse('learningNotFound');
    if (command.expectedVersion !== saved.lesson.rowVersion)
      refuse('learningConflict');
    const stored = new Map(saved.blocks.map(({ block }) => [block.id, block]));
    const sent = {
      ...command.lesson,
      blocks: command.lesson.blocks.map((block) => {
        const text = block.blockId ? stored.get(block.blockId) : undefined;
        if (!text || text.blockType !== 'text') return block;
        // Whoever changed it without typing together did not see what the others typed.
        if (
          !block.keepText &&
          this.isLive(text.id) &&
          (block.body ?? '') !== (text.body ?? '')
        )
          refuse('learningConflict');
        return block.keepText
          ? {
              ...block,
              body: text.body ?? undefined,
              bodyFormat: text.bodyFormat ?? undefined,
            }
          : block;
      }),
    };
    const written = this.writeDraft(
      draft,
      {
        ...this.savedContent(draft),
        chapters: this.savedChapters(draft).map((chapter) => ({
          ...chapter,
          lessons: chapter.lessons.map((lesson) =>
            lesson.lessonId === lessonId ? { ...sent, lessonId } : lesson,
          ),
        })),
      },
      this.callerName(request),
    );
    const changed = written.chapters
      .flatMap((c) => c.lessons)
      .some(
        (l) =>
          l.lesson.id === lessonId &&
          l.lesson.rowVersion !== saved.lesson.rowVersion,
      );
    if (!changed) return ok(this.latest(record));
    // Only the lesson moved: whoever arranges the chapters meanwhile is not refused.
    written.revision.structureVersion = draft.revision.structureVersion ?? 0;
    record.draft = written;
    record.course.updateTime = now();
    return ok(this.latest(record));
  }

  private saveStructure(request: FakeRequest): FakeReply {
    const { record, draft } = this.draftOf(request);
    const { expectedStructureVersion, deletedLessons, chapters, ...info } =
      request.body as SaveStructureCommand;
    if (expectedStructureVersion !== (draft.revision.structureVersion ?? 0))
      refuse('learningConflict');
    const saved = new Map(
      this.savedChapters(draft)
        .flatMap((c) => c.lessons)
        .map((l) => [l.lessonId, l]),
    );
    const kept = new Set(
      chapters.flatMap((c) => c.lessons.map((l) => l.lessonId)),
    );
    const seen = new Map(
      deletedLessons.map((l) => [l.lessonId, l.expectedVersion]),
    );
    for (const { lesson } of draft.chapters.flatMap((c) => c.lessons)) {
      if (!kept.has(lesson.id) && seen.get(lesson.id) !== lesson.rowVersion)
        refuse('learningConflict');
    }
    record.draft = this.writeDraft(
      draft,
      {
        ...info,
        chapters: chapters.map((chapter) => ({
          ...chapter,
          lessons: chapter.lessons.map((lesson) => {
            if (!lesson.lessonId)
              return {
                title: lesson.title ?? '',
                lessonType: lesson.lessonType ?? 'content',
                estimatedDurationSeconds: lesson.estimatedDurationSeconds ?? 0,
                blocks: [],
              };
            return saved.get(lesson.lessonId) ?? refuse('invalidReference');
          }),
        })),
      },
      this.callerName(request),
    );
    record.course.updateTime = now();
    return ok(this.latest(record));
  }

  /** Points a quiz lesson, or the final exam, at `quizId`, if it still holds the quiz the page saw. */
  linkExam(
    request: FakeRequest,
    lessonId: number | null,
    replacedQuizId: number | null,
    quizId: number,
  ): FakeReply {
    try {
      const { record, draft } = this.draftOf(request);
      const lesson = draft.chapters
        .flatMap((c) => c.lessons)
        .find((l) => l.lesson.id === lessonId)?.lesson;
      if (lessonId !== null && lesson?.lessonType !== 'quiz')
        refuse('validationFailed');
      const linked = lesson ? lesson.quizId : draft.finalQuizId;
      if ((linked ?? null) !== replacedQuizId) refuse('learningConflict');
      const content = this.savedContent(draft);
      const written = this.writeDraft(
        draft,
        {
          ...content,
          ...(lesson ? {} : { finalQuizId: quizId }),
          chapters: this.savedChapters(draft).map((chapter) => ({
            ...chapter,
            lessons: chapter.lessons.map((row) =>
              row.lessonId === lessonId ? { ...row, quizId } : row,
            ),
          })),
        },
        this.callerName(request),
      );
      if (lesson)
        written.revision.structureVersion =
          draft.revision.structureVersion ?? 0;
      record.draft = written;
      return ok(this.latest(record));
    } catch (error) {
      if (error instanceof LearningRefused) return error.reply;
      throw error;
    }
  }

  /** The draft's own chapters as a save spells them, each row with its id. */
  private savedChapters(draft: CourseDetail): ChapterInput[] {
    return draft.chapters.map(({ chapter, lessons }) => ({
      chapterId: chapter.id,
      title: chapter.title,
      lessons: lessons.map((detail) => {
        const input = this.toLessonInput(detail);
        return {
          ...input,
          lessonId: detail.lesson.id,
          blocks: input.blocks.map((block, index) => ({
            ...block,
            blockId: detail.blocks[index].block.id,
          })),
        };
      }),
    }));
  }

  /** What the draft holds besides its chapters, as a save spells it. */
  private savedContent(
    draft: CourseDetail,
  ): Omit<SaveDraftCommand, 'expectedVersion' | 'chapters'> {
    const { revision } = draft;
    return {
      programId: revision.programId ?? undefined,
      moduleId: revision.moduleId ?? undefined,
      title: revision.title ?? undefined,
      summary: revision.summary ?? undefined,
      level: revision.level ?? undefined,
      defaultRequirement: revision.defaultRequirement ?? 'mandatory',
      coverAssetId: revision.coverAssetId ?? undefined,
      coverIcon: revision.coverIcon ?? undefined,
      objectives: draft.objectives.map((o) => o.description),
      rewardPoints: draft.completionRule?.rewardPoints ?? 0,
      finalQuizId: draft.finalQuizId ?? undefined,
    };
  }

  /** The draft revision with the command's fields and tree written, its version moved on by one. */
  private writeDraft(
    draft: CourseDetail,
    command: Omit<SaveDraftCommand, 'expectedVersion'>,
    editor: string | null,
  ): CourseDetail {
    this.requireOwnRows(draft, command.chapters);
    const revision = {
      ...draft.revision,
      programId: command.programId ?? null,
      moduleId: command.moduleId ?? null,
      title: command.title ?? null,
      summary: command.summary ?? null,
      level: command.level ?? null,
      defaultRequirement: command.defaultRequirement,
      coverAssetId: command.coverAssetId ?? null,
      coverIcon: command.coverIcon ?? null,
      rowVersion: draft.revision.rowVersion + 1,
      structureVersion: (draft.revision.structureVersion ?? 0) + 1,
      updateTime: now(),
      lastSavedBy: editor,
    };
    const saved = this.rebuild({ ...draft, revision }, command.chapters, {
      editor,
    });
    return {
      ...saved,
      objectives: command.objectives.map((description, index) => ({
        id: this.id(),
        revisionId: revision.id,
        description,
        sortNo: index + 1,
        rowVersion: 0,
        createTime: now(),
        updateTime: now(),
      })),
      completionRule: {
        id: draft.completionRule?.id ?? this.id(),
        revisionId: revision.id,
        requireAllRequiredLessons: true,
        rewardPoints: command.rewardPoints ?? 0,
        rowVersion: 0,
        createTime: now(),
        updateTime: now(),
      },
      finalQuizId: command.finalQuizId ?? null,
    };
  }

  private publish(request: FakeRequest): FakeReply {
    this.managed(request);
    const { record, draft } = this.draftOf(request);
    const parsed = PublishCourseCommandSchema.safeParse(request.body);
    if (!parsed.success) return refuse('validationFailed');
    const { expectedVersion, assignments = [], shareOrgIds = [] } = parsed.data;
    if (expectedVersion !== draft.revision.rowVersion)
      refuse('learningConflict');
    if (
      !draft.revision.title ||
      draft.chapters.every((c) => c.lessons.length === 0)
    ) {
      refuse('validationFailed');
    }
    // All or nothing: a refused row puts back everything the publish and the earlier rows changed.
    const before = {
      published: record.published,
      course: { ...record.course },
      assignments: [...this.assignments],
      shares: [...this.shares],
    };
    record.published = {
      ...draft,
      revision: {
        ...draft.revision,
        state: 'published',
        publishedAt: now(),
        publishedBy: this.directory.callerId(request),
        lastSavedBy: this.callerName(request),
        updateTime: now(),
        rowVersion: draft.revision.rowVersion + 1,
      },
    };
    record.draft = null;
    Object.assign(record.course, {
      publishedRevisionId: draft.revision.id,
      rowVersion: record.course.rowVersion + 1,
      updateTime: now(),
    });
    try {
      this.shareOnPublish(request, record, shareOrgIds);
      this.assignOnPublish(request, record, draft, assignments);
      if (draft.finalQuizId !== null)
        this.publishFinalExam(request, record.course.id, draft.finalQuizId);
      const quizzes = new Set(
        draft.chapters.flatMap((chapter) =>
          chapter.lessons.flatMap(({ lesson }) =>
            lesson.lessonType === 'quiz' && lesson.quizId
              ? [lesson.quizId]
              : [],
          ),
        ),
      );
      if (quizzes.size)
        this.directory.publishLessonQuizzes(request, record.course.id, [
          ...quizzes,
        ]);
    } catch (error) {
      record.published = before.published;
      record.draft = draft;
      Object.assign(record.course, before.course);
      this.assignments = before.assignments;
      this.shares = before.shares;
      throw error;
    }
    return ok(this.latest(record));
  }

  /** The final exam goes out with the course; its refusal names the exam and undoes the publish. */
  private publishFinalExam(
    request: FakeRequest,
    courseId: number,
    quizId: number,
  ): void {
    if (this.directory.quizStatus(quizId) === 'PUBLISHED') return;
    try {
      this.directory.publishLessonQuizzes(request, courseId, [quizId]);
    } catch (error) {
      const reply = (error as { reply?: FakeReply }).reply;
      if (!reply) throw error;
      const { code, title, message } = BACKEND_RESPONSES.finalExamUnpublished;
      const reason = reply.body.message ?? message;
      throw new LearningRefused({
        status: 200,
        body: envelopeError(code, title, reason, [
          { field: 'finalQuizId', code: 'INVALID_VALUE', message: reason },
        ]),
      });
    }
  }

  /** The units a publish shares with; one with an active share is left as it is. */
  private shareOnPublish(
    request: FakeRequest,
    record: CourseRecord,
    orgIds: readonly number[],
  ): void {
    orgIds.forEach((orgId, index) => {
      if (
        orgId === record.course.ownerOrgId ||
        this.directory.nameOf('org', orgId) === undefined
      ) {
        refuseField(
          `shareOrgIds[${index}]`,
          'LEARNING-INVALID_REFERENCE',
          'ID tham chiếu không tồn tại hoặc không đúng quan hệ.',
        );
      }
      const active = this.shares.some(
        (s) =>
          s.courseId === record.course.id &&
          s.orgId === orgId &&
          s.status === 'active',
      );
      if (active) return;
      this.share({
        ...request,
        params: { courseId: String(record.course.id) },
        body: {
          orgId,
          includeDescendants: true,
          canAssign: true,
          canSelfEnroll: false,
          active: true,
        },
      });
    });
  }

  /** Each row becomes one assignment of the revision just published, by the owner unit. */
  private assignOnPublish(
    request: FakeRequest,
    record: CourseRecord,
    draft: CourseDetail,
    rows: readonly PublishAssignment[],
  ): void {
    rows.forEach((row, index) => {
      const field = `assignments[${index}]`;
      if (row.dueAt && Date.parse(row.dueAt) <= Date.parse(row.startAt)) {
        refuseField(
          field,
          'OUT_OF_RANGE',
          'Hạn hoàn thành phải sau thời điểm mở học.',
        );
      }
      if (this.resolve(row.target).length === 0) {
        refuseField(
          field,
          'LEARNING-EMPTY_TARGET',
          'Đối tượng giao không có học viên hợp lệ hoặc vượt giới hạn 500 người.',
        );
      }
      const command: AssignCourseCommand = {
        revisionId: draft.revision.id,
        assigningOrgId: record.course.ownerOrgId,
        startAt: row.startAt,
        ...(row.dueAt ? { dueAt: row.dueAt } : {}),
        requirement: draft.revision.defaultRequirement ?? 'optional',
        enrollmentMode: 'continue',
        reminderEnabled: row.reminderEnabled,
        reminderDaysBefore: row.reminderDaysBefore,
        idempotencyKey: `publish-${draft.revision.id}-${index}`,
        targets: [row.target],
      };
      this.assignCourse({
        ...request,
        params: { courseId: String(record.course.id) },
        body: command,
      });
    });
  }

  private changeState(request: FakeRequest): FakeReply {
    const record = this.managed(request);
    const command = request.body as ChangeCourseStateCommand;
    if (command.expectedVersion !== record.course.rowVersion)
      refuse('stateConflict');
    Object.assign(record.course, {
      lifecycleStatus: command.status,
      rowVersion: record.course.rowVersion + 1,
      updateTime: now(),
    });
    return ok({ ...record.course });
  }

  private copyCourse(request: FakeRequest): FakeReply {
    const record = this.managed(request);
    const { code } = request.body as { code: string };
    if (
      this.courses.some(
        (c) => c.course.code.toLowerCase() === code.toLowerCase(),
      )
    ) {
      refuse('stateConflict');
    }
    const base = this.latest(record);
    const courseId = this.id();
    const revision = {
      ...this.emptyRevision(courseId, 1, base.revision.title ?? null),
      ...{
        programId: base.revision.programId,
        moduleId: base.revision.moduleId,
        summary: base.revision.summary,
        level: base.revision.level,
        defaultRequirement: base.revision.defaultRequirement,
        coverAssetId: base.revision.coverAssetId,
        coverIcon: base.revision.coverIcon,
      },
    };
    const course = {
      ...record.course,
      id: courseId,
      code,
      publishedRevisionId: null,
      copiedFromCourseId: record.course.id,
      rowVersion: 0,
      createTime: now(),
      updateTime: now(),
    };
    const draft = this.rebuild(
      {
        ...base,
        course,
        revision,
        objectives: base.objectives.map((o) => ({
          ...o,
          id: this.id(),
          revisionId: revision.id,
        })),
      },
      this.toInput(base),
    );
    this.courses.push({ course, published: null, draft });
    return ok(draft);
  }

  private listShares(request: FakeRequest): FakeReply {
    const courseId = this.managed(request).course.id;
    return ok(this.shares.filter((s) => s.courseId === courseId));
  }

  private share(request: FakeRequest): FakeReply {
    const record = this.managed(request);
    const courseId = record.course.id;
    const parsed = ShareCourseCommandSchema.safeParse(request.body);
    if (!parsed.success) return refuse('validationFailed');
    const command = parsed.data;
    // A course is already the owner unit's: sharing it with that unit is a wrong reference.
    if (command.orgId === record.course.ownerOrgId) {
      return refuse('invalidReference');
    }
    const existing = this.shares.find(
      (s) => s.courseId === courseId && s.orgId === command.orgId,
    );
    const share: CourseShare = {
      id: existing?.id ?? this.id(),
      courseId,
      orgId: command.orgId,
      includeDescendants: command.includeDescendants,
      canAssign: command.canAssign,
      canSelfEnroll: command.canSelfEnroll,
      status: command.active ? 'active' : 'revoked',
      sharedBy: this.directory.callerId(request),
      sharedAt: now(),
      revokedAt: command.active ? null : now(),
      rowVersion: (existing?.rowVersion ?? -1) + 1,
      createTime: existing?.createTime ?? now(),
      updateTime: now(),
    };
    this.shares = [...this.shares.filter((s) => s !== existing), share];
    return ok(share);
  }

  // ---- learner ------------------------------------------------------------------------------

  /** The cards a learner's list shows, filtered and sorted by `request.query` and not paged. */
  private learnerCards(request: FakeRequest, mineOnly: boolean): CourseCard[] {
    const userId = this.directory.callerId(request);
    const learningStatus = request.query['learningStatus'];
    const flag = (name: 'overdue' | 'assigned' | 'failed') =>
      request.query[name] === undefined
        ? undefined
        : request.query[name] === 'true';
    const overdue = flag('overdue');
    const assigned = flag('assigned');
    const failed = flag('failed');
    const cards = this.courses
      .filter(
        (record) =>
          record.published && record.course.lifecycleStatus === 'active',
      )
      .map((record) =>
        this.learnerCard(record, this.enrollments.of(userId, record.course.id)),
      )
      .filter((card) => !mineOnly || card.assigned || card.enrollmentId)
      .filter((card) => this.matches(card, request.query))
      .filter(
        (card) =>
          !learningStatus ||
          (card.learningStatus ?? 'not_started') === learningStatus,
      )
      .filter((card) => overdue === undefined || !!card.overdue === overdue)
      .filter((card) => assigned === undefined || !!card.assigned === assigned)
      .filter((card) => failed === undefined || !!card.failed === failed);
    return this.sorted(cards, request.query['sort'] ?? 'dueAt,asc');
  }

  private learnerList(request: FakeRequest, mineOnly: boolean): FakeReply {
    const cards = this.learnerCards(request, mineOnly);
    if (
      !mineOnly ||
      (!request.query['learningStatus'] &&
        (request.query['requirement'] === 'mandatory' ||
          request.query['assigned'] === 'true'))
    ) {
      cards.sort(
        (a, b) =>
          Number(a.learningStatus === 'completed') -
          Number(b.learningStatus === 'completed'),
      );
    }
    return ok(paged(cards, request.query));
  }

  /** One visible course with its card and content; not enrolled, the lessons keep no blocks. */
  private learnerCourse(request: FakeRequest): FakeReply {
    const userId = this.directory.callerId(request);
    const courseId = num(request.params['courseId']) ?? 0;
    const record = this.courses.find(
      (r) =>
        r.course.id === courseId &&
        r.published &&
        r.course.lifecycleStatus === 'active',
    );
    if (!record?.published) return refuse('learningNotFound');
    const enrolled = this.enrollments.of(userId, courseId);
    const card = this.learnerCard(record, enrolled);
    const content: LearnerCourseDetail = enrolled
      ? forLearner(enrolled.content)
      : {
          ...record.published,
          chapters: record.published.chapters.map((chapter) => ({
            ...chapter,
            lessons: chapter.lessons.map((lesson) => ({
              ...lesson,
              blocks: [],
            })),
          })),
        };
    const result: LearnerCourse = { card, content };
    return ok(result);
  }

  /** The fields, programmes and modules of the courses the caller sees, by `sortNo` then name. */
  private facets(request: FakeRequest): FakeReply {
    const cards = this.learnerCards(
      { ...request, query: { sort: 'id,asc' } },
      false,
    );
    const used = (ids: (number | null | undefined)[]) =>
      new Set(ids.filter((id): id is number => id != null));
    const byOrder = (
      a: { sortNo?: number | null; name: string },
      b: { sortNo?: number | null; name: string },
    ) =>
      (a.sortNo ?? 0) - (b.sortNo ?? 0) || a.name.localeCompare(b.name, 'vi');
    const programs = used(cards.map((c) => c.programId));
    const modules = used(cards.map((c) => c.moduleId));
    const fields = used(cards.map((c) => c.fieldId));
    const facets: LearnerFacets = {
      fields: this.fields
        .filter((f) => fields.has(f.id))
        .sort(byOrder)
        .map(({ id, code, name }) => ({ id, code, name })),
      programs: this.programs
        .filter((p) => programs.has(p.id))
        .sort(byOrder)
        .flatMap(({ id, fieldId, code, name }) =>
          fieldId == null ? [] : [{ id, fieldId, code, name }],
        ),
      modules: this.modules
        .filter((m) => modules.has(m.id))
        .sort(byOrder)
        .map(({ id, fieldId, code, name }) => ({ id, fieldId, code, name })),
      fieldsWithUnclassifiedCourses: [
        ...new Set(
          cards
            .filter((card) => card.moduleName == null)
            .map((card) => card.fieldId ?? null),
        ),
      ],
    };
    return ok(facets);
  }

  /** Counts over the caller's own cycles, a stand-in for the backend's (it counts the same rows). */
  private progressSummary(request: FakeRequest): FakeReply {
    const mine = this.learnerCards(
      { ...request, query: { sort: 'id,asc' } },
      true,
    );
    const status = (card: CourseCard) => card.learningStatus ?? 'not_started';
    const unavailable = { availability: 'unavailable' };
    return ok({
      serverTime: now(),
      timeZone: 'Asia/Ho_Chi_Minh',
      counts: {
        total: mine.length,
        completed: mine.filter((c) => status(c) === 'completed').length,
        inProgress: mine.filter((c) => status(c) === 'in_progress').length,
        notStarted: mine.filter((c) => status(c) === 'not_started').length,
        overdue: mine.filter((c) => c.overdue).length,
        assigned: mine.filter((c) => c.assigned).length,
        mandatory: mine.filter((c) => c.requirement === 'mandatory').length,
      },
      activity: unavailable,
      assessment:
        learnerAssessmentFixtures[this.directory.callerId(request)] ??
        unavailable,
      competency: unavailable,
    });
  }

  /** The caller's own cycles, unfiltered: what the dashboard reads. */
  private ownCards(request: FakeRequest): CourseCard[] {
    return this.learnerCards({ ...request, query: { sort: 'id,asc' } }, true);
  }

  private dashboard(request: FakeRequest): FakeReply {
    return ok(
      dashboardOf(
        this.ownCards(request),
        this.directory.callerId(request),
        now(),
      ),
    );
  }

  private dashboardPrograms(request: FakeRequest): FakeReply {
    return ok(paged(programGroupsOf(this.ownCards(request)), request.query));
  }

  /** Mirrors the backend's CSV: UTF-8 BOM, quoted cells, a leading `'` before a formula. */
  /**
   * Every enrolment in the caller's report scope that matches the filter, with the names the
   * report resolves. The org and team are the learner's current ones: the seed keeps no snapshot.
   */
  private reportRows(
    request: FakeRequest,
    dashboard = false,
  ): LearningReportEnrollmentRow[] {
    const coversCourse = dashboard
      ? this.directory.dashboardScope(request)
      : undefined;
    const coversPerson = dashboard
      ? undefined
      : this.directory.reportScope(request);
    const people = this.directory
      .people()
      .filter((person) => !coversPerson || coversPerson(person));
    return filterRows(this.enrollmentRows(people, coversCourse), request.query);
  }

  /** Every enrolment of `people` in a published course, `coversCourse` narrowing the courses. */
  private enrollmentRows(
    people: readonly LearningPerson[],
    coversCourse?: (course: CourseDetail['course']) => boolean,
  ): LearningReportEnrollmentRow[] {
    const byId = new Map(people.map((p) => [p.userId, p]));
    return this.enrollments.all().flatMap((enrolled) => {
      const person = byId.get(enrolled.enrollment.userId);
      const record = this.courses.find(
        (r) => r.course.id === enrolled.enrollment.courseId,
      );
      if (
        !person ||
        !record?.published ||
        (coversCourse && !coversCourse(record.course))
      )
        return [];
      const card = this.learnerCard(record, enrolled);
      const e = enrolled.enrollment;
      const orgId = e.orgIdSnapshot ?? person.orgId;
      const teamId = e.teamIdSnapshot ?? person.teamId;
      const row: LearningReportEnrollmentRow = {
        enrollment: {
          id: e.id,
          userId: e.userId,
          courseId: e.courseId,
          courseCode: card.code,
          courseTitle: card.title ?? card.code,
          revisionId: e.revisionId,
          programId: card.programId ?? null,
          programName: card.programName ?? null,
          orgId,
          teamId,
          status: (card.learningStatus ?? 'not_started') as LearningStatus,
          progressPercent: card.progressPercent ?? 0,
          assigned: !!card.assigned,
          mandatory: card.requirement === 'mandatory',
          enrolledAt: e.enrolledAt ?? null,
          startedAt: e.startedAt ?? null,
          lastAccessAt: e.lastAccessAt ?? null,
          completedAt: e.completedAt ?? null,
          dueAt: card.dueAt ?? null,
          overdue: !!card.overdue,
          canStudy: true,
        },
        fullName: this.directory.nameOf('user', e.userId) ?? null,
        orgName:
          orgId === null ? null : (this.directory.nameOf('org', orgId) ?? null),
        teamName:
          teamId === null
            ? null
            : (this.directory.nameOf('team', teamId) ?? null),
      };
      return [row];
    });
  }

  /** The person a caller may look up by their present unit and Nhóm; the same refusal otherwise. */
  private overseen(request: FakeRequest): LearningAccount {
    const covers = this.directory.reportScope(request);
    const account = this.directory.account(request.params['userId']);
    return account && covers(account) ? account : refuse('learningNotFound');
  }

  private learnerProfile(request: FakeRequest): FakeReply {
    const person = this.overseen(request);
    const { enrollments, completed, inProgress, notStarted, overdue } =
      learningCounts(this.enrollmentRows([person]));
    const { orgId, teamId } = person;
    return ok({
      generatedAt: now(),
      userId: person.userId,
      fullName: this.directory.nameOf('user', person.userId),
      orgName:
        orgId === null ? null : (this.directory.nameOf('org', orgId) ?? null),
      teamName:
        teamId === null
          ? null
          : (this.directory.nameOf('team', teamId) ?? null),
      accountStatus: person.status,
      counts: {
        courses: enrollments,
        completed,
        inProgress,
        notStarted,
        overdue,
      },
      paths: (learningPathFixtures[person.userId] ?? [])
        .filter((path) => path.own)
        .map((path): LearnerProfilePath => {
          const current = path.stages.find((stage) => stage.state === 'open');
          return {
            pathId: path.pathId,
            name: path.name,
            state: path.state,
            stagesDone: path.stages.filter(
              (stage) => stage.state === 'completed',
            ).length,
            stagesTotal: path.stages.length,
            currentStageName: current?.name ?? null,
            currentStageDueAt: current?.dueAt ?? null,
            overdue: current?.overdue ?? false,
            requiredDone: path.requiredDone,
            requiredTotal: path.requiredTotal,
          };
        }),
    });
  }

  private learnerProfileCourses(request: FakeRequest): FakeReply {
    const person = this.overseen(request);
    const { status, overdue, sort } = request.query;
    if (status && !LearningStatusSchema.safeParse(status).success)
      refuse('validationFailed');
    const rows = filterRows(this.enrollmentRows([person]), {
      ...(status ? { status } : {}),
      ...(overdue ? { overdue } : {}),
    });
    return ok(
      paged(
        sortRows(rows, sort || 'enrolledAt,desc').map(
          ({ enrollment: e, teamName }): LearnerProfileCourse => ({
            courseId: e.courseId,
            courseCode: e.courseCode,
            courseTitle: e.courseTitle,
            programName: e.programName,
            status: e.status,
            progressPercent: e.progressPercent,
            assigned: e.assigned,
            mandatory: e.mandatory,
            enrolledAt: e.enrolledAt,
            lastAccessAt: e.lastAccessAt,
            completedAt: e.completedAt,
            dueAt: e.dueAt,
            overdue: e.overdue,
            enrolledTeamName: e.teamId === person.teamId ? null : teamName,
          }),
        ),
        request.query,
      ),
    );
  }

  /** The one attempt the exam reports of this mock know. */
  private learnerProfileAttempts(request: FakeRequest): FakeReply {
    const { userId } = this.overseen(request);
    const attempts: LearnerProfileAttempt[] =
      userId === '000004'
        ? [
            {
              attemptId: 1,
              quizTitle: 'Luyện tập Core Banking',
              courseTitle: 'Tổng quan hệ thống Core Banking',
              attemptNo: 1,
              status: 'SUBMITTED',
              startedAt: '2026-11-01T01:50:00Z',
              submittedAt: '2026-11-01T02:00:00Z',
              correctCount: 1,
              totalQuestions: 2,
              scorePercent: 50,
              passed: false,
            },
          ]
        : [];
    return ok(paged(attempts, request.query));
  }

  private managementDashboard(request: FakeRequest): FakeReply {
    const dateFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const dataAsOf = now();
    const rows = this.reportRows(request, true);
    const days = Number(request.query['days'] ?? 0);
    const chartDays = days === 0 ? 30 : days;
    const daily = Array.from({ length: chartDays }, (_, index) => ({
      date: dateFormatter.format(
        new Date(Date.parse(dataAsOf) - (chartDays - 1 - index) * DAY),
      ),
      started: 0,
      completed: 0,
    }));
    const byDate = new Map(daily.map((day) => [day.date, day]));
    const completions = new Map<
      string,
      { userId: string; fullName: string; completed: number; last: number }
    >();
    for (const { enrollment, fullName } of rows) {
      for (const [key, value] of [
        ['started', enrollment.startedAt],
        ['completed', enrollment.completedAt],
      ] as const) {
        const day = value
          ? byDate.get(dateFormatter.format(new Date(value)))
          : undefined;
        if (!day || !value) continue;
        day[key]++;
        if (key === 'completed' && enrollment.status === 'completed') {
          const { userId } = enrollment;
          const rank = completions.get(userId) ?? {
            userId,
            fullName: fullName ?? userId,
            completed: 0,
            last: 0,
          };
          rank.completed++;
          rank.last = Math.max(rank.last, Date.parse(value));
          completions.set(userId, rank);
        }
      }
    }
    const enrollments =
      days === 0
        ? rows
        : rows.filter(
            ({ enrollment }) =>
              enrollment.enrolledAt &&
              byDate.has(dateFormatter.format(new Date(enrollment.enrolledAt))),
          );
    return ok({
      dataAsOf,
      timeZone: 'Asia/Ho_Chi_Minh',
      counts: learningCounts(enrollments),
      daily,
      topLearners: [...completions.values()]
        .sort(
          (a, b) =>
            b.completed - a.completed ||
            b.last - a.last ||
            a.userId.localeCompare(b.userId),
        )
        .slice(0, 5)
        .map(({ userId, fullName, completed }) => ({
          userId,
          fullName,
          completed,
        })),
    });
  }

  private exportReport(request: FakeRequest): FakeReply {
    const rows = sortRows(this.reportRows(request), request.query['sort']);
    if (rows.length > this.exportRowLimit) refuse('exportTooLarge');
    return { status: 200, body: envelopeOk(null), file: rowsCsv(rows) };
  }

  private exportProgress(request: FakeRequest): FakeReply {
    const rows = this.learnerCards(request, true);
    if (rows.length > this.exportRowLimit) refuse('exportTooLarge');
    const cell = (value: unknown): string => {
      let text = value === null || value === undefined ? '' : String(value);
      if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replaceAll('"', '""')}"`;
    };
    const lines = rows.map((card) =>
      [
        card.code,
        card.title,
        card.cycleNo,
        card.learningStatus ?? 'not_started',
        card.progressPercent,
        card.startedAt,
        card.lastAccessAt,
        card.completedAt,
        card.dueAt,
        card.deadlineStatus,
        card.bestScorePercent,
      ]
        .map(cell)
        .join(','),
    );
    const header =
      'Mã khóa,Tên khóa,Lần học,Trạng thái,Tiến độ,Bắt đầu,Truy cập gần nhất,Hoàn thành,Hạn,Trạng thái hạn,Điểm cao nhất';
    return {
      status: 200,
      body: envelopeOk(null),
      file: new Blob([`\uFEFF${header}\r\n${lines.join('\r\n')}\r\n`], {
        type: 'text/csv',
      }),
    };
  }

  private learnerCard(
    record: CourseRecord,
    enrolled: EnrollmentRecord | undefined,
  ): CourseCard {
    const published = record.published as CourseDetail;
    const lessons = published.chapters.flatMap((c) => c.lessons);
    const base = {
      ...this.card(record, published),
      assignedCount: null,
      requiredLessonCount: lessons.filter((l) => l.lesson.isRequired).length,
    };
    if (!enrolled) {
      return {
        ...base,
        learningStatus: null,
        progressPercent: null,
        assigned: false,
        overdue: false,
        failed: false,
        bestScorePercent: null,
        deadlineStatus: 'no_deadline',
      };
    }
    const { enrollment, dueAt } = enrolled;
    const completed = enrollment.status === 'completed';
    const overdue =
      dueAt !== null && !completed && Date.parse(dueAt) < Date.now();
    const resumeBlock = enrolled.blocks.find(
      (b) => b.blockId === enrollment.lastBlockId,
    );
    return {
      ...base,
      requirement: enrolled.assigned
        ? 'mandatory'
        : published.revision.defaultRequirement,
      enrollmentId: enrollment.id,
      certificateId: completed ? enrollment.id : null,
      learningStatus: enrollment.status,
      progressPercent: enrollment.progressPercent,
      dueAt,
      assigned: enrolled.assigned,
      overdue,
      failed: enrolled.failed,
      bestScorePercent: enrolled.bestScorePercent,
      cycleNo: enrollment.cycleNo,
      startedAt: enrollment.startedAt,
      lastAccessAt: enrollment.lastAccessAt,
      completedAt: enrollment.completedAt,
      lastLessonId: enrollment.lastLessonId,
      lastBlockId: enrollment.lastBlockId,
      completedRequiredLessonCount: enrolled.lessons.filter(
        (l) =>
          l.status === 'completed' &&
          lessons.find((x) => x.lesson.id === l.lessonId)?.lesson.isRequired,
      ).length,
      deadlineStatus:
        dueAt === null
          ? 'no_deadline'
          : completed
            ? 'completed_on_time'
            : overdue
              ? 'overdue_active'
              : 'on_time_active',
      mediaAssetId: resumeBlock?.mediaAssetId ?? null,
      lastPdfPage: resumeBlock?.lastPdfPage ?? null,
      lastVideoPositionSeconds: resumeBlock?.lastVideoPositionSeconds ?? null,
    };
  }

  /** Self-enrolment is idempotent; a course the caller is assigned to is not joined this way. */
  private enroll(request: FakeRequest): FakeReply {
    const record = this.record(request);
    const userId = this.directory.callerId(request);
    const published = record.published;
    if (!published || record.course.lifecycleStatus !== 'active') {
      return refuse('accessDenied');
    }
    if (published.revision.defaultRequirement !== 'optional') {
      return refuse('stateConflict');
    }
    const enrolled = this.enrollments.add({
      userId,
      detail: published,
      origin: 'self',
    });
    return ok(enrolled.enrollment);
  }

  /** Only the owner reads an enrolment; anyone else is refused, as the backend does with 403. */
  private enrollmentDetail(request: FakeRequest): FakeReply {
    const userId = this.directory.callerId(request);
    const enrolled = this.enrollments.byId(
      num(request.params['enrollmentId']) ?? 0,
    );
    if (!enrolled) return refuse('resourceNotFound');
    if (enrolled.enrollment.userId !== userId) return refuse('accessDenied');
    return ok({
      enrollment: enrolled.enrollment,
      content: forLearner(enrolled.content),
      lessons: enrolled.lessons,
      blocks: enrolled.blocks,
    });
  }

  // ---- Nhập vai ----

  /** The Kịch bản of a block in one of the caller's enrolments, with what they solved so far. */
  private roleplayOf(request: FakeRequest) {
    const userId = this.directory.callerId(request);
    const blockId = num(request.params['blockId']);
    for (const enrolled of this.enrollments.all()) {
      if (enrolled.enrollment.userId !== userId) continue;
      const detail = enrolled.content.chapters
        .flatMap((c) => c.lessons)
        .flatMap((l) => l.blocks)
        .find((b) => b.block.id === blockId);
      const roleplay = detail?.block.roleplay;
      if (!detail || !roleplay) continue;
      const key = `${enrolled.enrollment.id}:${roleplay.key}`;
      const solved = this.roleplaySolved.get(key) ?? new Set<string>();
      this.roleplaySolved.set(key, solved);
      return { roleplay, solved, enrolled, detail };
    }
    return undefined;
  }

  private roleplayPlay(request: FakeRequest): FakeReply {
    const found = this.roleplayOf(request);
    if (!found) return refuse('learningNotFound');
    const { role, context, decisions } = found.roleplay;
    const play: RoleplayPlay = {
      role: role ?? '',
      context,
      decisions: decisions.map((decision) => ({
        ...decision,
        options: decision.options.map(({ id, label, target }) => ({
          id,
          label,
          target,
        })),
      })),
    };
    return ok(play);
  }

  private roleplayAnswer(request: FakeRequest): FakeReply {
    const found = this.roleplayOf(request);
    const body = RoleplayAnswerBodySchema.parse(request.body);
    const decisions = found?.roleplay.decisions ?? [];
    const option = decisions
      .find((d) => d.id === body.decisionId)
      ?.options.find((o) => o.id === body.optionId);
    if (!found || !option) return refuse('learningNotFound');
    const { courseId, userId } = found.enrolled.enrollment;
    const { key } = found.roleplay;
    const answered = this.roleplayFirsts.some(
      (a) =>
        a.courseId === courseId &&
        a.key === key &&
        a.userId === userId &&
        a.decisionId === body.decisionId,
    );
    if (!answered)
      this.roleplayFirsts.push({
        ...body,
        courseId,
        key,
        userId,
        right: option.right,
      });
    if (option.right) found.solved.add(body.decisionId);
    const finished = decisions.every((d) => found.solved.has(d.id));
    if (finished) this.study.finishRoleplay(found.enrolled, found.detail);
    const answer: RoleplayAnswer = {
      right: option.right,
      consequence: option.consequence,
      why: option.why,
      finished,
    };
    return ok(answer);
  }

  private roleplayResults(request: FakeRequest): FakeReply {
    const courseId = this.managed(request).course.id;
    const firsts = this.roleplayFirsts.filter(
      (a) => a.courseId === courseId && a.key === request.params['key'],
    );
    const decisions = [...new Set(firsts.map((a) => a.decisionId))].map(
      (decisionId): RoleplayDecisionResult => {
        const answers = firsts.filter((a) => a.decisionId === decisionId);
        const wrong = answers.filter((a) => !a.right).map((a) => a.optionId);
        const people = (optionId: string) =>
          wrong.filter((id) => id === optionId).length;
        const [common] = [...wrong].sort((a, b) => people(b) - people(a));
        return {
          decisionId,
          answered: answers.length,
          rightFirstPercent: Math.round(
            (100 * (answers.length - wrong.length)) / answers.length,
          ),
          commonWrong: common
            ? { optionId: common, people: people(common) }
            : null,
        };
      },
    );
    return ok({ decisions });
  }

  // ---- assignments and groups ---------------------------------------------------------------

  private courseAssignments(request: FakeRequest): FakeReply {
    const courseId = this.managed(request).course.id;
    const orgId = num(request.query['assigningOrgId']);
    const rows = this.assignments
      .filter(
        (a) =>
          a.assignment.courseId === courseId &&
          a.assignment.assigningOrgId === orgId,
      )
      .map((a) => a.assignment)
      .sort((a, b) => b.id - a.id);
    return ok(paged(rows, request.query));
  }

  private resolve(target: AssignCourseCommand['targets'][number]): string[] {
    const people = this.directory.people();
    switch (target.targetType) {
      case 'user':
        return people
          .filter((p) => p.userId === target.userId)
          .map((p) => p.userId);
      case 'team':
        return people
          .filter((p) => p.teamId === target.teamId)
          .map((p) => p.userId);
      case 'org':
        return people
          .filter((p) => p.orgId === target.orgId)
          .map((p) => p.userId);
      case 'learning_group':
        return (
          this.groups
            .find((g) => g.group.id === target.groupId)
            ?.members.filter((m) => !m.leftAt)
            .map((m) => m.userId) ?? []
        );
    }
  }

  private targetName(target: AssignCourseCommand['targets'][number]): string {
    switch (target.targetType) {
      case 'user':
        return this.directory.nameOf('user', target.userId ?? '') ?? '';
      case 'team':
        return this.directory.nameOf('team', target.teamId ?? 0) ?? '';
      case 'org':
        return this.directory.nameOf('org', target.orgId ?? 0) ?? '';
      case 'learning_group':
        return (
          this.groups.find((g) => g.group.id === target.groupId)?.group.name ??
          ''
        );
    }
  }

  private assignCourse(request: FakeRequest): FakeReply {
    const record = this.record(request);
    const command = request.body as AssignCourseCommand;
    const repeated = this.assignments.find(
      (a) => a.assignment.idempotencyKey === command.idempotencyKey,
    );
    if (repeated) return ok(repeated);
    if (record.published?.revision.id !== command.revisionId)
      refuse('stateConflict');
    if (command.targets.length === 0) refuse('validationFailed');
    if (
      command.dueAt &&
      Date.parse(command.dueAt) <= Date.parse(command.startAt)
    ) {
      refuse('validationFailed');
    }
    const assignmentId = this.id();
    const stamp = { rowVersion: 0, createTime: now(), updateTime: now() };
    const targets = command.targets.map((target) => ({
      id: this.id(),
      assignmentId,
      targetType: target.targetType,
      userId: target.userId ?? null,
      teamId: target.teamId ?? null,
      orgId: target.orgId ?? null,
      groupId: target.groupId ?? null,
      includeDescendants: target.includeDescendants ?? null,
      targetNameSnapshot: this.targetName(target),
      ...stamp,
    }));
    const byUser = new Map<string, number[]>();
    command.targets.forEach((target, index) => {
      for (const userId of this.resolve(target)) {
        byUser.set(userId, [...(byUser.get(userId) ?? []), targets[index].id]);
      }
    });
    const people = this.directory.people();
    const recipients: AssignmentRecipient[] = [...byUser.keys()].map(
      (userId) => ({
        id: this.id(),
        assignmentId,
        userId,
        enrollmentId: null,
        orgIdSnapshot: people.find((p) => p.userId === userId)?.orgId ?? null,
        teamIdSnapshot: people.find((p) => p.userId === userId)?.teamId ?? null,
        resolvedAt: now(),
        effectiveStartAt: command.startAt,
        effectiveDueAt: command.dueAt ?? null,
        requirement: command.requirement,
        status: 'active',
        revokedAt: null,
        revokeReason: null,
        ...stamp,
      }),
    );
    const detail: AssignmentDetail = {
      assignment: {
        id: assignmentId,
        courseId: record.course.id,
        revisionId: command.revisionId,
        assigningOrgId: command.assigningOrgId,
        assignedBy: this.directory.callerId(request),
        title: command.title ?? null,
        startAt: command.startAt,
        dueAt: command.dueAt ?? null,
        requirement: command.requirement,
        enrollmentMode: command.enrollmentMode,
        reminderEnabled: command.reminderEnabled ?? false,
        reminderDaysBefore: command.reminderDaysBefore ?? null,
        status:
          Date.parse(command.startAt) > Date.now() ? 'scheduled' : 'active',
        activatedAt: now(),
        idempotencyKey: command.idempotencyKey,
        ...stamp,
      },
      targets,
      recipients,
      sources: recipients.flatMap((recipient) =>
        (byUser.get(recipient.userId) ?? []).map((targetId) => ({
          id: this.id(),
          recipientId: recipient.id,
          targetId,
          ...stamp,
        })),
      ),
    };
    this.assignments.push(detail);
    return ok(detail);
  }

  private getAssignment(request: FakeRequest): FakeReply {
    const detail = this.assignments.find(
      (a) => a.assignment.id === num(request.params['assignmentId']),
    );
    return detail
      ? ok({ ...detail, emailSummary: this.emailSummary(detail) })
      : refuse('resourceNotFound');
  }

  /** The mock sends a reminder email at once: everyone reminded by hand who has an address got one. */
  private emailSummary(detail: AssignmentDetail): AssignmentEmailSummary {
    const reached = this.remindedToday.get(detail.assignment.id);
    const active = detail.recipients.filter((r) => r.status === 'active');
    const withEmail = active.filter((r) => this.hasEmail(r.userId));
    return {
      emailed: withEmail.filter((r) =>
        [...(reached ?? [])].some((key) => key.endsWith(`:${r.userId}`)),
      ).length,
      withoutEmail: active.length - withEmail.length,
      notAllowed: 0,
      failed: 0,
    };
  }

  private hasEmail(userId: string): boolean {
    return !!this.directory.people().find((p) => p.userId === userId)?.email;
  }

  private revokeRecipient(request: FakeRequest): FakeReply {
    const recipientId = num(request.params['recipientId']);
    const detail = this.assignments.find((a) =>
      a.recipients.some((r) => r.id === recipientId),
    );
    if (!detail) return refuse('resourceNotFound');
    const { reason } = request.body as RevokeRecipientCommand;
    if (!reason.trim()) refuse('validationFailed');
    const index = detail.recipients.findIndex((r) => r.id === recipientId);
    const current = detail.recipients[index];
    if (current.status === 'revoked') refuse('stateConflict');
    const revoked = {
      ...current,
      status: 'revoked',
      revokedAt: now(),
      revokeReason: reason,
      rowVersion: current.rowVersion + 1,
    };
    detail.recipients = detail.recipients.map((r, i) =>
      i === index ? revoked : r,
    );
    return ok(revoked);
  }

  /** The org's assignments with the server's counts over active recipients. */
  private orgAssignments(request: FakeRequest): FakeReply {
    const orgId = num(request.query['assigningOrgId']);
    const courseId = num(request.query['courseId']);
    const [field, direction] = (request.query['sort'] ?? 'id,desc').split(',');
    const key = (a: AssignmentDetail): string | number =>
      field === 'id' ? a.assignment.id : (a.assignment[field as 'title'] ?? '');
    const rows = this.assignments
      .filter(
        (a) =>
          a.assignment.assigningOrgId === orgId &&
          (courseId === undefined || a.assignment.courseId === courseId),
      )
      .sort((a, b) => {
        const order = key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
        return direction === 'desc' ? -order : order;
      })
      .map((a) => this.summaryOf(a));
    return ok(paged(rows, request.query));
  }

  private summaryOf(detail: AssignmentDetail): AssignmentSummary {
    const course = this.courses.find(
      (c) => c.course.id === detail.assignment.courseId,
    );
    const active = detail.recipients.filter((r) => r.status === 'active');
    const finished = (r: AssignmentRecipient) =>
      this.enrollments.of(r.userId, detail.assignment.courseId)?.enrollment
        .status === 'completed';
    const completed = active.filter(finished).length;
    const overdue = active.filter(
      (r) =>
        !finished(r) &&
        !!r.effectiveDueAt &&
        Date.parse(r.effectiveDueAt) < Date.now(),
    ).length;
    return {
      assignment: detail.assignment,
      courseCode: course?.course.code ?? null,
      courseTitle: course?.published?.revision.title ?? null,
      targets: detail.targets,
      people: active.length,
      completed,
      progressPercent: active.length
        ? Math.floor((completed * 100) / active.length)
        : 0,
      overdue,
    };
  }

  private activeAssignment(request: FakeRequest): AssignmentDetail {
    const detail = this.assignments.find(
      (a) => a.assignment.id === num(request.params['assignmentId']),
    );
    if (!detail) return refuse('resourceNotFound');
    if (detail.assignment.status === 'revoked') return refuse('stateConflict');
    return detail;
  }

  private rescheduleAssignment(request: FakeRequest): FakeReply {
    const detail = this.activeAssignment(request);
    const command = request.body as RescheduleAssignmentCommand;
    if (command.expectedVersion !== detail.assignment.rowVersion)
      refuse('stateConflict');
    if (
      command.dueAt &&
      Date.parse(command.dueAt) < Date.parse(command.startAt)
    ) {
      refuse('validationFailed');
    }
    detail.assignment = {
      ...detail.assignment,
      startAt: command.startAt,
      dueAt: command.dueAt ?? null,
      reminderEnabled: command.reminderEnabled,
      reminderDaysBefore: command.reminderDaysBefore,
      rowVersion: detail.assignment.rowVersion + 1,
      updateTime: now(),
    };
    detail.recipients = detail.recipients.map((r) =>
      r.status === 'active'
        ? {
            ...r,
            effectiveStartAt: command.startAt,
            effectiveDueAt: command.dueAt ?? null,
            rowVersion: r.rowVersion + 1,
          }
        : r,
    );
    return ok(detail);
  }

  /** Learners reminded by hand today, per assignment: a repeat the same day reaches nobody new. */
  private remindedToday = new Map<number, Set<string>>();

  private remindAssignment(request: FakeRequest): FakeReply {
    const detail = this.activeAssignment(request);
    if (!detail.assignment.dueAt) refuse('validationFailed');
    const day = now().slice(0, 10);
    const key = detail.assignment.id;
    const reached = this.remindedToday.get(key) ?? new Set<string>();
    const due = detail.recipients.filter(
      (r) =>
        r.status === 'active' &&
        this.enrollments.of(r.userId, detail.assignment.courseId)?.enrollment
          .status !== 'completed' &&
        !reached.has(`${day}:${r.userId}`),
    );
    due.forEach((r) => reached.add(`${day}:${r.userId}`));
    this.remindedToday.set(key, reached);
    const emailExpected = due.filter((r) => this.hasEmail(r.userId)).length;
    return ok({
      reminded: due.length,
      emailExpected,
      withoutEmail: due.length - emailExpected,
    });
  }

  private revokeAssignment(request: FakeRequest): FakeReply {
    const detail = this.assignments.find(
      (a) => a.assignment.id === num(request.params['assignmentId']),
    );
    if (!detail) return refuse('resourceNotFound');
    if (detail.assignment.status === 'revoked') return ok(detail);
    const { reason } = request.body as RevokeRecipientCommand;
    if (!reason.trim()) refuse('validationFailed');
    detail.recipients = detail.recipients.map((r) =>
      r.status === 'active'
        ? {
            ...r,
            status: 'revoked',
            revokedAt: now(),
            revokeReason: reason,
            rowVersion: r.rowVersion + 1,
          }
        : r,
    );
    detail.assignment = {
      ...detail.assignment,
      status: 'revoked',
      rowVersion: detail.assignment.rowVersion + 1,
      updateTime: now(),
    };
    return ok(detail);
  }

  private listGroups(request: FakeRequest): FakeReply {
    const orgId = num(request.query['ownerOrgId']);
    return ok(
      paged(
        this.groups
          .filter((g) => g.group.ownerOrgId === orgId)
          .map((g) => g.group),
        request.query,
      ),
    );
  }

  private group(request: FakeRequest): GroupDetail {
    return (
      this.groups.find((g) => g.group.id === num(request.params['groupId'])) ??
      refuse('resourceNotFound')
    );
  }

  private createGroup(request: FakeRequest): FakeReply {
    const command = request.body as CreateGroupCommand;
    if (
      this.groups.some(
        (g) => g.group.code.toLowerCase() === command.code.toLowerCase(),
      )
    ) {
      refuse('stateConflict');
    }
    const detail: GroupDetail = {
      group: {
        id: this.id(),
        ownerOrgId: command.ownerOrgId,
        code: command.code,
        name: command.name,
        description: command.description ?? null,
        status: 'active',
        rowVersion: 0,
        createTime: now(),
        updateTime: now(),
      },
      members: [],
    };
    this.groups.push(detail);
    return ok(detail);
  }

  private getGroup(request: FakeRequest): FakeReply {
    return ok(this.group(request));
  }

  private replaceMembers(request: FakeRequest): FakeReply {
    const detail = this.group(request);
    const command = request.body as ReplaceMembersCommand;
    if (command.expectedVersion !== detail.group.rowVersion)
      refuse('stateConflict');
    const known = new Set(this.directory.people().map((p) => p.userId));
    if (command.userIds.some((id) => !known.has(id)))
      refuse('validationFailed');
    const addedBy = this.directory.callerId(request);
    detail.members = [...new Set(command.userIds)].map((userId) => {
      const kept = detail.members.find((m) => m.userId === userId);
      return (
        kept ?? {
          id: this.id(),
          groupId: detail.group.id,
          userId,
          joinedAt: now(),
          leftAt: null,
          addedBy,
          rowVersion: 0,
          createTime: now(),
          updateTime: now(),
        }
      );
    });
    detail.group = {
      ...detail.group,
      rowVersion: detail.group.rowVersion + 1,
      updateTime: now(),
    };
    return ok(detail);
  }
}
