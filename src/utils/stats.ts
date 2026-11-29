/** Frequency counting and clustering helpers. */

export interface Tally<K> {
  key: K;
  count: number;
  weight: number;
}

/** Weighted counter that preserves first-seen order for deterministic tie-breaking. */
export class Counter<K> {
  readonly #map = new Map<K, { count: number; weight: number }>();

  add(key: K, weight = 1, count = 1): void {
    const entry = this.#map.get(key);
    if (entry) {
      entry.count += count;
      entry.weight += weight;
    } else {
      this.#map.set(key, { count, weight });
    }
  }

  get size(): number {
    return this.#map.size;
  }

  get totalCount(): number {
    let n = 0;
    for (const v of this.#map.values()) n += v.count;
    return n;
  }

  get totalWeight(): number {
    let n = 0;
    for (const v of this.#map.values()) n += v.weight;
    return n;
  }

  get(key: K): Tally<K> | undefined {
    const v = this.#map.get(key);
    return v ? { key, ...v } : undefined;
  }

  /** Entries sorted by weight, then count, then first-seen order. */
  sorted(by: 'weight' | 'count' = 'weight'): Tally<K>[] {
    const entries = [...this.#map.entries()].map(([key, v], index) => ({ key, ...v, index }));
    entries.sort((a, b) => {
      const primary = by === 'weight' ? b.weight - a.weight : b.count - a.count;
      if (primary !== 0) return primary;
      const secondary = by === 'weight' ? b.count - a.count : b.weight - a.weight;
      if (secondary !== 0) return secondary;
      return a.index - b.index;
    });
    return entries.map(({ key, count, weight }) => ({ key, count, weight }));
  }

  top(n: number, by: 'weight' | 'count' = 'weight'): Tally<K>[] {
    return this.sorted(by).slice(0, n);
  }
}

export interface WeightedValue {
  value: number;
  count: number;
  weight: number;
}

/**
 * Merge numeric values that are within `absTolerance` or `relTolerance` of the cluster's
 * representative. The representative is the heaviest member. Output is sorted ascending.
 */
export function clusterNumbers(
  values: WeightedValue[],
  absTolerance: number,
  relTolerance = 0,
): (WeightedValue & { members: number[] })[] {
  const byWeight = [...values].sort((a, b) => b.weight - a.weight || a.value - b.value);
  const clusters: (WeightedValue & { members: number[] })[] = [];
  for (const v of byWeight) {
    const target = clusters.find((c) => {
      const tol = Math.max(absTolerance, Math.abs(c.value) * relTolerance);
      return Math.abs(c.value - v.value) <= tol;
    });
    if (target) {
      target.count += v.count;
      target.weight += v.weight;
      target.members.push(v.value);
    } else {
      clusters.push({ ...v, members: [v.value] });
    }
  }
  return clusters.sort((a, b) => a.value - b.value);
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] ?? null) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

/** Share of `part` in `total`, rounded to 3 decimals; 0 when total is 0. */
export function share(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 1000) / 1000 : 0;
}
