# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Jira Cloud contributors who work with existing issues every day. They need to find the right issue, understand its current state, and make updates as work moves through their team’s Jira workflow.

## Product Purpose

Unbloated Jira is a focused workspace for daily Jira Cloud issue work. A contributor can see what’s assigned to them, find issues with search or boards, and update fields, change status, or join the discussion from the issue detail.

## Positioning

The workspace connects to a contributor’s existing Jira Cloud account and remembers how they prefer to work. Optional GitLab and Tempo connections bring merge requests and work logs into the same workflow.

## Operating Context

- The Dashboard gives contributors a snapshot of assigned work. Issues supports Basic search, JQL, and saved filters. Boards supports pinned boards and list or Kanban views.
- Contributors can review issue activity and make updates through field edits, Jira transitions, and rich comments with threaded replies and attachments.
- Users sign into a local workspace account and manage their Jira Cloud, GitLab, and Tempo connections in Settings. Jira Cloud provides issue and board data.

## Capabilities and Constraints

- GitLab looks for merge requests in configured groups using the issue’s numeric Jira key suffix. Lookup on issue detail starts on demand by default.
- Tempo supports previewing and syncing work logs. Contributors can classify their synced work logs in the workspace.
- Table columns, pinned boards, board views, and issue detail card preferences are saved per user. JSON exports cover field templates and saved filters.
- The v1 scope excludes ticket creation, Timeline, and Calendar.

## Brand Commitments

- Name: Unbloated Jira.
- Tagline: “All the issues. None of the bloat.”
- The existing favicon lives at `frontend/public/favicon.svg`.

## Product Principles

- Prioritize finding, understanding, and updating existing issues in daily work.
- Use Jira terminology where contributors act on Jira data, including issue keys, statuses, boards, and JQL.
- Remember each contributor’s workspace preferences across visits.
- Show integration-specific information when its connection is configured and load it when the contributor needs it.
