import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../../src/analyzers/analyze.ts';
import { diffComputed, pickProbeTargets, transitionWaitMs } from '../../src/browser/states.ts';
import { fakeCapture, fakeCollector, fakeRaw } from '../helpers/capture.ts';

describe('state probing helpers', () => {
  it('probes one element per kind and computed style, only interactive kinds', () => {
    const data = fakeCollector([
      { t: 'body' },
      { k: 'button', t: 'button', style: { 'background-color': 'rgb(1, 1, 1)' } },
      { k: 'button', t: 'button', style: { 'background-color': 'rgb(1, 1, 1)' } },
      { k: 'button', t: 'button', style: { 'background-color': 'rgb(2, 2, 2)' } },
      { k: 'link', t: 'a', tl: 4 },
      { k: 'heading', t: 'h1', l: 1 },
      { k: 'input', t: 'input' },
    ]);
    expect(pickProbeTargets(data)).toEqual([1, 3, 4, 6]);
    expect(pickProbeTargets(data, 2)).toEqual([1, 3]);
  });

  it('reports changed values under stylesheet property names', () => {
    const rest = {
      'background-color': 'rgb(194, 65, 12)',
      'border-top-color': 'rgb(0, 0, 0)',
      color: 'rgb(255, 255, 255)',
      'outline-style': 'none',
      'outline-width': '3px',
    };
    expect(
      diffComputed(rest, {
        ...rest,
        'background-color': 'rgb(154, 52, 18)',
        'border-top-color': 'rgb(1, 1, 1)',
      }),
    ).toEqual({ 'background-color': 'rgb(154, 52, 18)', 'border-color': 'rgb(1, 1, 1)' });
    expect(diffComputed(rest, rest)).toEqual({});
  });

  it('reports a whole outline when one appears, and none when it stays off', () => {
    const rest = {
      'outline-style': 'none',
      'outline-width': '3px',
      'outline-color': 'rgb(0, 0, 0)',
      'outline-offset': '0px',
    };
    expect(diffComputed(rest, { ...rest, 'outline-style': 'solid' })).toEqual({
      'outline-style': 'solid',
      'outline-width': '3px',
      'outline-color': 'rgb(0, 0, 0)',
      'outline-offset': '0px',
    });
    expect(diffComputed(rest, { ...rest, 'outline-color': 'rgb(9, 9, 9)' })).toEqual({});
  });

  it('strips URLs from changed values', () => {
    expect(
      diffComputed(
        { 'background-image': 'none' },
        { 'background-image': 'url("https://example.test/a.png")' },
      ),
    ).toEqual({ 'background-image': 'url()' });
  });

  it('waits for the longest transition, capped at one second', () => {
    expect(transitionWaitMs([{ 'transition-duration': '0s', 'transition-delay': '0s' }])).toBe(50);
    expect(
      transitionWaitMs([
        { 'transition-duration': '0.12s, 300ms', 'transition-delay': '0s, 50ms' },
        { 'transition-duration': '200ms' },
      ]),
    ).toBe(400);
    expect(transitionWaitMs([{ 'transition-duration': '5s' }])).toBe(1050);
  });
});

describe('probed states in components', () => {
  it('prefers measured states over stylesheet rules for the same pseudo-class', () => {
    const capture = fakeCapture(
      [
        { t: 'body', w: 1000, h: 1000 },
        {
          k: 'button',
          t: 'button',
          tl: 5,
          style: { 'background-color': 'rgb(194, 65, 12)', 'padding-top': '10px' },
        },
      ],
      {
        stateRules: [
          {
            state: 'hover',
            kinds: ['button'],
            elements: [1],
            declarations: { 'background-color': 'var(--x)' },
          },
          {
            state: 'disabled',
            kinds: ['button'],
            elements: [1],
            declarations: { opacity: '0.5' },
          },
          {
            state: 'hover',
            kinds: ['button'],
            elements: [1],
            declarations: { 'background-color': 'rgb(154, 52, 18)' },
            source: 'probed',
          },
        ],
      },
    );
    const button = buildAnalysis(fakeRaw([capture])).components.find((c) => c.kind === 'button');
    expect(button?.states).toEqual([
      {
        state: 'hover',
        declarations: { 'background-color': 'rgb(154, 52, 18)' },
        source: 'probed',
      },
      { state: 'disabled', declarations: { opacity: '0.5' }, source: 'stylesheet' },
    ]);
  });
});
