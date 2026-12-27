---
name: web-review
description: Checks a web interface for real, with images of the screens at several sizes and checks for sideways scrolling, console errors, contrast, accessible names and reduced motion. Use before delivering or approving any visual change, or when asked to see, review or test how a page looks.
---

# Web interface review

Appearance can only be checked by looking. Reading the CSS does not count as checking.

## 1. Bring the page up and take the images

Run the project's server in the background, on a free port, and stop it by its PID at the end. Do not stop processes you did not start.

```bash
node .claude/skills/web-review/scripts/screens.mjs http://localhost:3000/ --out <temporary folder>
```

The path is relative to the Orbit folder. Options: `--widths 375,768,1440`, `--dark`, `--reduced-motion`, `--wait 800` (ms after loading). It needs Chrome or Chromium; `CHROME_PATH` points to another one. If there is no browser, say in the note that the appearance was **not verified**.

Open each image with `Read`. Do this for the screens the task changed and for the states that change the appearance (empty, error, full).

## 2. Look in this order

1. **First impression.** Is what draws attention first the most important thing on the screen?
2. **Alignment and rhythm.** Do the edges line up? Does the spacing group what belongs together?
3. **Text.** Is it cut off, does it overlap, is a word left alone? Is the line too long?
4. **Phone.** Was it designed for 375 px or did it just shrink? Can the controls be tapped?
5. **Visual direction.** Does it match what the scope asked for? Run the final test in `web-design/references/ai-tells.md`.

## 3. Check what the image does not show

- The script's report: sideways scrolling, console errors, failed requests, contrast, images without `alt`, controls without a name. Contrast is calculated over solid color; text over a photo or a gradient you check by eye.
- With the keyboard alone: the order makes sense, focus is visible, `Esc` closes, focus returns.
- With `--reduced-motion`: nothing disappears and no information is lost.
- Form: empty submission, invalid value, double submission.

## 4. Decide

Return the task for: an unmet criterion, unreadable or cut-off text, sideways scrolling on phones, a control the keyboard cannot reach, content that disappears without animation, made-up data presented as real, the scope's visual direction ignored.

It becomes an observation, without returning: a preference of color, spacing or style that the scope did not define.

In the note, write which screens and widths you saw and what was left unchecked.
