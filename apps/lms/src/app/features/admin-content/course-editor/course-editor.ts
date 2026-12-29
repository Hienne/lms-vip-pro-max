import { Dialog } from '@angular/cdk/dialog';
import {
  Component,
  afterNextRender,
  Injector,
  afterRenderEffect,
  computed,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { form, FormRoot, submit } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { type CourseDetail, type DraftingStepNumber } from '@lms/contracts';
import {
  Alert,
  AlertAction,
  Breadcrumb,
  Button,
  confirm,
  DrawerOutlet,
  ErrorState,
  FormActions,
  Icon,
  LinkButton,
  Spinner,
  Stepper,
  PageHeader,
  Toaster,
} from '@lms/ui';
import { KeptDrafts } from '../../../core/session/kept-drafts';
import type { HasUnsavedChanges } from '../../../core/routing/unsaved-changes.guard';
import { BottomBar } from '../../../layout/shell-insets';
import { CatalogStatus } from '../../../shared/status/catalog-status';
import { firstValueFrom } from 'rxjs';
import { CourseAiStatus } from './components/course-ai-status/course-ai-status';
import { DraftingBar } from './components/drafting-bar/drafting-bar';
import { CourseCollaborators } from './components/course-collaborators/course-collaborators';
import { CourseInfo } from './components/course-info/course-info';
import { CourseOutline } from './components/course-outline/course-outline';
import { CourseReview } from './components/course-review/course-review';
import { CourseRules } from './components/course-rules/course-rules';
import { EditingPeople } from './components/editing-people/editing-people';
import { RefusedSaveNotice } from './components/refused-save/refused-save';
import {
  LessonForm,
  type LessonSubmission,
} from './components/lesson-form/lesson-form';
import {
  emptyDraftValue,
  newBlock,
  newLesson,
  draftChecks,
  keepRowKeys,
  sameDraft,
  toDraftValue,
  withAsset,
  type CourseDraftValue,
  type LessonValue,
} from './course-draft';
import { lessonByKey, lessonsOf, rebase, withLesson } from './draft-parts';
import {
  baseOf,
  keptVersion,
  restored,
  type KeptVersion,
  type KeptWork,
} from './kept-version';
import { courseCodeSchema, courseDraftSchema } from './course-draft.schema';
import { CourseAiJobStore } from './data-access/course-ai-job.store';
import { markedFields } from './data-access/drafting-fill';
import {
  DraftingFillStore,
  type DraftingPageFacts,
  type QueuedPatch,
} from './data-access/drafting-fill.store';
import { EditingChannelStore } from './data-access/editing-channel.store';
import { LiveTextStore } from './data-access/live-text/live-text.store';
import { DraftingQuestionsStore } from './data-access/drafting-questions.store';
import {
  COVER_KEY,
  CourseEditorStore,
  EDITOR_STEPS,
  type LessonTarget,
  type PlacedBlock,
} from './data-access/course-editor.store';

export const KEPT_DRAFT_TITLE =
  'Có thay đổi chưa lưu từ trước khi phiên đăng nhập hết hạn.';
export const RESTORE_LABEL = 'Khôi phục';

/** The last write of the assistant a form value already holds. */
const lastSeq = (queue: readonly QueuedPatch[]) => queue.at(-1)?.seq ?? 0;

/** What the form follows: the server's draft, and the assistant's writes into it. */
interface ModelSource {
  readonly detail: CourseDetail | undefined;
  readonly queue: readonly QueuedPatch[];
}

/** What the lesson drawer follows: the lesson asked for, and the server's draft. */
interface OpenLesson {
  readonly target: LessonTarget | null;
  readonly detail: CourseDetail | undefined;
}

/**
 * The course editor (the mockup's `courseWizard`): four steps over one draft, which several people
 * may edit. The draft is this page's form model; the store saves the parts of it that changed, and
 * the form then takes the server's draft for every part the author has not changed. Assigning moved
 * to the assignments screen.
 */
@Component({
  selector: 'app-course-editor',
  imports: [
    PageHeader,
    Alert,
    AlertAction,
    BottomBar,
    Breadcrumb,
    Button,
    CatalogStatus,
    CourseAiStatus,
    CourseCollaborators,
    CourseInfo,
    CourseOutline,
    CourseReview,
    CourseRules,
    DraftingBar,
    DrawerOutlet,
    EditingPeople,
    ErrorState,
    FormActions,
    FormRoot,
    Icon,
    LessonForm,
    LinkButton,
    RefusedSaveNotice,
    RouterLink,
    Spinner,
    Stepper,
  ],
  providers: [
    CourseEditorStore,
    EditingChannelStore,
    LiveTextStore,
    CourseAiJobStore,
    DraftingQuestionsStore,
    DraftingFillStore,
  ],
  templateUrl: './course-editor.html',
  styleUrl: './course-editor.scss',
})
export class CourseEditor implements HasUnsavedChanges {
  protected readonly store = inject(CourseEditorStore);
  protected readonly channel = inject(EditingChannelStore);
  private readonly liveTexts = inject(LiveTextStore);
  protected readonly steps = EDITOR_STEPS;
  protected readonly collaboratorsOpen = signal(false);
  private readonly dialog = inject(Dialog);
  private readonly injector = inject(Injector);
  protected readonly validationRequested = signal<readonly boolean[]>([
    false,
    false,
    false,
  ]);
  protected readonly ai = inject(CourseAiJobStore);
  /** The Trợ lý ngoài's proposals written into the form, on a course drafted with it. */
  protected readonly fill = inject(DraftingFillStore);
  private readonly keptDrafts = inject(KeptDrafts);
  private readonly toaster = inject(Toaster);
  /**
   * The form's value. It follows the server's draft, which is read again after a save and while
   * the AI writes into the course: the parts the author did not touch are taken from the server and
   * the rest stays as typed.
   */
  private readonly model = linkedSignal<ModelSource, CourseDraftValue>({
    source: () => ({ detail: this.store.course$(), queue: this.fill.queue$() }),
    computation: (source, previous) => {
      const value =
        previous && previous.source.detail === source.detail
          ? previous.value
          : this.fromServer(source.detail, previous);
      // The drafting session's writes the form does not hold yet, in order.
      const after = previous ? lastSeq(previous.source.queue) : 0;
      return source.queue
        .filter((entry) => entry.seq > after)
        .reduce((draft, entry) => entry.patch.apply(draft), value);
    },
  });

  private fromServer(
    detail: CourseDetail | undefined,
    previous: { source: ModelSource; value: CourseDraftValue } | undefined,
  ): CourseDraftValue {
    if (!detail) return emptyDraftValue();
    const before = previous?.source.detail;
    if (!previous) return toDraftValue(detail);
    if (!before) return keepRowKeys(previous.value, toDraftValue(detail));
    return before.course.id === detail.course.id
      ? rebase(previous.value, before, detail)
      : toDraftValue(detail);
  }

  /** The fields that still hold what the assistant wrote: each shows its marker. */
  protected readonly suggested = computed(() =>
    markedFields(this.model(), this.fill.written$()),
  );

  /** The code the server proposed after a taken one, while the code field holds another. */
  protected readonly suggestedCode = computed(() => {
    const code = this.fill.proposedCode$();
    return code !== null && code !== this.model().code.trim() ? code : null;
  });
  protected readonly courseForm = form(
    this.model,
    (path) => {
      courseDraftSchema(path);
      if (this.store.isCreate$()) {
        courseCodeSchema(path.code, this.store.takenCode$);
      }
    },
    {
      submission: {
        onInvalid: () => this.showInvalidStep(),
        action: async () => {
          if (this.store.pendingUploads$()) return;
          this.validationRequested.set([true, true, true]);
          if (this.store.step$() === 2 && this.store.examEditing$()) {
            this.rules()?.submitExam();
            return;
          }
          if (this.store.isCreate$()) this.store.create(this.draftValue());
          else this.store.save();
        },
      },
    },
  );

  /**
   * The draft as it is saved: the form's value, with the cover image uploaded or picked in this
   * page once it is ready (like a block's file, it joins the draft when it is there).
   */
  protected readonly draftValue = computed((): CourseDraftValue => {
    const cover = this.store.uploads$()[COVER_KEY];
    const value = this.model();
    return cover?.state === 'done' && cover.asset
      ? { ...value, coverAssetId: cover.asset.assetId }
      : value;
  });

  /**
   * A 401 ends the session under unsaved edits: they are kept in this tab and, once the user has
   * signed in and the page is open again, offered back. Nothing is restored without asking.
   */
  private keepDraftWhenTheSessionEnds(): void {
    this.keptDrafts.whileOpen(() => {
      const aside = this.store.refused$()?.kept;
      if (!aside && !this.dirty()) return;
      this.keptDrafts.keep<KeptWork>(this.store.keptDraftKey$(), {
        ...(aside ?? this.version()),
        // A version set aside began from a draft that is gone, so it is never put back as it was.
        base: aside ? null : baseOf(this.store.course$()),
      });
    });
  }

  /** Once the page is ready (edit mode reads the course first), a kept draft is offered back once. */
  private keptDraftChecked = false;
  private readonly offerKeptDraftWhenReady = afterRenderEffect(() => {
    if (this.keptDraftChecked || !this.ready()) return;
    this.keptDraftChecked = true;
    untracked(() => this.offerKeptDraft());
  });

  keepsItsDraft(): boolean {
    return true;
  }

  private offerKeptDraft(): void {
    const kept = this.keptDrafts.take<KeptWork | CourseDraftValue>(
      this.store.keptDraftKey$(),
    )?.value;
    if (!kept) return;
    const current = this.store.course$();
    // Work kept by the release before this one does not say which draft it began from.
    const work: KeptWork =
      'value' in kept ? kept : { ...keptVersion(current, kept), base: null };
    if (sameDraft(work.value, this.draftValue())) return;
    const value = restored(work, current);
    if (!value) {
      this.store.offerKept(work, work.base);
      return;
    }
    this.toaster.offer(KEPT_DRAFT_TITLE, {
      label: RESTORE_LABEL,
      run: () => this.model.set(value),
    });
  }

  /** What the form holds against the draft it began from. */
  protected readonly version = computed(
    (): KeptVersion =>
      this.store.refusedVersion$() ??
      keptVersion(this.store.course$(), this.draftValue()),
  );

  /** "Mở bản nháp mới" after a publish: their version waits beside the new draft. */
  protected openNewDraft(): void {
    this.store.viewLatest();
    this.store.openDraft();
  }

  protected async discardMine(): Promise<void> {
    // Only a change of the structure was refused, and the newer one is shown: nothing is lost here.
    if (!this.version().lessons.length) {
      this.store.settleRefused();
      return;
    }
    const confirmed = await firstValueFrom(
      confirm(this.dialog, {
        title: 'Bỏ bản của bạn?',
        message:
          'Những thay đổi chưa lưu của bạn sẽ mất. Bản mới đang hiện trên trang giữ nguyên.',
        confirmLabel: 'Bỏ bản của tôi',
        tone: 'danger',
      }),
    );
    if (confirmed) this.store.settleRefused();
  }

  /** Create mode shows the form at once; edit mode waits for the course to be read. */
  protected readonly ready = computed(
    () => this.store.isCreate$() || !!this.store.course$(),
  );

  protected readonly dirty = this.store.dirty$;
  protected readonly outlineProblems = computed(() =>
    draftChecks(this.draftValue(), this.store.quizzes$())
      .filter((check) => check.step === 1 && !check.optional && !check.ok)
      .map((check) => check.label),
  );

  /**
   * The fields of steps 1 to 3 in the order the page shows them; the publish step is checked by
   * the publish itself.
   */
  private readonly stepFields = () => {
    const f = this.courseForm;
    return [
      [f.title, f.programId, f.code, f.level, f.summary, f.objectives],
      [f.chapters],
      [f.rewardPoints],
    ];
  };

  /** "Tiếp theo" on step 1 of a new course creates the course and moves to its URL: the cover must be done. */
  protected readonly continueBlocked = computed(
    () =>
      this.store.isCreate$() &&
      this.store.step$() === 0 &&
      this.store.coverUploading$(),
  );

  /** Why saving waits: a block saved now would have no asset. */
  protected readonly uploadHint = computed(() => {
    const pending = this.store.pendingUploads$();
    if (this.continueBlocked()) return 'Ảnh bìa đang tải lên';
    return pending ? `Còn ${pending} tệp đang tải` : '';
  });

  /** The blocks of the draft by key, each with where it sits: what a kept upload records. */
  private readonly blocks = computed(
    (): ReadonlyMap<string, PlacedBlock> =>
      new Map(
        this.model().chapters.flatMap((chapter, ci) =>
          chapter.lessons.flatMap((lesson, li) =>
            lesson.blocks.map(
              (block, bi) =>
                [block.key, { position: `${ci}.${li}.${bi}`, block }] as const,
            ),
          ),
        ),
      ),
  );

  /** The draft this page writes; none for a new or a published course. */
  private readonly place = computed(() => {
    const detail = this.store.course$();
    return detail && this.store.isDraft$()
      ? { courseId: detail.course.id, revisionId: detail.revision.id }
      : null;
  });

  private followTexts(): void {
    this.liveTexts.follow({
      courseId: computed(() => this.store.course$()?.course.id),
      draft: this.place,
      open: computed(() => {
        const lesson = this.editingLesson();
        return (lesson?.id ? lesson.blocks : []).flatMap((block) =>
          block.blockType === 'text' && block.id
            ? [{ block: block.id, lessonTitle: lesson?.title ?? '' }]
            : [],
        );
      }),
      blocks: computed(() => {
        const detail = this.store.course$();
        return detail
          ? new Map(
              detail.chapters
                .flatMap((chapter) => chapter.lessons)
                .flatMap(({ lesson, blocks }) =>
                  blocks.map(({ block }) => [block.id, lesson.title] as const),
                ),
            )
          : null;
      }),
      stored: () => this.store.readOthers(),
    });
    this.store.registerTogether({
      people: () => {
        const titles = new Map(
          lessonsOf(this.model()).map((l) => [l.id, l.title.trim()]),
        );
        return this.channel.others$().map(({ name, lessons }) => {
          const open = lessons.flatMap((id) => titles.get(id) ?? []);
          return open.length
            ? `${name} đang ở bài ${open.map((title) => `“${title}”`).join(', ')}`
            : `${name} đang mở khóa học`;
        });
      },
      prepare: (draft) => this.liveTexts.preparePublish(draft),
      resume: (draft) => this.liveTexts.resumeEditing(draft),
    });
  }

  /** What the notice of a refused save offers: nothing, the form's version, or lost text. */
  private offered: 'form' | 'lost' | null = null;
  /**
   * Text a closed tab left behind, whose draft or block is gone, is offered back as new lessons.
   * Once the author has chosen, nothing of what was offered has to wait in the browser.
   */
  private readonly offerLostText = afterRenderEffect(() => {
    const lost = this.liveTexts.lost$();
    const detail = this.store.course$();
    if (this.store.refused$()) {
      this.offered ??= 'form';
      return;
    }
    if (this.offered) {
      const lostToo = this.offered === 'lost';
      this.offered = null;
      untracked(() => this.liveTexts.settled(lostToo));
      if (lostToo) return;
    }
    if (!lost.length || !detail) return;
    this.offered = 'lost';
    untracked(() => {
      const lessons = lost.map(({ lessonTitle, html }) => ({
        ...newLesson(1),
        title: lessonTitle,
        blocks: [
          { ...newBlock('text'), body: html, bodyFormat: 'html' as const },
        ],
      }));
      this.store.offerKept(
        {
          value: {
            ...toDraftValue(detail),
            chapters: [{ key: '', title: 'Bài thêm lại', lessons }],
          },
          lessons: lessons.map(({ key }) => key),
          others: [],
        },
        null,
      );
    });
  });

  /** `lesson` with its live texts as they are on screen: the form does not hold what is typed. */
  private withLiveTexts(lesson: LessonValue): {
    lesson: LessonValue;
    unsent: boolean;
  } {
    const texts = new Map(
      lesson.blocks.map(({ key, id }) => [
        key,
        id ? this.liveTexts.textOf(id) : null,
      ]),
    );
    return {
      lesson: {
        ...lesson,
        blocks: lesson.blocks.map((block) => {
          const text = texts.get(block.key);
          return text
            ? { ...block, body: text.html, bodyFormat: 'html' as const }
            : block;
        }),
      },
      unsent: [...texts.values()].some((text) => text?.unsent),
    };
  }

  private setAside(lesson: LessonValue): void {
    this.liveTexts.setAside(lesson.blocks.flatMap(({ id }) => id ?? []));
  }

  /** Somebody published while this page was open: what is not stored here goes on beside it. */
  private published(by: string, me: boolean): void {
    const open = this.editingLesson();
    const form = this.lessonForm();
    if (open && form) {
      const { lesson, unsent } = this.withLiveTexts(form.current());
      if (form.unsaved$() || unsent) {
        this.setAside(lesson);
        this.model.update((value) => withLesson(value, open.key, () => lesson));
      }
      this.store.closeLesson();
    }
    this.store.publishedBy(by, me);
  }

  constructor() {
    this.channel.follow({
      draft: this.place,
      published: (by, me) => this.published(by, me),
      lesson: computed(() => this.editingLesson()?.id ?? null),
      saved: (version) => this.store.noticeSaved(version),
      reload: () => this.store.readOthers(),
    });
    this.followTexts();
    this.keepDraftWhenTheSessionEnds();
    this.store.registerBlocks(this.blocks);
    this.store.registerForm({
      value: this.draftValue,
      update: (change) => this.model.set(change(this.draftValue())),
    });
    this.store.registerAssetAttacher((blockKey, asset) =>
      this.changeBlocks(blockKey, (blocks) =>
        blocks.map((b) => (b.key === blockKey ? withAsset(b, asset) : b)),
      ),
    );
    this.store.registerBlockDropper((blockKey) =>
      this.changeBlocks(blockKey, (blocks) =>
        blocks.filter((b) => b.key !== blockKey || b.assets.length > 0),
      ),
    );
    this.store.registerStepChecks(
      this.stepFields().map((fields, index) => ({
        invalid: () =>
          fields.some((field) => field().invalid()) ||
          (index === 1 &&
            draftChecks(this.draftValue(), this.store.quizzes$()).some(
              (check) => check.step === 1 && !check.optional && !check.ok,
            )),
        touched: () => this.validationRequested()[index],
        touch: () => {
          this.validationRequested.update((steps) =>
            steps.map((shown, step) => step === index || shown),
          );
          fields.forEach((field) => field().markAsTouched());
        },
      })),
    );
  }

  /**
   * An upload of a lesson ended. A lesson the author already saved in its drawer was waiting for
   * it, so it is saved now; the lesson in the open drawer is saved with the drawer's "Lưu".
   */
  private changeBlocks(
    blockKey: string,
    change: (blocks: LessonValue['blocks']) => LessonValue['blocks'],
  ): void {
    const lesson = lessonsOf(this.model()).find((l) =>
      l.blocks.some((b) => b.key === blockKey),
    );
    if (!lesson) return;
    this.model.update((value) =>
      withLesson(value, lesson.key, (l) => ({
        ...l,
        blocks: change(l.blocks),
      })),
    );
    if (this.editingLesson()?.key !== lesson.key) this.store.save(lesson.key);
  }

  /**
   * The lesson in the drawer as it was when opened. The draft is read untracked: a finished
   * upload joins its block in the draft while the drawer is open, and that must not reset the
   * form the author is typing in (the form's own files already include the finished upload).
   */
  private readonly lessonForm = viewChild(LessonForm);
  private readonly rules = viewChild(CourseRules);
  protected readonly inlineUploading = computed(
    () => this.lessonForm()?.inlineUploading$() ?? false,
  );

  protected readonly editingLesson = linkedSignal<
    OpenLesson,
    LessonValue | undefined
  >({
    source: () => ({
      target: this.store.editingLesson$(),
      detail: this.store.course$(),
    }),
    computation: ({ target }, previous) => {
      if (!target) return undefined;
      const value = untracked(this.model);
      const open = previous?.value;
      if (!open || previous.source.target !== target)
        return value.chapters[target.chapter]?.lessons[target.lesson];
      // Others may have moved it, saved it or deleted it. What they saved shows here only while
      // nothing is typed in the drawer.
      const row = lessonByKey(value, open.key);
      return row &&
        row.version !== open.version &&
        !untracked(() => this.lessonForm()?.unsaved$())
        ? row
        : open;
    },
  });

  /** Where the open lesson is now, which is not where it was opened once others move lessons. */
  private readonly editingPlace = computed((): LessonTarget | null => {
    const key = this.editingLesson()?.key;
    if (!key) return null;
    const { chapters } = this.model();
    const chapter = chapters.findIndex((c) =>
      c.lessons.some((l) => l.key === key),
    );
    return chapter < 0
      ? null
      : {
          chapter,
          lesson: chapters[chapter].lessons.findIndex((l) => l.key === key),
        };
  });

  /** Who saved the open lesson after this drawer took it; null when nobody did. */
  protected readonly openLessonChangedBy = computed((): string | null => {
    const open = this.editingLesson();
    if (!open?.id || open.version === undefined) return null;
    const saved = this.store
      .course$()
      ?.chapters.flatMap((c) => c.lessons)
      .find(({ lesson }) => lesson.id === open.id)?.lesson;
    if (!saved)
      return 'Bài này vừa bị xóa khỏi bản nháp. Bấm Lưu để giữ bản của bạn thành bài mới.';
    return saved.rowVersion === this.store.versionNow(open.id, open.version)
      ? null
      : `${saved.lastEditedBy ?? 'Người khác'} vừa lưu bài này. Chữ của bạn vẫn ở đây; khi bấm Lưu, bạn chọn giữ bản nào.`;
  });

  /** Unsaved edits, or files still uploading (leaving stops them): one question for both. */
  hasUnsavedChanges(): boolean {
    return (
      !this.store.left$() &&
      (this.dirty() ||
        !!this.store.refused$()?.kept ||
        this.store.pendingUploads$() > 0 ||
        this.store.examEditing$() ||
        this.liveTexts.atRisk$() ||
        this.inlineUploading())
    );
  }

  leaveMessage(): string | undefined {
    const pending = this.store.pendingUploads$();
    return pending
      ? `Còn ${pending} tệp đang tải. Rời trang sẽ dừng tải; lần sau mở lại, chọn lại đúng tệp để tải tiếp.`
      : undefined;
  }

  /** A field of the step shown is invalid. */
  private readonly stepInvalid = computed(() =>
    (this.stepFields()[this.store.step$()] ?? []).some((field) =>
      field().invalid(),
    ),
  );

  /** What "Đã chốt" needs from the page: its draft, its validity and step 3's kept questions. */
  private readonly draftingFacts = computed((): DraftingPageFacts => {
    const questions = this.rules()?.draftingQuestions();
    return {
      value: this.draftValue(),
      stepInvalid: this.stepInvalid(),
      rulesProblem: questions?.problem() ?? null,
      rules: questions?.command() ?? null,
    };
  });

  /** Why "Đã chốt" cannot confirm the step shown yet (the store says); null when it can. */
  protected readonly draftingProblem = computed(() =>
    this.fill.problemFor(this.draftingFacts()),
  );

  /**
   * "Đã chốt" on the bar: the store confirms the step with the page's values,
   * or opens the step named; an invalid field of the step shown then gets focus.
   */
  protected confirmDraftingStep(step: DraftingStepNumber): void {
    const outcome = this.fill.confirm(step, this.draftingFacts());
    if (outcome !== 'sent' && this.stepInvalid()) this.showInvalidStep();
  }

  /** "Tiếp theo": when the step stays because of an error, the first one gets focus. */
  protected continue(): void {
    this.navigate(this.store.step$() + 1);
  }

  protected navigate(target: number): void {
    if (this.store.isSaving$()) return;
    const current = this.store.step$();
    if (target <= current || !this.store.isDraft$()) {
      this.store.goToStep(target);
      return;
    }
    const next = this.store.isCreate$() && current === 0 ? 1 : target;
    if (this.store.validateBefore(next)) {
      if (next > 2 && this.store.examEditing$()) {
        this.store.goToStep(2);
        this.rules()?.submitExam(next);
        return;
      }
      this.store.continue(this.draftValue(), next);
      return;
    }
    const step = this.store.step$();
    this.stepFields()
      [step]?.find((field) => field().invalid())?.()
      .errorSummary()[0]
      ?.fieldTree()
      .focusBoundControl();
  }

  protected publish(): void {
    if (this.store.pendingUploads$() || this.store.examEditing$()) return;
    this.validationRequested.set([true, true, true]);
    void submit(this.courseForm, {
      onInvalid: () => this.showInvalidStep(),
      action: async () =>
        this.store.isCreate$()
          ? this.store.createAndPublish(this.draftValue())
          : this.store.publish(),
    });
  }

  private showInvalidStep(): void {
    this.validationRequested.set([true, true, true]);
    const index = this.stepFields().findIndex((fields) =>
      fields.some((field) => field().invalid()),
    );
    if (index < 0) return;
    this.store.goToStep(index);
    afterNextRender(
      () =>
        this.stepFields()
          [index].find((field) => field().invalid())?.()
          .errorSummary()[0]
          ?.fieldTree()
          .focusBoundControl(),
      { injector: this.injector },
    );
  }

  /** "Gỡ ảnh bìa": the cover chosen in this page is dropped, and the stored one with it. */
  protected removeCover(): void {
    this.store.dropCover();
    this.model.update((value) => ({ ...value, coverAssetId: null }));
  }

  /** Esc, the backdrop or a close button while a file begun here uploads: ask what to do first. */
  protected askToCloseLesson(): void {
    if (this.inlineUploading()) {
      void this.lessonForm()?.save();
      return;
    }
    this.store.askToCloseLesson(() => this.lessonForm()?.save());
  }

  protected applyLesson({ lesson, newExam }: LessonSubmission): void {
    const row = lessonByKey(this.model(), lesson.key);
    if (!row) {
      // Somebody removed the lesson while it was open: it is offered back as a new one.
      const mine = this.withLiveTexts(lesson).lesson;
      this.setAside(mine);
      this.store.lessonGone(mine);
      return;
    }
    const blockIds = new Map(row.blocks.map((b) => [b.key, b.id]));
    const current: LessonValue = {
      ...lesson,
      id: row.id,
      // Saved by this page since the drawer opened: the drawer's content comes after that save.
      version:
        lesson.id && lesson.version !== undefined
          ? this.store.versionNow(lesson.id, lesson.version)
          : row.version,
      blocks: lesson.blocks.map((b) => {
        const slot = b.id ? this.liveTexts.slots$().get(b.id) : undefined;
        const stored = row.blocks.find(({ id }) => b.id && id === b.id);
        // A text typed together saves itself: only the rest of the lesson is saved here.
        return stored && slot?.mode === 'live' && !slot.text.ended$()
          ? {
              ...b,
              body: stored.body,
              bodyFormat: stored.bodyFormat,
              assets: stored.assets,
            }
          : b.id
            ? b
            : { ...b, id: blockIds.get(b.key) };
      }),
    };
    if (newExam) {
      this.store.saveLessonExam(current, newExam);
      return;
    }
    this.model.update((value) => withLesson(value, lesson.key, () => current));
    this.store.closeLesson();
    this.store.save(lesson.key);
  }

  /** Whether the open lesson can be rewritten by the AI. */
  protected readonly canRewrite = computed(() => {
    const target = this.editingPlace();
    return (
      !!target &&
      this.store.manages$() &&
      this.ai.canRewrite(target.chapter, target.lesson)
    );
  });

  /** "Viết lại bằng AI": only this lesson is written again; the drawer closes, the edit in it is dropped. */
  protected async rewriteWithAi(): Promise<void> {
    if (!this.editingPlace()) return;
    const confirmed = await firstValueFrom(
      confirm(this.dialog, {
        title: 'Viết lại bài này bằng AI?',
        message:
          'Nội dung hiện tại của bài, kể cả phần bạn đã sửa, sẽ được thay bằng bản AI viết lại. Các bài khác giữ nguyên.',
        confirmLabel: 'Viết lại',
        tone: 'danger',
      }),
    );
    const target = this.editingPlace();
    if (!confirmed || !target) return;
    this.store.closeLesson();
    this.ai.rewrite(target.chapter, target.lesson);
  }
}
