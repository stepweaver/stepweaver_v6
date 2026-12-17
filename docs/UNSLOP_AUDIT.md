# Unslop trial: first implementation pass

Baseline: `1ef3860` (evaluation branch, based on the current main at the time of the trial). Scope: public homepage, writing archive, about page and shared mobile navigation.

## Design direction

- Audience: people evaluating Stephen's professional experience, exploring his writing, or using the terminal.
- Character: technical, personal, deliberate.
- World: an edgeless retro terminal and an operator profile, not a generic agency website.
- Focal moments: the professional offer and portrait on home; the editorial lead in the writing section.
- Signature: λ glyphs, the Matrix Link, theme-specific sprites and signal feedback.

Keep the fonts, palettes, portrait, functional borders, uppercase terminal labels and finite glitch effects. The themes, navigation destinations, authored essays and application behavior are not being replaced.

## Findings and changes

These are source-level findings and proposed visual improvements. Local browser rendering was not available in the agent environment. Use the existing fixture-backed browser suite and the local review below for visual confirmation.

1. **Medium / small — Home: redundant actions.** The hero and operator profile both linked to terminal, résumé, writing and about. Retain the two hero actions and put writing, about and contact on one accessible secondary row with 44px minimum height. Retain the profile's distinct availability and current-chapter links. Verify all destinations are still present.
2. **Medium / small — Home: profile hierarchy.** The name inherited the default body size; the profile's first bio sentence repeated the central offer. Enlarge the name, visually subordinate the profile ID, preserve the distinctive second bio sentence, and make the two profile links recognizable without hover. Use existing size, color and touch-target tokens.
3. **Medium / small — Home: responsive rhythm.** The desktop title changed abruptly from a 32px cap to a 60px cap at 1024px. Interpolate the desktop size, keep the tested phone and wide-desktop sizes, and allow both grid children to shrink. Add a small vertical separation around the headline. Verify 320–1440px widths and the desktop profile-first arrangement.
4. **Medium / small — Writing: hierarchy and layout.** The home writing section title was a paragraph while individual titles started at unrelated heading levels. Make it a section heading and both lead and recent article titles its child headings; preserve their visual size distinction. Start the three-note grid at tablet width and retain the existing desktop editorial lead layout. Increase the archive link hit area.
5. **Low / small — Writing archive and about: readability.** The date and category labels used an isolated 10px font size. Use the existing 12px token and the readable theme label color on about categories. Make the RSS and Field Journal links easier to tap and expose the selected writing-tag link using `aria-current`.
6. **Medium / small — Navigation: keyboard behavior.** Escape closed the mobile menu while focus could still be on a removed link. Restore focus to the menu trigger after closing, and remove leftover menu debug logs.

The CI formatting correction in `signal-feedback.css` changes whitespace only and preserves the existing signal behavior.

## Not changed

- The Matrix Link idle animation is intentional; do not treat it as generic slop.
- The dark, light and novelty palettes are intentional; their contrast has not been measured in a rendered browser during this pass.
- The portrait and title are the existing authored identity; no generated imagery or new libraries were added.
- Private payroll, data fetching, server bindings, and all other functional routes were outside this first pass.
- The missing generic favicon and local development weather configuration are separate engineering follow-ups.

## Review locally

Run the site using the fixture settings in [UNSLOP_EVALUATION.md](UNSLOP_EVALUATION.md). Compare the home, writing and about pages at 320, 390, 768, 1024 and 1440px. Test light, dark and the remaining appearance themes, especially the profile and writing text. Confirm the mobile menu restores focus on Escape, and check reduced motion and the edgeless nav hover. The existing home browser tests include the new checks.

Run `pnpm lint`, `pnpm verify` and `pnpm test:e2e`; inspect all visual changes before merging.
