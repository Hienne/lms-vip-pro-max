import { Component, inject, input, output } from '@angular/core';
import type { PathCourseOption } from '@lms/contracts';
import {
  Checkbox,
  Empty,
  ErrorState,
  Pagination,
  Search,
  Skeleton,
} from '@lms/ui';
import {
  CoursePickerStore,
  PICKER_PAGE_SIZE,
} from './data-access/course-picker.store';

/** Finds published courses of the Ban and ticks the ones a stage takes. */
@Component({
  selector: 'app-course-picker',
  imports: [Checkbox, Empty, ErrorState, Pagination, Search, Skeleton],
  providers: [CoursePickerStore],
  templateUrl: './course-picker.html',
  styleUrl: './course-picker.scss',
})
export class CoursePicker {
  protected readonly store = inject(CoursePickerStore);
  protected readonly pageSize = PICKER_PAGE_SIZE;

  /** The number of the stage being filled. */
  readonly stage = input.required<number>();
  /** The number of the stage that holds each course of the path, by course id. */
  readonly placed = input.required<ReadonlyMap<number, number>>();
  /** The stage takes no more courses. */
  readonly full = input(false);
  /** A course was ticked or cleared for this stage. */
  readonly toggled = output<PathCourseOption>();
}
