import type { AnimeMapper, AnimeRef } from '../directStream/anime.js';
import type { EpisodeNeighbors } from '../directStream/types.js';
import type { MoviesService } from './service.js';
import { TmdbError, type TmdbClient, type TmdbTitleNames } from './tmdb.js';
import { streamResumePosition } from './state.js';
import { streamSlot, titleId, type MovieStreamSourceRow, type SitePlayInput, type StreamChannel, type StreamPositionWrite, type StreamTarget, type TitleMetadata } from './types.js';
import { randomUUID } from 'node:crypto';
import { STREAMING_SITES } from '../streaming/service.js';

/** The provider a torrent session's play row carries (src/directStream/torrent/source.ts TORRENT_PROVIDER). */
export const TORRENT_PROVIDER_NAME = 'Torrent';

/** The resolve error that means the title has no source now. Every other error is the local Chrome's and records nothing. */
export const NO_SOURCE = 'no_source';
/** TMDB is asked this many times for a title's IMDb id before the title goes without one. */
export const IMDB_ID_TRIES = 2;
export const IMDB_ID_RETRY_MS = 250;

/** What MovieStreams needs of the movies service (AppDeps.movies fits). */
/** How often a series whose last stored episode is playing is re-read from TMDB for its next episode (MovieStreams.neighbors). */
export const NEIGHBOR_REFRESH_MS = 12 * 60 * 60 * 1000;
/** When each series was last re-read for that, by title id: on this daemon, for all its MovieStreams. */
const seriesRefreshedAt = new Map<string, number>();

/** Tests only: forget when series were re-read, so each test starts with none. */
export function forgetSeriesRefreshes(): void {
  seriesRefreshedAt.clear();
}

export type MovieStreamsSource = Pick<MoviesService, 'repo' | 'tmdb' | 'events' | 'host'>;

/** One resolve's answer as phase 3 parsed it from `direct/cli.mjs resolve` (its JSON shape). */
export interface ResolveRecord {
  ok: boolean;
  source?: {
    provider: string;
    manifest_kind: string;
    best_height?: number | null;
    subtitles?: ReadonlyArray<{ lang?: string | null }>;
  } | null;
  error?: string | null;
}

/** The part of a live player session the position route reads (phase 3's session fits). */
export interface StreamSessionRef {
  id: string;
  ref: StreamTarget;
  source: { provider: string };
  /** The torrent the session plays from; null or absent: a cloud provider's stream. */
  torrent?: { infoHash?: string } | null;
}

/** How a title was last streamed on this host, and when each kind of stream last found nothing (`MovieStreams.channel`). */
export interface TitleChannel {
  /** Null: asked for and never played. */
  channel: StreamChannel | null;
  /** The cloud provider (`VidRock`) or the streaming site (`dramacool`); null for a torrent. */
  provider: string | null;
  infoHash: string | null;
  /** The title's page on the streaming site. */
  siteUrl: string | null;
  /** The season and episode of that play; null for a film. */
  season: number | null;
  episode: number | null;
  playedAt: Date | null;
  cloudFailedAt: Date | null;
  torrentFailedAt: Date | null;
  /** What last played the title through each method (`cloud`, `torrent`, a site's name), from `movie_title_methods`. */
  methods?: Readonly<Record<string, TitleMethod>>;
}

/** What last played a title through one method on this host. */
export interface TitleMethod {
  provider: string | null;
  infoHash: string | null;
  siteUrl: string | null;
  season: number | null;
  episode: number | null;
  playedAt: Date;
}

/** One position report of the player page, validated by the route. */
export interface StreamReading {
  positionS: number;
  durationS: number | null;
  ended: boolean;
}

export interface MovieStreamsOptions {
  now?: () => Date;
  log?: (line: string) => void;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function describeTarget(target: StreamTarget): string {
  return target.kind === 'movie' ? `movie ${target.tmdbId}` : `tv ${target.tmdbId} S${target.season ?? '?'}E${target.episode ?? '?'}`;
}

/**
 * A play's `audio_lang` argument: a 2- or 3-letter language code ("en"), lower-cased; null for "" or "original"
 * (back to TMDB's original language); undefined when it is neither.
 */
export function audioLanguageArg(raw: string): string | null | undefined {
  const value = raw.trim().toLowerCase();
  if (value === '' || value === 'original') return null;
  return /^[a-z]{2,3}$/.test(value) ? value : undefined;
}

/** True when one of the tracks is English (`en`, `en-US`, `eng`, `English`). */
export function hasEnglishSubtitle(subtitles: ReadonlyArray<{ lang?: string | null }> | undefined): boolean {
  return (subtitles ?? []).some((s) => {
    const lang = (s.lang ?? '').trim().toLowerCase();
    return lang === 'en' || lang === 'eng' || lang === 'english' || lang.startsWith('en-');
  });
}

/** The Stream grid may change when a row is new, or turns verified or stale. */
function visibilityChanged(before: MovieStreamSourceRow | null, after: MovieStreamSourceRow): boolean {
  return (
    before === null ||
    (before.staleAt === null) !== (after.staleAt === null) ||
    (before.verifiedAt === null) !== (after.verifiedAt === null)
  );
}

/**
 * Direct streaming in the movies store. Implements phase 3's hooks (`recordResolve` after every
 * resolve, `resumeS` for a new session) and the player page's position reports. Writes only
 * through MoviesRepo; watch state stays in state.ts. Holds no state of its own: build one per use.
 */
export class MovieStreams {
  private readonly now: () => Date;
  private readonly log: (line: string) => void;

  /** IMDb ids TMDB gave, by title id, for this run of the daemon. */
  private readonly imdbIds = new Map<string, string>();

  constructor(
    private readonly movies: MovieStreamsSource,
    options: MovieStreamsOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.log = options.log ?? ((line: string) => console.log(line));
  }

  /**
   * Makes sure the target's title row exists (TMDB details, then MoviesRepo.upsertTitle, as a
   * matched file's title is stored). Returns the title id, or null when it is not stored and cannot
   * be (no TMDB credential, TMDB unreachable): the stream is then played but not recorded.
   */
  async ensureTitle(target: StreamTarget): Promise<string | null> {
    const id = titleId(target.kind, target.tmdbId);
    if ((await this.movies.repo.titleById(id)) !== null) return id;
    const tmdb = this.movies.tmdb;
    if (tmdb === null) {
      this.log(`[notesd] direct stream: ${id} is not stored and no TMDB credential is configured; the stream is not recorded`);
      return null;
    }
    let meta: TitleMetadata;
    try {
      meta = target.kind === 'movie' ? await tmdb.movieDetails(target.tmdbId) : await tmdb.tvDetails(target.tmdbId);
    } catch (err) {
      this.log(`[notesd] direct stream: could not fetch ${id} from TMDB: ${messageOf(err)}`);
      return null;
    }
    await this.movies.repo.upsertTitle(meta, this.now());
    return id;
  }

  /**
   * Phase 3's recorder hook, awaited after every resolve. A resolved source verifies the film's or
   * the episode's row on this host; `no_source` makes it stale (R5.4); any other failure (the
   * streaming Chrome is down) records nothing. The title row is ensured first. Never throws.
   */
  async recordResolve(target: StreamTarget, result: ResolveRecord): Promise<void> {
    const source = result.ok ? (result.source ?? null) : null;
    if (source === null && (result.ok || result.error !== NO_SOURCE)) return;
    try {
      const slot = streamSlot(target);
      if (slot === null) return;
      const id = await this.ensureTitle(target);
      if (id === null) return;
      const key = { titleId: id, season: slot.source.season, episode: slot.source.episode, host: this.movies.host, at: this.now() };
      const { before, after } = await this.movies.repo.recordStreamSource(
        source !== null
          ? {
              ...key,
              outcome: 'verified',
              provider: source.provider,
              manifestKind: source.manifest_kind,
              bestHeight: source.best_height ?? null,
              enSubtitle: hasEnglishSubtitle(source.subtitles),
            }
          : { ...key, outcome: 'stale', failure: NO_SOURCE },
      );
      if (visibilityChanged(before, after)) this.emit('stream', id);
    } catch (err) {
      this.log(`[notesd] direct stream: could not record the resolve of ${describeTarget(target)}: ${messageOf(err)}`);
    }
  }

  /**
   * The title's original language (TMDB's code, "ko"), for the resolver's dub check: the audio language the owner
   * set for the title when there is one (setAudioLanguage), else the stored original language, else TMDB's, which
   * is then stored on the title when it has a row. Null when nothing says.
   */
  async originalLanguage(target: StreamTarget): Promise<string | null> {
    try {
      const id = titleId(target.kind, target.tmdbId);
      const row = await this.movies.repo.titleById(id);
      if (row !== null && row.audioLanguage !== null) return row.audioLanguage;
      if (row !== null && row.originalLanguage !== null) return row.originalLanguage;
      const tmdb: (TmdbClient & Partial<TmdbTitleNames>) | null = this.movies.tmdb;
      if (tmdb === null || tmdb.originalLanguage === undefined) return null;
      const language = await tmdb.originalLanguage(target.kind, target.tmdbId);
      if (language !== null && row !== null) await this.movies.repo.setOriginalLanguage(id, language, this.now());
      return language;
    } catch (err) {
      if (!(err instanceof TmdbError)) this.log(`[notesd] direct stream: could not read the original language of ${describeTarget(target)}: ${messageOf(err)}`);
      return null;
    }
  }

  /**
   * A cloud provider or a torrent streamed the target (the film, or that episode) on this machine: the direct-stream
   * service asks before a provider's `no_stream` counts toward its rest. Reads only; false when the title is not
   * stored or the read fails.
   */
  async titleStreamed(target: StreamTarget): Promise<boolean> {
    try {
      const slot = streamSlot(target);
      if (slot === null) return false;
      return await this.movies.repo.streamedOnHost(slot.titleId, slot, this.movies.host, STREAMING_SITES);
    } catch (err) {
      this.log(`[notesd] direct stream: could not read whether ${describeTarget(target)} streamed here: ${messageOf(err)}`);
      return false;
    }
  }

  /**
   * Sets the audio language a title plays in ("en"), for a title whose spoken language is not TMDB's original
   * language; null goes back to TMDB's. The title row is ensured first. False when it cannot be stored.
   */
  async setAudioLanguage(target: StreamTarget, language: string | null): Promise<boolean> {
    const id = await this.ensureTitle(target);
    if (id === null) return false;
    return this.movies.repo.setAudioLanguage(id, language, this.now());
  }

  /**
   * The title's IMDb id for the torrent indexes (torrent phase 3): TMDB's external ids of the film or of the
   * series (an episode is found by the series' id with its season and episode). An id TMDB gave is kept in memory
   * for this run of the daemon (it does not change), so a later play does not hang on TMDB answering again. Null
   * when TMDB lists none or is not configured, and when TMDB cannot be reached: it is asked twice, and the failure
   * is logged, since a play then goes on with the indexes asked by title only.
   */
  async imdbId(target: StreamTarget): Promise<string | null> {
    const tmdb: (TmdbClient & Partial<TmdbTitleNames>) | null = this.movies.tmdb;
    if (tmdb === null || tmdb.imdbId === undefined) return null;
    const key = titleId(target.kind, target.tmdbId);
    const kept = this.imdbIds.get(key);
    if (kept !== undefined) return kept;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const id = await tmdb.imdbId(target.kind, target.tmdbId);
        if (id !== null) this.imdbIds.set(key, id);
        return id;
      } catch (err) {
        // TMDB did not answer (a timeout, a dropped connection, a 5xx, a 429): once more before the title goes without.
        const again = err instanceof TmdbError && attempt < IMDB_ID_TRIES && (err.code === 'network' || err.code === 'timeout' || (err.code === 'http' && ((err.status ?? 0) >= 500 || err.status === 429)));
        if (again) {
          await new Promise((resolve) => setTimeout(resolve, IMDB_ID_RETRY_MS));
          continue;
        }
        this.log(`[notesd] direct stream: could not read the IMDb id of ${describeTarget(target)} from TMDB (${attempt} ${attempt === 1 ? 'try' : 'tries'}): ${messageOf(err)}; the torrent indexes keyed by it are not asked`);
        return null;
      }
    }
  }

  /**
   * The day a film came out or an episode aired, as TMDB gives it and the title's row keeps it (ensured first);
   * null when nothing says. A play of a title whose day is still to come asks nothing (DirectStreamService).
   */
  async releaseDate(target: StreamTarget): Promise<string | null> {
    try {
      const id = await this.ensureTitle(target);
      if (id === null) return null;
      if (target.kind === 'movie') return (await this.movies.repo.titleById(id))?.releaseDate ?? null;
      const meta = await this.movies.repo.loadTitleMetadata(id);
      return meta?.episodes.find((e) => e.season === target.season && e.episode === target.episode)?.airDate ?? null;
    } catch (err) {
      this.log(`[notesd] direct stream: could not read the release date of ${describeTarget(target)}: ${messageOf(err)}`);
      return null;
    }
  }

  /**
   * The title's names and year for the torrent finder (torrent phase 3): its title check leaves out a release that
   * names neither, and phase 9's 1337x search has nothing else to go by. The stored title row (ensured first, as
   * `animeRef` does); null when it is not stored and cannot be.
   */
  async titleNames(target: StreamTarget): Promise<{ title: string; originalTitle: string | null; year: number | null; episodeInSeason: number | null } | null> {
    try {
      const id = await this.ensureTitle(target);
      const row = id === null ? null : await this.movies.repo.titleById(id);
      if (row === null || id === null) return null;
      // An episode's place in its season: the torrent indexes count there, where TMDB's number may run on (One Piece).
      let episodeInSeason: number | null = null;
      const episode = target.kind === 'tv' ? (target.episode ?? null) : null;
      if (target.kind === 'tv' && episode !== null) {
        const season = ((await this.movies.repo.loadTitleMetadata(id))?.episodes ?? []).filter((e) => e.season === target.season).sort((a, b) => a.episode - b.episode);
        const at = season.findIndex((e) => e.episode === episode);
        const last = season[season.length - 1];
        // An episode newer than the stored list (a series still airing) follows on from its last one.
        episodeInSeason = at !== -1 ? at + 1 : last !== undefined && episode > last.episode ? season.length + (episode - last.episode) : null;
      }
      return { title: row.title, originalTitle: row.originalTitle === row.title ? null : row.originalTitle, year: row.year, episodeInSeason };
    } catch (err) {
      this.log(`[notesd] direct stream: could not read the names of ${describeTarget(target)}: ${messageOf(err)}`);
      return null;
    }
  }

  /**
   * The episodes before and after one, in the series' order (specials left out), for the player's
   * previous and next buttons. The next one is null when it airs after today. Null when the series
   * is not stored or the episode is not in its list.
   */
  async neighbors(target: StreamTarget): Promise<EpisodeNeighbors | null> {
    try {
      if (target.kind !== 'tv') return null;
      const id = titleId(target.kind, target.tmdbId);
      const read = async (): Promise<EpisodeNeighbors | 'unknown' | 'last'> => {
        const meta = await this.movies.repo.loadTitleMetadata(id);
        if (meta === null) return 'unknown';
        const list = meta.episodes.filter((e) => e.season >= 1).sort((a, b) => a.season - b.season || a.episode - b.episode);
        const at = list.findIndex((e) => e.season === target.season && e.episode === target.episode);
        // Not in the stored list, or its last episode: a series stored before a newer season (or episode) was listed.
        if (at === -1 || at === list.length - 1) return 'last';
        const number = (e: { season: number; episode: number } | undefined) => (e === undefined ? null : { season: e.season, episode: e.episode });
        const after = list[at + 1];
        const today = this.now().toISOString().slice(0, 10);
        return { prev: number(list[at - 1]), next: after !== undefined && after.airDate !== null && after.airDate > today ? null : number(after) };
      };
      let found = await read();
      if (found === 'unknown') return null;
      // A title stored once is otherwise never re-read: at its last stored episode the series is read from TMDB again
      // (at most once per NEIGHBOR_REFRESH_MS per title), so the end of S01 goes on to S02E01 once TMDB lists it.
      if (found === 'last' && (await this.refreshSeries(id, target.tmdbId))) found = await read();
      if (found === 'unknown') return null;
      if (found === 'last') return this.lastNeighbors(id, target);
      return found;
    } catch (err) {
      this.log(`[notesd] direct stream: could not read the neighbours of ${describeTarget(target)}: ${messageOf(err)}`);
      return null;
    }
  }

  /** The neighbours of the stored list's last episode (or of one not in it): its previous one, and no next. */
  private async lastNeighbors(id: string, target: StreamTarget): Promise<EpisodeNeighbors | null> {
    const meta = await this.movies.repo.loadTitleMetadata(id);
    if (meta === null) return null;
    const list = meta.episodes.filter((e) => e.season >= 1).sort((a, b) => a.season - b.season || a.episode - b.episode);
    const at = list.findIndex((e) => e.season === target.season && e.episode === target.episode);
    if (at === -1) return null;
    const before = list[at - 1];
    return { prev: before === undefined ? null : { season: before.season, episode: before.episode }, next: null };
  }

  /**
   * Re-reads a stored series from TMDB and stores it (MoviesRepo.upsertTitle keeps the owner's marks), at most once
   * per NEIGHBOR_REFRESH_MS per title on this daemon. True when it was refreshed now. Never throws: TMDB down or no
   * credential is one log line (or none) and the stored list stands.
   */
  private async refreshSeries(id: string, tmdbId: number): Promise<boolean> {
    const tmdb = this.movies.tmdb;
    if (tmdb === null) return false;
    const now = this.now().getTime();
    const last = seriesRefreshedAt.get(id);
    if (last !== undefined && now - last < NEIGHBOR_REFRESH_MS) return false;
    seriesRefreshedAt.set(id, now);
    try {
      await this.movies.repo.upsertTitle(await tmdb.tvDetails(tmdbId), this.now());
      return true;
    } catch (err) {
      this.log(`[notesd] direct stream: could not re-read ${id} from TMDB for its next episode: ${messageOf(err)}`);
      return false;
    }
  }

  /**
   * A season's episodes with the day each aired (TMDB's, as the stored title keeps it), in episode order, for a season
   * download (src/directStream/downloads/season.ts). The title is stored first. Null when it is not stored and cannot be.
   */
  async seasonEpisodes(tmdbId: number, season: number): Promise<{ episode: number; airDate: string | null }[] | null> {
    try {
      const id = await this.ensureTitle({ kind: 'tv', tmdbId });
      if (id === null) return null;
      const meta = await this.movies.repo.loadTitleMetadata(id);
      if (meta === null) return null;
      return meta.episodes
        .filter((e) => e.season === season)
        .map((e) => ({ episode: e.episode, airDate: e.airDate }))
        .sort((a, b) => a.episode - b.episode);
    } catch (err) {
      this.log(`[notesd] direct stream: could not read season ${season} of TMDB tv ${tmdbId}: ${messageOf(err)}`);
      return null;
    }
  }

  /**
   * An anime's key for the anime embeds (src/directStream/anime.ts), or null. Only a title whose
   * original language is Japanese is looked up. The episode is found by its TMDB air date, so the
   * title is stored first (its episode list holds the dates).
   */
  async animeRef(target: StreamTarget, mapper: AnimeMapper): Promise<AnimeRef | null> {
    try {
      if ((await this.originalLanguage(target)) !== 'ja') return null;
      if (target.kind === 'movie') return await mapper.lookup({ kind: 'movie', tmdbId: target.tmdbId, airDate: null });
      const id = await this.ensureTitle(target);
      if (id === null) return null;
      const meta = await this.movies.repo.loadTitleMetadata(id);
      const airDate = meta?.episodes.find((e) => e.season === target.season && e.episode === target.episode)?.airDate ?? null;
      return airDate === null ? null : await mapper.lookup({ kind: 'tv', tmdbId: target.tmdbId, airDate });
    } catch (err) {
      this.log(`[notesd] direct stream: could not look ${describeTarget(target)} up as an anime: ${messageOf(err)}`);
      return null;
    }
  }

  /**
   * What the player page calls the stream, in its tab and over the video: `Saltburn (2023)` for a
   * film, `Doctor X: Mafia in White S01E01` for an episode. Null when the title is not stored
   * (the page then shows the TMDB reference).
   */
  async titleLabel(target: StreamTarget): Promise<string | null> {
    try {
      const row = await this.movies.repo.titleById(titleId(target.kind, target.tmdbId));
      if (row === null) return null;
      if (target.kind === 'movie') return row.year === null ? row.title : `${row.title} (${row.year})`;
      const pad = (n: number): string => String(n).padStart(2, '0');
      return target.season === undefined || target.season === null || target.episode === undefined || target.episode === null
        ? row.title
        : `${row.title} S${pad(target.season)}E${pad(target.episode)}`;
    } catch (err) {
      this.log(`[notesd] direct stream: could not read the title of ${describeTarget(target)}: ${messageOf(err)}`);
      return null;
    }
  }

  /** Phase 3's resume hook: where a new session starts (state.ts streamResumePosition). 0 on any failure. */
  async resumeS(target: StreamTarget): Promise<number> {
    try {
      const slot = streamSlot(target);
      if (slot === null) return 0;
      return streamResumePosition(await this.movies.repo.lastStreamPlay(slot.titleId, slot.play.season, slot.play.episode));
    } catch (err) {
      this.log(`[notesd] direct stream: could not read the resume position of ${describeTarget(target)}: ${messageOf(err)}`);
      return 0;
    }
  }

  /**
   * One position report of the player page (R2.4): written on the session's one `movie_plays` row.
   * Emits 'play' when the row opens or closes, never per report, as a VLC play does. Null when the
   * target has no slot or its title cannot be stored.
   */
  async recordPosition(session: StreamSessionRef, reading: StreamReading): Promise<StreamPositionWrite | null> {
    const slot = streamSlot(session.ref);
    if (slot === null) return null;
    const id = await this.ensureTitle(session.ref);
    if (id === null) return null;
    const written = await this.movies.repo.recordStreamPosition({
      sessionId: session.id,
      titleId: id,
      season: slot.play.season,
      episode: slot.play.episode,
      provider: session.source.provider,
      host: this.movies.host,
      positionS: reading.positionS,
      durationS: reading.durationS,
      ended: reading.ended,
      at: this.now(),
    });
    if (written.created || written.closed) this.emit('play', id);
    // The session moved to another provider since its play opened (the film kept stalling, or the stream
    // broke): the play, and the title's channel, name the one that plays now.
    const moved = !written.created && !written.closed && written.play.provider !== null && written.play.provider !== session.source.provider;
    if (moved) {
      try {
        await this.movies.repo.setStreamPlayProvider(written.play.id, session.source.provider);
      } catch (err) {
        this.log(`[notesd] direct stream: could not rename the play of ${describeTarget(session.ref)}: ${messageOf(err)}`);
      }
    }
    // The page's first report: the stream really plays, so this is how the title is streamed from now on.
    if (written.created || moved) {
      const key = { titleId: id, host: this.movies.host, season: slot.play.season, episode: slot.play.episode, at: this.now() };
      const torrent = session.torrent ?? null;
      try {
        await this.movies.repo.recordChannel(torrent !== null ? { ...key, channel: 'torrent', infoHash: torrent.infoHash ?? null } : { ...key, channel: 'cloud', provider: session.source.provider });
      } catch (err) {
        this.log(`[notesd] direct stream: could not record how ${describeTarget(session.ref)} plays: ${messageOf(err)}`);
      }
    }
    return written;
  }

  /**
   * A soak session's page first reported the film playing (the position route's soak branch): the torrent really plays,
   * so the title's channel on this host is that torrent and the Stream side lists it. Nothing else of a play is written:
   * no `movie_plays` row, no play event, no watch state, no event at all. The title row is ensured first. Never throws:
   * a failure is one log line, and the soak plays on.
   */
  async recordSoakChannel(session: StreamSessionRef): Promise<void> {
    const torrent = session.torrent ?? null;
    if (torrent === null) return;
    try {
      const slot = streamSlot(session.ref);
      if (slot === null) return;
      const id = await this.ensureTitle(session.ref);
      if (id === null) return;
      await this.movies.repo.recordChannel({ titleId: id, host: this.movies.host, season: slot.play.season, episode: slot.play.episode, at: this.now(), channel: 'torrent', infoHash: torrent.infoHash ?? null });
    } catch (err) {
      this.log(`[notesd] direct stream: could not record how ${describeTarget(session.ref)} plays (soak screen): ${messageOf(err)}`);
    }
  }

  /**
   * How the target's title was last streamed on this host (a series has one answer for all its
   * episodes) and which kinds of stream last found nothing. Null when nothing is recorded, or on
   * any failure: the play then goes the long way.
   */
  async channel(target: StreamTarget): Promise<TitleChannel | null> {
    try {
      const id = titleId(target.kind, target.tmdbId);
      const row = await this.movies.repo.channelOf(id, this.movies.host);
      if (row === null) {
        // No row yet (a title streamed before the table existed, or copied in): its last stream play says.
        const last = await this.movies.repo.lastStreamPlayOfTitle(id, this.movies.host, STREAMING_SITES);
        if (last === null || last.provider === null) return null;
        const torrent = last.provider === TORRENT_PROVIDER_NAME;
        return { channel: torrent ? 'torrent' : 'cloud', provider: torrent ? null : last.provider, infoHash: null, siteUrl: null, season: last.season, episode: last.episode, playedAt: last.startedAt, cloudFailedAt: null, torrentFailedAt: null };
      }
      const methods: Record<string, TitleMethod> = {};
      for (const m of await this.movies.repo.methodsOf(id, this.movies.host)) {
        methods[m.method] = { provider: m.provider, infoHash: m.infoHash, siteUrl: m.siteUrl, season: m.season, episode: m.episode, playedAt: m.playedAt };
      }
      return {
        channel: row.channel,
        provider: row.provider,
        infoHash: row.infoHash,
        siteUrl: row.siteUrl,
        season: row.season,
        episode: row.episode,
        playedAt: row.playedAt,
        cloudFailedAt: row.cloudFailedAt,
        torrentFailedAt: row.torrentFailedAt,
        methods,
      };
    } catch (err) {
      this.log(`[notesd] direct stream: could not read how ${describeTarget(target)} was last played: ${messageOf(err)}`);
      return null;
    }
  }

  /**
   * The owner blacklisted a torrent: every title on this host forgets it as the torrent it last played through
   * (MoviesRepo.forgetTorrent), so the next Torrent Stream play asks the indexes. The ids of those titles.
   */
  async forgetTorrent(infoHash: string): Promise<string[]> {
    const ids = await this.movies.repo.forgetTorrent(infoHash, this.movies.host, this.now());
    for (const id of ids) this.emit('stream', id);
    return ids;
  }

  /** Every cloud provider, or every torrent, found nothing for the target's title on this host. Never throws. */
  async channelFailed(target: StreamTarget, kind: 'cloud' | 'torrent'): Promise<void> {
    try {
      const id = await this.ensureTitle(target);
      if (id === null) return;
      await this.movies.repo.recordChannelFailure(id, this.movies.host, kind, this.now());
      this.emit('stream', id);
    } catch (err) {
      this.log(`[notesd] direct stream: could not record that no ${kind} source streams ${describeTarget(target)}: ${messageOf(err)}`);
    }
  }

  /**
   * A streaming site's player started the target (the /idlix, /lk21, /flicksy, /dramacool skills
   * and the streaming tools report it): one play row with the site as its provider, and the title's
   * channel. Null when the target has no slot or its title cannot be stored.
   */
  async recordSitePlay(target: StreamTarget, site: string, siteUrl: string): Promise<{ titleId: string; playId: number } | null> {
    const slot = streamSlot(target);
    if (slot === null) return null;
    const id = await this.ensureTitle(target);
    if (id === null) return null;
    const input: SitePlayInput = { titleId: id, host: this.movies.host, site, siteUrl, season: slot.play.season, episode: slot.play.episode, at: this.now() };
    const play = await this.movies.repo.recordSitePlay(input, `site-${randomUUID()}`);
    this.emit('play', id);
    this.emit('stream', id);
    return { titleId: id, playId: play.id };
  }

  /** Daemon start: closes the stream plays this host left open (MoviesRepo.closeOpenStreamPlays). */
  async closeLeftOpen(): Promise<number> {
    return this.movies.repo.closeOpenStreamPlays(this.movies.host);
  }

  private emit(reason: 'play' | 'stream', id: string): void {
    try {
      this.movies.events.changed(reason, { titleIds: [id] });
    } catch (err) {
      this.log(`[notesd] direct stream: a change listener threw: ${messageOf(err)}`);
    }
  }
}
