# Motion and interactions

## What is measured

- `transition-property`, `transition-duration`, `transition-delay` and
  `transition-timing-function` of analysed elements, expanded per property (CSS list semantics).
- Easing keywords normalised to `cubic-bezier()` (`ease-out` → `cubic-bezier(0, 0, 0.58, 1)`);
  custom curves kept; `steps()` and `linear()` kept as written.
- The most common duration + easing pairs actually used together.
- Elements with a running CSS animation, the number of `@keyframes` rules (names are not
  recorded), and whether `prefers-reduced-motion` styles exist.
- Interaction-state declarations from stylesheets (see components.md).

Screenshots are taken with animations disabled. JavaScript-driven motion (scroll effects, GSAP,
Framer Motion, View Transitions) is not measured; describe it only if the user supplies a
recording or you can see its end state.

## Interpreting

| Measured                                          | Reading                        |
| ------------------------------------------------- | ------------------------------ |
| 100–200 ms, ease-out / strong deceleration curves | snappy, responsive UI feedback |
| 250–400 ms, ease / ease-in-out                    | calm, deliberate transitions   |
| ≥ 500 ms or many keyframes                        | expressive, showcase motion    |
| no transitions                                    | static, instant state changes  |

Tokens: `duration.*` (`fast`, `normal`, `slow`, … in ascending order) and `easing.*` (`out`,
`in-out`, `default`, `curve-1`, …) in tokens.json; `--duration-*` and `--ease-*` in tokens.css.

Always recommend honouring `prefers-reduced-motion`, even if the reference does not.
