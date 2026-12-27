---
name: web-design
description: Visual direction for modern, professional web interfaces without the generic look of an AI-generated page. Use before creating or redesigning a page, a component, a landing page, a dashboard, a store or any screen in HTML and CSS, React, Vue or similar, even when the task only says "build the front end".
---

# Web design

An interface looks generic when nobody decided anything: it uses the average of everything that has been done before. The job here is to decide, starting from the subject, before writing code.

## 1. Find out what is already decided

In this order, and whatever comes first wins:

1. the operator's request and the visual direction in the scope;
2. the brand in the assets (colors, fonts, logo, voice);
3. what the project already has: tokens, components, interface library.

In an existing project, follow its system. A new screen that looks like another product is a defect, even if it is beautiful.

With no direction at all, decide yourself and record the decision in the task note.

## 2. Write the direction in five lines

Before the code, in your answer or in the task note:

- **Who uses it and what for.** One person, one situation. "Someone building a PC who compares three graphics cards on their phone", not "users".
- **Reference from the subject.** Which world do the shapes come from? A parts store: spec sheet, workbench label, batch code. A clinic: patient chart, window light. "Modern and clean" does not count.
- **Typography.** One or two families, with the role of each and the reason.
- **Color.** Background, text, one action color and the status ones, in exact values.
- **The element people will remember.** Only one. The rest of the screen stays quiet so it can stand out.

Then do the swap test: if the same direction would suit a bank, a gym and a recipe app, it is still generic. Redo the weakest line.

## 3. Define the tokens before the components

Color, type, space, radius, shadow and duration become CSS variables (or the Tailwind theme) in a single place. Components have no loose values. See `references/foundations.md` for ready-made scales, light and dark themes and states.

## 4. Build from the content

- Start with the most used screen and real or plausible content: long names, five-digit prices, a product without a photo, an empty list, 200 items.
- The layout comes from the relationship between the pieces of information. Comparing calls for aligned columns; choosing calls for large images; following progress calls for a timeline. A grid of identical cards is the right answer only when the items really carry the same weight.
- Build every state: empty, loading, error, success, disabled, focus, text that does not fit.
- A button says what happens: "Add to cart", "Save address". The name of the action is the same from the start to the end of the flow.
- Interface text is design. Write what the person needs to know; cut what only praises the product.

## 5. Avoid the tells of a generated page

Read `references/ai-tells.md` before settling the direction and again before delivering. The ones that give it away most:

- a purple-blue gradient in the background, the title or the button, when it is not the brand's;
- a badge or short phrase in spaced capitals above every title;
- three identical cards with an icon, a title and two lines;
- everything centered, with the same radius, the same shadow and the same spacing;
- one word of the title in another color;
- an emoji or generic icon in place of an image of the subject;
- made-up testimonials, numbers and logos.

One tell on its own may be a choice. Three together are a lack of choice.

## 6. Check with your eyes

Code does not show whether the screen turned out well. Open it at 375, 768 and 1440 px with the `web-review` skill, look at the images and fix. Repeat until there is nothing left to fix. Then remove one ornament: there is almost always one too many.

## Ready when

- The five lines of the direction show on the screen, not only in the note.
- The tokens are in a single place.
- Every state exists and has been seen.
- It works at 375 px, with the keyboard alone and with reduced motion.
- Contrast of at least 4.5:1 for text and 3:1 for large text and controls.
- Nothing made up passes for real: sample data is identified as sample data.

For animation, use the `web-motion` skill.
