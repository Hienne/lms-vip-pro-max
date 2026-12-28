import { Component, inject, signal } from '@angular/core';
import {
  form,
  FormField,
  FormRoot,
  maxLength,
  required,
  validate,
} from '@angular/forms/signals';
import { FOLLOW_UP_LIMITS } from '@lms/contracts';
import { Alert, DateInput, Field, FmtDatePipe, NOW, Textarea } from '@lms/ui';
import { CourseFollowUpStore } from '../../data-access/course-follow-up.store';

/** A due date ends at the close of the working day, as in Giao học. */
const DUE_TIME = 'T17:00:00';

/** One later due date and a reason for the chosen people; the server answers for each of them. */
@Component({
  selector: 'app-extend-form',
  imports: [
    Alert,
    DateInput,
    Field,
    FmtDatePipe,
    FormField,
    FormRoot,
    Textarea,
  ],
  template: `
    <form id="extend-form" class="stack" [formRoot]="extendForm">
      @if (store.extendError$(); as error) {
        <ui-alert tone="danger">{{ error.message }}</ui-alert>
      }
      <p class="extend-form__intro">
        Chỉ đổi hạn của {{ store.extending$().length }} người dưới đây. Người
        khác trong cùng lượt giao giữ hạn cũ.
      </p>
      <ul class="extend-form__people">
        @for (person of store.extending$(); track person.userId) {
          <li>
            <span>{{ person.fullName ?? person.userId }}</span>
            <span class="extend-form__due"
              >Hạn {{ person.dueAt | fmtDate }}</span
            >
          </li>
        }
      </ul>
      <ui-field
        label="Hạn mới"
        hint="Hết hạn lúc 17:00. Phải muộn hơn hạn hiện tại."
        required
      >
        <ui-date-input [formField]="extendForm.dueDate" />
      </ui-field>
      <ui-field label="Lý do" hint="Được lưu cùng lần gia hạn." required>
        <textarea
          uiTextarea
          rows="3"
          [formField]="extendForm.reason"
        ></textarea>
      </ui-field>
    </form>
  `,
  styleUrl: './extend-form.scss',
})
export class ExtendForm {
  protected readonly store = inject(CourseFollowUpStore);
  private readonly now = inject(NOW);

  private readonly model = signal({ dueDate: '', reason: '' });
  protected readonly extendForm = form(
    this.model,
    (path) => {
      required(path.dueDate, { message: 'Chọn hạn mới.' });
      validate(path.dueDate, ({ value }) =>
        value() && Date.parse(`${value()}${DUE_TIME}`) <= this.now()
          ? { kind: 'future', message: 'Hạn mới phải sau thời điểm hiện tại.' }
          : undefined,
      );
      validate(path.reason, ({ value }) =>
        value().trim()
          ? undefined
          : { kind: 'required', message: 'Nhập lý do gia hạn.' },
      );
      maxLength(path.reason, FOLLOW_UP_LIMITS.extendReason, {
        message: `Lý do tối đa ${FOLLOW_UP_LIMITS.extendReason} ký tự.`,
      });
    },
    {
      submission: {
        action: async () => {
          const { dueDate, reason } = this.model();
          this.store.extend(
            new Date(`${dueDate}${DUE_TIME}`).toISOString(),
            reason.trim(),
          );
        },
      },
    },
  );
}
