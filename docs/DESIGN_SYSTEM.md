# Edgeless cyberpunk

The signature of λstepweaver comes from IBM 3270 and OCR A, the theme palettes, λ glyphs, circuit traces, Matrix Link, terminal chrome, and signal feedback. It does not depend on a border around every section.

## Layout

- Use `--page-gutter` once at the outer reading surface; it scales from 1rem to 1.5rem.
- Preserve existing maximum reading widths and desktop grid arrangements.
- Ordinary content is transparent and uses vertical spacing or a subtle block-start divider.
- Do not replace rectangular cards with borderless wrappers that keep their horizontal padding.
- Allow flex and grid children to shrink, and wrap long labels when needed.
- Keep code blocks, tables, charts, and other intrinsically wide content independently scrollable.

## Functional exceptions

Keep meaningful borders on form fields, buttons, dice, progress indicators, calendars, timecard navigation, and overlay chrome. Retain the Matrix Link's status-cell geometry, the portrait boundary, terminal prompt, palette and chat surfaces. The private timecard retains its contrast surface and print report retains paper styling. Avoid changing state, security, content visibility, or data access for a visual refactor.

Use visible keyboard focus, accessible active-state cues, and at least the existing mobile touch targets. Preserve safe-area-aware fixed controls, reduced motion, and theme-specific behavior.

## Signal feedback

- Hover acquires the target with a brief, stepped theme-colored channel split, then settles to a steady glow. Touch does not simulate hover.
- Native activation produces a stronger, finite signal tear and recovery. It never indicates a successful request, blocks navigation, or shifts the actual hit target.
- Action links, header controls, command palette trigger, and the chat launcher use a decorative `data-signal-scan` layer for a stepped CRT sweep. Give the parent a positioning context without changing its existing fixed/sticky placement.
- Disabled controls, backdrops, and controls marked `data-signal-feedback="off"` do not participate. Reduced motion retains static feedback without the scan or chromatic shifts.

## Review

The design is inspired by seconds' edgeless remediation (commit `306b6a18ac9656f9f36b344cc490d8f8e53a5141`). The browser regression suite checks shared gutters, content alignment, functional borders, and viewport overflow. Review both Chromium and WebKit, and check a physical phone before release. Do not hide document overflow to mask layout problems.
