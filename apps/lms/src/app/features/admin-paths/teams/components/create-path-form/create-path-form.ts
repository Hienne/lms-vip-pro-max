import { Component, inject, input, linkedSignal } from '@angular/core';
import { form, FormField, FormRoot, maxLength } from '@angular/forms/signals';
import { PATH_LIMITS } from '@lms/contracts';
import { Alert, Field, Input } from '@lms/ui';
import { requiredText } from '../../../data-access/path-form';
import { PathTeamsStore } from '../../data-access/teams.store';

/** Names the draft of a Nhóm; its stages are added in the editor, which opens next. */
@Component({
  selector: 'app-create-path-form',
  imports: [Alert, Field, FormField, FormRoot, Input],
  template: `
    <form id="create-path-form" class="stack" [formRoot]="createForm">
      @if (store.createError$(); as error) {
        <ui-alert tone="danger">{{ error.message }}</ui-alert>
      }
      <ui-field
        label="Tên lộ trình"
        required
        hint="Học viên chưa thấy bản nháp."
      >
        <input uiInput [formField]="createForm.name" />
      </ui-field>
    </form>
  `,
})
export class CreatePathForm {
  readonly teamName = input.required<string>();

  protected readonly store = inject(PathTeamsStore);

  private readonly model = linkedSignal(() => ({
    name: `Lộ trình ${this.teamName()}`,
  }));
  protected readonly createForm = form(
    this.model,
    (path) => {
      requiredText(path.name, 'Nhập tên lộ trình.');
      maxLength(path.name, PATH_LIMITS.name, {
        message: `Tên tối đa ${PATH_LIMITS.name} ký tự.`,
      });
    },
    {
      submission: {
        action: async () => this.store.create(this.model().name.trim()),
      },
    },
  );
}
