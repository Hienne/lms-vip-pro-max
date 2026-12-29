import { Component, computed, inject } from '@angular/core';
import {
  DataTable,
  DataTableCell,
  Empty,
  ErrorState,
  FmtDatePipe,
  FmtPctPipe,
  FmtRelativePipe,
  Progress,
  SectionCard,
  Segmented,
  Skeleton,
  TablePrimary,
  TableSub,
  type DataTableColumn,
  type SegmentedOption,
} from '@lms/ui';
import { CourseStatus } from '../../../../../shared/status/course-status';
import {
  ProfileCoursesStore,
  type CourseFilter,
} from '../../data-access/profile-courses.store';

/**
 * Every course of one person, in its current cycle. A title is plain text: whoever oversees a person
 * may not have the right to open the course.
 */
@Component({
  selector: 'app-profile-course-list',
  imports: [
    CourseStatus,
    DataTable,
    DataTableCell,
    Empty,
    ErrorState,
    FmtDatePipe,
    FmtPctPipe,
    FmtRelativePipe,
    Progress,
    SectionCard,
    Segmented,
    Skeleton,
    TablePrimary,
    TableSub,
  ],
  templateUrl: './course-list.html',
  styleUrl: './course-list.scss',
})
export class ProfileCourseList {
  protected readonly store = inject(ProfileCoursesStore);

  protected readonly filters: readonly SegmentedOption<CourseFilter>[] = [
    { value: 'all', label: 'Tất cả' },
    { value: 'overdue', label: 'Quá hạn' },
    { value: 'in_progress', label: 'Đang học' },
    { value: 'not_started', label: 'Chưa học' },
    { value: 'completed', label: 'Đã hoàn thành' },
  ];
  /** The sortable columns are the server's sort keys. */
  protected readonly columns: readonly DataTableColumn[] = [
    { key: 'courseTitle', label: 'Khóa học', sortable: false },
    { key: 'progressPercent', label: 'Tiến độ', width: '20%' },
    {
      key: 'status',
      label: 'Trạng thái',
      sortable: false,
      width: '16%',
      nowrap: true,
    },
    { key: 'dueAt', label: 'Hạn hoàn thành', width: '15%', nowrap: true },
    { key: 'lastAccessAt', label: 'Học gần nhất', width: '15%', nowrap: true },
  ];
  protected readonly emptyTitle = computed(() =>
    this.store.filter$() === 'all'
      ? 'Chưa có khóa học nào.'
      : 'Không có khóa học phù hợp với bộ lọc.',
  );
}
