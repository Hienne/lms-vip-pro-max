import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Button,
  Empty,
  ErrorState,
  List,
  ListRow,
  PageHeader,
  SectionCard,
  Skeleton,
} from '@lms/ui';
import { PathsStore } from './data-access/paths.store';

/** The learner's list of paths; one path skips it (PathsStore). */
@Component({
  selector: 'app-paths',
  imports: [
    Button,
    Empty,
    ErrorState,
    List,
    ListRow,
    PageHeader,
    RouterLink,
    SectionCard,
    Skeleton,
  ],
  providers: [PathsStore],
  templateUrl: './paths.html',
  styleUrl: './paths.scss',
})
export class Paths {
  protected readonly store = inject(PathsStore);
}
