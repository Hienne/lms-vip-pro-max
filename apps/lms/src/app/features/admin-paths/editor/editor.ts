import { moveItemInArray } from '@angular/cdk/drag-drop';
import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  viewChild,
} from '@angular/core';
import {
  applyEach,
  form,
  FormField,
  FormRoot,
  maxLength,
  submit,
  validate,
} from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import {
  PATH_LIMITS,
  type ManagedCourse,
  type PathCourseOption,
} from '@lms/contracts';
import {
  Alert,
  AlertAction,
  Breadcrumb,
  Button,
  DrawerOutlet,
  Empty,
  ErrorState,
  Field,
  Icon,
  IconButton,
  Input,
  PageHeader,
  SectionCard,
  Skeleton,
  SortableItem,
  SortableList,
  Textarea,
  type SortableMove,
} from '@lms/ui';
import type { HasUnsavedChanges } from '../../../core/routing/unsaved-changes.guard';
import { TeamPathStatus } from '../components/team-path-status/team-path-status';
import {
  emptyPath,
  newStage,
  pathFields,
  pathFormFrom,
  requiredText,
  type PathValue,
  type StageValue,
} from '../data-access/path-form';
import { CoursePicker } from './components/course-picker/course-picker';
import { StageCourses } from './components/stage-courses/stage-courses';
import { PathEditorStore } from './data-access/editor.store';

/** Soạn lộ trình của một nhóm: its name, stages and courses, saved together, then published or retired. */
@Component({
  selector: 'app-path-editor',
  imports: [
    Alert,
    AlertAction,
    Breadcrumb,
    Button,
    CoursePicker,
    DrawerOutlet,
    Empty,
    ErrorState,
    Field,
    FormField,
    FormRoot,
    Icon,
    IconButton,
    Input,
    PageHeader,
    RouterLink,
    SectionCard,
    Skeleton,
    SortableItem,
    SortableList,
    StageCourses,
    TeamPathStatus,
    Textarea,
  ],
  providers: [PathEditorStore],
  templateUrl: './editor.html',
  styleUrl: './editor.scss',
})
export class PathEditor implements HasUnsavedChanges {
  private readonly injector = inject(Injector);
  protected readonly store = inject(PathEditorStore);
  protected readonly limits = PATH_LIMITS;

  private readonly refusal = viewChild('refusal', { read: ElementRef });
  private nextKey = 0;

  /** Starts again from the server's path each time it is read or saved. */
  private readonly model = linkedSignal<PathValue>(() => {
    const path = this.store.path$();
    return path ? pathFormFrom(path) : emptyPath;
  });

  protected readonly stages = computed(() => this.model().stages);

  protected readonly pathForm = form(
    this.model,
    (path) => {
      requiredText(path.name, 'Nhập tên lộ trình.');
      maxLength(path.name, PATH_LIMITS.name, {
        message: `Tên tối đa ${PATH_LIMITS.name} ký tự.`,
      });
      maxLength(path.description, PATH_LIMITS.description, {
        message: `Mô tả tối đa ${PATH_LIMITS.description} ký tự.`,
      });
      applyEach(path.stages, (stage) => {
        requiredText(stage.name, 'Nhập tên chặng.');
        maxLength(stage.name, PATH_LIMITS.name, {
          message: `Tên tối đa ${PATH_LIMITS.name} ký tự.`,
        });
        maxLength(stage.description, PATH_LIMITS.description, {
          message: `Mô tả tối đa ${PATH_LIMITS.description} ký tự.`,
        });
        validate(stage.dueDays, ({ value }) => {
          const days = value();
          return days === null ||
            (Number.isInteger(days) &&
              days >= 1 &&
              days <= PATH_LIMITS.stageDays)
            ? undefined
            : {
                kind: 'days',
                message: `Nhập số ngày từ 1 đến ${PATH_LIMITS.stageDays}.`,
              };
        });
      });
    },
    {
      submission: {
        action: async () => {
          if (this.isDirty()) this.store.save(this.model());
        },
        onInvalid: () => this.focusInvalid(),
      },
    },
  );

  /** Where each course of the path is: course id to the number of its stage. */
  protected readonly placed = computed(
    () =>
      new Map(
        this.stages().flatMap((stage, index) =>
          stage.courses.map(({ courseId }) => [courseId, index + 1] as const),
        ),
      ),
  );
  /** The stage the course drawer fills. */
  protected readonly picking = computed(() => {
    const key = this.store.pickingFor$();
    const index = this.stages().findIndex((stage) => stage.key === key);
    const stage = this.stages()[index];
    return stage && { stage, number: index + 1 };
  });

  protected readonly isDirty = computed(() => {
    const path = this.store.path$();
    return (
      !!path &&
      JSON.stringify(pathFields(this.model())) !==
        JSON.stringify(pathFields(pathFormFrom(path)))
    );
  });

  constructor() {
    // Enter in a field saves from anywhere in a long form, where the refusal above it is off screen.
    afterRenderEffect(() =>
      (
        this.refusal()?.nativeElement as HTMLElement | undefined
      )?.scrollIntoView?.({ block: 'center' }),
    );
  }

  hasUnsavedChanges(): boolean {
    return this.isDirty();
  }

  /** Publishing takes the changes on the page along, so they have to be valid first. */
  protected publish(): void {
    void submit(this.pathForm, {
      action: async () =>
        this.store.publish(this.isDirty() ? this.model() : undefined),
      onInvalid: () => this.focusInvalid(),
    });
  }

  /** The first problem may be far off screen in a long form. */
  private focusInvalid(): void {
    this.pathForm().errorSummary()[0]?.fieldTree().focusBoundControl();
  }

  /** Adds a stage at the end and puts the cursor in its name, once it is on the page. */
  protected addStage(): void {
    const index = this.model().stages.length;
    this.updateStages((stages) => [
      ...stages,
      newStage(`new-${this.nextKey++}`),
    ]);
    afterNextRender(
      () => this.pathForm.stages[index]?.name().focusBoundControl(),
      { injector: this.injector },
    );
  }

  /** The pressed button goes with its stage, so focus moves to `next` rather than to the page. */
  protected removeStage(key: string, next: HTMLElement): void {
    this.updateStages((stages) => stages.filter((stage) => stage.key !== key));
    next.focus();
  }

  protected moveStage({ from, to }: SortableMove): void {
    this.updateStages((stages) => {
      const moved = [...stages];
      moveItemInArray(moved, from, to);
      return moved;
    });
  }

  protected moveCourse(key: string, { from, to }: SortableMove): void {
    this.updateCourses(key, (courses) => {
      const moved = [...courses];
      moveItemInArray(moved, from, to);
      return moved;
    });
  }

  protected toggleRequired(key: string, { courseId }: ManagedCourse): void {
    this.updateCourses(key, (courses) =>
      courses.map((course) =>
        course.courseId === courseId
          ? { ...course, required: !course.required }
          : course,
      ),
    );
  }

  /** The pressed button goes with its row, so focus moves to `next`. */
  protected removeCourse(
    key: string,
    { courseId }: ManagedCourse,
    next: HTMLElement,
  ): void {
    this.updateCourses(key, (courses) =>
      courses.filter((course) => course.courseId !== courseId),
    );
    next.focus();
  }

  /** A ticked course goes to the end of the stage as required; ticked again, it leaves. */
  protected toggleCourse(
    key: string,
    { courseId, code, title }: PathCourseOption,
  ): void {
    this.updateCourses(key, (courses) =>
      courses.some((course) => course.courseId === courseId)
        ? courses.filter((course) => course.courseId !== courseId)
        : [...courses, { courseId, code, title, required: true, issue: null }],
    );
  }

  private updateCourses(
    key: string,
    change: (courses: StageValue['courses']) => StageValue['courses'],
  ): void {
    this.updateStages((stages) =>
      stages.map((stage) =>
        stage.key === key
          ? { ...stage, courses: change(stage.courses) }
          : stage,
      ),
    );
  }

  private updateStages(
    change: (stages: PathValue['stages']) => PathValue['stages'],
  ): void {
    // The fieldset stops the buttons of a retired path, but not a drag.
    if (!this.store.isEditable$()) return;
    this.model.update((path) => ({ ...path, stages: change(path.stages) }));
  }
}
