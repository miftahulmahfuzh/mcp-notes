import { describe, expect, it } from 'vitest';
import { SCREEN_STALL_WINDOW_MS, ScreenWatch, type ScreenReport } from '../../../src/directStream/screenWatch.js';

function setup() {
  const s = { onScreen: null as string | null, starting: false, wall: Date.parse('2026-12-15T08:00:00.000Z'), mono: 5_000 };
  const watch = new ScreenWatch({ onScreen: () => s.onScreen, starting: () => s.starting, now: () => new Date(s.wall), clock: () => s.mono });
  const fired: number[] = [];
  watch.onPressure(() => void fired.push(s.mono));
  const report = (r: Partial<ScreenReport> & { stalls?: number; load?: string }): void =>
    watch.note({
      sessionId: r.sessionId ?? 'OWNER',
      stats: { load: r.load ?? 'loadAAAA1', stalls: r.stalls ?? 0, stalledMs: (r.stalls ?? 0) * 1000 },
      bufferS: r.bufferS === undefined ? 60 : r.bufferS,
      paused: r.paused ?? false,
      beat: r.beat ?? false,
      over: r.over ?? false,
    });
  return { s, watch, fired, report };
}

describe('the screen guard', () => {
  it('R4.1: is busy while a stream is on screen or an owner play is being started', () => {
    const t = setup();
    expect(t.watch.busy()).toBe(false);
    t.s.onScreen = 'OWNER';
    expect(t.watch.busy()).toBe(true);
    t.s.onScreen = null;
    t.s.starting = true;
    expect(t.watch.busy()).toBe(true);
  });

  it('R5.3: busySince remembers a busy screen seen after the ask began, not before', () => {
    const t = setup();
    const before = new Date(t.s.wall);
    t.s.onScreen = 'OWNER';
    t.report({});
    t.s.onScreen = null;
    t.s.wall += 10_000;
    const after = new Date(t.s.wall);
    expect(t.watch.busySince(before)).toBe(true);
    expect(t.watch.busySince(after)).toBe(false);
    t.s.starting = true;
    expect(t.watch.busySince(after)).toBe(true);
  });

  it('R5.1: a stall between two reports of the same page load is pressure for 30 s, once', () => {
    const t = setup();
    t.s.onScreen = 'OWNER';
    t.report({ stalls: 0 });
    expect(t.watch.pressure()).toBe(false);
    t.report({ stalls: 1 });
    expect(t.watch.pressure()).toBe(true);
    t.report({ stalls: 1 });
    expect(t.fired).toEqual([5_000]);
    t.s.mono += SCREEN_STALL_WINDOW_MS - 1;
    expect(t.watch.pressure()).toBe(true);
    t.s.mono += 2;
    expect(t.watch.pressure()).toBe(false);
    t.report({ stalls: 2 });
    expect(t.fired).toHaveLength(2);
  });

  it('R5.1: a new page load starts its counters again and is no stall', () => {
    const t = setup();
    t.s.onScreen = 'OWNER';
    t.report({ stalls: 3 });
    t.report({ stalls: 1, load: 'loadBBBB2' });
    expect(t.watch.pressure()).toBe(false);
  });

  it('R5.1: under 10 s buffered while playing is pressure; paused, a beat or no figure is not', () => {
    const t = setup();
    t.s.onScreen = 'OWNER';
    t.report({ bufferS: 4 });
    expect(t.watch.pressure()).toBe(true);
    t.report({ bufferS: 4, paused: true });
    expect(t.watch.pressure()).toBe(false);
    t.report({ bufferS: 4, beat: true, paused: true });
    expect(t.watch.pressure()).toBe(false);
    t.report({ bufferS: null });
    expect(t.watch.pressure()).toBe(false);
    t.report({ bufferS: 30 });
    expect(t.watch.pressure()).toBe(false);
  });

  it('R5.1: a page no longer on screen, or one that closed, presses nothing', () => {
    const t = setup();
    t.s.onScreen = 'OWNER';
    t.report({ bufferS: 2 });
    t.s.onScreen = 'OTHER';
    expect(t.watch.pressure()).toBe(false);
    t.s.onScreen = 'OWNER';
    t.report({ over: true });
    expect(t.watch.pressure()).toBe(false);
  });
});
