---
name: web-motion
description: Purposeful, fluid and accessible animations and transitions for the web. Use when creating or reviewing an entrance animation, a transition between pages or states, a scroll-linked effect, a microinteraction, loading, dragging, or when the request asks for a lively, modern or dynamic interface, or for animations in CSS, View Transitions, Web Animations API, Motion (Framer Motion) or GSAP.
---

# Web motion

Good motion answers a question: where did this come from, what changed, where did it go, is it still working? If the animation answers none of them, cut it.

## Choose where to spend

Per screen, at most:

- **one moment** people will remember, tied to the subject (the part that clicks into place, the route that draws itself, the number that reaches its value);
- small **responses** to the person's actions: press, open, add, remove, finish;
- **continuity** between states: the card that becomes the product page, the list that rearranges itself.

The rest stays still. Fading in from below in every section does not count as a moment: it is the default of a generated page and it delays reading.

## Timing and curve

| Use | Duration | Curve |
|---|---|---|
| Response to touch, focus, color | 80 to 140 ms | `ease-out` |
| Menu, tooltip, notice | 150 to 220 ms | `cubic-bezier(0.2, 0, 0, 1)` |
| Dialog, panel, page change | 240 to 380 ms | `cubic-bezier(0.2, 0, 0, 1)` |
| Main moment | 500 to 1200 ms | designed for it |

- An exit lasts about 60% of the entrance and uses a curve that accelerates.
- The greater the distance or the element, the more time. Everything with the same duration looks mechanical.
- In a sequence, 20 to 50 ms between items and about 6 items at most; the others come in together.
- A spring (`linear()` or the library) for what the person drags or pushes. No bounce on errors, prices or payment.
- A screen used all day calls for less motion than a page visited once.

## Technical rules

1. Animate `transform`, `translate`, `scale`, `rotate`, `opacity`, `clip-path` and, with care, `filter`. Width, height, `top` and `margin` redo the layout on every frame.
2. The content exists without the animation. Never leave text at `opacity: 0` waiting for JavaScript: if the script fails, the page is empty. Put the initial state inside the animation itself or under `@supports`.
3. The person can interrupt. Clicking halfway reverses from where it is, without waiting for the end or jumping.
4. Prefer the platform: CSS transitions, `@starting-style`, View Transitions, scroll-linked animation and the Web Animations API, in this order. A library only when it is already in the project or when something is really missing (an interruptible spring, a long timeline, a gesture).
5. `will-change` only on the element that is about to move and only while it moves.
6. A looping animation stops when it leaves the screen, and nothing flashes more than three times per second. Automatic motion longer than 5 seconds needs a pause button.

## Reduced motion

It is part of the delivery, not an extra. Replace displacement, scale and parallax with a short change of opacity or with nothing, and keep the information: if the motion said "it was added", a text has to say it.

```css
@media (prefers-reduced-motion: no-preference) {
  /* every displacement lives in here */
}
```

In JavaScript, check `matchMedia("(prefers-reduced-motion: reduce)")` before animating.

## Recipes

`references/recipes.md` has ready-made code for: opening and closing dialogs and menus, automatic height, transitions between pages, an element that travels from one screen to another, a list that rearranges itself, scroll-linked progress, an item that goes to the cart, a number that changes, loading and a stroke that draws itself. Read only the recipe you are going to use and adapt timing and shape to the visual direction.

## Before delivering

- Use the screen ten times in a row. Whatever became tiring, shorten or cut.
- Watch it in slow motion (10% in the browser's Animations panel): does anything jump, flicker or get cut off?
- Check it with reduced motion, with the processor throttled 4 times and with the keyboard alone.
- Focus goes to the right place after opening and after closing.
