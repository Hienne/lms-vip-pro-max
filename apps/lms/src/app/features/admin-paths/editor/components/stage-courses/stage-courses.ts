import { Component, input, output } from '@angular/core';
import type { ManagedCourse, PathCourseIssue } from '@lms/contracts';
import {
  Icon,
  IconButton,
  SortableItem,
  SortableList,
  Switch,
  type SortableMove,
} from '@lms/ui';

const ISSUE: Readonly<Record<PathCourseIssue, string>> = {
  paused: 'Đang tạm dừng',
  archived: 'Đã lưu trữ',
  unpublished: 'Chưa xuất bản',
  catalog_unavailable: 'Lĩnh vực hoặc chương trình chưa mở',
  other_org: 'Không thuộc đơn vị',
};

/** The courses of one stage, in order. It changes nothing itself: the editor owns the form. */
@Component({
  selector: 'app-stage-courses',
  imports: [Icon, IconButton, SortableItem, SortableList, Switch],
  templateUrl: './stage-courses.html',
  styleUrl: './stage-courses.scss',
})
export class StageCourses {
  readonly courses = input.required<readonly ManagedCourse[]>();
  /** Accessible name of the list. */
  readonly label = input.required<string>();
  /** What the last save or publish refused, by course. */
  readonly problems = input.required<ReadonlyMap<number, string>>();

  readonly moved = output<SortableMove>();
  readonly requiredChanged = output<ManagedCourse>();
  readonly removed = output<ManagedCourse>();

  protected issueOf(course: ManagedCourse): string | undefined {
    return (
      this.problems().get(course.courseId) ??
      (course.issue ? ISSUE[course.issue] : undefined)
    );
  }
}
