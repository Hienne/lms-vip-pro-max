import { Component, inject, signal } from '@angular/core';
import { form, FormField, FormRoot, maxLength } from '@angular/forms/signals';
import { PATH_LIMITS } from '@lms/contracts';
import { Alert, Field, Textarea } from '@lms/ui';
import { requiredText } from '../../../data-access/path-form';
import { PathLearnersStore } from '../../data-access/learners.store';

/** Asks why the path is taken back from one person; the server keeps what they learned. */
@Component({
  selector: 'app-withdraw-path-form',
  imports: [Alert, Field, FormField, FormRoot, Textarea],
  template: `
    <form id="withdraw-path-form" class="stack" [formRoot]="withdrawForm">
      @if (store.withdrawError$(); as error) {
        <ui-alert tone="danger">{{ error.message }}</ui-alert>
      }
      <p>
        Những khóa do lộ trình giao mà người này chưa học xong sẽ không còn bắt
        buộc. Tiến độ và các khóa được giao riêng vẫn giữ nguyên. Bạn có thể
        giao lại sau.
      </p>
      <ui-field label="Lý do thu hồi" required>
        <textarea
          uiTextarea
          rows="3"
          [formField]="withdrawForm.reason"
        ></textarea>
      </ui-field>
    </form>
  `,
})
export class WithdrawPathForm {
  protected readonly store = inject(PathLearnersStore);

  private readonly model = signal({ reason: '' });
  protected readonly withdrawForm = form(
    this.model,
    (path) => {
      requiredText(path.reason, 'Nhập lý do thu hồi.');
      maxLength(path.reason, PATH_LIMITS.withdrawReason, {
        message: `Lý do tối đa ${PATH_LIMITS.withdrawReason} ký tự.`,
      });
    },
    {
      submission: {
        action: async () => this.store.withdraw(this.model().reason.trim()),
      },
    },
  );
}
