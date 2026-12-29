import '@angular/compiler';
import '@analogjs/vitest-angular/setup-snapshots';
import { setupTestBed } from '@analogjs/vitest-angular/setup-testbed';

setupTestBed();

// A token left in storage by one test would restore a user in the next one; so would a chat.
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

// jsdom has no ResizeObserver; a bar pinned to the bottom (`appBottomBar`) observes its height.
// Specs that read what it reports stub their own.
globalThis.ResizeObserver ??= class {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
};

// jsdom lays nothing out, so a range has no rectangles; the lesson editor asks for them to scroll
// the cursor into view.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();
