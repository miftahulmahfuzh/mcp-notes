import { OFFICE_SSID, type WarpState, type WarpSwitch } from '../streaming/warp.js';
import { NO_FILE_LIST, TORRENT_PROVIDER, TORRENTS_LEFT, type TorrentResolve } from './torrent/source.js';
import type { ResolveAttempt } from './types.js';

/**
 * Whether the daemon switches WARP on by itself (true) or only says it may help (false). Set by the measurement of
 * 2026-11-20 on kosan_baruu (docs/guide/streaming.md, "Cloudflare WARP for torrents").
 */
export const TORRENT_WARP_AUTO = true;

/** The attempt a torrent play on the office network adds: the hint, or what switching WARP on did. */
export const WARP_ATTEMPT = 'WARP';

/** How often a put-back a soak ask owes looks whether the screen is idle now. */
export const WARP_PUT_BACK_EVERY_MS = 5_000;

/**
 * Cloudflare WARP for a torrent play that found no peer at all. `auto` false: the play's answer only says that WARP may
 * help; true: WARP is switched on once and the torrents asked again (NOTESD_STREAM_WARP=off builds none of it).
 * `putBackEvery`: how a put-back a soak ask owes is polled (a test's seam); unset, an unref'd setInterval.
 */
export interface TorrentWarp {
  switch: WarpSwitch;
  auto: boolean;
  putBackEvery?: (fn: () => void, ms: number) => () => void;
}

/** A soak ask's view of the screen (ScreenWatch.busy): while busy, WARP is not switched for it. */
export interface SoakWarp {
  busy(): boolean;
}

/** torrentThroughWarp's options. `soak`: the ask is a soak play's (null or unset: an owner's play, as always). */
export interface WarpRoundOptions {
  now?: () => number;
  soak?: SoakWarp | null;
}

/**
 * A soak ask found no peer at all on the office network with WARP off while a stream is on screen or an owner's play
 * is being started: WARP carries the whole machine's traffic, so it is not switched, and the ask is held.
 */
export class WarpFrozen extends Error {
  override name = 'WarpFrozen';
}

/**
 * True when torrents were tried and not one swarm sent a file list: every torrent attempt that is not `skipped`
 * is the open's `no file list from the swarm`. A torrent that did answer (a dub, too little of the file in time,
 * no video in it) means peers are reached, and WARP is no help.
 */
export function noPeersAtAll(attempts: readonly ResolveAttempt[]): boolean {
  const tried = attempts.filter((a) => a.provider.startsWith(`${TORRENT_PROVIDER}: `) && a.outcome !== 'skipped');
  return tried.length > 0 && tried.every((a) => a.outcome === 'no_stream' && a.detail.startsWith(NO_FILE_LIST));
}

export interface WarpHoldsOptions {
  /** Runs `fn` every `ms` until the answer is called; default an unref'd setInterval. */
  every?: (fn: () => void, ms: number) => () => void;
  log?: (line: string) => void;
}

function everyUnref(fn: () => void, ms: number): () => void {
  const timer = setInterval(fn, ms);
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * The torrent asks that hold WARP on, per service. WARP is switched on by the first and put back off only by the last
 * to let go, and only when this service switched it on and no ask played through it (then it stays on). A WARP the
 * owner turned on is never held here, so it is never switched off. A soak ask that is the last to let go while a
 * stream is on screen or a play is being started leaves WARP on and owes the put-back, made once that is over
 * (switching WARP would cut the stream on screen). A new hold takes over an owed put-back.
 */
export class WarpHolds {
  private holders = 0;
  /** The switch on that this service made, while some ask still holds it or a put-back is owed. */
  private on: Promise<WarpState | null> | null = null;
  private played = false;
  /** Every switch goes after the one before it. */
  private chain: Promise<unknown> = Promise.resolve();
  /** The put-back a soak ask owes: the screen it waits for, and how to stop polling it. */
  private owed: { busy: () => boolean; stop: () => void } | null = null;

  constructor(
    private readonly sw: WarpSwitch,
    private readonly o: WarpHoldsOptions = {},
  ) {}

  /** True while this service switched WARP on and an ask still holds it (or a put-back is owed): another ask may join it. */
  get ours(): boolean {
    return this.on !== null;
  }

  /** True while a soak ask's put-back waits for the screen. */
  get owing(): boolean {
    return this.owed !== null;
  }

  private set(on: boolean): Promise<WarpState | null> {
    const next = this.chain.then(() => this.sw.set(on).catch(() => null));
    this.chain = next;
    return next;
  }

  /** Holds WARP on, switching it on for the first holder. Answers the switch's state; a failed switch holds nothing. */
  async hold(): Promise<WarpState | null> {
    this.holders += 1;
    this.cancelOwed();
    this.on ??= this.set(true);
    const on = this.on;
    const state = await on;
    if (state === null || !state.ok || state.warp !== 'connected') {
      this.holders -= 1;
      if (this.holders === 0 && this.on === on) this.on = null;
    }
    return state;
  }

  /**
   * Lets go after the ask (`played`: it played through WARP, which then stays on). `held`: another ask still holds
   * it; `kept`: an ask played through it; else the switch's state after putting WARP back off.
   */
  async release(played: boolean): Promise<'held' | 'kept' | WarpState | null> {
    this.holders -= 1;
    if (played) this.played = true;
    if (this.holders > 0) return 'held';
    const keep = this.played;
    this.on = null;
    this.played = false;
    return keep ? 'kept' : this.set(false);
  }

  /**
   * `release` for a soak ask. Last to let go, nothing played through WARP, and `busy()` (a stream on screen, an
   * owner's play being started): WARP stays on and `deferred` is answered. `busy` is polled every
   * WARP_PUT_BACK_EVERY_MS, and WARP goes back off once it says false. Anything else is `release` as is.
   */
  async releaseSoak(played: boolean, busy: () => boolean): Promise<'held' | 'kept' | 'deferred' | WarpState | null> {
    if (this.holders === 1 && !played && !this.played && this.on !== null && busy()) {
      this.holders = 0;
      const every = this.o.every ?? everyUnref;
      this.owed = { busy, stop: every(() => void this.putBackOwed(), WARP_PUT_BACK_EVERY_MS) };
      return 'deferred';
    }
    return this.release(played);
  }

  /** Makes the owed put-back once the screen is idle. Null while none is owed or the screen is still busy. */
  async putBackOwed(): Promise<WarpState | null> {
    const owed = this.owed;
    if (owed === null || owed.busy()) return null;
    this.cancelOwed();
    this.on = null;
    this.played = false;
    const back = await this.set(false);
    this.o.log?.(
      back?.ok === true && back.warp === 'disconnected'
        ? '[notesd] direct stream: WARP: nothing is on screen any more, so the WARP a soak play let go of was put back off'
        : `[notesd] direct stream: WARP: the WARP a soak play let go of could not be put back off (${back?.error ?? 'the switch failed'}): /warp off`,
    );
    return back;
  }

  private cancelOwed(): void {
    this.owed?.stop();
    this.owed = null;
  }
}

const attempt = (outcome: ResolveAttempt['outcome'], detail: string, tookS: number | null = null): ResolveAttempt => ({ provider: WARP_ATTEMPT, outcome, took_s: tookS, detail });

/**
 * After a torrent ask that found no peer at all (`noPeersAtAll`), on the office network with WARP off: with `auto`,
 * WARP is switched on and `again` asks the torrents once more. WARP stays on when that played, and is put back off
 * when it did not and no other ask of this service still holds it (`holds`); without `auto`, the answer gains one
 * hint line and nothing is switched. Anywhere else (another network, WARP turned on by the owner, peers that did
 * answer) nothing is added. WARP on because another ask of this service holds it is joined: asked again under it.
 * Never for a cloud stream.
 *
 * `soak` (a soak play's ask): while `soak.busy()`, WARP that is off is never switched: throws WarpFrozen instead, at
 * the very point an owner's ask would switch it. A WARP this service holds is still joined (nothing is switched). A soak
 * ask lets go through `releaseSoak`, so a put-back while the screen is busy waits for it. Throws nothing else but what
 * `again` throws.
 */
export async function torrentThroughWarp(
  warp: TorrentWarp,
  holds: WarpHolds,
  first: Extract<TorrentResolve, { ok: false }>,
  again: () => Promise<TorrentResolve>,
  options: WarpRoundOptions = {},
): Promise<TorrentResolve> {
  const now = options.now ?? (() => Date.now());
  const soak = options.soak ?? null;
  if (!noPeersAtAll(first.attempts)) return first;
  let state;
  try {
    state = await warp.switch.status();
  } catch {
    return first;
  }
  if (state.ssid !== OFFICE_SSID) return first;
  // On, and not by this service: the owner's WARP, never touched.
  if (state.warp !== 'disconnected' && !holds.ours) return first;
  const network = `the office network (${state.ssid})`;
  // Here an owner's ask would switch WARP on (or join this service's). A soak ask while the screen is busy may only join.
  if (soak !== null && !holds.ours && soak.busy()) {
    throw new WarpFrozen(`no torrent peer answered on ${network} with Cloudflare WARP off, and WARP is not switched while a stream is on screen or a play is being started`);
  }
  if (!warp.auto) {
    return { ...first, attempts: [...first.attempts, attempt('skipped', `no torrent peer answered on ${network} with Cloudflare WARP off: turning WARP on (/warp on) may reach them`)] };
  }
  const release = (played: boolean): Promise<'held' | 'kept' | 'deferred' | WarpState | null> =>
    soak === null ? holds.release(played) : holds.releaseSoak(played, () => soak.busy());
  const started = now();
  const took = (): number => Math.round((now() - started) / 100) / 10;
  const on = await holds.hold();
  if (on === null || !on.ok || on.warp !== 'connected') {
    return { ...first, attempts: [...first.attempts, attempt('error', `no torrent peer answered on ${network}; Cloudflare WARP could not be turned on (${on?.error ?? 'the switch failed'})`, took())] };
  }
  let second: TorrentResolve;
  try {
    second = await again();
  } catch (err) {
    await release(false);
    throw err;
  }
  // What the first round said was left to try is moot: the second ask tried it.
  const before = first.attempts.filter((a) => a.provider !== TORRENTS_LEFT);
  const back = await release(second.ok);
  if (second.ok) {
    return { ...second, attempts: [...before, attempt('resolved', `no torrent peer answered on ${network}, so Cloudflare WARP was turned on and the torrents asked again. WARP stays on.`, took()), ...second.attempts] };
  }
  const putBack =
    back === 'held'
      ? 'WARP stays on while another torrent play asks through it'
      : back === 'kept'
        ? 'WARP stays on: another torrent play plays through it'
        : back === 'deferred'
          ? 'WARP stays on while a stream is on screen or a play is being started, and goes back off once nothing is'
          : back?.ok === true && back.warp === 'disconnected'
            ? 'WARP was put back off'
            : `WARP could not be put back off (${back?.error ?? 'the switch failed'}): /warp off`;
  return { ...second, attempts: [...before, attempt('no_stream', `no torrent peer answered on ${network}; through Cloudflare WARP the torrents found none either, so ${putBack}.`, took()), ...second.attempts] };
}
