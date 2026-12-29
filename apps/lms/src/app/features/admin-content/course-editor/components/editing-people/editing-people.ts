import { Component, computed, input } from '@angular/core';
import type { EditingPerson } from '@lms/contracts';
import { Avatar } from '@lms/ui';
import { lessonsOf } from '../../draft-parts';
import type { CourseDraftValue } from '../../course-draft';

/**
 * The other people who have the draft open, each with the lesson they are in. They come and go
 * without being announced: a screen reader finds them here when the author looks.
 */
@Component({
  selector: 'app-editing-people',
  imports: [Avatar],
  templateUrl: './editing-people.html',
  styleUrl: './editing-people.scss',
})
export class EditingPeople {
  readonly people = input.required<readonly EditingPerson[]>();
  readonly draft = input.required<CourseDraftValue>();

  protected readonly rows = computed(() => {
    const titles = new Map(
      lessonsOf(this.draft()).map((l) => [l.id, l.title.trim()]),
    );
    return this.people().map(({ name, lessons }) => ({
      name,
      at: lessons
        .flatMap((id) => (titles.has(id) ? [titles.get(id) as string] : []))
        .map((title) => `“${title || 'Bài chưa đặt tên'}”`)
        .join(', '),
    }));
  });
}
