import { computed, linkedSignal, type Signal } from '@angular/core';
import type { Page } from '@lms/contracts';

/**
 * The last page the server sent for this person: a table stays while its next page loads, and is
 * cleared when the route turns to somebody else.
 */
export function lastPage<T>(
  userId: Signal<string>,
  next: () => Page<T> | undefined,
): Signal<Page<T> | undefined> {
  const shown = linkedSignal<
    { userId: string; next: Page<T> | undefined },
    { userId: string; page: Page<T> | undefined }
  >({
    source: () => ({ userId: userId(), next: next() }),
    computation: (current, previous) => ({
      userId: current.userId,
      page:
        current.next ??
        (previous?.value.userId === current.userId
          ? previous.value.page
          : undefined),
    }),
  });
  return computed(() => shown().page);
}
