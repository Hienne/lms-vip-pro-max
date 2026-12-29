import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { EndpointClient } from '../../../../../core/http/endpoint-client';
import { LessonInlineMediaStore } from '../../data-access/lesson-inline-media.store';
import { LessonRichText } from './lesson-rich-text';
import { pasteLesson, pasteLessonHtml } from './paste-lesson.testing';

describe('LessonRichText', () => {
  function render(value = '<p>Nội dung đang có</p>', format = 'html') {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: EndpointClient,
          useValue: {
            call: () => of(new Blob(['image'], { type: 'image/png' })),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(LessonRichText);
    const changes: string[] = [];
    fixture.componentInstance.value.subscribe((html) => {
      changes.push(html);
      fixture.componentRef.setInput('format', 'html');
    });
    fixture.componentRef.setInput('format', format);
    fixture.componentRef.setInput('value', value);
    const settle = () => {
      fixture.detectChanges();
      TestBed.tick();
    };
    settle();
    const root = fixture.nativeElement as HTMLElement;
    const body = root.querySelector<HTMLElement>('.lesson-text-editor__body')!;
    const press = (name: string) => {
      const button = Array.from(root.querySelectorAll('button')).find(
        (b) =>
          b.getAttribute('aria-label') === name ||
          b.textContent?.trim() === name,
      );
      if (!button) throw new Error(`No button "${name}"`);
      button.click();
      settle();
    };
    const key = (name: string, options: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
        ...options,
      });
      body.dispatchEvent(event);
      settle();
      return event.defaultPrevented;
    };
    const paste = (html: string) => {
      pasteLessonHtml(body, html);
      settle();
    };
    const typeIn = (label: string, text: string) => {
      const area = root.querySelector<HTMLTextAreaElement>(
        `textarea[aria-label="${label}"]`,
      )!;
      area.value = text;
      area.dispatchEvent(new Event('input', { bubbles: true }));
      settle();
    };
    document.body.append(root);
    const html = () => fixture.componentInstance.value();
    return {
      fixture,
      root,
      body,
      changes,
      press,
      key,
      paste,
      typeIn,
      html,
      settle,
    };
  }

  afterEach(() => document.body.replaceChildren());

  it('opens and closes a lesson without a change, whatever it is stored as', () => {
    for (const [body, format] of [
      ['<div>Cũ<br></div><b>đậm</b>', 'html'],
      ['**Đậm**', 'markdown'],
      ['Chữ trần', 'plain'],
      [
        '<table><tbody><tr><td>1</td><td>2</td></tr><tr><td>3</td></tr></tbody></table>',
        'html',
      ],
    ]) {
      const { fixture, changes, press } = render(body, format);
      press('Preview');
      press('Soạn thảo');
      press('HTML');
      press('Soạn thảo');
      expect(changes).toEqual([]);
      fixture.destroy();
      TestBed.resetTestingModule();
    }
  });

  it('shows Markdown as it reads and turns it into HTML at the first change', () => {
    const { body, html, settle } = render('**Đậm**', 'markdown');
    expect(body.querySelector('strong')?.textContent).toBe('Đậm');
    expect(html()).toBe('**Đậm**');
    pasteLesson(body, { text: 'Thêm ' });
    settle();
    expect(html()).toBe('<p><strong>Thêm Đậm</strong></p>');
  });

  it('formats what is typed next, and shows which formats hold', () => {
    const { root, press, paste, html } = render('');
    press('Bold (Ctrl+B)');
    expect(
      root
        .querySelector('[aria-label="Bold (Ctrl+B)"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    press('Heading');
    paste('Vai trò');
    expect(html()).toContain('<h2>');
    press('Heading');
    expect(html()).not.toContain('<h2>');
  });

  it('makes a list, changes its kind and leaves it', () => {
    const { press, html } = render('<p>Một</p>');
    press('Bulleted list');
    expect(html()).toBe('<ul><li>Một</li></ul>');
    press('Numbered list');
    expect(html()).toBe('<ol><li>Một</li></ol>');
    press('Numbered list');
    expect(html()).toBe('<p>Một</p>');
  });

  it('undoes and redoes by button and by key', () => {
    const { press, paste, key, html } = render('');
    paste('<p>Một</p>');
    press('Undo (Ctrl+Z)');
    expect(html()).toBe('');
    press('Redo (Ctrl+Y)');
    expect(html()).toBe('<p>Một</p>');
    key('z', { ctrlKey: true });
    expect(html()).toBe('');
  });

  it('adds a table, then rows and columns after the cell with the cursor', () => {
    const { body, press } = render('');
    press('Chèn bảng');
    expect(body.querySelectorAll('tr')).toHaveLength(3);
    press('Thêm hàng');
    press('Thêm cột');
    expect(body.querySelectorAll('tr')).toHaveLength(4);
    expect(body.querySelectorAll('tr:first-child td')).toHaveLength(4);
  });

  it('keeps one head and the caption when a row is added after the head', () => {
    const { body, press, html } = render(
      '<table><caption>Bảng 1</caption><thead><tr><th>H</th></tr></thead><tbody><tr><td>a</td></tr></tbody></table>',
    );
    expect(body.querySelector('caption')?.textContent).toBe('Bảng 1');
    press('Thêm hàng');
    expect(html().match(/<thead>/g)).toHaveLength(1);
    expect(html()).toMatch(/<\/thead><tbody><tr>.*<\/tr><tr><td><p>a<\/p>/);
    expect(html()).toContain('<caption>Bảng 1</caption>');
  });

  it('adds code whose hint the first key replaces', () => {
    const { body, press, html, settle } = render('');
    press('Code');
    pasteLesson(body, { text: 'SELECT 1' });
    settle();
    expect(html()).toContain('<pre><code>SELECT 1</code></pre>');
  });

  it('cleans what Word and web pages put on the clipboard', () => {
    const { paste, html } = render('');
    paste(
      '<html><head><style>p{color:red}</style></head><body><!--StartFragment--><p class="MsoNormal" style="margin:0"><span lang="VI">Quy <b>trình</b><o:p></o:p></span></p><table border="1"><tr><td width="40"><p>Ô</p></td></tr></table><script>alert(1)</script><p><a href="javascript:x()">nối</a></p></body></html>',
    );
    expect(html()).toBe(
      '<p>Quy <strong>trình</strong></p><table><tbody><tr><td><p>Ô</p></td></tr></tbody></table><p>nối</p>',
    );
  });

  it('keeps a script pasted as an example, as text and in the source', () => {
    const { body, press, typeIn, html, settle } = render('');
    pasteLesson(body, { text: '<script>alert(1)</script>' });
    settle();
    expect(html()).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
    press('HTML');
    typeIn('Mã HTML bài học', '<script>alert(2)</script>');
    press('Soạn thảo');
    expect(html()).toBe(
      '<pre><code>&lt;script&gt;alert(2)&lt;/script&gt;</code></pre>',
    );
    expect(body.querySelector('script')).toBeNull();
  });

  it('takes the source over in one step that can be undone', () => {
    const { press, typeIn, html, body } = render('<p>Trước</p>');
    press('HTML');
    typeIn('Mã HTML bài học', '<h2>Sau</h2>');
    expect(html()).toBe('<h2>Sau</h2>');
    press('Soạn thảo');
    expect(body.querySelector('h2')?.textContent).toBe('Sau');
    press('Undo (Ctrl+Z)');
    expect(html()).toBe('<p>Trước</p>');
  });

  it('previews Markdown, then inserts it at the cursor', () => {
    const { root, press, typeIn, html } = render('<p>Đang có</p>');
    press('Markdown');
    typeIn('Nội dung Markdown', '# Quy trình\n\n**Kiểm tra**\n\n- Vào\n- Ra');
    expect(
      root.querySelector('[aria-label="Xem trước Markdown"] h2')?.textContent,
    ).toBe('Quy trình');
    expect(html()).toBe('<p>Đang có</p>');
    press('Chèn Markdown');
    expect(html()).toContain(
      '<h2>Quy trình</h2><p><strong>Kiểm tra</strong></p><ul><li>Vào</li><li>Ra</li></ul>',
    );
    expect(html()).toContain('Đang có');
    expect(root.querySelector('[aria-label="Nội dung Markdown"]')).toBeNull();
  });

  it('cannot be edited in the preview or while disabled', () => {
    const { fixture, body, press, settle } = render();
    expect(body.getAttribute('contenteditable')).toBe('true');
    press('Preview');
    expect(body.getAttribute('contenteditable')).toBe('false');
    expect(body.getAttribute('aria-label')).toBe('Xem trước nội dung bài học');
    press('Soạn thảo');
    fixture.componentRef.setInput('disabled', true);
    settle();
    expect(body.getAttribute('contenteditable')).toBe('false');
  });

  it('lets Tab leave the editor, except from one cell of a table to the next', () => {
    const { key, press } = render('<p>Chữ</p>');
    expect(key('Tab')).toBe(false);
    press('Chèn bảng');
    expect(key('Tab')).toBe(true);
  });

  it('uploads picked and pasted images and puts them at the cursor', async () => {
    const { fixture, root, body, changes, settle } = render('<p>Bài</p>');
    const store = fixture.debugElement.injector.get(LessonInlineMediaStore);
    let id = 41;
    const upload = vi
      .spyOn(store, 'upload')
      .mockImplementation((files, _org, _existing, added) => {
        for (const file of files)
          added({
            assetId: ++id,
            usage: 'image',
            name: file.name,
            sizeBytes: file.size,
          });
      });
    const kept: number[] = [];
    fixture.componentInstance.imageAdded.subscribe((a) => kept.push(a.assetId));
    const image = new File(['png'], 'anh.png', { type: 'image/png' });

    const picker = root.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(picker, 'files', { value: [image] });
    picker.dispatchEvent(new Event('change'));
    settle();
    pasteLesson(body, { files: [image] });
    await Promise.resolve();
    settle();

    expect(upload).toHaveBeenCalledTimes(2);
    expect(kept).toEqual([42, 43]);
    expect(changes.at(-1)).toContain('data-asset-id="42"');
    expect(changes.at(-1)).toContain('data-asset-id="43"');
  });

  it('shows stored images, also after an undo, and releases them on close', () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:anh');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
    try {
      const { fixture, body, press, paste, settle } = render(
        '<p>Bài</p><img data-asset-id="42" alt="Sơ đồ">',
      );
      fixture.componentRef.setInput('assets', [
        { assetId: 42, usage: 'image', name: 'anh.png', sizeBytes: 5 },
      ]);
      settle();
      settle();
      expect(
        body.querySelector('img[data-asset-id]')?.getAttribute('src'),
      ).toBe('blob:anh');
      paste('Thêm');
      press('Undo (Ctrl+Z)');
      expect(
        body.querySelector('img[data-asset-id]')?.getAttribute('src'),
      ).toBe('blob:anh');
      fixture.destroy();
      expect(revoke).toHaveBeenCalledWith('blob:anh');
    } finally {
      create.mockRestore();
      revoke.mockRestore();
    }
  });
});
