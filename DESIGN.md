---
name: Unbloated Jira
description: Visual system for the signed-out workspace
colors:
  surface: "#ffffff"
  ink: "#18181b"
  muted-ink: "#66666e"
  brand: "#6e5bf0"
  sidebar: "#f4f4f2"
  input: "#ececea"
typography:
  tagline:
    fontFamily: "Instrument Sans Variable, sans-serif"
    fontSize: "clamp(2.5rem, 4.2vw, 3.75rem)"
    fontWeight: 600
    lineHeight: 1.05
  form-title:
    fontFamily: "Instrument Sans Variable, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
rounded:
  control: "18px"
components:
  workspace-button:
    backgroundColor: "{colors.ink}"
    textColor: "#fafafa"
    rounded: "{rounded.control}"
    height: "44px"
  workspace-input:
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "44px"
---

# Design System for the Signed-Out Workspace

## Overview

The signed-out page pairs the original Unbloated Jira wordmark and tagline with a compact access card. Violet highlights the second line of the tagline and the feature icons. The form uses the shared workspace components.

## Layout

The tinted page centers a two-column layout on desktop. The wordmark, tagline, and feature list sit beside a light access card. On smaller screens, a compact wordmark and product description sit above the card.

## Components

The access card uses visible field labels and a full-width submit button. Text actions below the form switch between sign-in and registration or open password recovery guidance. The fields and buttons are 44 px tall.
