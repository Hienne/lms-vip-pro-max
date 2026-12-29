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
import { ProfileAttemptList } from './components/attempt-list/attempt-list';
import { ProfileCourseList } from './components/course-list/course-list';
import { ProfilePathList } from './components/path-list/path-list';
import { LearnerProfileStore } from './data-access/learner-profile.store';
import { ProfileAttemptsStore } from './data-access/profile-attempts.store';
import { ProfileCoursesStore } from './data-access/profile-courses.store';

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
    ProfileAttemptList,
    ProfileCourseList,
    ProfilePathList,
    RouterLink,
    Skeleton,
    Stat,
    StatStrip,
  ],
  providers: [ProfileCoursesStore, ProfileAttemptsStore, LearnerProfileStore],
  templateUrl: './learner-profile.html',
  styleUrl: './learner-profile.scss',
})
export class LearnerProfile {
  protected readonly store = inject(LearnerProfileStore);
  protected readonly courses = inject(ProfileCoursesStore);
}
