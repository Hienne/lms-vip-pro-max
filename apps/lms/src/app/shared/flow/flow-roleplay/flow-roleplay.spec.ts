import { TestBed } from '@angular/core/testing';
import type {
  RoleplayAnswer,
  RoleplayAnswerBody,
  RoleplayPlay,
} from '@lms/contracts';
import { NAPAS_FLOW, NAPAS_ROLEPLAY } from '@lms/mocks';
import { of, throwError, type Observable } from 'rxjs';
import { FLOW_REDUCED_MOTION } from '../flow-support';
import { ROLEPLAY_STEP_MS } from './data-access/flow-roleplay.store';
import { FlowRoleplay } from './flow-roleplay';
import { ROLEPLAY_GRADER } from './roleplay-grader';

const PLAY: RoleplayPlay = {
  role: 'core',
  context: NAPAS_ROLEPLAY.context,
  decisions: NAPAS_ROLEPLAY.decisions.map((d) => ({
    ...d,
    options: d.options.map(({ id, label, target }) => ({ id, label, target })),
  })),
};
const optionsOf = (decisionId: string) =>
  NAPAS_ROLEPLAY.decisions.find((d) => d.id === decisionId)!.options;
const rightOf = (index: number) =>
  NAPAS_ROLEPLAY.decisions[index].options.find((o) => o.right)!;
const wrongOf = (index: number) =>
  NAPAS_ROLEPLAY.decisions[index].options.find((o) => !o.right)!;

const grade = ({
  decisionId,
  optionId,
}: RoleplayAnswerBody): Observable<RoleplayAnswer> => {
  const { right, consequence, why } = optionsOf(decisionId).find(
    (o) => o.id === optionId,
  )!;
  return of({ right, consequence, why, finished: false });
};

async function render(reducedMotion = true, answer = vi.fn(grade)) {
  TestBed.configureTestingModule({
    providers: [
      { provide: ROLEPLAY_GRADER, useValue: { answer } },
      { provide: FLOW_REDUCED_MOTION, useValue: reducedMotion },
    ],
  });
  const fixture = TestBed.createComponent(FlowRoleplay);
  fixture.componentRef.setInput('flow', NAPAS_FLOW);
  fixture.componentRef.setInput('play', PLAY);
  const reviewed = vi.fn();
  fixture.componentInstance.review.subscribe(reviewed);
  const el = fixture.nativeElement as HTMLElement;
  document.body.appendChild(el);
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  await settle();

  const panel = () => el.querySelector('[uiCard]')!;
  const text = (root: ParentNode = panel()) =>
    (root as HTMLElement).textContent?.replace(/\s+/g, ' ').trim() ?? '';
  /** Presses a control the way a keyboard does: it must take focus and be enabled. */
  const press = async (label: string) => {
    const control = [
      ...panel().querySelectorAll<HTMLElement>('button, label'),
    ].find((c) => c.textContent?.includes(label));
    if (!control) throw new Error(`nothing called ${label}: ${text()}`);
    const target = control.querySelector('input') ?? control;
    target.focus();
    expect(document.activeElement).toBe(target);
    target.click();
    await settle();
  };
  return {
    el,
    answer,
    reviewed,
    review: () =>
      [...el.querySelectorAll('.flow-roleplay__review button')].map((b) =>
        text(b),
      ),
    settle,
    refresh: async () => {
      fixture.componentRef.setInput('flow', structuredClone(NAPAS_FLOW));
      fixture.componentRef.setInput('play', structuredClone(PLAY));
      await settle();
    },
    text,
    press,
    heading: () => el.querySelector('.flow-roleplay__heading')!,
    log: () =>
      [...el.querySelectorAll('.flow-roleplay__entry')].map((e) => text(e)),
    /** Steps through the flow by hand until it asks or ends. */
    advance: async () => {
      while (text().includes('Bước tiếp')) await press('Bước tiếp');
    },
    solve: async (index: number) => {
      await press(rightOf(index).label);
      await press('Thực hiện');
      await press('Đi tiếp');
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('FlowRoleplay', () => {
  it('plays the whole Kịch bản with the keyboard and counts the right first tries', async () => {
    const page = await render();
    expect(page.text()).toContain('Vai của bạn: Core Banking');
    expect(page.text()).toContain('Bạn nhận yêu cầu từ API Gateway');
    await page.press('Bắt đầu');
    await page.advance();

    // A wrong action first: its consequence and reason, then the same question again.
    await page.press(wrongOf(0).label);
    await page.press('Thực hiện');
    expect(page.text()).toContain('Điều xảy ra tiếp theo');
    expect(page.text()).toContain(wrongOf(0).consequence);
    expect(page.text()).toContain(wrongOf(0).why);
    expect(page.text()).not.toContain('Đúng hướng');
    await page.press('Thử lại bước này');
    const tried = [...page.el.querySelectorAll('label')].find((l) =>
      l.textContent?.includes(wrongOf(0).label),
    )!;
    expect(tried.textContent).toContain('Đã thử');
    expect(tried.querySelector('input')!.disabled).toBe(true);

    await page.press(rightOf(0).label);
    await page.press('Thực hiện');
    expect(page.text()).toContain('Đúng hướng');
    await page.press('Đi tiếp');
    for (const index of [1, 2]) {
      await page.advance();
      expect(page.text()).toContain(`Quyết định ${index + 1}/3`);
      await page.solve(index);
    }
    await page.advance();
    expect(page.text()).toContain('Đúng ngay lần đầu: 2/3 quyết định.');
    // Only the decision that was wrong at first is offered for review.
    const step = NAPAS_ROLEPLAY.decisions[0].step;
    const index = NAPAS_FLOW.steps.findIndex((s) => s.id === step);
    expect(page.review()).toEqual([
      `Bước ${index + 1}: ${NAPAS_FLOW.steps[index].title}`,
    ]);
    await page.press(NAPAS_FLOW.steps[index].title);
    expect(page.reviewed).toHaveBeenCalledExactlyOnceWith(index);

    await page.press('Chơi lại');
    expect(page.log()).toHaveLength(1);
  });

  it('has nothing to review when every first action was right', async () => {
    const page = await render();
    await page.press('Bắt đầu');
    for (const index of [0, 1, 2]) {
      await page.advance();
      await page.solve(index);
    }
    await page.advance();
    expect(page.text()).toContain('Đúng ngay lần đầu: 3/3 quyết định.');
    expect(page.text()).toContain('Không có bước nào cần xem lại.');
    expect(page.review()).toEqual([]);
  });

  it('keeps a log of the steps, the Tình huống and the choices', async () => {
    const page = await render();
    await page.press('Bắt đầu');
    await page.advance();
    await page.solve(0);
    await page.advance();
    await page.solve(1);
    await page.advance();
    const log = page.log().join(' | ');
    expect(log).toContain(NAPAS_FLOW.steps[0].title);
    expect(log).toContain(rightOf(0).label);
    const situation = NAPAS_ROLEPLAY.decisions[2].situation!;
    expect(log).toContain(situation.title);
    // The step a Tình huống holds up is not told before it runs.
    const held = NAPAS_FLOW.steps.find(
      (s) => s.id === NAPAS_ROLEPLAY.decisions[2].step,
    )!;
    expect(page.text(page.el)).not.toContain(held.title);
    expect(page.text()).toContain('Đến lượt Core Banking');
  });

  it('warns of a Tình huống, and runs the step it held once it is handled', async () => {
    const page = await render();
    await page.press('Bắt đầu');
    for (const index of [0, 1]) {
      await page.advance();
      await page.solve(index);
    }
    await page.advance();
    const { situation, step } = NAPAS_ROLEPLAY.decisions[2];
    const alert = page.el.querySelector('ui-alert')!;
    expect(page.text(alert)).toContain(`Tình huống: ${situation!.title}`);
    expect(page.text(alert)).toContain(situation!.text);

    await page.solve(2);
    const held = NAPAS_FLOW.steps.findIndex((s) => s.id === step);
    expect(page.text()).toContain(NAPAS_FLOW.steps[held].title);
    await page.press('Bước tiếp');
    expect(page.text()).toContain(NAPAS_FLOW.steps[held + 1].title);
  });

  it('moves focus to the new heading, but never out of another field', async () => {
    const page = await render();
    await page.press('Bắt đầu');
    await page.advance();
    expect(document.activeElement).toBe(page.heading());

    const note = document.createElement('textarea');
    document.body.appendChild(note);
    await page.press(rightOf(0).label);
    const button = [...page.el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Thực hiện'),
    )!;
    note.focus();
    button.click();
    await page.settle();
    expect(page.text()).toContain('Đúng hướng');
    expect(document.activeElement).toBe(note);
  });

  it('runs the steps by itself, and stops at a decision', async () => {
    vi.useFakeTimers();
    const page = await render(false);
    await page.press('Bắt đầu');
    expect(page.text()).toContain(NAPAS_FLOW.steps[0].title);
    expect(page.heading().closest('[aria-live="polite"]')).not.toBeNull();
    vi.advanceTimersByTime(ROLEPLAY_STEP_MS);
    await page.settle();
    expect(page.text()).toContain(NAPAS_FLOW.steps[1].title);
    vi.advanceTimersByTime(ROLEPLAY_STEP_MS * 20);
    await page.settle();
    expect(page.text()).toContain('Quyết định 1/3');
  });

  it('keeps the run when the lesson is read again with the same content', async () => {
    const page = await render();
    await page.press('Bắt đầu');
    await page.advance();
    await page.refresh();
    expect(page.text()).toContain('Quyết định 1/3');
  });

  it('never advances by itself under reduced motion', async () => {
    vi.useFakeTimers();
    const page = await render(true);
    await page.press('Bắt đầu');
    vi.advanceTimersByTime(ROLEPLAY_STEP_MS * 5);
    await page.settle();
    expect(page.text()).toContain(NAPAS_FLOW.steps[0].title);
  });

  it('keeps the choice when an answer fails and sends it again', async () => {
    const answer = vi.fn(grade);
    answer.mockImplementationOnce(() => throwError(() => new Error('down')));
    const page = await render(true, answer);
    await page.press('Bắt đầu');
    await page.advance();
    await page.press(rightOf(0).label);
    await page.press('Thực hiện');
    expect(page.text()).toContain('Lựa chọn của bạn vẫn còn');
    expect(
      page.el.querySelector<HTMLInputElement>('input:checked'),
    ).not.toBeNull();
    await page.press('Thực hiện');
    expect(page.text()).toContain('Đúng hướng');
    expect(answer).toHaveBeenCalledTimes(2);
  });
});
