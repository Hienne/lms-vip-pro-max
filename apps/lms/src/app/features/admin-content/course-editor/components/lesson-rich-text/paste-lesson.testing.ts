/** Pastes into the lesson editor at its cursor, the way a browser reports it. */
export function pasteLesson(
  editor: HTMLElement,
  data: { html?: string; text?: string; files?: readonly File[] },
): void {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files: data.files ?? [],
      getData: (type: string) =>
        (type === 'text/html' ? data.html : data.text) ?? '',
    },
  });
  editor.dispatchEvent(event);
}

export const pasteLessonHtml = (editor: HTMLElement, html: string): void =>
  pasteLesson(editor, { html, text: 'chữ không định dạng' });
