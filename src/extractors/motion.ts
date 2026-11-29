import type { Analysis } from '../schemas/analysis.ts';
import type { Capture } from '../schemas/raw.ts';
import { sanitizeText } from '../utils/sanitize.ts';
import { Counter } from '../utils/stats.ts';
import {
  normalizeEasing,
  parseTimeList,
  splitTopLevel,
  type NormalizedEasing,
} from '../utils/units.ts';
import { get, type StyledElement } from './context.ts';

/** Expand CSS list semantics: shorter lists repeat to match the property list length. */
function at<T>(list: T[], i: number): T | undefined {
  return list.length === 0 ? undefined : list[i % list.length];
}

export function extractMotion(elements: StyledElement[], captures: Capture[]): Analysis['motion'] {
  const durations = new Counter<number>();
  const delays = new Counter<number>();
  const easings = new Map<string, { easing: NormalizedEasing; count: number }>();
  const properties = new Counter<string>();
  const pairs = new Counter<string>();
  let animated = 0;

  const addEasing = (value: string): void => {
    const easing = normalizeEasing(value);
    const entry = easings.get(easing.css) ?? { easing, count: 0 };
    entry.count++;
    easings.set(easing.css, entry);
  };

  for (const e of elements) {
    const duration = e.style['transition-duration'];
    if (duration) {
      const props = splitTopLevel(get(e, 'transition-property'));
      const durs = parseTimeList(duration);
      const dels = parseTimeList(get(e, 'transition-delay'));
      const eases = splitTopLevel(get(e, 'transition-timing-function'));
      props.forEach((prop, i) => {
        const d = at(durs, i) ?? 0;
        if (d <= 0) return;
        durations.add(d);
        properties.add(sanitizeText(prop, 40));
        const delay = at(dels, i) ?? 0;
        if (delay > 0) delays.add(delay);
        const ease = at(eases, i);
        if (ease) {
          addEasing(ease);
          pairs.add(`${d}|${normalizeEasing(ease).css}`);
        }
      });
    }
    if (e.style['animation-name']) {
      animated++;
      for (const d of parseTimeList(get(e, 'animation-duration'))) if (d > 0) durations.add(d);
      for (const ease of splitTopLevel(get(e, 'animation-timing-function'))) addEasing(ease);
    }
  }

  return {
    durations: durations
      .top(8, 'count')
      .map((t) => ({ ms: t.key, count: t.count }))
      .sort((a, b) => a.ms - b.ms),
    delays: delays.top(4, 'count').map((t) => ({ ms: t.key, count: t.count })),
    easings: [...easings.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
      .map(({ easing, count }) => ({
        css: sanitizeText(easing.css, 120),
        keyword: easing.keyword,
        cubicBezier: easing.cubicBezier,
        count,
      })),
    properties: properties.top(8, 'count').map((t) => ({ value: t.key, count: t.count })),
    transitions: pairs.top(5, 'count').map((t) => {
      const [ms = '0', css = 'ease'] = t.key.split('|');
      return { ms: Number(ms), easing: sanitizeText(css, 120), count: t.count };
    }),
    animatedElements: animated,
    keyframes: Math.max(0, ...captures.map((c) => c.data.stylesheets.keyframes)),
    reducedMotionSupport: captures.some((c) => c.data.stylesheets.prefersReducedMotion),
  };
}
