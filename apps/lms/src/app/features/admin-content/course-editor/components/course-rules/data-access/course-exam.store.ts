import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  signal,
  type Signal,
} from '@angular/core';
import {
  assessmentV1Endpoints,
  programAssessmentEndpoints,
  type CourseExamCommand,
  type QuizDetailV1,
  type QuizSummary,
} from '@lms/contracts';
import { finalize, switchMap } from 'rxjs';
import { invalidation } from '../../../../../../core/data-access/invalidation';
import { serverData } from '../../../../../../core/data-access/server-data';
import { serverMutation } from '../../../../../../core/data-access/server-mutation';
import { EndpointClient } from '../../../../../../core/http/endpoint-client';
import { SessionStore } from '../../../../../../core/session/session.store';
import {
  toCreateCourseCommand,
  type CourseDraftValue,
} from '../../../course-draft';
import {
  COVER_KEY,
  CourseEditorStore,
} from '../../../data-access/course-editor.store';
import { activeBankQuestions } from './exam-pool';
import {
  POOL_LIMIT,
  toExamValue,
  toNewQuizRequest,
  toUpdatedQuizRequest,
  type ExamFormValue,
} from './course-exam.model';

/** The course, final exam and selected questions are committed together by the backend. */
@Injectable()
export class CourseExamStore {
  private readonly client = inject(EndpointClient);
  private readonly editor = inject(CourseEditorStore);
  private readonly session = inject(SessionStore);
  private readonly state = {
    formOpen: signal(false),
    creating: signal(false),
    /** The exam the open form began from: a colleague's exam never takes its place. */
    opened: signal<QuizSummary | undefined>(undefined),
    importOpen: signal(false),
    draft: signal<Signal<CourseDraftValue> | null>(null),
    afterSaveStep: signal<number | undefined>(undefined),
  };
  private readonly bankChanges = invalidation();
  private readonly draft = computed(() => this.state.draft()?.());
  readonly programId$ = computed(
    () =>
      Number(this.draft()?.programId) ||
      this.editor.course$()?.revision.programId ||
      undefined,
  );
  readonly programName$ = computed(
    () =>
      this.editor.programs$().find((p) => p.id === this.programId$())?.name ??
      this.editor.course$()?.authoring?.programName,
  );
  private readonly source = computed(() => {
    const programId = this.programId$();
    const courseId = this.editor.course$()?.course.id;
    return programId
      ? { programId, ...(courseId ? { courseId } : {}) }
      : undefined;
  });
  private readonly bankData = serverData(
    (query: { programId: number; courseId?: number }) =>
      this.client.call(programAssessmentEndpoints.questions, {
        query: { ...query, status: 'ACTIVE', page: 0, size: 1 },
      }),
    { params: this.source, reloadOn: this.bankChanges },
  );
  private readonly pickerData = serverData(
    (source: { programId: number; courseId?: number }) =>
      activeBankQuestions(this.client, source),
    {
      params: () => (this.state.formOpen() ? this.source() : undefined),
      reloadOn: this.bankChanges,
    },
  );
  readonly exam$ = computed((): QuizSummary | undefined =>
    this.editor
      .quizzes$()
      .find((q) => q.id === Number(this.draft()?.finalQuizId)),
  );
  private readonly detailData = serverData(
    (id: number) =>
      this.client.call(assessmentV1Endpoints.quiz, { params: { id } }),
    {
      params: () =>
        this.state.formOpen() && !this.state.creating()
          ? this.state.opened()?.id
          : undefined,
    },
  );
  private readonly saveMutation = serverMutation(
    (input: { value: ExamFormValue; detail?: QuizDetailV1 }) => {
      const save$ = this.editor.isCreate$()
        ? this.client.call(assessmentV1Endpoints.saveCourseExam, {
            body: this.createCommand(input.value),
          })
        : this.editor
            .saveStructureFirst()
            .pipe(
              switchMap(() =>
                this.editor.saveDraftExam(
                  this.examCommand(input.value, input.detail),
                ),
              ),
            );
      this.editor.setExamSaving(true);
      return save$.pipe(finalize(() => this.editor.setExamSaving(false)));
    },
    {
      errors: 'alert',
      success: () => 'Đã lưu bài kiểm tra',
      onSuccess: (saved) => {
        this.editor.setExamSaving(false);
        this.editor.setExamEditing(false);
        this.state.formOpen.set(false);
        this.state.creating.set(false);
        this.editor.acceptExamCourse(saved, this.state.afterSaveStep());
        this.state.afterSaveStep.set(undefined);
      },
    },
  );
  /** Somebody else saved the exam while its form is open here. */
  readonly changedByOthers$ = computed(() => {
    const opened = this.state.opened();
    const now = this.exam$();
    return (
      this.state.formOpen() &&
      !this.state.creating() &&
      !this.isSaving$() &&
      !!opened &&
      !!now &&
      (opened.id !== now.id || opened.rowVersion !== now.rowVersion)
    );
  });
  readonly formOpen$ = this.state.formOpen.asReadonly();
  readonly creating$ = this.state.creating.asReadonly();
  readonly importOpen$ = this.state.importOpen.asReadonly();
  readonly activeBank$ = computed(() => this.bankData.value()?.totalElements);
  readonly isBankLoading$ = this.bankData.isLoading;
  readonly bankError$ = this.bankData.error;
  readonly questions$ = computed(() => this.pickerData.value() ?? []);
  readonly questionsLoading$ = this.pickerData.isLoading;
  readonly questionsError$ = this.pickerData.error;
  readonly isBankCapped$ = computed(
    () => (this.activeBank$() ?? 0) > POOL_LIMIT,
  );
  readonly poolLimit = POOL_LIMIT;
  readonly isSaving$ = this.saveMutation.isPending;
  readonly saveError$ = this.saveMutation.error;
  readonly quizzesError$ = this.editor.quizzesError$;
  readonly publishError$ = this.editor.examPublishError$;
  readonly editError$ = this.detailData.error;
  readonly editValue$ = computed(() => {
    const detail = this.detailData.value();
    return detail
      ? {
          ...toExamValue(detail),
          questionIds: detail.pool.map((q) => q.questionId),
        }
      : undefined;
  });
  readonly canOpenBank$ = computed(() =>
    this.session.menus$().includes('QUESTION_BANK'),
  );
  readonly importCourse$ = computed(() => {
    const course = this.editor.course$();
    return course
      ? { courseId: course.course.id, title: course.revision.title }
      : undefined;
  });
  readonly bankShortfall$ = computed(() => {
    const quiz = this.exam$();
    const active = this.activeBank$();
    return quiz && active !== undefined && active < quiz.questionCount
      ? { active, needed: quiz.questionCount }
      : undefined;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.editor.setExamEditing(false));
  }

  registerDraft(draft: Signal<CourseDraftValue>): void {
    this.state.draft.set(draft);
  }
  prepareSubmit(nextStep?: number): void {
    this.state.afterSaveStep.set(nextStep);
  }
  openForm(): void {
    this.saveMutation.reset();
    this.state.creating.set(false);
    this.state.opened.set(this.exam$());
    this.editor.setExamEditing(true);
    this.state.formOpen.set(true);
  }
  openNewForm(): void {
    if (this.isSaving$()) return;
    this.saveMutation.reset();
    this.state.creating.set(true);
    this.editor.setExamEditing(true);
    this.state.formOpen.set(true);
  }
  closeForm(): void {
    if (!this.isSaving$()) {
      this.editor.setExamEditing(false);
      this.state.formOpen.set(false);
      this.state.creating.set(false);
      this.closeImport();
    }
  }
  openImport(): void {
    this.state.importOpen.set(true);
  }
  closeImport(): void {
    this.state.importOpen.set(false);
  }
  finishImport(): void {
    this.closeImport();
    this.bankChanges.bump();
  }
  create(value: ExamFormValue): void {
    this.saveMutation.run({ value });
  }
  update(value: ExamFormValue): void {
    const detail = this.detailData.value();
    if (detail) {
      // Published exams are immutable. Saving an edit creates and attaches a separate draft exam.
      this.saveMutation.run({
        value,
        detail,
      });
    }
  }
  retryEdit(): void {
    this.detailData.reload();
  }
  retryBank(): void {
    this.bankData.reload();
    this.pickerData.reload();
  }
  retryQuizzes(): void {
    this.editor.reloadQuizzes();
  }

  /** A course that is not stored yet: the exam is saved with it, in one call. */
  private createCommand(value: ExamFormValue): CourseExamCommand {
    const valueOfDraft = this.draft();
    const cover = this.editor.uploads$()[COVER_KEY];
    const draft =
      valueOfDraft && cover?.state === 'done' && cover.asset
        ? { ...valueOfDraft, coverAssetId: cover.asset.assetId }
        : valueOfDraft;
    const ownerOrgId = this.editor.ownerOrgId$();
    if (
      !draft ||
      !ownerOrgId ||
      !draft.title.trim() ||
      !draft.code.trim() ||
      !draft.programId ||
      !draft.level
    )
      throw new Error(
        'Hoàn thiện tên, mã, chương trình và mức độ khóa học ở bước Thông tin cơ bản.',
      );
    return {
      course: toCreateCourseCommand(draft, draft.code, ownerOrgId),
      quiz: { ...toNewQuizRequest(1, value), courseId: undefined },
      pool: this.pool(value),
    };
  }

  /** The exam of a stored course: a draft quiz is changed in place, any other gets a new draft. */
  private examCommand(value: ExamFormValue, detail?: QuizDetailV1) {
    const courseId = this.editor.course$()?.course.id ?? 0;
    const config = detail
      ? toUpdatedQuizRequest(detail, value)
      : toNewQuizRequest(courseId, value);
    const inPlace = detail?.quiz.status === 'DRAFT' ? detail.quiz : undefined;
    return {
      quizId: inPlace?.id ?? null,
      expectedQuizVersion: inPlace?.rowVersion ?? null,
      quiz: { ...config, courseId },
      pool: this.pool(value, detail),
    };
  }

  private pool(value: ExamFormValue, detail?: QuizDetailV1) {
    const ids = value.questionIds ?? this.questions$().map((q) => q.id);
    const points = new Map(
      detail?.pool.map((q) => [q.questionId, q.pointsOverride]),
    );
    return {
      items: ids.map((questionId, sortNo) => ({
        questionId,
        sortNo,
        points: points.get(questionId) ?? null,
      })),
    };
  }
}
