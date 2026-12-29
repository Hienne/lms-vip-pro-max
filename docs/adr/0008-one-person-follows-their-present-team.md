# 0008. Looking up one person follows their present Nhóm; reports follow the Nhóm at enrolment

Date: 2026-12-29 · Status: accepted

## Context

Reports count an enrolment under the unit and Nhóm the person had when they enrolled, so that a past
figure does not change when someone moves. Hồ sơ học tập opens one person for the people who oversee
them. With the reports' rule, the manager of a new member would see an empty page, and a former manager
would still see what the person does today.

## Decision

Whoever looks up one person is checked against that person's **present** unit and Nhóm, with the same
grants as the reports (GLOBAL, ORG with its active units below, TEAM; never OWN). Once allowed, they see
everything the person studied, in any unit and Nhóm. Reports keep the Nhóm at enrolment.

The check is one method in the backend, `LearningAssessmentAccess.requireOverseenPerson`. An unknown staff
code and a person out of scope get the same answer, so the reply does not confirm that a code exists.

## Considered options

- Moving the reports to the present Nhóm: past figures would change by themselves.
- Keeping the profile on the Nhóm at enrolment: a new manager would see an empty page for an experienced
  person.
- Opening a person because they appear in a report the caller may read: the reports keep people who left.

## Consequences

- The profile and the reports can show different figures for someone who moved. The page names the Nhóm at
  enrolment where it differs.
- A name in an older report may lead to "Không tìm thấy học viên trong phạm vi của bạn."
- Later features that act on one person use the same check.
