import { cleanLessonHtml } from '../../../../../shared/content/markdown/lesson-html';
import samples from './lesson-html.samples.json';
import { lessonDocHtml, lessonSchema, parseLessonHtml } from './lesson-schema';

const through = (html: string) =>
  lessonDocHtml(parseLessonHtml(html, document), document);

/** The backend checks the same file (LessonHtmlSamplesTest): the two copies must stay equal. */
describe('lesson HTML in the editor', () => {
  it.each(samples.stored)('keeps "$name"', ({ stored, saved }) => {
    expect(through(stored)).toBe(saved);
    expect(through(saved)).toBe(saved);
    expect(cleanLessonHtml(saved, document)).toBe(saved);
  });

  it.each(samples.cleaned)('removes what a lesson may not hold: $name', (s) => {
    expect(cleanLessonHtml(s.source, document)).toBe(s.result);
  });

  it('cleans a caption again: with live text it comes from another page', () => {
    const { nodes } = lessonSchema;
    const cell = nodes['table_cell'].create(null, nodes['paragraph'].create());
    const table = nodes['table'].create(
      { caption: 'Bảng<img src=x onerror=alert(1)>' },
      nodes['table_row'].create(null, cell),
    );

    const html = lessonDocHtml(nodes['doc'].create(null, table), document);

    expect(html).toContain('<caption>Bảng</caption>');
    expect(html).not.toContain('onerror');
  });
});
