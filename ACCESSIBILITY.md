# Accessibility

OfferTrust targets **WCAG 2.2 Level AA** principles. This document lists what is implemented, which checks were actually performed, and what remains unverified. It is not a conformance claim.

## Implementation

| Area | Implementation |
| --- | --- |
| Semantic structure | One `h1` per page (`PageHeader`), section headings (`h2`) in every card, landmark `header`/`nav`/`main`/`aside`/`footer`, `aria-current="page"` in navigation, lists for lists, definition lists for record details |
| Keyboard | All controls are native buttons, links, inputs and selects or Radix primitives with full keyboard support; skip link to `#main-content`; no keyboard traps; dialogs close with Escape |
| Focus | Global `:focus-visible` outline (2 px, navy) on every focusable element, offset for visibility; focus moves into dialogs and returns to the trigger on close (Radix) |
| Forms | Every control has a visible `<label>`; the `Field` component links hints and errors through `aria-describedby`, sets `aria-invalid` and `aria-required`; checkbox groups use `fieldset`/`legend`; required fields are marked visually and programmatically; client validation mirrors server validation and server field errors are mapped back to fields |
| Errors & status | Form-level errors use `role="alert"`; success/processing states use `role="status"` / `aria-live="polite"`; toasts (sonner) are announced; destructive actions use an accessible alert dialog |
| Dialogs | Radix Dialog / AlertDialog: `role="dialog"`/`alertdialog`, labelled by title and description, inert background, focus trap, close button with an accessible name |
| Tables | Native `<table>` with `<caption>` (visually hidden), `scope="col"` headers, horizontal scrolling container on narrow screens |
| Colour & contrast | Text uses slate-900/slate-600 on white and navy-50/emerald-50/amber-50/red-50 tints with 700–900 text; status is always conveyed by text ("Verified", "High risk · 70"), never colour alone; charts include numeric values as text |
| Icons | Decorative icons have `aria-hidden="true"`; icon-only buttons have `aria-label` (menu, notifications with unread count, close) |
| Responsive | Layouts reflow on small screens (public pages tested at the Pixel 7 viewport, 412 px); the sidebar becomes an accessible dialog menu; tables scroll horizontally; interactive targets are at least 32 px high (WCAG 2.2 minimum is 24 px) |
| Motion | `prefers-reduced-motion` disables animations and transitions |
| Language | `<html lang="en">` |

## Checks performed

| Check | Scope | Result |
| --- | --- | --- |
| axe-core via Playwright, tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` | Landing, sign-in, sign-up, forgot-password, verify — desktop (1280 px) and mobile (Pixel 7) | **0 violations** (10 page/viewport combinations) |
| Keyboard: skip link receives first focus and moves to main content | Landing, desktop and mobile | **Pass** |
| Accessible form errors (`aria-invalid`, visible messages) | Sign-up, desktop and mobile | **Pass** |
| axe-core in jsdom (colour contrast disabled because jsdom cannot compute it) | Sign-in form, consent review dialog, findings list | **0 violations** |
| Programmatic label/description wiring | `Field` component | **Pass** (`toHaveAccessibleDescription`) |

Saved output: `docs/test-results/e2e-public.txt`, `docs/test-results/unit-and-component.txt`.

## Written but not yet run

`tests/e2e/access-control.spec.ts` runs the same axe rule set on eleven authenticated pages across all four roles (dashboards, offers, sharing, compensation, reference checks, references, investigations, audit log). It needs a seeded Supabase stack, which was not available in the build environment (see [TESTING.md](TESTING.md#what-was-not-run)).

## Remaining limitations

- No manual testing with screen readers (NVDA, JAWS, VoiceOver, TalkBack) has been performed.
- Automated tools find only part of WCAG issues; content, reading order and cognitive load have not been reviewed by people with disabilities.
- Authenticated pages have not been scanned by axe in a browser (see above).
- The extracted-details correction form is long; it groups fields in two columns but has no step-by-step mode.
- PDF documents opened from the app are shown by the browser's viewer; their accessibility depends on the uploaded file.
