import {
  type EditingCommand,
  type EditingEvent,
  type LiveDocument,
  type SaveLiveHtml,
} from '@lms/contracts';
import { EditingChannelMock, type EditingLine } from '@lms/mocks';
import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { parseLessonHtml } from '../../components/lesson-rich-text/lesson-schema';
import {
  fromBase64,
  HTML_MS,
  lessonFragment,
  LiveText,
  SEND_MS,
  serverDoc,
  toBase64,
} from './live-text';

const BLOCK = 7;
const DRAFT = 1;

/** The server and the pages of the people who type, over the mock channel. */
function room(html = '<p>Gốc</p>') {
  const server = new EditingChannelMock(() => 1);
  server.liveText = true;
  const first = new Y.Doc();
  prosemirrorToYXmlFragment(
    parseLessonHtml(html, document),
    lessonFragment(first),
  );
  server.createText(DRAFT, BLOCK, {
    schemaVersion: 1,
    blockVersion: 0,
    state: toBase64(Y.encodeStateAsUpdate(first)),
  });
  const saved: SaveLiveHtml[] = [];

  function page(name: string, from = server.text(BLOCK) as LiveDocument) {
    let line: EditingLine | undefined;
    let online = false;
    const kept = { change: '', html: '', full: false };
    const said: EditingCommand[] = [];
    const text = new LiveText(BLOCK, from, {
      document,
      send: (command) => {
        said.push(command);
        if (online) line?.say(command);
      },
      saveHtml: async (body) => {
        const answer =
          online &&
          server.saveHtml(BLOCK, body, () => {
            if (body.html.length > 100_000) return 'long';
            saved.push(body);
            return null;
          });
        if (!answer) throw new Error('offline');
        return answer;
      },
      keep: (_documentId, change, body) => {
        if (!kept.full) Object.assign(kept, { change, html: body });
        return !kept.full;
      },
      forget: () => Object.assign(kept, { change: '', html: '' }),
    });
    const online$ = () => {
      line = server.connect(server.ticket(DRAFT, name), {
        receive: (event: EditingEvent) => {
          if (online && 'block' in event) text.receive(event as never);
        },
        closed: () => text.disconnected(),
      });
      online = true;
      text.connected();
    };
    online$();
    return {
      text,
      kept,
      said,
      offline: () => {
        online = false;
        line?.leave();
        text.disconnected();
      },
      online: online$,
      /** Types at the end of the first paragraph. */
      type: (words: string) => {
        const paragraph = text.fragment.get(0) as Y.XmlElement;
        const last = paragraph.get(paragraph.length - 1) as Y.XmlText;
        last.insert(last.length, words);
      },
    };
  }
  return { server, page, saved };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('LiveText', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows the others what is typed and saves the HTML once typing stops', async () => {
    const { page, saved } = room();
    const lan = page('Lan');
    const minh = page('Minh');
    await pass(0);

    lan.type(' của Lan');
    minh.type(' của Minh');
    await pass(SEND_MS + 10);
    expect(minh.text.html()).toBe(lan.text.html());
    expect(minh.text.html()).toContain('của Lan');
    expect(lan.text.html()).toContain('của Minh');
    expect(lan.text.unsent$()).toBe(false);

    await pass(HTML_MS + 10);
    expect(saved.at(-1)?.html).toBe(lan.text.html());
    expect(saved.at(-1)?.number).toBe(2);
  });

  it('joins what is typed quickly into one change', async () => {
    const { page } = room();
    const lan = page('Lan');
    await pass(0);
    for (const letter of 'nhanh') lan.type(letter);
    await pass(SEND_MS + 10);

    expect(lan.said.filter(({ t }) => t === 'edit')).toHaveLength(1);
  });

  it('loses nothing when both type for ten minutes and one is offline', async () => {
    const { page } = room();
    const lan = page('Lan');
    const minh = page('Minh');
    await pass(0);
    lan.offline();
    for (let minute = 0; minute < 10; minute += 1) {
      lan.type(` L${minute}`);
      minh.type(` M${minute}`);
      await pass(60_000);
    }
    expect(lan.text.unsent$()).toBe(true);
    expect(lan.kept.html).toContain('L9');

    lan.online();
    await pass(SEND_MS + 10);
    for (let minute = 0; minute < 10; minute += 1) {
      expect(minh.text.html()).toContain(`L${minute}`);
      expect(lan.text.html()).toContain(`M${minute}`);
    }
    expect(minh.text.html()).toBe(lan.text.html());
    expect(lan.kept.change).toBe('');
  });

  it('sends a change again when the answer was lost, and the text stays once', async () => {
    const { page } = room();
    const lan = page('Lan');
    await pass(0);
    lan.type(' một lần');
    vi.advanceTimersByTime(SEND_MS);
    // The server has the change; the line drops before its answer arrives.
    lan.offline();
    await pass(1000);
    expect(lan.text.unsent$()).toBe(true);

    lan.online();
    await pass(1000);
    expect(lan.text.html().match(/một lần/g)).toHaveLength(1);
    expect(lan.text.unsent$()).toBe(false);
  });

  it('merges what a closed tab kept into the text as it is now', async () => {
    const { page, server } = room();
    const lan = page('Lan');
    const minh = page('Minh');
    await pass(0);
    lan.offline();
    lan.type(' chưa gửi');
    lan.text.close();
    minh.type(' trong lúc đó');
    await pass(SEND_MS + 10);

    const again = page('Lan', server.text(BLOCK));
    again.text.merge(lan.kept.change);
    await pass(SEND_MS + 10);
    expect(minh.text.html()).toContain('chưa gửi');
    expect(minh.text.html()).toContain('trong lúc đó');
  });

  it('says when the browser cannot keep unsent text', async () => {
    const { page } = room();
    const lan = page('Lan');
    await pass(0);
    lan.offline();
    lan.kept.full = true;
    lan.type(' rủi ro');
    await pass(SEND_MS + 10);
    expect(lan.text.atRisk$()).toBe(true);
    expect(lan.text.html()).toContain('rủi ro');

    lan.online();
    await pass(SEND_MS + 10);
    expect(lan.text.atRisk$()).toBe(false);
  });

  it('keeps a text that is too long and says why, until it is short enough', async () => {
    const { page, saved } = room();
    const lan = page('Lan');
    await pass(0);
    lan.type('a'.repeat(100_001));
    await pass(SEND_MS + HTML_MS + 100);
    expect(lan.text.problem$()).toBe('long');
    expect(saved).toHaveLength(0);

    const paragraph = lan.text.fragment.get(0) as Y.XmlElement;
    (paragraph.get(0) as Y.XmlText).delete(0, 90_000);
    await pass(SEND_MS + HTML_MS + 100);
    expect(lan.text.problem$()).toBeNull();
    expect(saved).toHaveLength(1);
  });

  it('puts many changes into one piece that holds only what the server has', async () => {
    const { page, server, saved } = room();
    const lan = page('Lan');
    await pass(0);
    for (let i = 0; i < 101; i += 1) {
      lan.type(` ${i}`);
      await pass(SEND_MS);
    }
    await pass(HTML_MS * 6);
    expect(saved.some(({ state }) => state)).toBe(true);
    const stored = server.text(BLOCK) as LiveDocument;
    expect(stored.changes.length).toBeLessThan(100);
    expect(lessonFragment(serverDoc(stored)).toString()).toBe(
      lan.text.fragment.toString(),
    );
    const late = page('Minh');
    expect(late.text.html()).toBe(lan.text.html());
  });

  it('waits while the draft is being published, and goes on when it was not', async () => {
    const { page, server } = room();
    const lan = page('Lan');
    await pass(0);
    server.stop(DRAFT, true);
    lan.type(' lúc xuất bản');
    await pass(SEND_MS + 10);
    expect(lan.text.publishing$()).toBe(true);
    expect(lan.kept.html).toContain('lúc xuất bản');

    server.stop(DRAFT, false);
    await pass(5000);
    expect(lan.text.publishing$()).toBe(false);
    expect(lan.text.unsent$()).toBe(false);
  });

  it('ends when the block is gone, with the text still here', async () => {
    const { page, server } = room();
    const lan = page('Lan');
    await pass(0);
    server.dropTexts(() => false);
    await pass(0);
    expect(lan.text.ended$()).toBe('gone');
    expect(lan.text.html()).toContain('Gốc');
  });

  it('refuses to merge into a text that was made again', async () => {
    const { page, server } = room();
    const lan = page('Lan');
    await pass(0);
    lan.offline();
    server.dropTexts(() => false);
    server.createText(DRAFT, BLOCK, {
      schemaVersion: 1,
      blockVersion: 0,
      state: toBase64(Y.encodeStateAsUpdate(new Y.Doc())),
    });
    lan.online();
    await pass(0);
    expect(lan.text.ended$()).toBe('gone');
  });

  it('shows the cursor of the others under the name the server gives, until they leave', async () => {
    const { page } = room();
    const lan = page('Lan');
    const minh = page('Minh');
    await pass(0);
    const place = Y.createRelativePositionFromTypeIndex(lan.text.fragment, 0);
    lan.text.awareness.setLocalStateField('cursor', {
      anchor: place,
      head: place,
    });
    await pass(300);
    expect(minh.text.others$()).toEqual(['Lan']);

    lan.offline();
    await pass(0);
    expect(minh.text.others$()).toEqual([]);
  });

  it('settles only when the server has the text and its HTML', async () => {
    const { page, saved } = room();
    const lan = page('Lan');
    await pass(0);
    lan.type(' cuối');
    const settled = lan.text.settle();
    await pass(500);
    expect(await settled).toBe(true);
    expect(saved.at(-1)?.html).toContain('cuối');
  });
});

it('carries bytes through base64 unchanged', () => {
  const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
  expect(fromBase64(toBase64(bytes))).toEqual(bytes);
});
