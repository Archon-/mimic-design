import type {
  Capture,
  CollectorResult,
  ElementKind,
  ElementRecord,
  RawCapture,
} from '../../src/schemas/raw.ts';

export interface FakeElement {
  k?: ElementKind;
  t?: string;
  l?: number;
  style?: Record<string, string>;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  tl?: number;
  c?: number;
  p?: number;
  bg?: string;
  bi?: 1;
}

/** Build a collector result from compact element descriptions (styles are deduplicated). */
export function fakeCollector(
  elements: FakeElement[],
  overrides: Partial<CollectorResult> = {},
): CollectorResult {
  const styles: Record<string, string>[] = [];
  const index = new Map<string, number>();
  const records: ElementRecord[] = elements.map((e, i) => {
    const style = {
      color: 'rgb(0, 0, 0)',
      'font-family': 'Arial, sans-serif',
      'font-size': '16px',
      display: 'block',
      ...e.style,
    };
    const key = JSON.stringify(style);
    let s = index.get(key);
    if (s === undefined) {
      s = styles.length;
      styles.push(style);
      index.set(key, s);
    }
    const rec: ElementRecord = {
      t: e.t ?? 'div',
      k: e.k ?? 'container',
      s,
      x: e.x ?? 0,
      y: e.y ?? i * 10,
      w: e.w ?? 100,
      h: e.h ?? 20,
      d: 1,
      tl: e.tl ?? 0,
      c: e.c ?? 0,
      p: e.p ?? (i === 0 ? -1 : 0),
      bg: e.bg ?? 'rgb(255, 255, 255)',
    };
    if (e.l !== undefined) rec.l = e.l;
    if (e.bi) rec.bi = 1;
    return rec;
  });
  return {
    collectorVersion: 1,
    url: 'http://127.0.0.1:1/',
    colorScheme: 'light',
    viewport: { width: 1440, height: 900, devicePixelRatio: 1 },
    document: {
      scrollWidth: 1440,
      scrollHeight: 2000,
      rootFontSize: 16,
      lang: 'en',
      colorSchemeMeta: '',
      themeColor: '',
      rootColorScheme: 'normal',
    },
    styles,
    elements: records,
    totals: {
      seen: records.length,
      visible: records.length,
      captured: records.length,
      truncated: false,
    },
    stylesheets: {
      total: 1,
      accessible: 1,
      inaccessible: 0,
      recovered: 0,
      rulesScanned: 10,
      truncated: false,
      prefersDark: false,
      classDarkRules: 0,
      prefersReducedMotion: false,
      keyframes: 0,
    },
    breakpoints: [],
    customProperties: [],
    fontFaces: [],
    stateRules: [],
    ...overrides,
  };
}

export function fakeCapture(
  elements: FakeElement[],
  overrides: Partial<CollectorResult> = {},
  viewport = 'desktop',
): Capture {
  const data = fakeCollector(elements, overrides);
  return {
    viewport: {
      name: viewport,
      width: data.viewport.width,
      height: data.viewport.height,
      isMobile: false,
    },
    colorScheme: data.colorScheme,
    screenshot: null,
    data,
  };
}

export function fakeRaw(captures: Capture[]): RawCapture {
  return {
    schemaVersion: '1.0.0',
    acquisition: 'playwright',
    createdAt: '2026-01-01T00:00:00.000Z',
    pages: [
      {
        requestedUrl: 'http://127.0.0.1:1/',
        finalUrl: 'http://127.0.0.1:1/',
        status: 200,
        captures,
      },
    ],
    blockedRequests: 0,
    warnings: [],
  };
}

/** A small but complete page: body, headings, paragraphs, buttons, cards. */
export function samplePage(): FakeElement[] {
  const text = {
    color: 'rgb(15, 23, 42)',
    'font-family': 'Inter, sans-serif',
    'line-height': '24px',
  };
  return [
    {
      t: 'body',
      k: 'container',
      w: 1440,
      h: 2000,
      style: { 'background-color': 'rgb(255, 255, 255)', ...text },
      c: 8,
    },
    {
      t: 'h1',
      k: 'heading',
      l: 1,
      tl: 30,
      style: {
        ...text,
        'font-size': '48px',
        'font-weight': '700',
        'line-height': '52.8px',
        'letter-spacing': '-0.96px',
      },
    },
    {
      t: 'h2',
      k: 'heading',
      l: 2,
      tl: 20,
      style: { ...text, 'font-size': '32px', 'font-weight': '700', 'line-height': '38.4px' },
    },
    { t: 'p', k: 'text', tl: 200, style: { ...text, 'margin-bottom': '16px' } },
    { t: 'p', k: 'text', tl: 180, style: { ...text, 'margin-bottom': '16px' } },
    {
      t: 'p',
      k: 'text',
      tl: 60,
      style: { ...text, color: 'rgb(71, 85, 105)', 'font-size': '14px', 'line-height': '20px' },
    },
    {
      t: 'button',
      k: 'button',
      tl: 8,
      w: 120,
      h: 40,
      style: {
        ...text,
        color: 'rgb(255, 255, 255)',
        'font-weight': '600',
        'background-color': 'rgb(37, 99, 235)',
        'padding-top': '8px',
        'padding-bottom': '8px',
        'padding-left': '16px',
        'padding-right': '16px',
        'border-top-left-radius': '8px',
        'border-top-right-radius': '8px',
        'border-bottom-right-radius': '8px',
        'border-bottom-left-radius': '8px',
        'transition-property': 'background-color',
        'transition-duration': '0.2s',
        'transition-timing-function': 'ease-out',
        'transition-delay': '0s',
      },
    },
    {
      t: 'button',
      k: 'button',
      tl: 6,
      w: 120,
      h: 40,
      style: {
        ...text,
        color: 'rgb(255, 255, 255)',
        'font-weight': '600',
        'background-color': 'rgb(37, 99, 235)',
        'padding-top': '8px',
        'padding-bottom': '8px',
        'padding-left': '16px',
        'padding-right': '16px',
        'border-top-left-radius': '8px',
        'border-top-right-radius': '8px',
        'border-bottom-right-radius': '8px',
        'border-bottom-left-radius': '8px',
        'transition-property': 'background-color',
        'transition-duration': '0.2s',
        'transition-timing-function': 'ease-out',
        'transition-delay': '0s',
      },
    },
    ...[0, 1].map((): FakeElement => ({
      t: 'article',
      k: 'section',
      w: 320,
      h: 200,
      c: 3,
      style: {
        'background-color': 'rgb(248, 250, 252)',
        'box-shadow': 'rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.06) 0px 1px 2px 0px',
        'border-top-left-radius': '12px',
        'border-top-right-radius': '12px',
        'border-bottom-right-radius': '12px',
        'border-bottom-left-radius': '12px',
        'padding-top': '24px',
        'padding-right': '24px',
        'padding-bottom': '24px',
        'padding-left': '24px',
      },
    })),
  ];
}
