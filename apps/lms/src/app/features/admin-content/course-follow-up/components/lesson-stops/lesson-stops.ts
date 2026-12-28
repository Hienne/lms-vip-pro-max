import { Component, inject, output } from '@angular/core';
import {
  Button,
  DataTable,
  DataTableCell,
  Empty,
  ErrorState,
  SectionCard,
  Select,
  Skeleton,
  Switch,
  TablePrimary,
  type DataTableColumn,
} from '@lms/ui';
import {
  LessonStopsStore,
  type StopRow,
} from './data-access/lesson-stops.store';

/** Bài học hay dừng: where people of one version stand now, and who they are. */
@Component({
  selector: 'app-lesson-stops',
  imports: [
    Button,
    DataTable,
    DataTableCell,
    Empty,
    ErrorState,
    SectionCard,
    Select,
    Skeleton,
    Switch,
    TablePrimary,
  ],
  providers: [LessonStopsStore],
  templateUrl: './lesson-stops.html',
  styleUrl: './lesson-stops.scss',
})
export class LessonStops {
  protected readonly store = inject(LessonStopsStore);
  /** The list above now holds the people of one row. */
  readonly shown = output<void>();

  protected readonly columns: readonly DataTableColumn[] = [
    { key: 'title', label: 'Bài học', sortable: false },
    { key: 'chapterTitle', label: 'Chương', sortable: false },
    { key: 'stopped', label: 'Đang dừng', sortable: false, nowrap: true },
    { key: 'detail', label: 'Tình trạng', sortable: false },
    { key: 'actions', label: 'Thao tác', kind: 'actions' },
  ];

  protected show(row: StopRow): void {
    this.store.showPeople(row);
    this.shown.emit();
  }
}
