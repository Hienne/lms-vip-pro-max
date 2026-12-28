# Glossary

## CHAN Academy

The product name of the internal training platform of Ban QL&PT Core Banking, shown to every user.
Formerly "Core Banking Academy". The name stands for four pillars:

- **Connect**: kết nối con người, chuyên môn và tri thức giữa các nhóm.
- **Harness**: khai thác và chuyển hóa kinh nghiệm thực tế thành tài sản tri thức.
- **Accelerate**: thúc đẩy tốc độ học tập, tiếp cận và làm chủ nghiệp vụ.
- **Nurture**: nuôi dưỡng văn hóa học tập, chia sẻ và phát triển năng lực.

The four pillars lead to excellence (xuất sắc), which the motto names: "Kết nối tri thức. Bứt phá năng lực."
(Connecting Knowledge. Accelerating Excellence.)

_Avoid_: Core Banking Academy, CHANX Academy.

## Lessons

**Video Block**:
A block of a lesson whose primary resource is one video file.
_Avoid_: video lesson, bài học video (a lesson may hold several blocks of different types)

**Transcript**:
The spoken words of one Video Block as ordered text lines, each optionally anchored to a time in the video. A Video Block has at most one Transcript; it is the only text the lesson assistant can read from a video.
_Avoid_: subtitle, phụ đề, script, caption

**Mô phỏng luồng**:
A block of a lesson that shows a business process as named Đối tượng laid out on a floor, and plays it
back to the learner one step at a time, each step a hand-off between two Đối tượng. Only the author builds
it; the assistant never proposes one. It sits beside the Quy trình block, which stays a plain numbered list.
_Avoid_: sơ đồ 3D, flow diagram, quy trình 3D (the Quy trình block is a different, simpler block)

**Đối tượng**:
One participant of a Mô phỏng luồng, such as a customer, a teller, a channel or a system, with a name the
author gives it and one kind from a fixed set.
_Avoid_: node, vật thể, thành phần

**Bước chuyển**:
One action in the ordered playback of a Mô phỏng luồng: one Đối tượng hands something to another, or one
Đối tượng works on its own. It has a title and an optional description. The author makes one by dragging a line
from one Đối tượng to another. A line between two Đối tượng exists only while at least one Bước chuyển
uses it; it is never a thing of its own.
_Avoid_: liên kết, link, edge, bước (also used for Quy trình steps and for the steps of the course editor)

**Nhập vai**:
The mode of a Mô phỏng luồng in which the learner handles the flow: it runs by itself, stops at each
Quyết định của Vai and asks what to do next. The other mode is **Xem luồng**, which only plays the flow back.
Offered only when the author has written a Kịch bản.
_Avoid_: đóng vai, chế độ chơi, game

**Vai**:
The one Đối tượng of the flow the learner plays in Nhập vai.
_Avoid_: vai trò (a set of permissions of an account), nhân vật

**Kịch bản**:
Everything the author writes for Nhập vai on one Mô phỏng luồng: the Vai, the context and the Quyết định của
Vai. It holds the answer key, so a learner never receives it. At most one per block.
_Avoid_: script, tình huống (one part of it)

**Quyết định của Vai**:
One point of a Kịch bản, tied to a Bước chuyển, where the flow stops and the learner picks an action. One
action is right; each has a consequence and an explanation.
_Avoid_: câu hỏi, quyết định alone (also a kind of Đối tượng)

**Tình huống**:
Something that goes wrong at a Bước chuyển, such as an external system that does not answer. The Vai handles
it through the Quyết định của Vai it belongs to, then the step runs as planned.
_Avoid_: lỗi, sự cố, nhánh

## Soạn cùng trợ lý

The way an author builds a new course with the assistant from one source document: the assistant reads
the document, fills the course editor one step at a time in front of the author, and waits for the author
to confirm each step before it moves to the next. The author can edit anything the assistant filled. The
assistant never writes the lessons' content; that stays the author's work. It can be started from the chat
or from the new course page.

_Avoid_: Tạo bằng AI, Soạn bằng AI (the earlier flow, in which the AI also wrote every lesson).

## Đề xuất

What the assistant fills into one step of the course editor during Soạn cùng trợ lý. A field stays an
Đề xuất, marked as such, until the author edits it or confirms the step.

## Chốt bước

The author's confirmation that a step is as they want it, after any edits of their own. It is what lets the
assistant move on to the next step. Chốt bước on the first step saves the course as a draft.

_Avoid_: duyệt (kept for publishing and reviewing content).

## Trợ lý ngoài

An AI assistant that runs outside CHAN Academy, on the user's side, and acts in CHAN Academy on behalf of
one user, with exactly that user's permissions. It may only make the Đề xuất of Soạn cùng trợ lý from a
document the user hands to it; it can never read documents, lessons or other content held in CHAN Academy.
The author still does Chốt bước in CHAN Academy.

_Avoid_: MCP, Claude (the protocol and one product that can act as a Trợ lý ngoài).

## Kết nối trợ lý ngoài

The permission a user grants so that a Trợ lý ngoài can act for them. The user creates it, can see when it
was last used, and can revoke it at any time; it stops working when they lose the role it needs.

## Learning paths

**Lộ trình học**:
An ordered list of Chặng that leads a learner to one goal. It belongs either to the whole Ban or to one Nhóm;
a Nhóm has at most one in use.
_Avoid_: chương trình (it classifies courses and has no order), roadmap

**Chặng**:
One step of a Lộ trình học, holding required and optional courses. It is done when every required course in it
is done; then the next one opens. In the UI a Chặng "mở", never "mở khóa".
_Avoid_: giai đoạn, bước (also used for the steps of the course editor), mở khóa chặng (also means a course or an account)

**Nhóm**:
The specialist team a person belongs to, in charge of one area of the business. A person is in at most one.
_Avoid_: nhóm học tập (a hand-made list of people used to assign courses), phòng

**Trưởng nhóm**:
The person who sets up the Lộ trình học of a Nhóm and follows its learners. It is a responsibility, not a role
of its own: whoever holds the instructor role for that Nhóm can act as one.
_Avoid_: admin nhóm, quản trị viên (a role over the whole Ban)

**Thành viên mới**:
A person who joins a Nhóm after its Lộ trình học was published, whether new to the Ban or moved from another
Nhóm. Only a Thành viên mới is given the Lộ trình học automatically.
_Avoid_: người mới (also the name of the Ban's own path), cán bộ mới
