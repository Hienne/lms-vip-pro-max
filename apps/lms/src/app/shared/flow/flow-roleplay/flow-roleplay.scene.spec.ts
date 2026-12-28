import { Component, input, output } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { FlowObject, FlowStep, RoleplayPlay } from '@lms/contracts';
import { NAPAS_FLOW } from '@lms/mocks';
import { of } from 'rxjs';
import { FlowCanvas } from '../flow-canvas/flow-canvas';
import { FLOW_REDUCED_MOTION, FLOW_WEBGL } from '../flow-support';
import { FlowRoleplay } from './flow-roleplay';
import { ROLEPLAY_GRADER } from './roleplay-grader';

/** Stands in for the three.js canvas, which jsdom cannot draw. */
@Component({ selector: 'app-flow-canvas', template: '' })
class FakeCanvas {
  readonly objects = input<readonly FlowObject[]>([]);
  readonly steps = input<readonly FlowStep[]>([]);
  readonly active = input<FlowStep | null>(null);
  readonly roleId = input<string | null>(null);
  readonly pickable = input<readonly string[]>([]);
  readonly reducedMotion = input(false);
  readonly selected = output<string | null>();
  readonly failed = output<void>();
  static last: FakeCanvas;
  constructor() {
    FakeCanvas.last = this;
  }
}

const [role, A, B] = ['core', 'napas', 'so-cai'].map(
  (id) => NAPAS_FLOW.objects.find((o) => o.id === id)!,
);

const PLAY: RoleplayPlay = {
  role: role.id,
  context: 'Khách chuyển 50 triệu.',
  decisions: [
    {
      id: 'd1',
      step: NAPAS_FLOW.steps[0].id,
      situation: null,
      prompt: '',
      options: [
        { id: 'a', label: 'Gửi lệnh đi', target: A.id },
        { id: 'b1', label: 'Ghi nợ', target: B.id },
        { id: 'b2', label: 'Hoàn tiền', target: B.id },
        { id: 'own', label: 'Kiểm tra hạn mức', target: null },
      ],
    },
  ],
};

async function render() {
  TestBed.configureTestingModule({
    providers: [
      {
        provide: ROLEPLAY_GRADER,
        useValue: {
          answer: () =>
            of({ right: false, consequence: 'c', why: 'w', finished: false }),
        },
      },
      { provide: FLOW_REDUCED_MOTION, useValue: true },
      { provide: FLOW_WEBGL, useValue: true },
    ],
  });
  TestBed.overrideComponent(FlowRoleplay, {
    remove: { imports: [FlowCanvas] },
    add: { imports: [FakeCanvas] },
  });
  const fixture = TestBed.createComponent(FlowRoleplay);
  fixture.componentRef.setInput('flow', NAPAS_FLOW);
  fixture.componentRef.setInput('play', PLAY);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return {
    el,
    canvas: FakeCanvas.last,
    press: async (label: string) => {
      [...el.querySelectorAll<HTMLElement>('button')]
        .find((b) => b.textContent?.includes(label))!
        .click();
      await fixture.whenStable();
    },
    pick: async (id: string) => {
      FakeCanvas.last.selected.emit(id);
      await fixture.whenStable();
    },
    fail: async () => {
      FakeCanvas.last.failed.emit();
      await fixture.whenStable();
    },
    labels: () =>
      [...el.querySelectorAll('ui-option-card')].map((o) => o.textContent),
    checked: () =>
      el
        .querySelector('input:checked')
        ?.closest('ui-option-card')
        ?.textContent?.trim(),
  };
}

describe('FlowRoleplay in the 3D scene', () => {
  it('marks the Vai, and offers the receivers only while asking', async () => {
    const page = await render();
    expect(page.canvas.roleId()).toBe(role.id);
    expect(page.canvas.objects().find((o) => o.id === role.id)?.name).toBe(
      `${role.name} (bạn)`,
    );
    expect(page.canvas.pickable()).toEqual([]);
    await page.press('Bắt đầu');
    expect([...page.canvas.pickable()].sort()).toEqual(
      [A.id, B.id, role.id].sort(),
    );
    expect(page.el.querySelector('.flow-roleplay__log')).toBeNull();
  });

  it('selects the action whose receiver is clicked, and never sends it', async () => {
    const page = await render();
    await page.press('Bắt đầu');
    await page.pick(A.id);
    expect(page.checked()).toContain('Gửi lệnh đi');
    await page.pick(role.id);
    expect(page.checked()).toContain('Kiểm tra hạn mức');
    expect(page.el.textContent).toContain('Thực hiện');
  });

  it('narrows the list when several actions share a receiver', async () => {
    const page = await render();
    await page.press('Bắt đầu');
    await page.pick(B.id);
    expect(page.labels()).toHaveLength(2);
    expect(page.checked()).toBeUndefined();
    expect(page.el.textContent).toContain(`2 việc với ${B.name}`);
    await page.press('Hiện tất cả');
    expect(page.labels()).toHaveLength(4);
  });

  it('shows the action taken in the scene and stops offering it', async () => {
    const page = await render();
    await page.press('Bắt đầu');
    await page.pick(A.id);
    await page.press('Thực hiện');
    expect(page.canvas.active()).toMatchObject({ from: role.id, to: A.id });
    expect(page.canvas.pickable()).toEqual([]);
    await page.press('Thử lại');
    expect(page.canvas.pickable()).not.toContain(A.id);
  });

  it('falls back to the log when the scene cannot start', async () => {
    const page = await render();
    await page.press('Bắt đầu');
    await page.pick(A.id);
    await page.press('Thực hiện');
    await page.fail();
    expect(page.el.querySelector('app-flow-canvas')).toBeNull();
    expect(page.el.querySelector('.flow-roleplay__log')).not.toBeNull();
  });
});
