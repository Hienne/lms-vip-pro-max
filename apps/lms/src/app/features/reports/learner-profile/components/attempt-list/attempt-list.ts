import { Component, inject } from '@angular/core';
import {
  Badge,
  DataTable,
  DataTableCell,
  Empty,
  ErrorState,
  FmtDatetimePipe,
  FmtPctPipe,
  Icon,
  SectionCard,
  Skeleton,
  TablePrimary,
  type DataTableColumn,
} from '@lms/ui';
import { ProfileAttemptsStore } from '../../data-access/profile-attempts.store';

/** Every exam attempt of one person. Only a graded attempt has a score; the others say their state. */
@Component({
  selector: 'app-profile-attempt-list',
  imports: [
    Badge,
    DataTable,
    DataTableCell,
    Empty,
    ErrorState,
    FmtDatetimePipe,
    FmtPctPipe,
    Icon,
    SectionCard,
    Skeleton,
    TablePrimary,
  ],
  templateUrl: './attempt-list.html',
  styleUrl: './attempt-list.scss',
})
export class ProfileAttemptList {
  protected readonly store = inject(ProfileAttemptsStore);

  protected readonly columns: readonly DataTableColumn[] = [
    { key: 'quizTitle', label: 'Bài kiểm tra', sortable: false },
    { key: 'courseTitle', label: 'Khóa học', sortable: false },
    { key: 'attemptNo', label: 'Lần thi', sortable: false, nowrap: true },
    { key: 'startedAt', label: 'Bắt đầu', sortable: false, nowrap: true },
    { key: 'correctCount', label: 'Câu đúng', sortable: false, nowrap: true },
    { key: 'scorePercent', label: 'Điểm', sortable: false, nowrap: true },
    { key: 'passed', label: 'Kết quả', sortable: false, nowrap: true },
  ];
}
