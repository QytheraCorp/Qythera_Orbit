# Foundations

Starting points, not rules. Replace the values with those of the direction you chose.

## Typography

- One family used well is worth more than three. With two, they need to be clearly different (one with personality for titles, a neutral one for text).
- Choose from the subject and check that the font has the characters of the page's language, the weights you need and, for prices and tables, tabular figures.
- Host the font in the project (`next/font`, Fontsource or `@font-face`), only with the weights in use. Set a fallback font with close metrics, so the text does not jump.
- Body text between 16 and 18 px, lines of 45 to 75 characters, line height from 1.5 to 1.65. Large titles: line height from 1.0 to 1.2 and slightly negative letter spacing.
- `text-wrap: balance` for titles, `text-wrap: pretty` for paragraphs.

```css
:root {
  /* The ratio between steps grows with the screen: on phones the scale is more restrained. */
  --t-0: 1rem;
  --t-1: clamp(1.13rem, 1.08rem + 0.2vw, 1.25rem);
  --t-2: clamp(1.38rem, 1.26rem + 0.5vw, 1.75rem);
  --t-3: clamp(1.75rem, 1.5rem + 1.1vw, 2.5rem);
  --t-4: clamp(2.25rem, 1.7rem + 2.4vw, 4rem);
}
.price, td.number { font-variant-numeric: tabular-nums; }
```

## Color

- Work in `oklch()`: lightness is predictable, and the whole scale comes from one hue.
- Neutrals with a very low touch of the brand's hue (chroma from 0.005 to 0.015).
- One action color. If everything is colorful, nothing is clickable. Status colors only for status, always with text or shape alongside.
- A dark theme is not the light one inverted: higher surfaces get lighter, the action color gains lightness and loses chroma, and shadow gives way to borders.

```css
:root {
  color-scheme: light dark;
  --hue: 155;
  --bg: light-dark(oklch(98.5% 0.006 var(--hue)), oklch(17% 0.012 var(--hue)));
  --surface: light-dark(oklch(100% 0 0), oklch(21% 0.014 var(--hue)));
  --text: light-dark(oklch(22% 0.02 var(--hue)), oklch(94% 0.008 var(--hue)));
  --text-2: light-dark(oklch(45% 0.02 var(--hue)), oklch(74% 0.015 var(--hue)));
  --border: light-dark(oklch(89% 0.01 var(--hue)), oklch(31% 0.015 var(--hue)));
  --action: light-dark(oklch(46% 0.13 var(--hue)), oklch(76% 0.14 var(--hue)));
}
```

## Space and shape

- A spacing scale with noticeable jumps: 4, 8, 12, 16, 24, 40, 64, 104. Values that are too close become noise.
- Space groups things: little inside the group; at least double between groups. This makes most boxes and lines unnecessary.
- Radius follows size and role. An element inside another has a smaller radius: `inner radius = outer radius - space between them`.
- Shadow says what is on top (menu, dialog). Content on the same plane does not need it.

## Layout

- Align left by default. Centering works for short blocks.
- Break the grid on purpose: a wide column and a narrow one, an image that leaves the margin, a line that crosses the screen. Once per page is enough.
- `grid` for the structure, `flex` to align in a row, `subgrid` to align parts of different cards.
- Container queries (`@container`) for components that live in places of different widths; `@media` for the page.
- Use `dvh` instead of `vh` for full screens on phones, and `scrollbar-gutter: stable` where the scrollbar comes and goes.
- Images with `width`, `height` and `aspect-ratio`, so nothing jumps. The main image does not get `loading="lazy"`.

## States of a control

Every control has: normal, hover, visible focus, pressed, disabled, loading and error.

```css
.button:focus-visible { outline: 2px solid var(--action); outline-offset: 3px; }
.button:active { transform: translateY(1px); }
.button[aria-busy="true"] { cursor: progress; }
```

- Touch targets of at least 44 × 44 px on phones.
- An error sits next to the field, linked by `aria-describedby`, and says how to fix it.
- Prefer the native elements: `<button>`, `<a>`, `<dialog>`, `<details>`, `popover`, `<select>`.

## Libraries

A component library brings behavior, not identity. With shadcn/ui, Radix or similar, change at least font, radius, color, density and shadow. Their default look is already recognized as a default. Do not add a library the task did not ask for.
