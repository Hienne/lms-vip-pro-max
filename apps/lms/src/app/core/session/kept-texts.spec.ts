import { TestBed } from '@angular/core/testing';
import { LOCAL_STORAGE } from '../storage/local-storage';
import { KeptTexts, type KeptText } from './kept-texts';

const DAY = 24 * 60 * 60 * 1000;

const text = (id: string, over: Partial<KeptText> = {}): KeptText => ({
  id,
  courseId: 1,
  block: 7,
  lessonTitle: 'Bài 1',
  documentId: 'd',
  change: 'AAA=',
  html: '<p>Chữ</p>',
  keptAt: Date.now(),
  ...over,
});

describe('KeptTexts', () => {
  beforeEach(() => localStorage.clear());

  it('gives text back to the user who typed it, in the course it was typed in', () => {
    const kept = TestBed.inject(KeptTexts);
    kept.keep('lan', text('a'));
    kept.keep('lan', text('b', { courseId: 2 }));

    expect(kept.of('lan', 1).map(({ id }) => id)).toEqual(['a']);
    expect(kept.of('minh', 1)).toEqual([]);
  });

  it('removes everything of a user at once, and nothing of another', () => {
    const kept = TestBed.inject(KeptTexts);
    kept.keep('lan', text('a'));
    kept.keep('minh', text('b'));
    kept.clear('lan');

    expect(JSON.stringify({ ...localStorage })).not.toContain(':lan');
    expect(kept.of('minh', 1)).toHaveLength(1);
  });

  it('leaves newer text alone when an older copy is dropped', () => {
    const kept = TestBed.inject(KeptTexts);
    kept.keep('lan', text('a', { keptAt: 5 }));
    kept.drop('lan', 'a', 4);
    expect(kept.of('lan', 1, 6)).toHaveLength(1);
    kept.drop('lan', 'a', 5);
    expect(kept.of('lan', 1, 6)).toEqual([]);
  });

  it('forgets text nobody came back for in 30 days', () => {
    const kept = TestBed.inject(KeptTexts);
    kept.keep('lan', text('a', { keptAt: 0 }));
    expect(kept.of('lan', 1, 30 * DAY)).toHaveLength(1);
    expect(kept.of('lan', 1, 30 * DAY + 1)).toEqual([]);
    expect(localStorage.getItem('lms.keptText:lan:a')).toBeNull();
  });

  it('says so when the browser is full or keeps nothing', () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: LOCAL_STORAGE,
          useValue: {
            getItem: () => null,
            setItem: () => {
              throw new DOMException('full', 'QuotaExceededError');
            },
          },
        },
      ],
    });
    expect(TestBed.inject(KeptTexts).keep('lan', text('a'))).toBe(false);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: LOCAL_STORAGE, useValue: null }],
    });
    expect(TestBed.inject(KeptTexts).keep('lan', text('a'))).toBe(false);
  });
});
