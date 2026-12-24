import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Alert,
  Button,
  Empty,
  ErrorState,
  Icon,
  PageHeader,
  SectionCard,
  Skeleton,
} from '@lms/ui';
import { PathStore } from './data-access/path.store';

/** One learning path as a vertical map of stages; the stage under way is open, the others can be opened to look ahead. */
@Component({
  selector: 'app-path',
  imports: [
    Alert,
    Button,
    Empty,
    ErrorState,
    Icon,
    PageHeader,
    RouterLink,
    SectionCard,
    Skeleton,
  ],
  providers: [PathStore],
  templateUrl: './path.html',
  styleUrl: './path.scss',
})
export class Path {
  protected readonly store = inject(PathStore);
}
