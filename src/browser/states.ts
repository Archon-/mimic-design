import type { CDPSession } from 'playwright';
import type { CollectorResult, ElementKind, StateRule } from '../schemas/raw.ts';

/**
 * Opt-in interaction-state probing (`--probe-states`).
 *
 * Pseudo-classes are forced on captured elements with the DevTools `CSS.forcePseudoState`
 * command, the same mechanism as the DevTools ":hov" panel. It changes which selectors match and
 * nothing else: no mouse, focus, keyboard or pointer events are dispatched, so page scripts never
 * learn about it, nothing is clicked, typed or submitted, and every forced state is cleared again
 * before the next capture. Only computed style values that changed are recorded.
 */

/** Kinds worth probing. Button-like links are captured as `link` and probed as such. */
const PROBE_KINDS = new Set<ElementKind>(['button', 'link', 'input']);
/** Distinct (kind, computed style) pairs probed per capture. */
export const MAX_PROBE_TARGETS = 24;
/** Longest wait for transitions to finish after forcing a state. */
const MAX_TRANSITION_WAIT_MS = 1000;
/** Total time spent waiting for transitions per capture; later targets are skipped. */
export const PROBE_BUDGET_MS = 20_000;

/** Computed longhands compared before and after; keys are reported under the value's name. */
const PROBE_PROPERTIES: Record<string, string> = {
  color: 'color',
  'background-color': 'background-color',
  'background-image': 'background-image',
  'border-top-color': 'border-color',
  'box-shadow': 'box-shadow',
  'outline-color': 'outline-color',
  'outline-style': 'outline-style',
  'outline-width': 'outline-width',
  'outline-offset': 'outline-offset',
  'text-decoration-line': 'text-decoration-line',
  opacity: 'opacity',
  transform: 'transform',
  translate: 'translate',
  scale: 'scale',
  filter: 'filter',
};
const OUTLINE = ['outline-color', 'outline-style', 'outline-width', 'outline-offset'];

type ProbedState = 'hover' | 'focus-visible' | 'active';

/**
 * What is forced for each reported state, and which measurement it is compared against.
 * Keyboard focus matches both `:focus` and `:focus-visible`; a pressed element is also hovered,
 * so `active` is reported as the difference from the hover state.
 */
const STATES: { state: ProbedState; force: string[]; baseline: 'rest' | 'hover' }[] = [
  { state: 'hover', force: ['hover'], baseline: 'rest' },
  { state: 'focus-visible', force: ['focus', 'focus-visible'], baseline: 'rest' },
  { state: 'active', force: ['hover', 'active'], baseline: 'hover' },
];

export type ComputedValues = Record<string, string>;

/** One element per (kind, computed style) pair, in document order, up to the cap. */
export function pickProbeTargets(data: CollectorResult, max = MAX_PROBE_TARGETS): number[] {
  const seen = new Set<string>();
  const picked: number[] = [];
  data.elements.forEach((el, index) => {
    if (picked.length >= max || !PROBE_KINDS.has(el.k)) return;
    const key = `${el.k}|${el.s}`;
    if (seen.has(key)) return;
    seen.add(key);
    picked.push(index);
  });
  return picked;
}

/** Changed values, named like stylesheet declarations; outline noise is dropped when none. */
export function diffComputed(
  before: ComputedValues,
  after: ComputedValues,
): Record<string, string> {
  const changed: Record<string, string> = {};
  for (const [longhand, name] of Object.entries(PROBE_PROPERTIES)) {
    const a = after[longhand];
    if (a === undefined || a === before[longhand]) continue;
    changed[name] = a.replace(/url\((?:[^()]|\([^()]*\))*\)/gi, 'url()').slice(0, 240);
  }
  if (!OUTLINE.some((p) => p in changed)) return changed;
  const rest = Object.fromEntries(Object.entries(changed).filter(([k]) => !OUTLINE.includes(k)));
  if (after['outline-style'] === 'none') return rest;
  // Report the whole outline once any part of it changes (its width defaults to 3px).
  for (const p of OUTLINE) {
    const v = after[p];
    if (v !== undefined) rest[p] = v;
  }
  return rest;
}

/** Longest `transition-duration + transition-delay` among the targets, in ms (capped). */
export function transitionWaitMs(values: ComputedValues[]): number {
  const times = (s: string | undefined): number[] =>
    (s ?? '').split(',').map((t) => {
      const m = /^\s*(-?[\d.]+)(ms|s)\s*$/.exec(t);
      if (!m) return 0;
      return Number(m[1]) * (m[2] === 's' ? 1000 : 1);
    });
  let longest = 0;
  for (const v of values) {
    const durations = times(v['transition-duration']);
    const delays = times(v['transition-delay']);
    durations.forEach((d, i) => {
      longest = Math.max(longest, d + Math.max(0, delays[i % Math.max(1, delays.length)] ?? 0));
    });
  }
  return Math.min(MAX_TRANSITION_WAIT_MS, Math.ceil(longest)) + 50;
}

const WANTED = new Set([
  ...Object.keys(PROBE_PROPERTIES),
  'transition-duration',
  'transition-delay',
]);

async function computed(cdp: CDPSession, nodeId: number): Promise<ComputedValues> {
  const { computedStyle } = await cdp.send('CSS.getComputedStyleForNode', { nodeId });
  const out: ComputedValues = {};
  for (const { name, value } of computedStyle) if (WANTED.has(name)) out[name] = value;
  return out;
}

async function force(cdp: CDPSession, nodeId: number, classes: string[]): Promise<void> {
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: classes });
}

/**
 * Probe the elements the collector exposed on `globalThis.__mimicDesignProbe` in the isolated
 * world `contextId`. Returns state rules with `source: 'probed'` that reference the probed
 * elements by capture index, and how many targets were skipped for the time budget.
 *
 * Targets are forced and measured one at a time, so a rule like `.a:hover + .b` is never
 * recorded as a change of `.b`'s own state. The transition wait is read after forcing, because a
 * state can declare its own `transition` (or delay).
 */
export async function probeStates(
  cdp: CDPSession,
  contextId: number,
  data: CollectorResult,
  budgetMs = PROBE_BUDGET_MS,
): Promise<{ rules: StateRule[]; skipped: number }> {
  const indices = pickProbeTargets(data);
  if (indices.length === 0) return { rules: [], skipped: 0 };

  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  await cdp.send('DOM.getDocument', { depth: 0 });

  const targets: { index: number; nodeId: number }[] = [];
  for (const index of indices) {
    const { result } = await cdp.send('Runtime.evaluate', {
      expression: `globalThis.__mimicDesignProbe?.[${index}]`,
      contextId,
      returnByValue: false,
    });
    if (!result.objectId) continue;
    const { nodeId } = await cdp.send('DOM.requestNode', { objectId: result.objectId });
    if (nodeId) targets.push({ index, nodeId });
  }

  const rules: StateRule[] = [];
  let waited = 0;
  let skipped = 0;
  try {
    for (const { index, nodeId } of targets) {
      const el = data.elements[index];
      if (!el) continue;
      if (waited >= budgetMs) {
        skipped++;
        continue;
      }
      const rest = await computed(cdp, nodeId);
      const measured: Partial<Record<'rest' | 'hover', ComputedValues>> = { rest };
      for (const { state, force: classes, baseline } of STATES) {
        await force(cdp, nodeId, classes);
        const forced = await computed(cdp, nodeId);
        const wait = transitionWaitMs([rest, forced]);
        await new Promise((done) => setTimeout(done, wait));
        waited += wait;
        const after = await computed(cdp, nodeId);
        await force(cdp, nodeId, []);
        if (state === 'hover') measured.hover = after;
        const declarations = diffComputed(measured[baseline] ?? rest, after);
        if (Object.keys(declarations).length === 0) continue;
        rules.push({ state, kinds: [el.k], elements: [index], declarations, source: 'probed' });
      }
    }
  } finally {
    for (const { nodeId } of targets) await force(cdp, nodeId, []).catch(() => undefined);
    await cdp.send('CSS.disable').catch(() => undefined);
    await cdp.send('DOM.disable').catch(() => undefined);
  }
  return { rules, skipped };
}
