# Accessibility checklist (WCAG 2.1 AA target)

Two layers. Robots check the first; a person must do the second before launch.

## 1. What the robots already check (every CI run)

| Check | Where | What it proves |
|---|---|---|
| axe-core scan, light + dark + phone, 4 roles | `scripts/dev/e2e/a11y.mjs` (103 checks) | No serious/critical rule violations on 40+ pages (contrast, names, labels, landmarks, ARIA misuse) |
| Keyboard-only pass | `scripts/dev/e2e/keyboard.mjs` (190 checks) | No keyboard trap, every Tab stop has a name and a visible focus ring, focus is never hidden under the sticky header (forwards and backwards), a "Skip to content" link on every page that has a menu, header in visual order, command palette (open, arrows, modal, Esc, focus returns), phone menu, login/register/log-out by keyboard, form errors tied to their fields |
| Sign-up journey incl. errors | `scripts/dev/e2e/signup.mjs` | Error pages and the verified page pass axe in light/dark/phone |

Robots find roughly a third of real problems. They cannot judge whether the order makes sense, whether wording is clear, or what a screen reader says.

## 2. What a person must do (about 90 minutes, once before the beta, again after big UI changes)

Record each pass in the table at the bottom. Test on the **staging** site with a real account of each role.

### 2a. Keyboard only (unplug the mouse; 15 min)
1. Open the home page. Press **Tab** once: "Skip to content" appears. Press **Enter**, then **Tab**: focus is in the page, not the menu.
2. On each page below, press Tab until you have been through everything. Is there always a visible ring? Does the order feel natural? Can you reach and use every button, filter, tab and form control?
   Home, Jobs (filter, open a listing, save, apply), Register, Login, Student profile (add skills, upload a resume), Student applications, Employer: post a role, Applicants (change a status), Admin: moderation (publish / reject), Admin: audit log.
3. Press **Ctrl+K** (command palette). Type, use ↑ ↓, press Enter. Press Esc: does focus return to where you were?
4. On a phone-sized window: open and close the menu with Enter and Space.
5. Anything that only works on hover or needs a drag? Write it down.

### 2b. Screen reader (45 min). Windows: NVDA (free). iPhone: VoiceOver. Mac: VoiceOver (Cmd+F5).
For each flow, listen: is every control announced with a clear name and role? Are errors announced? Do you always know where you are?
1. Register with a mistake (empty email). Is the error read out when you submit? Does it say which field?
2. Log in, then open Student dashboard. Is "Profile N% complete" understandable? Are the nav links announced, with the current page marked?
3. Jobs: use the heading list (NVDA: H) and the landmark list (D). Are the headings in a sensible order? Is the job card's title, company, pay and "unpaid" disclosure all read?
4. Save a job and apply: is the result announced ("Saved", "Application sent")?
5. Employer: Post a role form. Are required fields and hints read?
6. Admin: moderation. Are scam signals and the checklist readable without seeing colour?

### 2c. Zoom, colour, motion (15 min)
- Browser zoom 200% and 400% (phone-width layout): nothing cut off, no sideways scrolling except tables.
- Windows High Contrast / forced colours: buttons and focus rings still visible.
- Settings > Appearance: Reduce motion works; dark mode readable.
- Text-only zoom (Firefox: View > Zoom > Zoom text only) to 200%.

### 2d. Touch (10 min, a real phone)
- Tap targets at least about 44 px; nothing needs two fingers; the keyboard does not hide the field being typed in.

## Pass record

| Date | Tester | Device + software | 2a | 2b | 2c | 2d | Issues opened |
|---|---|---|---|---|---|---|---|
| (none yet) | | | | | | | |

**Status today: robots pass; no human pass has been done.** Do not claim "accessible" publicly until 2a and 2b are done and issues are fixed.
