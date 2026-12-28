import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { RoleplayResults as Results } from '@lms/contracts';
import {
  envelopeError,
  envelopeOk,
  NAPAS_FLOW,
  NAPAS_ROLEPLAY,
} from '@lms/mocks';
import { provideAppConfig } from '../../../../../core/config/app-config';
import { testAppConfig } from '../../../../../core/config/app-config.testing';
import { provideEnvelopeHttpClient } from '../../../../../core/http/http.testing';
import { RoleplayResults } from './roleplay-results';

const URL = `/api/v1/courses/7/roleplays/${NAPAS_ROLEPLAY.key}/results`;
const [first, second] = NAPAS_ROLEPLAY.decisions;
const wrong = first.options.find((o) => !o.right)!;

async function render() {
  TestBed.configureTestingModule({
    providers: [provideAppConfig(testAppConfig()), provideEnvelopeHttpClient()],
  });
  const fixture = TestBed.createComponent(RoleplayResults);
  fixture.componentRef.setInput('courseId', 7);
  fixture.componentRef.setInput('flow', NAPAS_FLOW);
  fixture.componentRef.setInput('roleplay', NAPAS_ROLEPLAY);
  const settle = async () => {
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  await settle();
  const backend = TestBed.inject(HttpTestingController);
  const el = fixture.nativeElement as HTMLElement;
  return {
    el,
    settle,
    backend,
    answer: async (decisions: Results['decisions']) => {
      backend
        .expectOne((r) => r.url.endsWith(URL))
        .flush(envelopeOk({ decisions }));
      await settle();
    },
    rows: () =>
      [...el.querySelectorAll('tbody tr')].map((row) =>
        [...row.querySelectorAll('td')].map(
          (td) => td.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        ),
      ),
    text: () => el.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  };
}

describe('RoleplayResults', () => {
  it('shows the totals of each decision in the order of the flow', async () => {
    const page = await render();
    await page.answer([
      {
        decisionId: second.id,
        answered: 3,
        rightFirstPercent: 100,
        commonWrong: null,
      },
      {
        decisionId: first.id,
        answered: 4,
        rightFirstPercent: 25,
        commonWrong: { optionId: wrong.id, people: 2 },
      },
    ]);
    const rows = page.rows();
    expect(rows).toHaveLength(NAPAS_ROLEPLAY.decisions.length);
    expect(rows[0][0]).toMatch(/^Bước \d+: /);
    expect(rows[0].slice(1)).toEqual(['4', '25%', `${wrong.label} (2 người)`]);
    expect(rows[1].slice(1)).toEqual(['3', '100%', '—']);
    expect(rows[2].slice(1)).toEqual(['0', '—', '—']);
  });

  it('names an option that is gone', async () => {
    const page = await render();
    await page.answer([
      {
        decisionId: first.id,
        answered: 1,
        rightFirstPercent: 0,
        commonWrong: { optionId: 'da-xoa', people: 1 },
      },
    ]);
    expect(page.rows()[0][3]).toBe('Lựa chọn đã bỏ (1 người)');
  });

  it('says so when nobody has answered', async () => {
    const page = await render();
    await page.answer([]);
    expect(page.text()).toContain('Chưa có học viên nào trả lời.');
    expect(page.rows()).toEqual([]);
  });

  it('can read again after a failure', async () => {
    const page = await render();
    page.backend
      .expectOne((r) => r.url.endsWith(URL))
      .flush(envelopeError('LEARNING-NOT_FOUND', 'Lỗi', 'Không tìm thấy.'));
    await page.settle();
    [...page.el.querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Thử lại'))!
      .click();
    await page.settle();
    await page.answer([]);
    expect(page.text()).toContain('Chưa có học viên nào trả lời.');
  });
});
