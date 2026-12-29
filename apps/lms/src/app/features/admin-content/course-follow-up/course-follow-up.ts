import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { FollowUpLearner } from '@lms/contracts';
import {
  Alert,
  Breadcrumb,
  Button,
  Checkbox,
  DataTable,
  DataTableCell,
  DataTableHeader,
  DrawerOutlet,
  Empty,
  ErrorState,
  FmtDatePipe,
  FmtDatetimePipe,
  FmtPctPipe,
  FmtRelativePipe,
  FormActions,
  Menu,
  PageHeader,
  Search,
  SectionCard,
  Segmented,
  Select,
  Skeleton,
  Stat,
  StatStrip,
  TablePrimary,
  type DataTableColumn,
  type MenuEntry,
  type SegmentedOption,
} from '@lms/ui';
import { InstructorInbox } from '../../../shared/learning/instructor-inbox/instructor-inbox';
import { INBOX_COURSE } from '../../../shared/learning/instructor-inbox/data-access/instructor-inbox.store';
import { ExtendForm } from './components/extend-form/extend-form';
import { FollowUpState } from './components/follow-up-state/follow-up-state';
import { LessonStops } from './components/lesson-stops/lesson-stops';
import { WrongQuestions } from './components/wrong-questions/wrong-questions';
import {
  CourseFollowUpStore,
  type LearnerFilter,
} from './data-access/course-follow-up.store';
import {
  LONG_REASON,
  SHORT_REASON,
  STATE_VIEW,
} from './data-access/follow-up-copy';

/** Theo dõi khóa học: who needs help in one course, where they stand, and what they get wrong. */
@Component({
  selector: 'app-course-follow-up',
  imports: [
    Alert,
    Breadcrumb,
    Button,
    Checkbox,
    DataTable,
    DataTableCell,
    DataTableHeader,
    DrawerOutlet,
    Empty,
    ErrorState,
    ExtendForm,
    FmtDatePipe,
    FmtDatetimePipe,
    FmtPctPipe,
    FmtRelativePipe,
    FollowUpState,
    FormActions,
    InstructorInbox,
    LessonStops,
    Menu,
    PageHeader,
    RouterLink,
    Search,
    SectionCard,
    Segmented,
    Select,
    Skeleton,
    Stat,
    StatStrip,
    TablePrimary,
    WrongQuestions,
  ],
  providers: [
    CourseFollowUpStore,
    {
      provide: INBOX_COURSE,
      useFactory: () => inject(CourseFollowUpStore).courseId$,
    },
  ],
  templateUrl: './course-follow-up.html',
  styleUrl: './course-follow-up.scss',
})
export class CourseFollowUp {
  protected readonly store = inject(CourseFollowUpStore);

  /**
   * The three usual filters, plus the one a figure applied: the segmented control falls back to its
   * first option when its value is not among them.
   */
  protected readonly states = computed(
    (): readonly SegmentedOption<LearnerFilter>[] => {
      const { state } = this.store.filters$();
      return [
        { value: 'attention', label: 'Cần chú ý' },
        { value: 'all', label: 'Tất cả' },
        { value: 'completed', label: 'Đã hoàn thành' },
        ...(state === 'overdue' || state === 'slow' || state === 'not_started'
          ? [{ value: state, label: STATE_VIEW[state].label }]
          : []),
      ];
    },
  );

  /**
   * Nobody can be reminded or extended in a closed course, so it has nothing to choose people for.
   * One Nhóm needs no column, as it needs no filter.
   */
  protected readonly columns = computed((): readonly DataTableColumn[] => {
    const course = this.store.overview$();
    const open = course?.open;
    const manyTeams = (course?.teams.length ?? 0) > 1;
    return [
      ...(open ? [{ key: 'selected', label: 'Chọn', sortable: false }] : []),
      { key: 'name', label: 'Học viên', sortable: false },
      ...(manyTeams
        ? [{ key: 'teamName', label: 'Nhóm', sortable: false }]
        : []),
      { key: 'progressPercent', label: 'Tiến độ', nowrap: true },
      { key: 'state', label: 'Trạng thái', sortable: false, nowrap: true },
      { key: 'dueAt', label: 'Hạn', nowrap: true },
      { key: 'lastActivityAt', label: 'Học gần nhất', nowrap: true },
      ...(open
        ? [{ key: 'actions', label: 'Thao tác', kind: 'actions' as const }]
        : []),
    ];
  });

  protected remindReason({ remindBlockedBy: code }: FollowUpLearner): string {
    return code && code !== 'DONE' ? SHORT_REASON[code] : '';
  }

  /** The menu says why a due date cannot move instead of only greying the item out. */
  protected extendMenu({
    extendBlockedBy: code,
  }: FollowUpLearner): readonly MenuEntry<'extend'>[] {
    return [
      {
        kind: 'item',
        value: 'extend',
        label: 'Gia hạn',
        icon: 'calendar',
        disabled: code !== null,
      },
      ...(code && code !== 'DONE'
        ? [{ kind: 'label' as const, label: LONG_REASON[code] }]
        : []),
    ];
  }
}
