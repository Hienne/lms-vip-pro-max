# 0006. A team path may oblige its members to take any published course of the Ban

Date: 2026-12-24 · Status: accepted

## Context

A Trưởng nhóm (see `GLOSSARY.md`) holds the instructor role for one Nhóm. With that role they can assign only
courses their Nhóm or they themselves own; assigning a course owned by the Ban or by another Nhóm is refused.
A useful Lộ trình học starts with shared courses, such as the overview of Core Banking.

## Decision

A Trưởng nhóm may put any active, published course owned by the Ban into their Nhóm's Lộ trình học. When a
Chặng opens, the system assigns its courses to the learners of that path. This right exists only through the
path and only for people in that Nhóm. The direct assignment rule does not change.

So the same person is refused when assigning a Ban course directly and succeeds through the path. That is
intended: the path is agreed with the Ban before it is published, a direct assignment is not.

## Considered options

- Only courses owned by the Nhóm: keeps the rule as it is, but almost every path would miss its foundation
  courses or need copies of them.
- Let a Trưởng nhóm assign any Ban course directly: a wider right than the paths need.

## Consequences

- Path assignments are created by the system, so they do not pass through the check on the signed-in user. The
  path code must itself check that the course belongs to the path's Ban and the learner to the path's Nhóm.
- A course owner who pauses a course can hold up another Nhóm's path. The path screens must show it.
- The Ban's approval happens outside the system. Nothing in the system stops a publication it did not approve.
