import { Dialog } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { Roleplay } from '@lms/contracts';
import { NAPAS_FLOW, NAPAS_ROLEPLAY } from '@lms/mocks';
import { FLOW_REDUCED_MOTION } from '../../../../../shared/flow/flow-support';
import { RoleplayEditor } from './roleplay-editor';

/** Opens "Xem thử" on a Kịch bản that is only in the editor, never saved. */
async function preview(roleplay: Roleplay) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: FLOW_REDUCED_MOTION, useValue: true },
    ],
  });
  const fixture = TestBed.createComponent(RoleplayEditor);
  const emitted = vi.fn();
  fixture.componentInstance.roleplayChange.subscribe(emitted);
  fixture.componentRef.setInput('flow', NAPAS_FLOW);
  fixture.componentRef.setInput('roleplay', roleplay);
  fixture.componentRef.setInput('mustFinish', false);
  await fixture.whenStable();

  const dialog = () =>
    document.querySelector<HTMLElement>('.cdk-overlay-container');
  const press = async (label: string, root = dialog()!) => {
    const control = [
      ...root.querySelectorAll<HTMLElement>('button, label'),
    ].find((c) => c.textContent?.includes(label));
    if (!control) throw new Error(`nothing called ${label}`);
    (control.querySelector('input') ?? control).click();
    await fixture.whenStable();
  };
  const open = () => press('Xem thử', fixture.nativeElement as HTMLElement);
  await open();
  return {
    emitted,
    open,
    press,
    settle: () => fixture.whenStable(),
    text: () => dialog()?.textContent?.replace(/\s+/g, ' ') ?? '',
    /** Runs the steps between two decisions. */
    advance: async () => {
      for (let i = 0; i < NAPAS_FLOW.steps.length; i++) {
        const next = [...dialog()!.querySelectorAll('button')].find((b) =>
          b.textContent?.includes('Bước tiếp'),
        );
        if (!next) return;
        next.click();
        await fixture.whenStable();
      }
    },
  };
}

afterEach(() => {
  TestBed.inject(HttpTestingController).verify();
  TestBed.inject(Dialog).closeAll();
  document.querySelector('.cdk-overlay-container')?.remove();
});

describe('Xem thử', () => {
  it('plays the unsaved Kịch bản to the end and calls no server', async () => {
    const roleplay = structuredClone(NAPAS_ROLEPLAY);
    roleplay.context = 'Bối cảnh vừa sửa, chưa lưu.';
    const wrong = roleplay.decisions[0].options.find((o) => !o.right)!;
    wrong.consequence = 'Hậu quả vừa sửa.';
    const page = await preview(roleplay);
    expect(page.text()).toContain('Bối cảnh vừa sửa, chưa lưu.');

    await page.press('Bắt đầu');
    await page.advance();
    await page.press(wrong.label);
    await page.press('Thực hiện');
    expect(page.text()).toContain('Hậu quả vừa sửa.');
    await page.press('Thử lại bước này');
    for (const decision of roleplay.decisions) {
      await page.press(decision.options.find((o) => o.right)!.label);
      await page.press('Thực hiện');
      expect(page.text()).toContain('Đúng hướng');
      await page.press('Đi tiếp');
      await page.advance();
    }
    expect(page.text()).toContain('Đúng ngay lần đầu: 2/3');
    expect(page.emitted).not.toHaveBeenCalled();
  });

  it('starts over each time it is opened', async () => {
    const page = await preview(NAPAS_ROLEPLAY);
    await page.press('Bắt đầu');
    expect(page.text()).not.toContain('Vai của bạn');
    document.querySelector<HTMLElement>('[aria-label="Đóng"]')!.click();
    await page.settle();
    expect(page.text()).toBe('');
    await page.open();
    expect(page.text()).toContain('Vai của bạn');
  });

  it('says what is missing instead of playing', async () => {
    const roleplay = structuredClone(NAPAS_ROLEPLAY);
    roleplay.role = null;
    roleplay.decisions[0].options.forEach((o) => (o.right = false));
    const page = await preview(roleplay);
    expect(page.text()).toContain('Chưa chọn Vai cho Nhập vai.');
    expect(page.text()).toMatch(/Quyết định ở bước \d+ chưa có đáp án đúng\./);
    expect(page.text()).not.toContain('Bắt đầu');
  });
});
