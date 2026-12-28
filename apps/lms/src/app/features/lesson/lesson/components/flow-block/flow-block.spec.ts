import { Component, input } from '@angular/core';
import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { roleplayEndpoints, type LessonBlock } from '@lms/contracts';
import { NAPAS_FLOW } from '@lms/mocks';
import { of, throwError } from 'rxjs';
import { EndpointClient } from '../../../../../core/http/endpoint-client';
import {
  FLOW_REDUCED_MOTION,
  FLOW_WEBGL,
} from '../../../../../shared/flow/flow-support';
import { FlowPlayer } from '../../../../../shared/flow/flow-player/flow-player';
import { FlowRoleplay } from '../../../../../shared/flow/flow-roleplay/flow-roleplay';
import { ROLEPLAY_GRADER } from '../../../../../shared/flow/flow-roleplay/roleplay-grader';
import { FlowBlock } from './flow-block';

@Component({ selector: 'app-flow-player', template: 'cảnh xem lại' })
class FakePlayer {
  readonly flow = input<unknown>();
  readonly startAt = input<number | null>(null);
  static last: FakePlayer;
  constructor() {
    FakePlayer.last = this;
  }
}

const PLAY = { role: 'core', context: 'Khách chuyển 50 triệu.', decisions: [] };

async function render(hasRoleplay: boolean, call = vi.fn(() => of(PLAY))) {
  TestBed.configureTestingModule({
    providers: [
      { provide: EndpointClient, useValue: { call } },
      { provide: FLOW_WEBGL, useValue: false },
      { provide: FLOW_REDUCED_MOTION, useValue: true },
    ],
  });
  TestBed.overrideComponent(FlowBlock, {
    remove: { imports: [FlowPlayer] },
    add: { imports: [FakePlayer] },
  });
  const fixture = TestBed.createComponent(FlowBlock);
  const block = (id: number) =>
    ({ id, lessonId: 4, blockType: 'flow', hasRoleplay }) as LessonBlock;
  fixture.componentRef.setInput('block', block(9));
  fixture.componentRef.setInput('flow', NAPAS_FLOW);
  const finished = vi.fn();
  fixture.componentInstance.finished.subscribe(finished);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return {
    el,
    call,
    finished,
    answer: async () => {
      fixture.debugElement.injector
        .get(ROLEPLAY_GRADER)
        .answer({ decisionId: 'd1', optionId: 'a' })
        .subscribe();
      await fixture.whenStable();
    },
    review: async (step: number) => {
      const play = fixture.debugElement.query(By.directive(FlowRoleplay));
      (play.componentInstance as FlowRoleplay).review.emit(step);
      await fixture.whenStable();
    },
    choose: async (label: string) => {
      [...el.querySelectorAll<HTMLElement>('[role="option"]')]
        .find((o) => o.textContent?.includes(label))!
        .click();
      await fixture.whenStable();
    },
    show: async (id: number) => {
      fixture.componentRef.setInput('block', block(id));
      await fixture.whenStable();
    },
  };
}

describe('FlowBlock', () => {
  it('only watches when the author wrote no Kịch bản', async () => {
    const { el, call } = await render(false);
    expect(el.querySelector('ui-segmented')).toBeNull();
    expect(el.textContent).toContain('cảnh xem lại');
    expect(call).not.toHaveBeenCalled();
  });

  it('opens on "Xem luồng" and reads the questions on "Nhập vai"', async () => {
    const { el, call, choose, show } = await render(true);
    expect(el.textContent).toContain('cảnh xem lại');
    expect(call).not.toHaveBeenCalled();
    await choose('Nhập vai');
    expect(call).toHaveBeenCalledExactlyOnceWith(roleplayEndpoints.play, {
      params: { lessonId: 4, blockId: 9 },
    });
    expect(el.textContent).toContain('Vai của bạn: Core Banking');
    // The next block of the lesson opens on "Xem luồng" again.
    await show(10);
    expect(el.textContent).toContain('cảnh xem lại');
  });

  it('opens a step to review in "Xem luồng", and plays again from there', async () => {
    const { el, choose, review } = await render(true);
    expect(FakePlayer.last.startAt()).toBeNull();
    await choose('Nhập vai');
    await review(3);
    expect(el.textContent).toContain('cảnh xem lại');
    expect(FakePlayer.last.startAt()).toBe(3);
    await choose('Nhập vai');
    expect(el.textContent).toContain('Vai của bạn: Core Banking');
    // Going back by the switch is an ordinary watch, not another review.
    await choose('Xem luồng');
    expect(FakePlayer.last.startAt()).toBeNull();
  });

  it('tells the page each time the server says every decision is solved', async () => {
    const right = { right: true, consequence: 'x', why: 'y' };
    const call = vi
      .fn()
      .mockReturnValueOnce(of({ ...right, finished: false }))
      .mockReturnValue(of({ ...right, finished: true }));
    const { answer, finished } = await render(true, call);
    await answer();
    expect(finished).not.toHaveBeenCalled();
    await answer();
    expect(finished).toHaveBeenCalledOnce();
  });

  it('offers to load again when the questions cannot be read', async () => {
    const call = vi.fn(() => of(PLAY));
    call.mockImplementationOnce(() => throwError(() => new Error('down')));
    const { el, choose } = await render(true, call);
    await choose('Nhập vai');
    [...el.querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Thử lại'))!
      .click();
    await vi.waitFor(() =>
      expect(el.textContent).toContain('Vai của bạn: Core Banking'),
    );
  });
});
