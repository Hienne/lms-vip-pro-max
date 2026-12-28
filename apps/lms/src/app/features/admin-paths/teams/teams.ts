import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Button,
  DrawerOutlet,
  Empty,
  ErrorState,
  FormActions,
  PageHeader,
  SectionCard,
  Skeleton,
  Table,
  TableCell,
  TablePrimary,
  TableSub,
  TableWrap,
} from '@lms/ui';
import { TeamPathStatus } from '../components/team-path-status/team-path-status';
import { CreatePathForm } from './components/create-path-form/create-path-form';
import { PathTeamsStore } from './data-access/teams.store';

/** The Nhóm the caller manages, with or without a path; a single path skips it (PathTeamsStore). */
@Component({
  selector: 'app-path-teams',
  imports: [
    Button,
    CreatePathForm,
    DrawerOutlet,
    Empty,
    ErrorState,
    FormActions,
    PageHeader,
    RouterLink,
    SectionCard,
    Skeleton,
    Table,
    TableCell,
    TablePrimary,
    TableSub,
    TableWrap,
    TeamPathStatus,
  ],
  providers: [PathTeamsStore],
  templateUrl: './teams.html',
  styleUrl: './teams.scss',
})
export class PathTeams {
  protected readonly store = inject(PathTeamsStore);
}
