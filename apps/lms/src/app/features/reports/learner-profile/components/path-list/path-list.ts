import { Component, input } from '@angular/core';
import type { LearnerProfilePath } from '@lms/contracts';
import {
  FmtDatePipe,
  SectionCard,
  Table,
  TableCell,
  TablePrimary,
  TableWrap,
} from '@lms/ui';
import { CourseStatus } from '../../../../../shared/status/course-status';

/** Where one person stands on each Lộ trình học they follow or have finished, as they see it themselves. */
@Component({
  selector: 'app-profile-path-list',
  imports: [
    CourseStatus,
    FmtDatePipe,
    SectionCard,
    Table,
    TableCell,
    TablePrimary,
    TableWrap,
  ],
  templateUrl: './path-list.html',
  styleUrl: './path-list.scss',
})
export class ProfilePathList {
  readonly paths = input.required<readonly LearnerProfilePath[]>();
}
