import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Button,
  DataTable,
  DataTableCell,
  Empty,
  ErrorState,
  FmtPctPipe,
  SectionCard,
  Select,
  Skeleton,
  type DataTableColumn,
} from '@lms/ui';
import { WrongQuestionsStore } from './data-access/wrong-questions.store';

/** Câu hỏi sai nhiều: no answer key and nobody's name, only how often each question went wrong. */
@Component({
  selector: 'app-wrong-questions',
  imports: [
    Button,
    DataTable,
    DataTableCell,
    Empty,
    ErrorState,
    FmtPctPipe,
    RouterLink,
    SectionCard,
    Select,
    Skeleton,
  ],
  providers: [WrongQuestionsStore],
  templateUrl: './wrong-questions.html',
  styleUrl: './wrong-questions.scss',
})
export class WrongQuestions {
  protected readonly store = inject(WrongQuestionsStore);

  protected readonly columns: readonly DataTableColumn[] = [
    { key: 'contentPreview', label: 'Câu hỏi', sortable: false },
    { key: 'wrongPercent', label: 'Tỷ lệ sai', sortable: false, nowrap: true },
    {
      key: 'timesServed',
      label: 'Lượt trả lời',
      sortable: false,
      nowrap: true,
    },
    { key: 'timesBlank', label: 'Bỏ trống', sortable: false, nowrap: true },
    { key: 'actions', label: 'Thao tác', kind: 'actions' },
  ];
}
