# Recipes

Variables used below:

```css
:root {
  --settle: cubic-bezier(0.2, 0, 0, 1);   /* arrives fast and settles */
  --leave: cubic-bezier(0.4, 0, 1, 1);    /* for what goes away */
  --spring: linear(0, 0.35 9%, 0.86 21%, 1.03 31%, 1.06 38%, 1.01 58%, 1);
}
```

Check browser support when the recipe uses `@supports`: without the feature, the screen works the same, without the animation.

## Dialog and menu: entering and leaving with CSS alone

```css
dialog, [popover] {
  opacity: 0;
  transition: opacity 160ms var(--leave), translate 160ms var(--leave),
    display 160ms allow-discrete, overlay 160ms allow-discrete;
}
dialog[open], [popover]:popover-open {
  opacity: 1;
  transition-duration: 260ms;
  transition-timing-function: var(--settle);
}
@starting-style {
  dialog[open], [popover]:popover-open { opacity: 0; }
}
@media (prefers-reduced-motion: no-preference) {
  dialog:not([open]), [popover]:not(:popover-open) { translate: 0 8px; }
  @starting-style { dialog[open], [popover]:popover-open { translate: 0 12px; } }
}
```

A menu opens from the button that called it: use `transform-origin` on the button's side.

## Automatic height

```css
.accordion { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 240ms var(--settle); }
.accordion[data-open] { grid-template-rows: 1fr; }
.accordion > div { overflow: hidden; min-height: 0; }
```

It redoes the layout, so it suits small blocks. Closed content needs `inert` or `hidden="until-found"` to leave the keyboard order.

## Transition between pages (site with several pages)

```css
@media (prefers-reduced-motion: no-preference) {
  @view-transition { navigation: auto; }
  ::view-transition-old(root) { animation-duration: 120ms; }
  ::view-transition-new(root) { animation-duration: 220ms; }
}
```

## The card becomes the product page

The same name on both ends, and unique on each screen. Give the name only to the clicked item.

```js
async function openProduct(card, changeScreen) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!document.startViewTransition || reduced) return changeScreen();
  const photo = card.querySelector("img");
  photo.style.viewTransitionName = "product";
  // changeScreen must give the same name to the large photo and finish updating the DOM.
  const t = document.startViewTransition(async () => {
    photo.style.viewTransitionName = "";
    await changeScreen();
  });
  await t.finished;
}
```

In React with Motion, the equivalent is the same `layoutId` on both ends.

## List that rearranges itself (filter, sorting)

Measures before, changes, measures after and animates the difference. It can be interrupted.

```js
function rearrange(list, change) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  const before = new Map([...list.children].map((el) => [el, el.getBoundingClientRect()]));
  change();
  for (const el of list.children) {
    const a = before.get(el);
    const b = el.getBoundingClientRect();
    if (!a) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
    } else if (a.x !== b.x || a.y !== b.y) {
      el.getAnimations().forEach((x) => x.cancel());
      el.animate([{ translate: `${a.x - b.x}px ${a.y - b.y}px` }, { translate: "0 0" }], { duration: 300, easing: "cubic-bezier(0.2, 0, 0, 1)" });
    }
  }
}
```

## Scroll-linked, without JavaScript

Use it to show progress or to explain something in parts, not to make every block appear.

```css
@supports (animation-timeline: scroll()) {
  @media (prefers-reduced-motion: no-preference) {
    .progress { transform-origin: left; animation: fill linear both; animation-timeline: scroll(root); }
    @keyframes fill { from { scale: 0 1; } to { scale: 1 1; } }

    .step { animation: light-up linear both; animation-timeline: view(); animation-range: cover 30% cover 50%; }
    @keyframes light-up { from { color: var(--text-2); } to { color: var(--text); } }
  }
}
```

## Item that goes to the cart

The counter changes right away; the flight is only the explanation. The text in `aria-live` serves those who cannot see it.

```js
function flyTo(photo, cart) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const from = photo.getBoundingClientRect();
  const to = cart.getBoundingClientRect();
  const copy = photo.cloneNode();
  Object.assign(copy.style, { position: "fixed", left: `${from.x}px`, top: `${from.y}px`, width: `${from.width}px`, height: `${from.height}px`, margin: 0, zIndex: 50, pointerEvents: "none" });
  copy.alt = "";
  document.body.append(copy);
  const x = to.x + to.width / 2 - (from.x + from.width / 2);
  const y = to.y + to.height / 2 - (from.y + from.height / 2);
  copy.animate([
    { transform: "none", opacity: 1 },
    { transform: `translate(${x * 0.6}px, ${y * 0.9}px) scale(0.45)`, opacity: 1, offset: 0.6 },
    { transform: `translate(${x}px, ${y}px) scale(0.08)`, opacity: 0.4 },
  ], { duration: 520, easing: "cubic-bezier(0.3, 0, 0.2, 1)" }).finished.finally(() => copy.remove());
}
```

## Number that changes

```css
@property --n { syntax: "<integer>"; inherits: false; initial-value: 0; }
.number { counter-reset: n var(--n); transition: --n 700ms var(--settle); font-variant-numeric: tabular-nums; }
.number::after { content: counter(n); }
```

Screen readers do not read the counter well: put the final value in visually hidden text and `aria-hidden="true"` on the animated one. Prices and balances change right away, without counting.

## Loading

- Up to about 300 ms, show nothing: an indicator that flickers feels slower.
- After that, the shape of the content to come (same heights, so nothing jumps), with a discreet pulse of opacity.
- A waiting button keeps its width and changes its text: "Saving".

```css
.skeleton { background: color-mix(in oklch, var(--text) 8%, transparent); border-radius: 6px; }
@media (prefers-reduced-motion: no-preference) {
  .skeleton { animation: pulse 1.4s ease-in-out 300ms infinite alternate; }
  @keyframes pulse { to { opacity: 0.45; } }
}
```

## Stroke that draws itself

```css
.stroke { stroke-dasharray: 1; stroke-dashoffset: 0; } /* in the SVG: pathLength="1" */
@media (prefers-reduced-motion: no-preference) {
  .stroke { animation: draw 900ms var(--settle) backwards; }
  @keyframes draw { from { stroke-dashoffset: 1; } }
}
```
