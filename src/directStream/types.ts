import { STREAM_HEALTH_OUTCOMES, STREAM_MANIFEST_KINDS, type StreamManifestKind } from '../db/schema.js';

/**
 * The shapes direct streaming passes around (DIRECT_STREAMING_PLAN phase 3). They are validated once
 * where they enter: the routes (src/http/directStreamApi.ts), the tools (phase 7) and the resolver's
 * printed answer (runner.ts). Everything inside trusts them. Data that comes from or goes back out as
 * JSON (attempts, the source) keeps the resolver's snake_case names.
 */

/** What is streamed: one film, or one episode of a series. A film never carries a season or episode. */
export type StreamRef =
  | { kind: 'movie'; tmdbId: number }
  | { kind: 'tv'; tmdbId: number; season: number; episode: number };

/** What a caller may hand the service (phase 7's StreamTarget fits). `toStreamRef` makes it a StreamRef. */
export interface StreamRefInput {
  kind: 'movie' | 'tv';
  tmdbId: number;
  season?: number | null;
  episode?: number | null;
}

/**
 * How a title was last streamed on this machine, and when each kind of stream last found nothing (the `channel`
 * hook; the movies store keeps it per title, so a series has one answer for all its episodes). `channel` null:
 * asked for and never played. `provider` is the cloud provider's name or the streaming site's; null for a torrent.
 */
export interface RememberedChannel {
  channel: 'cloud' | 'torrent' | 'site' | null;
  provider: string | null;
  infoHash: string | null;
  /** The title's page on the streaming site. */
  siteUrl: string | null;
  season: number | null;
  episode: number | null;
  playedAt: Date | null;
  cloudFailedAt: Date | null;
  torrentFailedAt: Date | null;
  /**
   * What last played the title through each method, by its name (`cloud`, `torrent`, a streaming site's): a play
   * that names its method goes there first, whatever played the title last. Absent or empty: nothing is known.
   */
  methods?: Readonly<Record<string, RememberedMethod>>;
}

/** What last played a title through one method: the cloud provider, the torrent, or the title's page on a site. */
export interface RememberedMethod {
  provider: string | null;
  infoHash: string | null;
  siteUrl: string | null;
  season: number | null;
  episode: number | null;
  playedAt: Date;
}

/** The one place a loose target becomes a StreamRef. Callers validate first; a series without an episode is a programming error. */
export function toStreamRef(input: StreamRefInput): StreamRef {
  if (input.kind === 'movie') return { kind: 'movie', tmdbId: input.tmdbId };
  if (input.season === undefined || input.season === null || input.episode === undefined || input.episode === null) {
    throw new RangeError(`a series needs a season and an episode (tv ${input.tmdbId})`);
  }
  return { kind: 'tv', tmdbId: input.tmdbId, season: input.season, episode: input.episode };
}

/**
 * How one provider's try ended, as claude/streaming/direct/cli.mjs reports it, and how one torrent's or one subtitle
 * tier's try ended (torrent phase 3). The skips are not health, and neither is `dubbed` (a stream was found, in another
 * language than the title's original): it is about the title, not the provider. `unplayable` is a torrent's file
 * Chrome cannot play as is (phase 5 remuxes it instead); `skipped` is a subtitle tier not asked, its detail says why
 * (the 40 s subtitle budget was spent, or the tier does not apply). The resolver prints neither.
 */
export const RESOLVE_OUTCOMES = [...STREAM_HEALTH_OUTCOMES, 'dubbed', 'skipped_browser_only', 'skipped_no_template', 'unplayable', 'skipped'] as const;
export type ResolveOutcome = (typeof RESOLVE_OUTCOMES)[number];

export const MANIFEST_KINDS = STREAM_MANIFEST_KINDS;
export type ManifestKind = StreamManifestKind;

export interface ResolveAttempt {
  provider: string;
  outcome: ResolveOutcome;
  took_s: number | null;
  detail: string;
}

/** The request headers the real Chrome's manifest request carried. Null: that header was not sent. */
export interface CapturedHeaders {
  referer: string | null;
  origin: string | null;
  user_agent: string | null;
}

/**
 * A player's seek-preview WebVTT track the provider's page loaded (resolve.mjs thumbnailTrack), with the headers
 * that very request carried: the daemon fetches the track, and the pictures it names, with exactly these
 * (previews/providerSource.ts, passThrough.ts). Never a subtitle.
 */
export interface ThumbnailTrack extends CapturedHeaders {
  /** Absolute http(s) address. */
  url: string;
}

export interface SubtitleTrack {
  /** Absolute http(s) address on the stream host. */
  url: string;
  lang: string | null;
  label: string;
  /** `vtt`, `srt`, `hls`, `ttml`, `dash` (lower case). */
  format: string;
  /** `request`: a separate subtitle request; `manifest`: a track inside the manifest. */
  source: 'request' | 'manifest';
}

/** What a resolved stream speaks, as the resolver's audio probe read it (claude/streaming/direct/audio.mjs). */
export interface SourceAudio {
  /** Normalized codes ("ko"); empty when nothing names the language. */
  languages: string[];
  /** Audio tracks the manifest names; 0: one muxed audio. */
  tracks: number;
  /** One of `languages` is the title's original; null: unknown. Never false: a dub is not a source. */
  original: boolean | null;
  /** The manifest's audio track in the original language, as the manifest writes it; null: none named (one muxed audio). */
  track: { lang: string | null; label: string | null } | null;
}

/** The resolver's `source`, normalized. */
export interface ResolvedSource {
  provider: string;
  embed_url: string;
  manifest_url: string;
  manifest_kind: ManifestKind;
  headers: CapturedHeaders;
  subtitles: SubtitleTrack[];
  best_height: number | null;
  en_subtitle: boolean;
  /** Absent or null when the resolve was not told the title's original language. */
  audio?: SourceAudio | null;
  /** The player's seek-preview track; absent or null when the page loaded none (or an older resolver answered). */
  thumbnails?: ThumbnailTrack | null;
  took_s: number | null;
}

/** One resolve's answer. `error` on failure: `no_source`, or why the resolve could not run. */
export type ResolveOutput =
  | { ok: true; source: ResolvedSource; attempts: ResolveAttempt[] }
  | { ok: false; source: null; error: string; detail: string; attempts: ResolveAttempt[] };

export type ResolvedOutput = Extract<ResolveOutput, { ok: true }>;

export type DirectStreamErrorCode = 'no_source' | 'resolve_failed' | 'open_failed' | 'unknown_session' | 'no_episode' | 'no_subtitle' | 'torrent_off' | 'bad_info_hash' | 'soak_off' | 'soak_held';

/** One episode of a series, by TMDB's season and episode. */
export interface EpisodeNumber {
  season: number;
  episode: number;
}

/** The episodes before and after one, in the series' order; null where there is none (or the next has not aired). */
export interface EpisodeNeighbors {
  prev: EpisodeNumber | null;
  next: EpisodeNumber | null;
}

export interface DirectStreamErrorExtra {
  reason?: string;
  attempts?: ResolveAttempt[];
  sessionId?: string;
  pageUrl?: string;
}

/** A failure the routes and tools answer by name (src/http/directStreamApi.ts maps it to HTTP). */
export class DirectStreamError extends Error {
  override name = 'DirectStreamError';
  /** `resolve_failed` / `open_failed`: no_chrome, chrome_not_reachable, unknown_provider, script_failed, bad_output, ... */
  readonly reason: string | null;
  /** Every provider's outcome, as the resolver printed them. */
  readonly attempts: ResolveAttempt[];
  readonly sessionId: string | null;
  readonly pageUrl: string | null;

  constructor(
    readonly code: DirectStreamErrorCode,
    message: string,
    extra: DirectStreamErrorExtra = {},
  ) {
    super(message);
    this.reason = extra.reason ?? null;
    this.attempts = extra.attempts ?? [];
    this.sessionId = extra.sessionId ?? null;
    this.pageUrl = extra.pageUrl ?? null;
  }
}

/** Why a soak play is held (409 `soak_held`): WARP is frozen for it, or the stream on screen needs the line. */
export type SoakHeldReason = 'warp_frozen' | 'screen_pressure';

/** The one way a `soak_held` is made, so its `reason` is always one of SoakHeldReason. */
export function soakHeld(reason: SoakHeldReason, message: string, attempts: ResolveAttempt[] = []): DirectStreamError {
  return new DirectStreamError('soak_held', message, { reason, attempts });
}

/** True for an English track: a language tag `en`, `eng`, `en-US`..., or a label naming English. */
export function isEnglish(track: { lang: string | null; label: string }): boolean {
  return /^(en|eng)(?:[-_]|$)/i.test((track.lang ?? '').trim()) || /\benglish\b/i.test(track.label);
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** `TMDB movie 550`, `TMDB tv 1399 S01E02`: the label when no title hook names it better. */
export function refLabel(ref: StreamRef): string {
  return ref.kind === 'movie' ? `TMDB movie ${ref.tmdbId}` : `TMDB tv ${ref.tmdbId} S${pad(ref.season)}E${pad(ref.episode)}`;
}
