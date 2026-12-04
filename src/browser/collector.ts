import type {
  CollectorOptions,
  CollectorResult,
  CustomProperty,
  ElementKind,
  ElementRecord,
  StateRule,
  StyleRecord,
} from '../schemas/raw.ts';

/**
 * In-page collector. Runs inside the reference page (via Playwright `page.evaluate`, or as the
 * standalone `scripts/collector.js` through an MCP browser).
 *
 * Constraints:
 * - Must be completely self-contained: no imports at runtime, no references to outer scope.
 *   Playwright and the MCP servers serialise the function source.
 * - Read-only with respect to the page, except for two invisible probe nodes used to resolve
 *   custom property colours, which are removed before returning.
 * - Never returns text content, asset URLs, cookies, storage or form values.
 */
export function collectPage(options?: Partial<CollectorOptions>): CollectorResult {
  const maxElements = options?.maxElements ?? 1500;
  const maxStyleRules = options?.maxStyleRules ?? 25000;
  const maxCustomProperties = options?.maxCustomProperties ?? 400;
  const externalSheets = new Map<string, string>();
  for (const sheet of options?.externalSheets ?? []) externalSheets.set(sheet.href, sheet.text);
  const MAX_WALK = 40000;

  const doc = document;
  const root = doc.documentElement;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n) : s);
  // eslint-disable-next-line no-control-regex
  const clean = (s: string, n: number): string => clip(s.replace(/[\u0000-\u001f\u007f]/g, ' '), n);
  const stripUrls = (s: string): string => s.replace(/url\((?:[^()]|\([^()]*\))*\)/gi, 'url()');
  const cleanFamily = (s: string): string =>
    clip(
      s
        .trim()
        .replace(/^["']|["']$/g, '')
        .replace(/[^\p{L}\p{N} _.'-]/gu, '')
        .trim(),
      64,
    );

  // ------------------------------------------------------------------------------------------
  // Computed style capture
  // ------------------------------------------------------------------------------------------

  // [property, default]; values equal to the default are omitted. `null` = always store.
  const PROPS: [string, string | null][] = [
    ['color', null],
    ['background-color', 'rgba(0, 0, 0, 0)'],
    ['background-image', 'none'],
    ['border-top-left-radius', '0px'],
    ['border-top-right-radius', '0px'],
    ['border-bottom-right-radius', '0px'],
    ['border-bottom-left-radius', '0px'],
    ['box-shadow', 'none'],
    ['text-shadow', 'none'],
    ['opacity', '1'],
    ['backdrop-filter', 'none'],
    ['filter', 'none'],
    ['font-family', null],
    ['font-size', null],
    ['font-weight', '400'],
    ['line-height', 'normal'],
    ['letter-spacing', 'normal'],
    ['text-transform', 'none'],
    ['font-style', 'normal'],
    ['text-decoration-line', 'none'],
    ['text-align', 'start'],
    ['padding-top', '0px'],
    ['padding-right', '0px'],
    ['padding-bottom', '0px'],
    ['padding-left', '0px'],
    ['margin-top', '0px'],
    ['margin-right', '0px'],
    ['margin-bottom', '0px'],
    ['margin-left', '0px'],
    ['row-gap', 'normal'],
    ['column-gap', 'normal'],
    ['display', null],
    ['position', 'static'],
    ['flex-direction', 'row'],
    ['flex-wrap', 'nowrap'],
    ['justify-content', 'normal'],
    ['align-items', 'normal'],
    ['grid-template-columns', 'none'],
    ['max-width', 'none'],
    ['cursor', 'auto'],
  ];
  const SIDES = ['top', 'right', 'bottom', 'left'];

  const styleIndex = new Map<string, number>();
  const styles: StyleRecord[] = [];

  function captureStyle(cs: CSSStyleDeclaration): number {
    const rec: StyleRecord = {};
    for (const [prop, def] of PROPS) {
      let v = cs.getPropertyValue(prop);
      if (def !== null && v === def) continue;
      if (prop === 'background-image') v = stripUrls(v);
      if (prop === 'font-family') v = clip(v, 200);
      rec[prop] = clip(v, 600);
    }
    for (const side of SIDES) {
      const style = cs.getPropertyValue(`border-${side}-style`);
      const width = cs.getPropertyValue(`border-${side}-width`);
      if (style !== 'none' && style !== 'hidden' && width !== '0px') {
        rec[`border-${side}-style`] = style;
        rec[`border-${side}-width`] = width;
        rec[`border-${side}-color`] = cs.getPropertyValue(`border-${side}-color`);
      }
    }
    const duration = cs.getPropertyValue('transition-duration');
    if (duration !== '' && !/^0s(, 0s)*$/.test(duration)) {
      rec['transition-property'] = clip(cs.getPropertyValue('transition-property'), 300);
      rec['transition-duration'] = clip(duration, 200);
      rec['transition-timing-function'] = clip(
        cs.getPropertyValue('transition-timing-function'),
        300,
      );
      rec['transition-delay'] = clip(cs.getPropertyValue('transition-delay'), 200);
    }
    const animation = cs.getPropertyValue('animation-name');
    if (animation !== '' && animation !== 'none') {
      rec['animation-name'] = 'present'; // names are site-controlled strings; presence is enough
      rec['animation-duration'] = clip(cs.getPropertyValue('animation-duration'), 200);
      rec['animation-timing-function'] = clip(
        cs.getPropertyValue('animation-timing-function'),
        300,
      );
    }
    const key = JSON.stringify(rec);
    let idx = styleIndex.get(key);
    if (idx === undefined) {
      idx = styles.length;
      styles.push(rec);
      styleIndex.set(key, idx);
    }
    return idx;
  }

  // ------------------------------------------------------------------------------------------
  // Element classification
  // ------------------------------------------------------------------------------------------

  const SKIP = new Set([
    'script',
    'style',
    'noscript',
    'template',
    'head',
    'meta',
    'link',
    'title',
    'br',
    'wbr',
    'source',
    'track',
    'option',
    'optgroup',
    'datalist',
    'param',
    'slot',
  ]);
  const ROLE_KINDS: Record<string, ElementKind> = {
    button: 'button',
    link: 'link',
    navigation: 'nav',
    banner: 'header',
    contentinfo: 'footer',
    main: 'main',
    dialog: 'dialog',
    alertdialog: 'dialog',
    heading: 'heading',
    textbox: 'input',
    searchbox: 'input',
    combobox: 'input',
    checkbox: 'control',
    radio: 'control',
    switch: 'control',
    slider: 'control',
    table: 'table',
    grid: 'table',
    cell: 'table-cell',
    gridcell: 'table-cell',
    columnheader: 'table-cell',
    rowheader: 'table-cell',
    list: 'list',
    listitem: 'list-item',
    tab: 'button',
    menuitem: 'link',
  };
  const TAG_KINDS: Record<string, ElementKind> = {
    button: 'button',
    textarea: 'input',
    select: 'input',
    label: 'label',
    nav: 'nav',
    header: 'header',
    footer: 'footer',
    main: 'main',
    section: 'section',
    article: 'section',
    aside: 'section',
    ul: 'list',
    ol: 'list',
    dl: 'list',
    menu: 'list',
    li: 'list-item',
    dt: 'list-item',
    dd: 'list-item',
    table: 'table',
    th: 'table-cell',
    td: 'table-cell',
    dialog: 'dialog',
    code: 'code',
    pre: 'code',
    kbd: 'code',
    samp: 'code',
    img: 'media',
    picture: 'media',
    svg: 'media',
    video: 'media',
    canvas: 'media',
    iframe: 'media',
    audio: 'media',
  };
  const BUTTON_INPUTS = new Set(['button', 'submit', 'reset', 'image']);
  const CONTROL_INPUTS = new Set(['checkbox', 'radio', 'range', 'color', 'file']);

  function classify(
    el: Element,
    tag: string,
    textLength: number,
  ): {
    kind: ElementKind;
    level?: number;
    inputType?: string;
  } | null {
    const role = (el.getAttribute('role') ?? '').trim().toLowerCase().split(/\s+/)[0] ?? '';
    if (tag === 'input') {
      const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
      if (type === 'hidden') return null;
      if (BUTTON_INPUTS.has(type)) return { kind: 'button', inputType: type };
      if (CONTROL_INPUTS.has(type)) return { kind: 'control', inputType: type };
      return { kind: 'input', inputType: clip(type, 24) };
    }
    const heading = /^h([1-6])$/.exec(tag);
    if (heading) return { kind: 'heading', level: Number(heading[1]) };
    if (role && ROLE_KINDS[role]) {
      const kind = ROLE_KINDS[role];
      if (kind === 'heading') {
        const level = Number(el.getAttribute('aria-level') ?? '2');
        return { kind, level: level >= 1 && level <= 6 ? level : 2 };
      }
      return { kind };
    }
    if (tag === 'a')
      return el.hasAttribute('href')
        ? { kind: 'link' }
        : { kind: textLength > 0 ? 'text' : 'container' };
    if (tag === 'dialog') return (el as HTMLDialogElement).open ? { kind: 'dialog' } : null;
    const byTag = TAG_KINDS[tag];
    if (byTag) return { kind: byTag };
    return { kind: textLength > 0 ? 'text' : 'container' };
  }

  const KIND_PRIORITY: Record<ElementKind, number> = {
    button: 100,
    input: 100,
    heading: 90,
    nav: 95,
    header: 95,
    footer: 95,
    dialog: 95,
    link: 80,
    table: 70,
    control: 60,
    main: 60,
    label: 50,
    code: 50,
    text: 40,
    section: 35,
    list: 30,
    'list-item': 30,
    'table-cell': 20,
    media: 15,
    container: 10,
  };

  // ------------------------------------------------------------------------------------------
  // Effective background
  // ------------------------------------------------------------------------------------------

  const csCache = new Map<Element, CSSStyleDeclaration>();
  const getCs = (el: Element): CSSStyleDeclaration => {
    let cs = csCache.get(el);
    if (!cs) {
      cs = getComputedStyle(el);
      csCache.set(el, cs);
    }
    return cs;
  };
  const isTransparent = (c: string): boolean =>
    c === '' || c === 'transparent' || /^rgba\([^)]*,\s*0\)$/.test(c) || /\/\s*0\)$/.test(c);

  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const rootScheme = getCs(root).getPropertyValue('color-scheme');
  const canvas = prefersDark && /dark/.test(rootScheme) ? 'rgb(18, 18, 18)' : 'rgb(255, 255, 255)';

  const bgCache = new Map<Element, { bg: string; image: boolean }>();
  function effectiveBackground(el: Element): { bg: string; image: boolean } {
    const cached = bgCache.get(el);
    if (cached) return cached;
    const cs = getCs(el);
    const ownImage = cs.getPropertyValue('background-image') !== 'none';
    const own = cs.getPropertyValue('background-color');
    let result: { bg: string; image: boolean };
    if (!isTransparent(own)) {
      result = { bg: own, image: ownImage };
    } else {
      const parent = el.parentElement ?? (el.getRootNode() as ShadowRoot).host;
      if (parent instanceof Element) {
        const up = effectiveBackground(parent);
        result = { bg: up.bg, image: up.image || ownImage };
      } else {
        result = { bg: canvas, image: ownImage };
      }
    }
    bgCache.set(el, result);
    return result;
  }

  // ------------------------------------------------------------------------------------------
  // DOM walk
  // ------------------------------------------------------------------------------------------

  interface Candidate {
    el: Element;
    order: number;
    score: number;
    record: Omit<ElementRecord, 'p'>;
  }

  const candidates: Candidate[] = [];
  let seen = 0;
  let visible = 0;
  const body = doc.body as Element | null;
  const stack: { el: Element; depth: number }[] = body ? [{ el: body, depth: 0 }] : [];

  while (stack.length > 0 && seen < MAX_WALK) {
    const item = stack.pop();
    if (!item) break;
    const { el, depth } = item;
    const tag = el.tagName.toLowerCase();
    if (SKIP.has(tag)) continue;
    seen++;

    // Children first (reverse so that pop() keeps document order), skipping SVG internals.
    if (tag !== 'svg' && depth < 200) {
      const kids: Element[] = [];
      const shadow = (el as HTMLElement).shadowRoot;
      if (shadow) kids.push(...Array.from(shadow.children));
      kids.push(...Array.from(el.children));
      for (let i = kids.length - 1; i >= 0; i--) {
        const kid = kids[i];
        if (kid) stack.push({ el: kid, depth: depth + 1 });
      }
    }

    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    const checker = el as Element & {
      checkVisibility?: (o: Record<string, boolean>) => boolean;
    };
    const isVisible =
      typeof checker.checkVisibility !== 'function' ||
      checker.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
        checkOpacity: true,
        checkVisibilityCSS: true,
      });
    if (!isVisible) continue;
    visible++;

    let textLength = 0;
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) textLength += (node.textContent ?? '').trim().length;
    }
    const kindInfo = classify(el, tag, textLength);
    if (!kindInfo) continue;

    const cs = getCs(el);
    const s = captureStyle(cs);
    const back = effectiveBackground(el);
    const record: Omit<ElementRecord, 'p'> = {
      t: clip(tag, 24),
      k: kindInfo.kind,
      s,
      x: Math.round(rect.left + window.scrollX),
      y: Math.round(rect.top + window.scrollY),
      w: Math.round(rect.width),
      h: Math.round(rect.height),
      d: depth,
      tl: textLength,
      c: el.childElementCount,
      bg: clip(back.bg, 120),
    };
    if (kindInfo.level !== undefined) record.l = kindInfo.level;
    if (kindInfo.inputType !== undefined) record.it = kindInfo.inputType;
    const role = el.getAttribute('role');
    if (role)
      record.r = clip(
        role
          .trim()
          .toLowerCase()
          .replace(/[^a-z-]/g, ''),
        32,
      );
    if (back.image) record.bi = 1;

    const surfaced =
      !isTransparent(cs.getPropertyValue('background-color')) ||
      cs.getPropertyValue('box-shadow') !== 'none' ||
      cs.getPropertyValue('border-top-style') !== 'none' ||
      cs.getPropertyValue('border-top-left-radius') !== '0px';
    const score =
      KIND_PRIORITY[kindInfo.kind] +
      Math.min(textLength, 200) / 20 +
      (surfaced ? 15 : 0) +
      (rect.top + window.scrollY < vh ? 5 : 0);
    candidates.push({ el, order: candidates.length, score, record });
  }

  const truncated = candidates.length > maxElements;
  const chosen = truncated
    ? [...candidates]
        .sort((a, b) => b.score - a.score || a.order - b.order)
        .slice(0, maxElements)
        .sort((a, b) => a.order - b.order)
    : candidates;

  const indexOf = new Map<Element, number>();
  chosen.forEach((c, i) => indexOf.set(c.el, i));
  if (options?.exposeElements) {
    // Isolated world only: lets acquisition address captured elements by index.
    (globalThis as unknown as Record<string, Element[]>)[options.exposeElements] = chosen.map(
      (c) => c.el,
    );
  }
  const elements: ElementRecord[] = chosen.map((c) => {
    let parent: Node | null = c.el.parentNode;
    let p = -1;
    while (parent) {
      if (parent instanceof ShadowRoot) parent = parent.host;
      const idx = indexOf.get(parent as Element);
      if (idx !== undefined) {
        p = idx;
        break;
      }
      parent = parent.parentNode;
    }
    return { ...c.record, p };
  });

  // Styles referenced by dropped candidates are pruned and re-indexed.
  const usedStyles = new Map<number, number>();
  const prunedStyles: StyleRecord[] = [];
  for (const e of elements) {
    let idx = usedStyles.get(e.s);
    if (idx === undefined) {
      idx = prunedStyles.length;
      prunedStyles.push(styles[e.s] ?? {});
      usedStyles.set(e.s, idx);
    }
    e.s = idx;
  }

  // ------------------------------------------------------------------------------------------
  // Colour resolution probes (removed before returning)
  // ------------------------------------------------------------------------------------------

  const SENTINEL = 'rgb(1, 2, 3)';
  const host = doc.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'position:absolute;left:-9999px;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;';
  const probe = doc.createElement('span');
  const blockProbe = doc.createElement('div');
  const darkHost = doc.createElement('div');
  darkHost.className = 'dark';
  darkHost.setAttribute('data-theme', 'dark');
  darkHost.setAttribute('data-mode', 'dark');
  const darkProbe = doc.createElement('span');
  darkHost.appendChild(darkProbe);
  host.appendChild(probe);
  host.appendChild(blockProbe);
  host.appendChild(darkHost);
  host.style.color = SENTINEL;
  darkHost.style.color = SENTINEL;
  root.appendChild(host);

  function resolveColor(expr: string, target: HTMLElement = probe): string | null {
    target.style.removeProperty('color');
    target.style.setProperty('color', expr);
    if (target.style.getPropertyValue('color') === '') return null; // rejected at parse time
    const c = getComputedStyle(target).getPropertyValue('color');
    target.style.removeProperty('color');
    return c === SENTINEL || c === '' ? null : c;
  }

  /** Resolve a declared value containing var() to its computed form via the block probe. */
  function resolveProperty(prop: string, value: string): string | null {
    blockProbe.style.removeProperty(prop);
    blockProbe.style.setProperty(prop, value);
    if (blockProbe.style.getPropertyValue(prop) === '') return null;
    const v = getComputedStyle(blockProbe).getPropertyValue(prop);
    blockProbe.style.removeProperty(prop);
    return v === '' ? null : v;
  }

  function resolveVarColor(name: string, raw: string, target: HTMLElement): string | null {
    const direct = resolveColor(`var(${name})`, target);
    if (direct) return direct;
    if (/^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%$/.test(raw))
      return resolveColor(`hsl(var(${name}))`, target);
    if (/^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/.test(raw)) return resolveColor(`rgb(var(${name}))`, target);
    return null;
  }

  // ------------------------------------------------------------------------------------------
  // Stylesheets
  // ------------------------------------------------------------------------------------------

  type Scope = CustomProperty['scope'];
  const SCOPE_RANK: Record<Scope, number> = {
    'class-dark': 4,
    'media-dark': 3,
    root: 2,
    'class-theme': 1,
    component: 0,
  };

  function splitSelectors(sel: string): string[] {
    const out: string[] = [];
    let depth = 0;
    let cur = '';
    for (const ch of sel) {
      if (ch === '(' || ch === '[') depth++;
      if (ch === ')' || ch === ']') depth--;
      if (ch === ',' && depth === 0) {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function classifyScope(selector: string, media: string): Scope {
    const parts = splitSelectors(selector.toLowerCase());
    const darkMedia = /prefers-color-scheme\s*:\s*dark/.test(media);
    let best: Scope = 'component';
    for (const p of parts) {
      let scope: Scope;
      if (
        /\.dark\b|\.theme-dark\b|\[data-(?:theme|mode|color-scheme|bs-theme)\s*=\s*["']?dark/.test(
          p,
        )
      ) {
        scope = 'class-dark';
      } else if (/^(?::root|html|:host|body)(?::root)*$/.test(p.replace(/\s+/g, ''))) {
        scope = darkMedia ? 'media-dark' : 'root';
      } else if (/\[data-(?:theme|mode)|\.light\b|\.theme-[a-z]/.test(p)) {
        scope = 'class-theme';
      } else {
        scope = 'component';
      }
      if (SCOPE_RANK[scope] > SCOPE_RANK[best]) best = scope;
    }
    return best;
  }

  const breakpointCounts = new Map<string, { px: number; kind: 'min' | 'max'; count: number }>();
  function recordMedia(text: string): void {
    const add = (kind: 'min' | 'max', value: string, unit: string): void => {
      const n = Number(value) * (unit === 'px' ? 1 : 16);
      if (!Number.isFinite(n) || n <= 0 || n > 10000) return;
      const px = Math.round(n * 100) / 100;
      const key = `${kind}:${px}`;
      const entry = breakpointCounts.get(key);
      if (entry) entry.count++;
      else breakpointCounts.set(key, { px, kind, count: 1 });
    };
    const lower = text.toLowerCase();
    for (const m of lower.matchAll(/\(\s*(min|max)-width\s*:\s*([\d.]+)(px|em|rem)\s*\)/g)) {
      add(m[1] === 'min' ? 'min' : 'max', m[2] ?? '', m[3] ?? 'px');
    }
    for (const m of lower.matchAll(/\(\s*width\s*(>=|>|<=|<)\s*([\d.]+)(px|em|rem)\s*\)/g)) {
      add((m[1] ?? '').startsWith('>') ? 'min' : 'max', m[2] ?? '', m[3] ?? 'px');
    }
    for (const m of lower.matchAll(/\(\s*([\d.]+)(px|em|rem)\s*(<=|<|>=|>)\s*width\s*\)/g)) {
      add((m[3] ?? '').startsWith('<') ? 'min' : 'max', m[1] ?? '', m[2] ?? 'px');
    }
  }

  const STATE_PROPS = [
    'color',
    'background-color',
    'background',
    'border-color',
    'box-shadow',
    'outline',
    'outline-color',
    'outline-width',
    'outline-style',
    'outline-offset',
    'text-decoration',
    'text-decoration-line',
    'opacity',
    'transform',
    'translate',
    'scale',
    'filter',
  ];
  const COLOR_STATE_PROPS = new Set(['color', 'background-color', 'border-color', 'outline-color']);
  const SHORTHAND_OF: Record<string, string> = {
    'outline-color': 'outline',
    'outline-width': 'outline',
    'outline-style': 'outline',
    'background-color': 'background',
    'text-decoration-line': 'text-decoration',
  };
  const STATE_RE = /:(hover|focus-visible|focus-within|focus|active|disabled)\b/g;

  const props = new Map<string, CustomProperty>();
  const stateRules = new Map<string, StateRule>();
  const fontFaces = new Map<
    string,
    { family: string; weight: string; style: string; status: string }
  >();
  let rulesScanned = 0;
  let stateRulesScanned = 0;
  let keyframes = 0;
  let sheetsTotal = 0;
  let accessible = 0;
  let inaccessible = 0;
  let recovered = 0;
  let sheetsTruncated = false;
  let mediaPrefersDark = false;
  let classDarkRules = 0;
  let mediaReducedMotion = false;

  function handleStateRule(selector: string, style: CSSStyleDeclaration): void {
    if (stateRulesScanned >= 400) return;
    for (const part of splitSelectors(selector)) {
      const states = [...part.matchAll(STATE_RE)].map((m) => m[1] ?? '');
      const state = states.find((s) => s !== 'focus-within');
      if (!state) continue;
      stateRulesScanned++;
      let base = part
        .replace(STATE_RE, '')
        .replace(/::[a-z-]+(\([^)]*\))?/g, '')
        .trim();
      if (base === '' || /[>+~]$/.test(base)) base = `${base}*`;
      let matches: Element[];
      try {
        matches = Array.from(doc.querySelectorAll(base)).slice(0, 60);
      } catch {
        continue;
      }
      const kinds = new Set<ElementKind>();
      const matched: number[] = [];
      for (const m of matches) {
        const idx = indexOf.get(m);
        const rec = idx === undefined ? undefined : elements[idx];
        if (rec && idx !== undefined) {
          kinds.add(rec.k);
          if (matched.length < 50) matched.push(idx);
        }
      }
      if (kinds.size === 0) continue;
      const declarations: Record<string, string> = {};
      for (const prop of STATE_PROPS) {
        const raw = style.getPropertyValue(prop).trim();
        if (!raw || raw === 'initial' || raw === 'unset') continue;
        const shorthand = SHORTHAND_OF[prop];
        if (shorthand && style.getPropertyValue(shorthand).trim() !== '') continue;
        let resolved: string | null = null;
        if (raw.includes('var(')) {
          resolved = COLOR_STATE_PROPS.has(prop) ? resolveColor(raw) : resolveProperty(prop, raw);
        }
        declarations[prop] = clip(stripUrls(resolved ?? raw), 240);
      }
      if (Object.keys(declarations).length === 0) continue;
      const normalizedState = (
        state === 'focus' && states.includes('focus-visible') ? 'focus-visible' : state
      ) as StateRule['state'];
      const rule: StateRule = {
        state: normalizedState,
        kinds: [...kinds].sort(),
        elements: matched,
        declarations,
      };
      const key = JSON.stringify(rule);
      if (!stateRules.has(key) && stateRules.size < 200) stateRules.set(key, rule);
    }
  }

  function walkRules(rules: CSSRuleList, media: string, parentSelector: string | null): void {
    for (const rule of Array.from(rules)) {
      if (rulesScanned >= maxStyleRules) {
        sheetsTruncated = true;
        return;
      }
      rulesScanned++;
      if (rule instanceof CSSStyleRule) {
        let selector = rule.selectorText;
        if (parentSelector !== null) {
          selector = selector.includes('&')
            ? selector.replace(/&/g, parentSelector)
            : `${parentSelector} ${selector}`;
        }
        const style = rule.style;
        if (style.length > 0 && classifyScope(selector, media) === 'class-dark') classDarkRules++;
        for (let i = 0; i < style.length; i++) {
          const name = style.item(i);
          if (!name.startsWith('--')) continue;
          if (!/^--[A-Za-z0-9_-]{1,80}$/.test(name)) continue;
          const scope = classifyScope(selector, media);
          const key = `${scope}|${name}`;
          if (!props.has(key)) {
            props.set(key, {
              name,
              value: clean(stripUrls(style.getPropertyValue(name).trim()), 240),
              scope,
            });
          }
        }
        if (/:(hover|focus|active|disabled)/.test(selector)) handleStateRule(selector, style);
        if (rule.cssRules.length > 0) walkRules(rule.cssRules, media, selector);
      } else if (rule instanceof CSSMediaRule) {
        const text = rule.conditionText || rule.media.mediaText;
        recordMedia(text);
        if (/prefers-color-scheme\s*:\s*dark/i.test(text)) mediaPrefersDark = true;
        if (/prefers-reduced-motion/i.test(text)) mediaReducedMotion = true;
        walkRules(rule.cssRules, `${media} ${text}`, parentSelector);
      } else if (rule instanceof CSSFontFaceRule) {
        const family = cleanFamily(rule.style.getPropertyValue('font-family'));
        if (family) {
          const weight = clip(rule.style.getPropertyValue('font-weight') || 'normal', 20);
          const fstyle = clip(rule.style.getPropertyValue('font-style') || 'normal', 20);
          const key = `${family}|${weight}|${fstyle}`;
          if (!fontFaces.has(key) && fontFaces.size < 100) {
            fontFaces.set(key, { family, weight, style: fstyle, status: 'declared' });
          }
        }
      } else if (rule instanceof CSSKeyframesRule) {
        keyframes++;
      } else if (rule instanceof CSSImportRule) {
        const imported = rule.styleSheet;
        if (imported) {
          sheetsTotal++;
          let importedRules: CSSRuleList | null = null;
          try {
            importedRules = imported.cssRules;
          } catch {
            // Cross-origin: parsed from the downloaded body below.
          }
          if (importedRules) {
            accessible++;
            walkRules(importedRules, media, parentSelector);
          } else if (recover(rule.href, media, parentSelector, 0)) accessible++;
          else inaccessible++;
        }
      } else if ('cssRules' in rule) {
        // @supports, @layer, @container, @scope and other grouping rules.
        const group = rule as CSSGroupingRule;
        walkRules(group.cssRules, media, parentSelector);
      }
    }
  }

  const sheets: CSSStyleSheet[] = [
    ...Array.from(doc.styleSheets),
    ...(Array.isArray(doc.adoptedStyleSheets) ? doc.adoptedStyleSheets : []),
  ];
  /** `@import` targets at the top of a stylesheet's text (resolved), with their media text. */
  function importsOf(text: string, base: string): { href: string; media: string }[] {
    const out: { href: string; media: string }[] = [];
    const re = /@import\s+(?:url\(\s*)?(["']?)([^"')\s]+)\1\s*\)?([^;]*);/gi;
    for (let m = re.exec(text); m && out.length < 20; m = re.exec(text)) {
      try {
        const media = (m[3] ?? '').replace(/\b(?:layer|supports)\([^)]*\)|\blayer\b/gi, '').trim();
        out.push({ href: new URL(m[2] ?? '', base).href, media });
      } catch {
        // Unresolvable URL: counted as unreadable by the caller.
        out.push({ href: '', media: '' });
      }
    }
    return out;
  }

  /**
   * Parse the text of a cross-origin sheet the browser already downloaded into a detached
   * constructable stylesheet (never adopted, so the page is not affected) and walk it. Its
   * `@import` rules are dropped by `replaceSync`, so they are followed through their own
   * downloaded bodies; an import that cannot be read counts as an unreadable sheet. Returns
   * `false` when the sheet itself has no downloaded body.
   */
  function recover(
    href: string | null,
    media: string,
    parentSelector: string | null,
    depth: number,
  ): boolean {
    if (!href) return false;
    const text = externalSheets.get(href);
    if (text === undefined) return false;
    let rules: CSSRuleList;
    try {
      const detached = new CSSStyleSheet();
      detached.replaceSync(text);
      rules = detached.cssRules;
    } catch {
      return false;
    }
    recovered++;
    for (const imp of importsOf(text, href)) {
      sheetsTotal++;
      const nested = imp.media ? `${media} ${imp.media}` : media;
      if (imp.media) recordMedia(imp.media);
      if (depth < 4 && recover(imp.href, nested, parentSelector, depth + 1)) accessible++;
      else inaccessible++;
    }
    walkRules(rules, media, parentSelector);
    return true;
  }

  for (const sheet of sheets) {
    sheetsTotal++;
    let rules: CSSRuleList | null = null;
    try {
      rules = sheet.cssRules;
    } catch {
      // Cross-origin: parsed from the downloaded body below.
    }
    if (rules) {
      accessible++;
      walkRules(rules, sheet.media.mediaText, null);
    } else if (recover(sheet.href, sheet.media.mediaText, null, 0)) accessible++;
    else inaccessible++;
  }

  // Custom properties: prefer theme-level scopes, then component scopes, up to the cap.
  const orderedProps = [...props.values()].sort(
    (a, b) => SCOPE_RANK[b.scope] - SCOPE_RANK[a.scope],
  );
  const themeScopes = new Set<Scope>(['root', 'media-dark', 'class-dark', 'class-theme']);
  const customProperties: CustomProperty[] = [];
  for (const p of orderedProps) {
    if (customProperties.length >= maxCustomProperties) break;
    if (p.scope === 'component' && customProperties.length >= maxCustomProperties / 2) continue;
    const entry: CustomProperty = { ...p };
    // A scope can only be resolved when it is the one currently in effect: root values in the
    // light rendering, prefers-color-scheme values in the dark rendering, class themes via probe.
    const resolvable =
      themeScopes.has(p.scope) &&
      (p.scope === 'class-dark' ||
        (p.scope === 'media-dark' ? prefersDark : !prefersDark || p.scope === 'class-theme'));
    if (resolvable) {
      const target = p.scope === 'class-dark' ? darkProbe : probe;
      const color = resolveVarColor(p.name, p.value, target);
      if (color) entry.color = clip(color, 120);
    }
    customProperties.push(entry);
  }

  for (const face of Array.from(doc.fonts)) {
    const family = cleanFamily(face.family);
    if (!family) continue;
    const key = `${family}|${face.weight}|${face.style}`;
    const existing = fontFaces.get(key);
    if (existing) existing.status = face.status;
    else if (fontFaces.size < 100)
      fontFaces.set(key, {
        family,
        weight: clip(face.weight, 20),
        style: clip(face.style, 20),
        status: face.status,
      });
  }

  const themeColorMeta =
    doc.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? '';
  const themeColor = themeColorMeta ? (resolveColor(clip(themeColorMeta, 100)) ?? '') : '';
  host.remove();

  return {
    collectorVersion: 1,
    url: clip(location.href, 2048),
    colorScheme: prefersDark ? 'dark' : 'light',
    viewport: { width: vw, height: vh, devicePixelRatio: window.devicePixelRatio },
    document: {
      scrollWidth: root.scrollWidth,
      scrollHeight: Math.max(root.scrollHeight, body ? body.scrollHeight : 0),
      rootFontSize: parseFloat(getCs(root).getPropertyValue('font-size')) || 16,
      lang: clip((root.getAttribute('lang') ?? '').replace(/[^A-Za-z0-9-]/g, ''), 35),
      colorSchemeMeta: clip(
        (doc.querySelector('meta[name="color-scheme"]')?.getAttribute('content') ?? '').replace(
          /[^a-z ]/gi,
          '',
        ),
        60,
      ),
      themeColor: clip(themeColor, 120),
      rootColorScheme: clip(rootScheme.replace(/[^a-z ]/gi, ''), 60),
    },
    styles: prunedStyles,
    elements,
    totals: { seen, visible, captured: elements.length, truncated },
    stylesheets: {
      total: sheetsTotal,
      accessible,
      inaccessible,
      recovered,
      rulesScanned,
      truncated: sheetsTruncated,
      prefersDark: mediaPrefersDark,
      classDarkRules,
      prefersReducedMotion: mediaReducedMotion,
      keyframes,
    },
    breakpoints: [...breakpointCounts.values()].sort((a, b) => a.px - b.px).slice(0, 200),
    customProperties,
    fontFaces: [...fontFaces.values()],
    stateRules: [...stateRules.values()],
  };
}
