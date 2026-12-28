# λstepweaver development guidance

Preserve the SvelteKit/Svelte 5, native CSS, TypeScript, and Cloudflare Worker architecture.
Read [the design system](docs/DESIGN_SYSTEM.md) before changing any UI.

## Modern web platform

Use [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance)
as a reference for HTML, CSS, browser APIs, accessibility, interactions, and performance.
Before changing a web-platform feature, look up the relevant guide with
`npx -y modern-web-guidance@latest search "<focused topic>"` then
`npx -y modern-web-guidance@latest retrieve "<guide-id>"`.
The guidance tool is optional development tooling, not an application dependency.
Do not install a runtime dependency just to replace a working native feature.

Prefer Baseline Widely available platform primitives. For newer features, keep a
usable fallback or progressive enhancement; verify Chromium and WebKit. Preserve
native controls, server validation, keyboard navigation, OS text scaling,
reduced motion, and the site's theme and safe-area behavior. Do not blanket-hide
overflow or add an experimental feature simply because it exists.

Run `pnpm verify`, `pnpm lint`, and the relevant Playwright tests before a PR.
For broad modernizations, also run the legacy scanner and manually verify its
findings; it covers only a subset of the guidance catalog.

See [the December 2026 audit](docs/MODERN_WEB_GUIDANCE.md) for the adoption decisions.
