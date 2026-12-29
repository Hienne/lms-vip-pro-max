import { Component, inject } from '@angular/core';
import { Button, ErrorState, Search, Spinner } from '@lms/ui';
import { CourseCollaboratorsStore } from './data-access/course-collaborators.store';

/** "Người cùng soạn": who may write this course besides the people who manage it. */
@Component({
  selector: 'app-course-collaborators',
  imports: [Button, ErrorState, Search, Spinner],
  providers: [CourseCollaboratorsStore],
  templateUrl: './course-collaborators.html',
  styleUrl: './course-collaborators.scss',
})
export class CourseCollaborators {
  protected readonly store = inject(CourseCollaboratorsStore);
}
