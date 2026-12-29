import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Button,
  Empty,
  ErrorState,
  FmtNumPipe,
  Icon,
  PageHeader,
  Skeleton,
  Stat,
  StatStrip,
} from '@lms/ui';
import { LearnerProfileStore } from './data-access/learner-profile.store';

/** Hồ sơ học tập: what one person studies, for the people who oversee them. Read-only. */
@Component({
  selector: 'app-learner-profile',
  imports: [
    Button,
    Empty,
    ErrorState,
    FmtNumPipe,
    Icon,
    PageHeader,
    RouterLink,
    Skeleton,
    Stat,
    StatStrip,
  ],
  providers: [LearnerProfileStore],
  templateUrl: './learner-profile.html',
  styleUrl: './learner-profile.scss',
})
export class LearnerProfile {
  protected readonly store = inject(LearnerProfileStore);
}
