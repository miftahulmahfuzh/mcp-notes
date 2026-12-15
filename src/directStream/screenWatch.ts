/**
 * The screen guard (soak-screen phase 5): what the soak (a play asked with `screen: "soak"`) gives way to. In memory
 * only. The position route feeds it every report of a page that is not a soak page; DirectStreamService asks it.
 *
 * - busy: a stream is on screen (StreamLive, which a soak page never feeds) or an owner's play is being started
 *   (DirectStreamService.starting, which leaves soak plays out). WARP is never switched for a soak ask then.
 * - busySince(at): busy at any time since `at`, as far as the samples tell. The samples are every report noted here,
 *   every busy() asked (each play's begin and end asks it) and now. A soak row measured then is `shared_line`.
 * - pressure: the page on screen reported a stall within SCREEN_STALL_WINDOW_MS (its `stalls` or `stalled_ms` rose
 *   between two reports of the same page load), or under SCREEN_THIN_BUFFER_S buffered while playing in its last
 *   report, and it is still on screen. A soak ask is held then. When pressure begins, `onPressure` listeners run:
 *   the soak sessions playing give way.
 *
 * The stall window is measured on `clock` (monotonic: performance.now), because this machine's wall clock steps.
 * `now` is the wall clock that PlayAsk.at is read on, used only to compare with it.
 */

export const SCREEN_STALL_WINDOW_MS = 30_000;
export const SCREEN_THIN_BUFFER_S = 10;

/** One position report of a page that is not a soak page, as the position route reads it. */
export interface ScreenReport {
  sessionId: string;
  /** The page's counters since its load (readPageStats); null when the report carried none. */
  stats: { load: string; stalls: number; stalledMs: number } | null;
  /** Seconds buffered ahead of the position; null when the page could not say. */
  bufferS: number | null;
  paused: boolean;
  beat: boolean;
  /** `ended` or `closed`: the page leaves the screen. */
  over: boolean;
}

export interface ScreenWatchOptions {
  /** The session of the stream on screen (StreamLive.current), never a soak page's; null when none. */
  onScreen: () => string | null;
  /** True while an owner's play is being started (DirectStreamService.starting leaves soak plays out). */
  starting: () => boolean;
  now?: () => Date;
  clock?: () => number;
}

/** What DirectStreamService reads of the guard. */
export type ScreenGuard = Pick<ScreenWatch, 'busy' | 'busySince' | 'pressure' | 'onPressure'>;

interface ScreenPage {
  sessionId: string;
  load: string | null;
  stalls: number;
  stalledMs: number;
  /** When (clock) its counters last showed a new stall; null: never. */
  stallAt: number | null;
  /** Its last report said under SCREEN_THIN_BUFFER_S buffered while the film played. */
  thin: boolean;
}

export class ScreenWatch {
  private readonly now: () => Date;
  private readonly clock: () => number;
  private lastBusyAt: Date | null = null;
  private page: ScreenPage | null = null;
  private readonly listeners: Array<() => void> = [];

  constructor(private readonly o: ScreenWatchOptions) {
    this.now = o.now ?? (() => new Date());
    this.clock = o.clock ?? (() => performance.now());
  }

  /** True while a stream is on screen or an owner's play is being started. Every true answer is kept as a sample. */
  busy(): boolean {
    const busy = this.o.onScreen() !== null || this.o.starting();
    if (busy) this.lastBusyAt = this.now();
    return busy;
  }

  /** True when busy now, or when a sample said busy at or after `at`. */
  busySince(at: Date): boolean {
    if (this.busy()) return true;
    return this.lastBusyAt !== null && this.lastBusyAt.getTime() >= at.getTime();
  }

  /** True while the page on screen stalled within the window or is short of buffer while playing. */
  pressure(): boolean {
    const page = this.page;
    return page !== null && this.o.onScreen() === page.sessionId && this.pressing(page);
  }

  /** Called once each time pressure begins. A listener that throws is ignored. */
  onPressure(listener: () => void): void {
    this.listeners.push(listener);
  }

  /** A report of a page that is not a soak page: that page is on screen (the route makes it so unless it is over). */
  note(report: ScreenReport): void {
    this.lastBusyAt = this.now();
    const was = this.pressure();
    if (report.over) {
      if (this.page?.sessionId === report.sessionId) this.page = null;
      return;
    }
    const prev = this.page !== null && this.page.sessionId === report.sessionId ? this.page : null;
    const stats = report.stats;
    let rose = false;
    // Counters run per page load: a new load starts them at 0 again, so only the same load's counters are compared.
    if (prev !== null && stats !== null && prev.load === stats.load) rose = stats.stalls > prev.stalls || stats.stalledMs > prev.stalledMs;
    const page: ScreenPage = {
      sessionId: report.sessionId,
      load: stats?.load ?? prev?.load ?? null,
      stalls: stats?.stalls ?? prev?.stalls ?? 0,
      stalledMs: stats?.stalledMs ?? prev?.stalledMs ?? 0,
      stallAt: rose ? this.clock() : (prev?.stallAt ?? null),
      thin: !report.paused && !report.beat && report.bufferS !== null && report.bufferS < SCREEN_THIN_BUFFER_S,
    };
    this.page = page;
    if (was || !this.pressing(page)) return;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // A listener never stops a report.
      }
    }
  }

  private pressing(page: ScreenPage): boolean {
    if (page.thin) return true;
    return page.stallAt !== null && this.clock() - page.stallAt < SCREEN_STALL_WINDOW_MS;
  }
}
