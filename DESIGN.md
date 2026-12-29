---
name: Unbloated Jira
description: Visual system for the signed-out workspace
colors:
  surface: "#ffffff"
  ink: "#18181b"
  muted-ink: "#66666e"
  divider: "#e8e8e5"
  violet-ink: "#5241c9"
  violet-tint: "#efecfe"
typography:
  issue-title:
    fontFamily: "Instrument Sans Variable, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 600
    lineHeight: 1.25
  form-title:
    fontFamily: "Instrument Sans Variable, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
  identifier:
    fontFamily: "JetBrains Mono Variable, monospace"
    fontSize: "0.875rem"
rounded:
  field: "8px"
  status: "6px"
spacing:
  inset: "16px"
components:
  workspace-button:
    backgroundColor: "{colors.violet-ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.field}"
    height: "44px"
  workspace-input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    height: "44px"
  issue-status:
    backgroundColor: "{colors.violet-tint}"
    textColor: "{colors.violet-ink}"
    rounded: "{rounded.status}"
    height: "20px"
---

# Design System for the Signed-Out Workspace

## Overview

The signed-out page gives Jira contributors a direct way to access the workspace and a sample of the issue detail they’ll use inside it. The masthead, form, issue fields, and activity share a grid and use rules to indicate where one section ends and the next begins.

## Colors

The values above describe the light theme. Use the existing semantic theme tokens for both themes. Violet ink identifies primary actions and issue state. Muted ink supports the visible labels.

## Typography

Use Instrument Sans for titles, labels, and reading copy. Use JetBrains Mono for issue keys and time. The sample title is the largest type on desktop and scales down on smaller screens.

## Layout

On wider screens, the access form occupies the narrow column and the sample issue occupies the wider column. On smaller screens, the same content follows the form in reading order. Keep issue metadata and activity separated with fine rules.

## Shapes

Use square-edged controls with an 8 px radius. Keep status labels compact and use a 6 px radius.

## Components

The access form uses visible field labels, 44 px controls, and an accented submit action. The issue specimen combines a labeled example key, summary, description, status, assignee, and a short activity trail.
