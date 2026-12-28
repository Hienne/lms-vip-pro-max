import { Dialog } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { RoleplaySchema, type FlowModel, type Roleplay } from '@lms/contracts';
import { NAPAS_FLOW, NAPAS_ROLEPLAY } from '@lms/mocks';
import { RoleplayEditor } from './roleplay-editor';

async function render(roleplay: Roleplay | null, flow: FlowModel = NAPAS_FLOW) {
  const fixture = TestBed.createComponent(RoleplayEditor);
  const el = fixture.nativeElement as HTMLElement;
  let value = roleplay;
  fixture.componentRef.setInput('flow', flow);
  fixture.componentRef.setInput('roleplay', roleplay);
  fixture.componentRef.setInput('mustFinish', false);
  // The lesson form holds the value and hands it straight back.
  fixture.componentInstance.roleplayChange.subscribe((next) => {
    value = next;
    fixture.componentRef.setInput('roleplay', next);
  });
  await fixture.whenStable();

  const button = (label: string) => {
    const found = [...el.querySelectorAll('button')].find((b) =>
      (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(label),
    );
    if (!found) throw new Error(`no button ${label}`);
    return found;
  };
  return {
    el,
    fixture,
    value: () => value,
    button,
    press: async (label: string) => {
      button(label).click();
      await fixture.whenStable();
    },
    fill: async (label: string, text: string, nth = 0) => {
      const control = [...el.querySelectorAll('label')]
        .filter((l) => l.textContent?.trim().startsWith(label))
        .map((l) => document.getElementById(l.htmlFor))[nth] as
        | HTMLInputElement
        | HTMLSelectElement
        | null;
      if (!control) throw new Error(`no field ${label}`);
      control.value = text;
      control.dispatchEvent(new Event('input', { bubbles: true }));
      control.dispatchEvent(new Event('change', { bubbles: true }));
      await fixture.whenStable();
    },
  };
}

const overlayButton = (label: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>(
      '.cdk-overlay-container button',
    ),
  ].find((b) => b.textContent?.includes(label))!;

afterEach(() => {
  TestBed.inject(Dialog).closeAll();
  document.querySelector('.cdk-overlay-container')?.remove();
});

describe('RoleplayEditor', () => {
  it('writes a whole Kịch bản from nothing', async () => {
    const page = await render(null);
    document.body.appendChild(page.el);
    await page.press('Bật Nhập vai');
    await page.fill('Vai', 'core');
    await page.fill('Bối cảnh', 'Khách chuyển 50 triệu.');
    await page.press('Thêm quyết định');
    await page.fill('Lựa chọn 1', 'Ghi nợ ngay');
    await page.fill('Nơi nhận', 'so-cai');
    await page.fill('Hậu quả', 'Khách bị trừ tiền.');
    await page.fill('Vì sao', 'Phải kiểm tra trước.');
    await page.fill('Lựa chọn 2', 'Kiểm tra số dư');
    await page.fill('Hậu quả', 'Số dư đủ.', 1);
    await page.fill('Vì sao', 'Đúng quy trình.', 1);
    page.el.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click();
    await page.fixture.whenStable();

    const saved = RoleplaySchema.parse(page.value());
    expect(saved.role).toBe('core');
    // The first step the Vai sends, since that is where the Vai decides.
    expect(saved.decisions[0].step).toBe('s4');
    expect(
      saved.decisions[0].options.map((o) => [o.label, o.target, o.right]),
    ).toEqual([
      ['Ghi nợ ngay', 'so-cai', false],
      ['Kiểm tra số dư', null, true],
    ]);
    expect(page.el.textContent).toContain('Kịch bản đã đủ để xuất bản.');
    page.el.remove();
  });

  it('lists the decisions in the order of the flow', async () => {
    const reversed = structuredClone(NAPAS_ROLEPLAY);
    reversed.decisions.reverse();
    const page = await render(reversed);
    const numbers = [
      ...page.el.querySelectorAll('.roleplay-editor__decision-title'),
    ].map((t) => Number(/Bước (\d+)/.exec(t.textContent ?? '')?.[1]));
    expect(numbers).toHaveLength(3);
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  });

  it('keeps a decision whose step was deleted and says so', async () => {
    const step = NAPAS_ROLEPLAY.decisions[0].step;
    const page = await render(NAPAS_ROLEPLAY, {
      ...NAPAS_FLOW,
      steps: NAPAS_FLOW.steps.filter((s) => s.id !== step),
    });
    expect(page.value()?.decisions).toHaveLength(3);
    expect(page.el.textContent).toContain('Bước đã bị xóa');
    expect(page.el.textContent).toContain(
      'gắn với một bước không còn trong luồng',
    );
  });

  it('marks a Vai that was deleted', async () => {
    const page = await render(NAPAS_ROLEPLAY, {
      ...NAPAS_FLOW,
      objects: NAPAS_FLOW.objects.filter((o) => o.id !== 'core'),
    });
    expect(page.el.textContent).toContain('Đối tượng đã bị xóa');
    expect(page.el.textContent).toContain('Vai không còn trong luồng.');
  });

  it('lets the author require the run, once there is a Kịch bản', async () => {
    const page = await render(NAPAS_ROLEPLAY);
    const emitted = vi.fn();
    page.fixture.componentInstance.mustFinishChange.subscribe(emitted);
    const control = () =>
      [...page.el.querySelectorAll('label')]
        .find((l) => l.textContent?.includes('Cần hoàn thành nhập vai'))
        ?.querySelector('input');
    expect(control()!.checked).toBe(false);
    control()!.click();
    expect(emitted).toHaveBeenCalledExactlyOnceWith(true);

    page.fixture.componentRef.setInput('roleplay', null);
    await page.fixture.whenStable();
    expect(control()).toBeUndefined();
  });

  it('asks before dropping the Kịch bản', async () => {
    const page = await render(NAPAS_ROLEPLAY);
    await page.press('Bỏ kịch bản');
    expect(page.value()).toEqual(NAPAS_ROLEPLAY);
    overlayButton('Bỏ kịch bản').click();
    await page.fixture.whenStable();
    expect(page.value()).toBeNull();
    expect(page.button('Bật Nhập vai')).toBeTruthy();
  });

  it('attaches, edits and removes a Tình huống', async () => {
    const page = await render(NAPAS_ROLEPLAY);
    page.el
      .querySelector<HTMLButtonElement>('.roleplay-editor__toggle')!
      .click();
    await page.fixture.whenStable();
    const toggle = () =>
      page.el.querySelector<HTMLInputElement>(
        '.roleplay-editor__form input[type=checkbox]',
      )!;
    toggle().click();
    await page.fixture.whenStable();
    expect(page.el.textContent).toContain('chưa có tên.');
    await page.fill('Tên tình huống', 'Core quá tải');
    await page.fill('Nội dung tình huống', 'Yêu cầu bị trả lại.');
    expect(page.value()!.decisions[0].situation).toEqual({
      title: 'Core quá tải',
      text: 'Yêu cầu bị trả lại.',
    });
    toggle().click();
    await page.fixture.whenStable();
    expect(page.value()!.decisions[0].situation).toBeNull();
  });

  it('deletes a decision and an option', async () => {
    const page = await render(NAPAS_ROLEPLAY);
    page.el
      .querySelector<HTMLButtonElement>('.roleplay-editor__toggle')!
      .click();
    await page.fixture.whenStable();
    const before = page.value()!.decisions[0].options.length;
    await page.press('Xóa lựa chọn 1');
    expect(page.value()!.decisions[0].options).toHaveLength(before - 1);
    await page.press('Xóa quyết định');
    expect(page.value()!.decisions).toHaveLength(2);
  });
});
