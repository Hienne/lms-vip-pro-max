import type { FlowModel, Roleplay } from '@lms/contracts';

/** Mô phỏng luồng "Chuyển tiền liên ngân hàng qua NAPAS": 7 Đối tượng, 9 Bước chuyển, one own-work step. */
export const NAPAS_FLOW: FlowModel = {
  version: 1,
  objects: [
    { id: 'kh', name: 'Khách hàng', kind: 'customer', x: -6, z: 0 },
    { id: 'app', name: 'BIDV SmartBanking', kind: 'channel', x: -3, z: 0 },
    { id: 'gw', name: 'API Gateway', kind: 'gateway', x: 0, z: 0 },
    { id: 'core', name: 'Core Banking', kind: 'system', x: 3, z: 0 },
    { id: 'so-cai', name: 'Sổ cái', kind: 'database', x: 3, z: 3 },
    { id: 'napas', name: 'NAPAS', kind: 'external', x: 6, z: 0 },
    { id: 'tb', name: 'Hàng đợi thông báo', kind: 'queue', x: 0, z: -3 },
  ],
  steps: [
    {
      id: 's1',
      from: 'kh',
      to: 'app',
      title: 'Khách hàng nhập lệnh chuyển tiền',
      description:
        'Chọn tài khoản nhận ở ngân hàng khác, nhập số tiền và xác thực Smart OTP.',
    },
    {
      id: 's2',
      from: 'app',
      to: 'gw',
      title: 'Ứng dụng gửi yêu cầu chuyển khoản',
      description: 'Yêu cầu được ký và gửi qua kênh mã hóa tới API Gateway.',
    },
    {
      id: 's3',
      from: 'gw',
      to: 'core',
      title: 'Gateway chuyển yêu cầu vào Core',
      description:
        'Gateway kiểm tra phiên đăng nhập và giới hạn tần suất trước khi chuyển tiếp.',
    },
    {
      id: 's4',
      from: 'core',
      to: null,
      title: 'Core kiểm tra số dư và hạn mức',
      description:
        'Nếu không đủ số dư hoặc vượt hạn mức ngày, giao dịch bị từ chối tại đây.',
    },
    {
      id: 's5',
      from: 'core',
      to: 'so-cai',
      title: 'Ghi nợ tài khoản khách hàng',
      description: 'Bút toán ghi nợ và phí được ghi vào sổ cái.',
    },
    {
      id: 's6',
      from: 'core',
      to: 'napas',
      title: 'Gửi lệnh sang NAPAS',
      description:
        'Lệnh chuyển tiền nhanh 24/7 được gửi tới NAPAS để chuyển sang ngân hàng nhận.',
    },
    {
      id: 's7',
      from: 'napas',
      to: 'core',
      title: 'NAPAS phản hồi thành công',
      description: null,
    },
    {
      id: 's8',
      from: 'core',
      to: 'tb',
      title: 'Đẩy thông báo biến động số dư',
      description: 'Thông báo được xếp hàng để gửi bất đồng bộ.',
    },
    {
      id: 's9',
      from: 'tb',
      to: 'app',
      title: 'Ứng dụng hiển thị kết quả',
      description: 'Khách hàng nhận thông báo chuyển tiền thành công.',
    },
  ],
};

/**
 * Kịch bản of {@link NAPAS_FLOW}: the learner plays Core Banking through two decisions and the Tình
 * huống "NAPAS không phản hồi". It holds the answer key, so only the author's tree may carry it.
 */
export const NAPAS_ROLEPLAY: Roleplay = {
  version: 1,
  key: 'napas-core-banking',
  role: 'core',
  context:
    '21:40, khách hàng chuyển 50.000.000 đ sang tài khoản ở ngân hàng khác trên SmartBanking. Số dư tài khoản là 62.000.000 đ, hạn mức trong ngày còn 100.000.000 đ. Bạn nhận yêu cầu từ API Gateway và xử lý tới khi khách biết kết quả.',
  decisions: [
    {
      id: 'd1',
      step: 's4',
      situation: null,
      prompt: 'Yêu cầu chuyển 50.000.000 đ vừa tới. Bạn làm gì tiếp?',
      options: [
        {
          id: 'd1a',
          label: 'Ghi nợ tài khoản khách hàng ngay',
          target: 'so-cai',
          right: false,
          consequence:
            'Bút toán ghi nợ vào sổ cái khi chưa ai kiểm tra số dư. Nếu tài khoản không đủ tiền, số dư sẽ bị âm và phải hạch toán đảo.',
          why: 'Ghi nợ là bút toán thật. Core chỉ ghi sau khi biết tài khoản đủ tiền và còn hạn mức.',
        },
        {
          id: 'd1b',
          label: 'Kiểm tra số dư và hạn mức',
          target: null,
          right: true,
          consequence:
            'Số dư 62.000.000 đ, hạn mức còn 100.000.000 đ: đủ điều kiện.',
          why: 'Kiểm tra trước giúp từ chối sớm, khi chưa có bút toán hay lệnh nào phải hủy.',
        },
        {
          id: 'd1c',
          label: 'Chuyển lệnh sang NAPAS ngay cho nhanh',
          target: 'napas',
          right: false,
          consequence:
            'NAPAS nhận lệnh và chuyển tiền đi, trong khi ngân hàng chưa biết khách có đủ tiền không.',
          why: 'Lệnh đã sang NAPAS thì không tự rút lại được. Mọi kiểm tra nội bộ phải xong trước đó.',
        },
      ],
    },
    {
      id: 'd2',
      step: 's5',
      situation: null,
      prompt: 'Số dư và hạn mức đều đủ. Bạn làm gì tiếp?',
      options: [
        {
          id: 'd2a',
          label: 'Ghi nợ tài khoản khách hàng vào sổ cái',
          target: 'so-cai',
          right: true,
          consequence:
            'Sổ cái ghi nợ 50.000.000 đ và phí. Số tiền này không còn dùng cho lệnh khác được.',
          why: 'Ghi nợ trước khi gửi lệnh bảo đảm tiền đã được giữ khi NAPAS chuyển đi.',
        },
        {
          id: 'd2b',
          label: 'Gửi lệnh sang NAPAS, ghi nợ sau',
          target: 'napas',
          right: false,
          consequence:
            'Trong lúc chờ NAPAS, khách rút 20.000.000 đ ở ATM. Khi quay lại ghi nợ, tài khoản không còn đủ tiền.',
          why: 'Giữa hai bước luôn có khoảng trống. Tiền phải được ghi nợ trước khi lệnh rời ngân hàng.',
        },
        {
          id: 'd2c',
          label: 'Báo khách giao dịch thành công',
          target: 'tb',
          right: false,
          consequence:
            'Khách nhận thông báo thành công, nhưng tiền chưa rời tài khoản và người nhận chưa có gì.',
          why: 'Chỉ báo thành công khi NAPAS đã xác nhận.',
        },
      ],
    },
    {
      id: 'd3',
      step: 's7',
      situation: {
        title: 'NAPAS không phản hồi',
        text: 'Bạn đã gửi lệnh sang NAPAS. Hết thời gian chờ vẫn không có câu trả lời, nên chưa biết lệnh đã được thực hiện hay chưa.',
      },
      prompt: 'Chưa biết lệnh thành công hay không. Bạn làm gì tiếp?',
      options: [
        {
          id: 'd3a',
          label: 'Gửi lại lệnh chuyển tiền',
          target: 'napas',
          right: false,
          consequence:
            'Lệnh đầu thật ra đã được thực hiện. Lệnh thứ hai chuyển thêm 50.000.000 đ, người nhận có 100.000.000 đ.',
          why: 'Hết thời gian chờ không có nghĩa là thất bại. Gửi lại khi chưa rõ kết quả có thể chuyển tiền hai lần.',
        },
        {
          id: 'd3b',
          label: 'Hoàn tiền cho khách hàng ngay',
          target: 'so-cai',
          right: false,
          consequence:
            'Khách được hoàn 50.000.000 đ, sau đó NAPAS báo lệnh đã thành công. Ngân hàng thiếu 50.000.000 đ khi đối soát.',
          why: 'Chỉ hoàn tiền khi có kết quả chắc chắn là lệnh thất bại.',
        },
        {
          id: 'd3c',
          label: 'Giữ giao dịch ở trạng thái chờ và hỏi NAPAS kết quả của lệnh',
          target: 'napas',
          right: true,
          consequence:
            'NAPAS trả lời câu hỏi: lệnh đầu tiên đã được thực hiện.',
          why: 'Hỏi trạng thái không tạo thêm giao dịch, nên an toàn khi chưa rõ kết quả.',
        },
      ],
    },
  ],
};
