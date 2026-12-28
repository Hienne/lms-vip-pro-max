import type { Roleplay } from '@lms/contracts';
import { NAPAS_FLOW, NAPAS_ROLEPLAY } from '@lms/mocks';
import { roleplayProblems } from './roleplay-problems';

/** The same words as the server's refusal (RoleplayPublishIT pins them there). */
describe('what a Kịch bản still misses', () => {
  const messages = (change: (roleplay: Roleplay) => void) => {
    const roleplay = structuredClone(NAPAS_ROLEPLAY);
    change(roleplay);
    return roleplayProblems(NAPAS_FLOW, roleplay).map((p) => p.message);
  };
  const first = (r: Roleplay) => r.decisions[0];
  const number =
    NAPAS_FLOW.steps.findIndex(
      (s) => s.id === NAPAS_ROLEPLAY.decisions[0].step,
    ) + 1;

  it('is nothing for the sample', () => {
    expect(messages(() => undefined)).toEqual([]);
  });

  it('names the Vai and the context', () => {
    expect(messages((r) => (r.role = null))).toEqual([
      'chưa chọn Vai cho Nhập vai.',
    ]);
    expect(messages((r) => (r.role = 'gone'))).toEqual([
      'Vai không còn trong luồng.',
    ]);
    expect(messages((r) => (r.context = ' '))).toEqual([
      'chưa có bối cảnh cho Nhập vai.',
    ]);
  });

  it('names a decision without a step and one that needs a Tình huống', () => {
    expect(messages((r) => (r.decisions = []))).toEqual([
      'Kịch bản chưa có quyết định nào.',
    ]);
    expect(messages((r) => (first(r).step = 'gone'))).toEqual([
      'quyết định thứ 1 gắn với một bước không còn trong luồng.',
    ]);
    expect(
      messages((r) => {
        first(r).step = 's1';
        first(r).situation = null;
      }),
    ).toEqual([
      'bước 1 không do Vai thực hiện nên quyết định ở bước này cần một Tình huống.',
    ]);
    expect(
      messages((r) => (first(r).situation = { title: '', text: '' })),
    ).toEqual([
      `Tình huống ở bước ${number} chưa có tên.`,
      `Tình huống ở bước ${number} chưa có nội dung.`,
    ]);
  });

  it('names what an option misses', () => {
    const at = `quyết định ở bước ${number}`;
    expect(
      messages((r) => first(r).options.forEach((o) => (o.right = false))),
    ).toEqual([`${at} chưa có đáp án đúng.`]);
    expect(messages((r) => (first(r).options = []))).toEqual([
      `${at} cần ít nhất 2 lựa chọn.`,
    ]);
    expect(
      messages((r) =>
        Object.assign(first(r).options[0], {
          label: '',
          consequence: '',
          why: '',
          target: 'gone',
        }),
      ),
    ).toEqual([
      `${at}, lựa chọn 1 chưa có tên.`,
      `${at}, lựa chọn 1 chưa có hậu quả.`,
      `${at}, lựa chọn 1 chưa có giải thích.`,
      `${at}, lựa chọn 1 gửi tới một đối tượng không còn trong luồng.`,
    ]);
  });
});
