import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Breadcrumb,
  Button,
  Checkbox,
  DataTable,
  DataTableCell,
  DrawerOutlet,
  Empty,
  ErrorState,
  FmtDatePipe,
  FormActions,
  PageHeader,
  Search,
  Select,
  Skeleton,
  TablePrimary,
  type DataTableColumn,
} from '@lms/ui';
import {
  LEARNER_STATE_VIEW,
  PathLearnerState,
} from '../components/path-learner-state/path-learner-state';
import { GivePathForm } from './components/give-path-form/give-path-form';
import { WithdrawPathForm } from './components/withdraw-path-form/withdraw-path-form';
import {
  PathLearnersStore,
  type LearnerStateFilter,
} from './data-access/learners.store';

/** Người học của một lộ trình: stage, progress and lateness by person; gives the path and takes it back. */
@Component({
  selector: 'app-path-learners',
  imports: [
    Breadcrumb,
    Button,
    Checkbox,
    DataTable,
    DataTableCell,
    DrawerOutlet,
    Empty,
    ErrorState,
    FmtDatePipe,
    FormActions,
    GivePathForm,
    PageHeader,
    PathLearnerState,
    RouterLink,
    Search,
    Select,
    Skeleton,
    TablePrimary,
    WithdrawPathForm,
  ],
  providers: [PathLearnersStore],
  templateUrl: './learners.html',
  styleUrl: './learners.scss',
})
export class PathLearners {
  protected readonly store = inject(PathLearnersStore);

  protected readonly states: readonly {
    readonly value: LearnerStateFilter;
    readonly label: string;
  }[] = [
    { value: 'all', label: 'Mọi trạng thái' },
    ...(['active', 'completed', 'withdrawn', 'left', 'existing'] as const).map(
      (value) => ({ value, label: LEARNER_STATE_VIEW[value].label }),
    ),
  ];

  protected readonly columns: readonly DataTableColumn[] = [
    { key: 'fullName', label: 'Họ tên', sortable: false },
    { key: 'userId', label: 'Mã cán bộ', sortable: false, nowrap: true },
    { key: 'currentStageName', label: 'Chặng đang học', sortable: false },
    { key: 'progress', label: 'Tiến độ', sortable: false, nowrap: true },
    { key: 'dueAt', label: 'Hạn', sortable: false, nowrap: true },
    { key: 'state', label: 'Trạng thái', sortable: false, nowrap: true },
    { key: 'actions', label: 'Thao tác', kind: 'actions' },
  ];
}
