# Movies

The Movies library is notesd's record of what you watch: which films and series you have, what
you watched, when, and how far you got. It scans the folders you name, looks every video up on
TMDB, shows the result as a poster grid at `/movies`, plays files in the Windows VLC and follows
the position while they play. A second side of the same page, Stream, lists the titles that
stream on this machine, your watch list and a daily list of what is trending on torrents, and
plays them in notesd's own player (see [The Stream side](#the-stream-side) and
[streaming.md](streaming.md)). On a title's page Play goes where the title last played, a caret
names another source, and every person, studio and genre opens its own list. Eight `movies_*` MCP
tools answer questions about all of it from Claude Code (`/n ...`) and from the wall's chat.

![The poster grid of a real library: a film paused in VLC first, then the titles in progress](img/movies/grid.png)

The pictures on this page show the owner's real library, taken from the running daemon without
pressing anything that writes (see [Proving a change](#proving-a-change)). Two are the exception:
the unmatched list and the assign dialog show a generated library, because the names of files a
scan could not place are not something to publish from a real disk. The tool calls in the tables
further down were run against that same generated library of `verify.sh up --movies` (six titles,
a fake TMDB, a fake VLC), so their titles, ids and paths are the fixture's.

## What sets it apart

| | What it does | Where |
| --- | --- | --- |
| It keeps itself | The folders are polled, files are named from six filename shapes and matched on TMDB (a model names the unclear ones), and a moved file keeps its history. You type nothing in | [The scan](#the-scan) |
| It knows how far you got | Play starts VLC at the second you stopped and reads its position every 5 seconds; a film opened from Explorer is seen through VLC's recent list. Watch state is derived from that, never stored | [Playback](#playback), [Watch state](#watch-state) |
| One Play, every source | Play goes where the title last played. The caret names the source by hand: the file, a cloud stream, a torrent, or one of four sites, each row saying what it remembers | [The play menu](#the-play-menu) |
| Every name opens a list | A person, a studio or a genre on a title's page opens its titles with your marks on each. A genre's guide is written for that one title, with web search, once | [Names you can click](#names-you-can-click) |
| A watch list and a shortlist | "Interested" keeps a title for later. Trending on torrents lists the most seeded films and series you have not seen | [The Stream side](#the-stream-side), [Trending on torrents](#trending-on-torrents) |
| An episode's whole story | The book icon on an episode or a season retells it from published recaps on the web, and from the episode's own dialogue only when the web has nothing | [The Movies page](#the-movies-page) |
| Ask it | Eight tools in Claude Code and the wall's chat: history, filmographies, "play something", marks, who is on the poster. An answer about a title you are halfway through stops where you stopped | [What you can ask](#what-you-can-ask) |
| A broken VLC explains itself | A health log of every `vlc.exe`, driver resets and a lost picture included, and `/trace-vlc-bug` to read it | [The VLC health log](#the-vlc-health-log), [Tracing a VLC problem](#tracing-a-vlc-problem-trace-vlc-bug) |

Contents: [What sets it apart](#what-sets-it-apart) · [Setup](#setup) ·
[What is stored](#what-is-stored) · [The scan](#the-scan) · [Trailers](#trailers) ·
[Movie ids](#movie-ids) · [Watch state](#watch-state) · [The Movies page](#the-movies-page)
([Names you can click](#names-you-can-click) · [The play menu](#the-play-menu) ·
[The Stream side](#the-stream-side) · [Trending on torrents](#trending-on-torrents)) ·
[Playback](#playback) · [Continue and "play something"](#continue-and-play-something) ·
[The VLC health log](#the-vlc-health-log) ·
[Tracing a VLC problem](#tracing-a-vlc-problem-trace-vlc-bug) · [Two machines](#two-machines) ·
[What you can ask](#what-you-can-ask) · [Off switches and failure answers](#off-switches-and-failure-answers) ·
[Quirks and limits](#quirks-and-limits) · [Where the code is](#where-the-code-is) ·
[Proving a change](#proving-a-change)

## Setup

Put the folders, the TMDB token and VLC's settings file in `.env.local`, then run
`scripts/install.sh` (see [install.md](install.md)). The daemon applies the database migrations
itself at every start:

```
NOTESD_MOVIES_ROOTS=/mnt/c/Users/<you>/Videos:/mnt/c/Users/<you>/Downloads/Telegram Desktop
NOTESD_MOVIES_DONE_DIRS=Done
NOTESD_VLC_INI=/mnt/c/Users/<you>/AppData/Roaming/vlc/vlc-qt-interface.ini
TMDB_API_READ_ACCESS_TOKEN=<your TMDB v4 read access token>
```

Every setting is listed in [reference/configuration.md](reference/configuration.md). The ones that
change behaviour:

| Setting | What it changes |
| --- | --- |
| `NOTESD_MOVIES` | `off` builds nothing: no scan, no TMDB call, no VLC, and every route and tool answers `movies_off`. Default on. |
| `NOTESD_MOVIES_ROOTS` | The folders to scan, absolute, separated by `:`, searched recursively (24 levels deep). Empty: nothing is scanned on this machine and no pass runs on its own (VLC's recent list is read only when you press rescan), but the page, the tools and the titles already stored still work. |
| `NOTESD_MOVIES_DONE_DIRS` | Folder names (not paths, any case, default `Done`) that mean "watched". See [Done folders](#moved-deleted-and-done-folders). |
| `NOTESD_MOVIES_SCAN_MS` | Pause between passes, default two minutes. |
| `NOTESD_MOVIES_MIN_SECONDS` | Videos shorter than this (default 900, 15 minutes) never reach TMDB. |
| `NOTESD_MOVIES_FALLBACK_MODEL` | The Claude model asked to name a file TMDB could not match (default `haiku`); `off` disables it. |
| `NOTESD_MOVIES_STORY_MODEL` | The Claude model that writes a story (an episode's or a season's) and a genre's guide (default `sonnet`); `off` disables them. |
| `TMDB_API_READ_ACCESS_TOKEN` / `TMDB_API_KEY` | The token is preferred; the key is used only without one. With neither, files are still registered, all unmatched as `no_tmdb_credentials`. |
| `NOTESD_VLC_INI` | VLC's `vlc-qt-interface.ini`. Unset: films opened from Explorer are not seen, only plays started by notesd. |
| `NOTESD_VLC_BIN`, `NOTESD_CURL_EXE` | The Windows `vlc.exe` and `curl.exe`. Play needs both, WSL interop and `wslpath`. |
| `NOTESD_VLC_HTTP_PORT`, `NOTESD_VLC_POLL_MS` | First port tried for VLC's HTTP interface (default 47318, then the next nine) and how often a playing VLC is read (default 5 s). |
| `NOTESD_VLC_EXTRA_ARGS` | Extra `vlc.exe` arguments for every launch. See [Playback](#playback). |
| `NOTESD_VLC_HEALTH_MS` | How often every `vlc.exe` is sampled (default 30 s); `0` turns the health log, incidents and hang detection off. 1 to 4999 is rejected at start. |

## What is stored

| Thing | Table | Scope | Lifetime |
| --- | --- | --- | --- |
| Title | `movie_titles` | Shared | One per TMDB film (`movie-<tmdb id>`) or series (`tv-<tmdb id>`). Never deleted, even when every file is gone. Holds the poster path, release date, synopsis, runtime, genres, the trailers (see [Trailers](#trailers)), and your watched flag, "interested" and "not interested" marks, rating, review link and the other names you call it. |
| Studios, people, credits | `movie_companies`, `movie_title_companies`, `movie_people`, `movie_credits` | Shared | Stored with the title on its first match: up to 40 cast with character names, and up to 20 each of directors, writers, producers and creators. |
| Episode | `movie_episodes` | Shared | Every episode TMDB lists for a series, with name, air date, runtime and synopsis, whether or not you have its file. |
| Episode mark | `movie_episode_marks` | Shared | Your "finished" mark on one episode, with or without a file: an episode seen somewhere else. Kept apart from `movie_episodes`, which is replaced on every metadata fetch. |
| File | `movie_files` | Per host | One row per video path on one machine: size, mtime, duration, season and episode, status (`matched`, `unmatched`, `pending`) and reason. Soft-deleted: a file that leaves the disk keeps its row with `deleted_at`. |
| Play | `movie_plays` | Per host | One row per play: start, end, position reached, duration, and source (`live` for a VLC notesd started, `vlc_recents` for one read from VLC's recent list, `stream` for the direct-stream player page, and for a play on a streaming site: one closed row with the site as provider and no position). A file play names its file. A stream play has no file: it names its title, season and episode (none for a film), the provider, and its player session (one row per session). Never deleted, and it outlives its file. |
| Stream source | `movie_stream_sources` | Per host | One row per film or episode this machine resolved: the provider that last resolved it, manifest kind, best height, whether it had an English subtitle, `verified_at`, and `stale_at` with `failure` when a resolve last found no source. A film is season 0, episode 0. Written after every resolve; a failure of the streaming Chrome itself writes nothing. |
| How it was last streamed | `movie_title_channels` | Per host | One row per title: the channel it last really played through here (`cloud` with the provider, `torrent` with the info hash, `site` with the site and the title's page there), the season and episode of that play, and when every cloud provider, and every torrent, last found nothing. A play with no source named asks that channel first ([streaming.md](streaming.md#what-played-last-time-plays-first)). A file played in VLC is not kept here: it is read from the plays. |
| What last played it, per method | `movie_title_methods` | Per host | One row per title and method (`cloud`, `torrent`, or a streaming site by name): the cloud provider, the torrent's info hash or the title's page on the site, with the season and episode of that play. Written with the row above, and kept when another method plays the title later, so a play that names its method goes back to the same provider, torrent or page ([the play menu](#the-play-menu)). |
| What a genre means for a title | `movie_genre_guides` | Shared | One row per title and genre: the short description and the list of titles Claude collated with web search when you first clicked that genre on the title's page ([Names you can click](#names-you-can-click)). No watch state: the marks are read when it is shown. |
| Title TMDB does not list | `movie_site_titles` | Per host | A title played on a streaming site that has no TMDB entry, so no row in `movie_titles`: its name, year, and the poster, synopsis, country, status and genres its page on the site gives, with the episode last played. Removed only by its button on the Stream side. |
| Dialogue | `movie_dialogues` | Shared | One row per film or episode: the lines of its English subtitle as a stream source carried them, read when an episode's story has no published recap ([streaming.md](streaming.md#what-a-title-says-its-story)). Read once and kept. |
| Story | `movie_stories` | Shared | One row per film, season or episode: the story Claude wrote when you pressed a book icon, its sections per episode, the sources it was written from and whether it came from the web or the dialogue. Written once and kept. |
| Movie id | `movie_ids` | Shared | The `M-23T4` id of every title and every episode. See [Movie ids](#movie-ids). |

`MoviesRepo` (`src/movies/repo.ts`) is the only writer of these tables. Watch state is not in any of
them: it is derived when read. Posters and backdrops are not stored either: the page hotlinks them
from `TMDB_IMAGE_BASE`. Scope says what two daemons on one Postgres would share; each machine has
its own database now, so in practice everything here is this machine's (see
[Two machines](#two-machines)).

A title first met through a stream is stored like any other (TMDB details, credits, episodes), but
it stays out of the Library grid until it has a file: the Library lists titles that have a file
row (any host, deleted files included), and titles that were never streamed. Opened by id
(`/movies/<id>`, `movies_get`) it shows like any title, with its stream plays. A title is on the
Stream side while one of its source rows on this machine was verified within
`NOTESD_STREAM_FRESH_DAYS` and is not stale, while a streaming site or a torrent is how it was
last played here, or while it is marked interested (see [The Stream side](#the-stream-side)).

## The scan

`MoviesService` (`src/movies/service.ts`) runs one pass five seconds after the daemon starts, then
one every `NOTESD_MOVIES_SCAN_MS`. It polls and never watches: the roots are normally under
`/mnt/c`, which is drvfs, and drvfs sends WSL no inotify events for changes made on the Windows
side. The rescan button on the page (and `POST /api/movies/sync`) starts a pass at once; while one
runs, further requests share a single follow-up pass.

One pass (`src/movies/sync.ts`), in order:

1. Walk the roots for `mkv`, `mp4`, `avi`, `m4v` and `webm` files. Symlinks are never followed. A
   folder that cannot be read is skipped, and the files already known under it are left alone.
2. Pair each known file that is missing with a newly appeared file of the same name and size: that
   is a move. What is still missing is marked deleted.
3. Record a done signal for every file that sits in a Done folder.
4. Register new files, but only once two passes in a row saw the same size and modification time.
   A download in progress waits (`waiting` in the pass report).
5. `ffprobe` each new file for its duration, two at a time. Shorter than the minimum: unmatched,
   `too_short`. Unreadable: unmatched, `probe_failed`. No `ffprobe` binary: new files wait.
6. Parse the path, ask TMDB, store the title's metadata the first time a title is matched.
7. Read VLC's recent list (see [Films opened from Explorer](#films-opened-from-explorer)).
8. Look up the trailers of up to ten titles that were stored before trailers were kept (see
   [Trailers](#trailers)).

A pass that wrote anything emits `changed` on `/api/movies/events`, and the page reloads.

### The six filename shapes

`src/movies/parse.ts` reads only the file name and its parent folder. A folder above them (a Done
folder, a collection folder) is never part of the title. The parent folder lends only what the file
name lacks: its title when the file has none, its year when it names the same film, its season.

| Shape | Example | Read as |
| --- | --- | --- |
| Release name with dots | `How.to.Make.a.Killing.2026.1080p.WEB-DL.x265.6CH-Pahe.in.mkv` | film "How to Make a Killing", 2026 |
| Release name with underscores or spaces | `The_Rivals_of_Amziah_King_2026_1080p_BluRay_x265_DD+5_1_Pahe_in.mkv` | film "The Rivals of Amziah King", 2026 |
| Year only in the folder | `Oldboy (2003)/Oldboy.mkv` | film "Oldboy", 2003 |
| `SxxEyy` in a season folder | `Mobland S01 WEB-DL 1080p x265 6CH [Pahe.in]/MobLand.S01E02.Eye.for.an.Eye.1080p.WEB-DL.x265.6CH-Pahe.in.mkv` (or a bare `S01E02.mkv` in that folder) | series "MobLand", season 1, episode 2 |
| Absolute numbering | `One Piece - 405 720p WEB-DL x264 2CH [Pahe.in].mkv` | series "One Piece", episode 405 counted from the first; mapped to a season and episode through TMDB's episode list |
| Two films in one folder | `Nezha (2019)/Ne.Zha.2.2025.1080p.WEB-DL.x265.6CH-Pahe.in.mkv` | film "Ne Zha 2", 2025: the file carries its own year, so the folder lends nothing |

The title ends at the first release tag (resolution, source, codec, audio) or season marker.
Bracketed parts (`[Pahe.in]`) and the `Pahe.in` suffix are dropped. The year is the last year-like
token before that point and never the first token, so `1917.2019.1080p...` is "1917" from 2019. The
spec is the table in `tests/fixtures/movies/filenames.ts`.

### TMDB matching

`src/movies/match.ts` turns the parsed name into one TMDB title or a reason:

- An episode searches series only, a name with a year and no episode searches films only, a name
  with neither searches films and then series. A search with a year that finds nothing is repeated
  without it.
- Each of the first ten candidates gets a confidence from 0 to 1: title similarity (1 when equal
  after removing case, accents and punctuation; 0.95 when equal without spaces, so "Nezha" is "Ne
  Zha"; otherwise the share of common words) plus a year adjustment (0 for the same year, -0.1 one
  year off or when the candidate has no date, -0.5 further off; a later season's year costs a series
  nothing).
- 0.85 or more is a match. The best candidate wins; on a tie the earlier one in TMDB's order.

`src/movies/tmdb.ts` is the only module that talks to TMDB. When TMDB cannot be reached at all
(network error, timeout, 401, 403, 429 or 5xx) the pass stops calling it, the remaining files stay
`pending` with `tmdb_error`, and the next pass retries them; an error for one title alone leaves
only that file pending. A title's metadata is fetched once, when it is first matched; it is not
refreshed afterwards. The exceptions are the trailers of a title stored before trailers were kept,
and the original language, which is filled in the first time a stream or the Trending list needs
it.

### Trailers

TMDB lists the videos of every film, series and season, and notesd keeps one of them per title and
one per season: its YouTube video id, in `movie_titles.trailer_key` and `season_trailers`. Nothing
is searched on the web and YouTube's API is never called, so there is no key and no cost.

- **Where it comes from.** The title's details request asks for its videos in the same call
  (`append_to_response=videos`), and so does each season's request. A new title costs no extra
  request.
- **Which video.** `pickTrailer` (`src/movies/tmdb.ts`) looks only at YouTube videos of type
  Trailer or Teaser. A trailer beats a teaser, an official video beats an unofficial one, and among
  equals the newest wins. Featurettes, clips and videos on other sites are never used.
- **Titles stored earlier.** A title with no `trailers_checked_at` was stored before trailers were
  kept. Each pass asks TMDB for the videos of up to ten of them (`TRAILER_BACKFILL_PER_PASS`): one
  request for the title and one per season its episode list names. A title is marked checked
  whether or not TMDB lists a trailer, and when TMDB no longer has it (404). When TMDB cannot be
  reached the rest wait for the next pass.
- **Once.** Like the rest of the metadata, a title's trailers are read once. A trailer TMDB adds
  later does not arrive on its own.

### The Haiku fallback

When no candidate is confident, `src/movies/fallback.ts` asks a Claude model (Haiku by default, on
your `claude` login, no tools, one turn) for the title, year and kind from the raw file and folder
names. Its answer goes through the same TMDB search and the same 0.85 rule; an answer of `null`
(a phone clip, a screen recording) leaves the file unmatched. It is one call per file and never
repeated: a file that ends up `no_match` or `low_confidence` is not looked at again until you assign
it by hand. Files shorter than the minimum never get there. Without a `claude` binary there is no
fallback, and a call that fails or takes over a minute counts as no answer.

### The unmatched list

A file that is not in the library sits in the unmatched list of the machine that holds it:

| Reason | Shown as | Meaning | Retried? |
| --- | --- | --- | --- |
| `too_short` | shorter than 15 minutes | Under `NOTESD_MOVIES_MIN_SECONDS`. No TMDB lookup. | No |
| `no_match` | no TMDB match | TMDB returned no candidate, with or without the fallback. | No |
| `low_confidence` | TMDB match not confident | Candidates, none at 0.85. | No |
| `probe_failed` | ffprobe could not read it | No duration could be read. | When the file's size or mtime changes |
| `no_tmdb_credentials` | no TMDB credentials | Neither TMDB setting is present. | On the first pass after a credential is set |
| `tmdb_error` (status `pending`) | TMDB could not be reached | TMDB was down during the pass. | Every pass |

![The unmatched list with four reasons](img/movies/unmatched.png)

The link icon on a row opens the assign dialog: it searches TMDB with the parser's guess, you pick
film or series, choose a result, and for a series set season and episode (prefilled from the name).
Assigning stores the title if it is new and moves the file into the library. A result already in
the library says so.

![Assigning a title by hand](img/movies/assign.png)

### Moved, deleted and Done folders

- A known file that is gone from disk while a new file with the same name and size appears under
  the roots was moved. It keeps its row, its plays and its id; only the path changes.
- A known file that is gone and has no such twin is deleted: `deleted_at` is set, the row, the
  title and the plays stay. Deleting is not watching; see [Watch state](#watch-state).
- A file found in, or moved into, a folder whose name is in `NOTESD_MOVIES_DONE_DIRS`, at any depth
  below a root, gets a done signal (`done_at`) and counts as finished. The signal is recorded once
  and stays when the file later leaves the folder.

### Films opened from Explorer

VLC writes its recent list when it exits. With `NOTESD_VLC_INI` set, every pass reads
`[RecentsMRL]` from that file (`src/movies/vlc/recents.ts`) and turns each `file:///C:/...` entry
into a play observation with source `vlc_recents`:

- An entry for a known file is recorded only when it says something the file's last play does not
  (a position more than 10 seconds away), so a play notesd followed live is not counted twice.
- An entry with time 0 or -1 means "opened, position unknown". It is recorded only when the file
  has no play yet, and gives `in_progress` while the file is on disk and `seen` once it is deleted.
- An entry whose file is no longer on disk is matched to a title by its name and stored as an
  already deleted file, so films watched and deleted before notesd knew them still have history.

## Movie ids

Every title has an id like `M-23T4`, and so has every episode of a series, with or without a file.

- Shape: `M-` and four characters from `0-9A-Z`. A note id (`A-B32`) has three characters after the
  dash, a session node id (`A0-3G`) two on each side.
- The database writes them, never application code. `movie_next_id()` scrambles a sequence over the
  1,679,616 possible ids, so they look random and never repeat. Each machine's database hands out its own, so a title first
  stored after the databases were split can have another id on the other machine.
  Triggers on `movie_titles`, `movie_episodes` and `movie_files` register an id for every new title,
  every episode row and every season and episode a file names (`drizzle/0018_movie_ids.sql`). An
  episode keeps its id when the title's metadata is rewritten. Never invent one.
- Lookup is case-insensitive, but the dash is required (`m-23t4` works, `M23T4` does not), because
  a film can be called "M3GAN". Note ids tolerate a missing dash; movie ids do not.
- `movie-<tmdb id>` and `tv-<tmdb id>` stay the keys of rows and routes and still work everywhere.

Where an id is accepted and shown:

| Place | Behaviour |
| --- | --- |
| The title's page | The title's id is the first fact under the heading; each episode row carries its own. |
| `/movies/<id>` | Opens the title. An episode's id opens its series scrolled to that episode, with the row marked, even when the season has no file. |
| `GET /api/movies/<id>` | Answers the title; an episode's id answers its series. |
| The `movies_*` tools that take a `title` (`movies_get`, `movies_history`, `movies_continue`, `movies_pictures`, `movies_mark`, `movies_refresh`) | `title` takes a movie id. In `movies_get` an episode's id answers that episode first; in `movies_continue` it plays exactly that episode; in `movies_mark` it takes `watched` only. |
| Wall chat | An id in an answer is a chip. Clicking it opens the movie pop-up (`MovieModal`) with Play and a button to the page (`web/src/lib/chatSegments.ts`). While VLC has that title open (for an episode's id, that episode) the pop-up follows it like the title's page: the outline and badge on the poster, and the state and position beside Play, re-read every five seconds. |
| Claude Code | The MCP instructions tell Claude to write `[M-23T4](http://localhost:7317/movies/M-23T4)`, and the `note-links` mod links a bare id the same way. See [claude-code.md](claude-code.md). |

A movie id written as a note link (`/?note=M-23T4`) still opens the movie, on the wall and in the
terminal.

## Watch state

State is derived at read time by `src/movies/state.ts` and nowhere else. It is never stored.

An episode you marked finished by hand (`movie_episode_marks`) is finished, whatever its files or
plays say. On a series' page each season has one button that marks all of its episodes, and an
episode without a file has its own check icon. The notice after a season click offers an undo
that takes back exactly the marks that click made. Clearing a mark never un-finishes an episode a
play or a file flag finished.

A file's state comes from the file row and its last play. "Last play" is the newest play whose
position is known; when no play has a position, the newest play.

| State | Decided by |
| --- | --- |
| `finished` | The file's watched flag, or a done signal, or the last play reached 90 % of the duration (VLC's own length reading, else ffprobe's). |
| `in_progress` | The file is on disk and was played: a position above 0, or opened with the position unknown. |
| `unwatched` | The file is on disk and was never played (or left at 0). |
| `dropped` | The file is deleted and was played partway. |
| `seen` | The file is deleted and every play of it is "opened, position unknown". |
| `removed_unwatched` | The file is deleted and was never played. |

A title's state comes from its files:

- The title's own watched flag makes it `finished`, whatever the files say.
- A film takes the most-watched state any of its files has, in the order `finished`, `in_progress`,
  `dropped`, `seen`, `unwatched`, `removed_unwatched`.
- A series is `finished` when every file is. It is `in_progress` when something was watched and a
  file on disk is still unfinished. With nothing watched it is `unwatched`, or `removed_unwatched`
  when no file is left. Otherwise (something watched, nothing left on disk to watch) it is `dropped`
  when a file was dropped or deleted unwatched, else `seen`.
- An episode with several copies is finished when any copy is.
- A stream counts as one more copy. A streamed film or episode has one stream source whose last
  play is its newest stream play. It is never deleted and has no duration of its own, so it is
  `finished` at 90 % of the duration the player reported, `in_progress` when played past 0 or
  opened with the position unknown (a play on a streaming site), and `unwatched` otherwise. A film puts it in the precedence list with its files. An episode is
  finished when any copy or the stream is; otherwise the stream decides when it was played after
  the episode's primary copy (or there is no copy), and the primary copy decides when not.

Play resumes at the last known position, or from the start when there is none or the file is
finished. The stream player resumes a film or an episode at its last stream play's position, with
the same rule (plays copied in from the other machine count; its newer plays are not seen).

## The Movies page

The film-slate icon in the rail or sidebar opens `/movies`. Coming from another page collapses the
sidebar, which holds nothing for Movies; its toggle (Alt+B) expands it again and it then stays. Two icons at the top left switch the
page between its two sides: Library, the files on your machines (this section), and Stream, the
titles verified to stream on this machine ([The Stream side](#the-stream-side)). Stream has no
entry of its own in the rail or sidebar. The header counts titles, films, series and what is in
progress.

**The grid.** One poster per title; a series is one poster. In progress comes first, then
unwatched, then finished, then titles with no file left, each by newest play. A chip names the
state (an unwatched poster has none), a bar under the poster shows how far into a film you are or
the share of episodes finished, and a title with no file left on any machine is dimmed and says
"no file left". It is never hidden.

**Marking from the grid.** With the pointer on a poster (or the keyboard inside it), a check icon
appears at its top right: one click sets or clears the title's watched flag, without opening the
title and without a confirmation. On a series that is the whole series, every season. On the Stream
side a bookmark icon beside it marks the title "interested" and a crossed-eye icon "not interested"
(see [The Stream side](#the-stream-side)); a title that carries one of the two marks shows that
icon lit on the Library side too, where a click clears it. The poster leaves the grid at the click, without a reload: a
title whose watched flag is set shows under `finished` (and `gone`) only, not under `all`, on both
sides. A title finished by playing it stays under `all`. The notice offers an undo, and a title
marked by mistake is still there under `finished`, where the same icon clears the flag.

**Filters.** The state pills (`all`, `unwatched`, `in progress`, `finished`, `gone`) carry counts.
`finished` includes `seen`; `gone` is about files, not state, so it overlaps the others. `all` leaves
out a title whose watched flag you set by hand. Three icons
choose all kinds, films or series, and the text box filters on title and year. The filter survives
opening a title and coming back.

![Filtering the grid by state, kind and text](img/movies/filter.gif)

**A title's page** (`/movies/<id>`): the poster, the movie id, release date, runtime or season
count, genres, kind and state; then Play, the trailer, the watched flag, the stars, the synopsis, the review,
the credits (studios, created by, directed by, written by, produced by) and the cast with their
characters (the first 18, with an icon for the rest).

![A film's page: id, facts, Play, the trailer icon, watched flag, stars, review, credits and cast](img/movies/film.png)

- **Play.** On a film the button reads "Play" or "Resume at 5:06". On a series it is Continue:
  resume the open episode or play the next one (see
  [Continue](#continue-and-play-something)). It is disabled with the reason as its label when the
  file is on the other machine, when no file is left, or when VLC cannot be started here.
- **The play menu.** The caret beside Play lists every way to play the title, to choose by hand.
  See [The play menu](#the-play-menu).
- **Trailer.** The screen icon beside Play plays the title's trailer from YouTube in a pop-up
  over the page, starting at once. The pop-up's header has a link that opens the same video on
  YouTube, for the videos whose owner does not allow playing them on other sites, and Esc, the X
  or a click outside closes it. When TMDB lists no trailer the same icon reads "Find the trailer on
  YouTube" and opens a YouTube search for the title in a new tab. On a series every season heading
  has its own icon, which plays that season's trailer or searches for it the same way. VLC is not
  involved, so it works for a file on the other machine and for a title with no file left.

  ![The trailer pop-up over a film's page](img/movies/trailer.png)

- **Watched flag.** The check icon sets or clears the title's watched flag, for the films whose
  credits you skip.
- **Stars.** 0 to 5, whole stars.
- **Review.** One text field, saved when it loses focus and only when the text changed. The review
  is an ordinary note written through `NotesService`: its body is `Review of <title> (<year>)`, your
  text and `#movie`, and the title links it by `review_note_id`. So `/n` and search find it, its
  revisions are kept, and it shows on the wall under `#movie`. Editing that note elsewhere changes
  what the field shows. Clearing the field keeps the note with its header.
- **Files or episodes.** A film lists its files; a series lists the seasons that have a file on any
  machine, one row per episode with its code, name, movie id, a progress meter, a watched icon and a
  play icon. A deleted file is flagged "deleted" with its date in the tooltip; a file on the other
  machine is flagged "on <host>". Seasons with no file anywhere are counted, not listed. Files of a
  series that match no episode are listed last, under Other files.
- **An episode's story.** The book icon between an episode's code and its name opens the whole
  story of that episode, every spoiler included, in a pop-up. The first press has it written:
  Claude searches the web for published recaps of the episode and retells it from them, with the
  sources as links under it; only an episode no recap covers is retold from its English subtitle
  (see [streaming.md](streaming.md#what-a-title-says-its-story)). That takes a minute or two
  (`NOTESD_MOVIES_STORY_MODEL`). The story is kept, so it is written once: after that the icon is
  filled and the story opens at once on this machine. Nothing is written until you press. When
  neither the web nor a subtitle tells it, the pop-up says so. Closing the pop-up while it is being
  written does not stop it.
- **A season's story.** The book icon on each season's row ("Narrate the full story of S01"; none on
  Specials) opens the story of the whole season, one section per episode under its code and name,
  written once from the web the same way and kept, its sources as links. An episode no recap covers
  says so, and nothing is made up for it. A season's story never reads a subtitle.
- **Download** (the Stream side, with direct streaming on). An arrow icon beside Play on a film's
  page, on each season's row and on each episode row puts the film, the season's aired episodes or
  the episode on this machine to watch later: a 1080p torrent first, else a cloud source at 1080p
  or lower, else a smaller torrent (on the office network a torrent that reaches no peer is asked
  once more through Cloudflare WARP before the cloud). A 1080p torrent this machine already holds
  part of comes before all of them. A series has no button at the
  top: its seasons carry it. The caret beside the icon opens "Choose how to download <name>": Best
  torrent (1080p), Cloud, or Pick a torrent… from [every torrent of it](#the-torrents-of-a-title).
  While it is queued or downloading a thin bar under the icon fills and its tooltip says how far;
  a season's bar is the mean of its episodes'. The page reads it again every 2.5 s while something
  of the title downloads and the tab is visible, and not otherwise. Done, the icon is filled and
  its tooltip names torrent or cloud and the size; failed, the tooltip says why and a click asks
  again. While it is queued, downloading or paused an X beside the caret ("Cancel the download of <name>")
  cancels it; what it already fetched stays, and is deleted on the Cache page. A download is kept until you
  delete it on the [Cache page](#the-cache-page). How it chooses, what it keeps and the pictures are
  in [streaming.md](streaming.md#downloading-a-title).
- **Folding a season.** The caret before a season's name hides its episodes and shows a count in
  their place ("56 episodes, 12 finished"); another press shows them again. The season's trailer
  and "finished" buttons stay. The fold is kept per title in this browser, so a long series opens
  the way you left it; the season of an episode opened by its movie id is always shown.

![A series' episodes: the season's trailer icon and its story icon, the first episode in progress at 7 %, the rest unwatched](img/movies/episodes.png)

**The pill.** The bar at the bottom asks the wall's chat about the page. On the grid it reads "Ask
about your movies"; on a title's page it reads "Ask about <title>", and "this film", "this
director" or "the main character" mean that title. The page rides on the message's first line
(`[Movies · MobLand (2025) · M-CTGS]`). See [What you can ask](#what-you-can-ask) and
[chat.md](chat.md).

<a id="names-you-can-click"></a>
**Names you can click.** On a title's page every genre, studio, director, writer, producer, cast
member and character is a link that looks like the text it replaces and underlines on hover.

| Click | What opens |
| --- | --- |
| A person | A pop-up: their photo, TMDB's biography (the first lines, with `more`), what they are known for and where and when they were born, then every film and series TMDB credits them on, with their role in each. Talk shows, news, appearances as themselves and "Thanks" credits are left out. |
| A studio | A pop-up: its logo, where it is and its parent company, TMDB's description when it has one (it has none for most studios, and then none is shown), then every film and series it made: all of TMDB's pages for it, the announced ones too. |
| A genre | A pop-up written for this title: what the genre is in it, and as many titles of that genre as Claude can name that are close to it in tone and premise (up to 60), each with one line on what they share. Comedy on one film is another list than Comedy on the next. |
| A character | No pop-up: it asks the chat "Who is Ruth, played by Jessica Henwick, in this film?" through the pill, at once. |

![The pop-up of a cast member: photo, biography, and their films newest first with the three mark buttons on each](img/movies/person.png)

![A studio's pop-up: its logo, where it is, its parent company and the titles it made](img/movies/studio.png)

![A genre's pop-up, written for one film: what science fiction is in WALL·E, and the titles closest to it with one line each](img/movies/genre.png)

- **The list is whole and newest first**, undated titles last: nothing is cut off, a studio of 300
  films lists 300 (the rows are drawn as you scroll). The line above it counts every title and
  their marks (`42 titles · 5 watched · 1 started · 2 interested · 1 not interested`).
- **Every title carries what you did with it**, read when the pop-up opens, never stored with the
  list: `started` (in progress or dropped), `file here` when a file is on this machine, its movie
  id when it is stored, and three icons at the right, lit when set: watched (finished, seen, or
  your watched flag), interested, not interested.
- **The three icons are buttons.** One click sets or clears that mark without opening the title,
  and the count line follows. A title the library does not hold is stored first, as a click on its
  row would, so its first mark takes a moment. Watched on a series is the whole series; a title
  finished by playing it stays watched when its flag is cleared, and the pop-up says so. An
  interested title is then on the Stream side's `interested` filter.
- **A click on a title opens the movie pop-up** over this one, the same pop-up a movie id in chat
  opens, with Play and the play menu. A title the library does not hold is stored first (its TMDB
  details, as its first stream would store it; `POST /api/movies/ensure`), which takes a moment and
  gives it a movie id; it stays out of the Library grid until it has a file. Esc or a click outside
  closes the movie pop-up first, then this one.
- **A genre is collated once.** The first click has Claude search the web for what critics and
  viewers say of this title's tone and premise and for what is recommended to people who liked it
  (`NOTESD_MOVIES_STORY_MODEL`, with WebSearch as its one tool; about a minute, and the pop-up
  says so). Each title it names is then looked up on TMDB by name and year, and one TMDB does not
  list is left out, never guessed. The result is kept per title and genre, so every later click
  opens at once. The refresh icon in the header searches and writes it again. A guide written
  before 2026-11-25, when a guide held 16 titles at most, is written again by itself on its next
  click; if that fails the short one is shown.
- **The header's icons.** The chat icon sends the question the name used to ask ("Tell me about
  Jessica Henwick (Ruth in this film) and list their other films and series. Mark the ones in my
  library."; for a genre "Recommend other Comedy films similar to ...") through the pill and
  closes the pop-up; the arrow opens the person's or studio's own page. A person's TMDB id rides
  on the question's first line (`· person 1202689`), so a shared name cannot answer about someone
  else. While an answer is still streaming the chat icon is not there, and a character waits.
- The answer panel lies over part of the page, so on a title's page it folds to its header line as
  soon as you press or turn the wheel anywhere outside it and the pill. Click the header to open
  it again. A pinned panel stays open, and every new answer opens unfolded.
- Under an answer that came from a name there is a Google icon, which opens a search for that
  entity in a new tab. In any answer, a film, series or person that is not in the library is a
  link to a web search for it; a title in the library is its movie id, as before.

<a id="the-play-menu"></a>
**The play menu.** Play goes where the title last played. The caret beside it names the source
instead, the way a [codename](streaming.md#codenames) does in chat, and every episode row has the
same caret for that episode. On a series' own menu the stream and site rows play the episode Play
would carry on with, and the menu's first line names it (`play S01E03 from`).

| Row | What it does |
| --- | --- |
| Downloaded file · VLC | Plays the file on this machine (a series: Continue), as Play does when there is one. |
| Find the download on pahe.ink | In its place when no file is here: the daemon runs the `/pahe` search for the title's name and year, and its best release (BluRay first) opens in a new tab; when pahe lists none, its search page opens. Nothing is downloaded for you. |
| Non Torrent stream | A cloud provider and never a torrent (`NTM`, `NTS`). The provider that streamed the title last is asked alone first, then the others. |
| Torrent stream | A torrent (`TM`, `TS`). The very torrent that last played this film or this episode is opened again, with no index asked; the indexes are searched only when none is remembered or its swarm has nothing now. On another episode of the series the row reads `last from a torrent on Nov 17, 2026`, and the indexes are searched for that episode. The button at the row's end opens [every torrent of it](#the-torrents-of-a-title). |
| Idlix, Lk21, Flicksy, Dramacool | Plays on that streaming site, in the streaming Chrome: from the page it played from last time, else from the one page the site's search returns for the name and year. Lk21 and Flicksy play films only, so a series lists Idlix and Dramacool. |

![The play menu on a film's page: the file, the two kinds of stream and the four sites, each with what it remembers](img/movies/play-menu.png)

<a id="the-torrents-of-a-title"></a>
- **Every torrent of the film or the episode.** The list button at the end of the Torrent stream
  row (on an episode row's menu too, for that episode) opens a pop-up with every candidate torrent:
  what the indexes list (their answer of the last ten minutes, a play's own included; the arrows
  ask them again), the torrents this machine opened for it before and the magnets pasted for it.
  Each row gives the release name, its height (`other` when the name says none), size, the seeds
  the index lists and the seeders the trackers know now, where it came from (the indexes, `magnet`,
  `played before`) and its audio language with how that is known (`heard` by Whisper,
  `file tags`, `name says`, `unknown`), then its flags: `played last` (what Torrent stream opens
  again first), `worked`, `on disk`, `failed` (hover for why), `blacklisted`, `heard dub`,
  `dub group ColdFilm`, `dub-named`, `left out: cam`. Two buttons per row: play that very torrent
  (as a pasted magnet: the original-language rule still holds, and the play stays on it), and
  blacklist it, or take it off the blacklist. A blacklist is per info hash, for every title: the
  torrent is never a candidate again, the titles that remembered it forget it (the next Torrent
  stream asks the indexes), and a play on it moves to another source. Listing joins no swarm.
  The same list and blacklist are `direct_stream_torrents` in chat
  ([streaming.md](streaming.md#the-torrent-candidates-of-a-title)).

  ![Every torrent of a film: the indexes' releases with their size, seeds, where from and audio, a play and a blacklist button each](img/movies/torrents.png)
- **Each row says what it remembers**: `VidRock first, as on Nov 18, 2026`, `the same torrent as
  on Nov 17, 2026`, `played S01E03 · Nov 16, 2026`, or `found nothing on Nov 15, 2026`. The row the
  title last played through is flagged `played last`.
- **What plays is remembered per method** (`movie_title_methods`), on the play's first position
  report or when a site's player runs, never when it is only asked for. So a torrent that played
  is still the one Torrent stream opens after a cloud provider played the title in between.
- **A play being started says what it is doing.** From the click until the play answers, a line
  beside Play follows it: first what was asked (`asking the torrents`), then the daemon's own
  stage for that title as it changes (`asking the torrent indexes`,
  `opening 3 torrents: <their names>`, `opening the player page`), with the seconds it has taken
  once that is two or more. The page reads it from
  `GET /api/movies/player` (`starting`) once a second, only while a play is being started, on the
  title's page and in the movie pop-up alike. A streaming site reports no stages, so its row
  says that the site's countdown can take a minute. A play started from an episode's row (its
  Play, its stream icon or its play menu) shows the same line on that row too, where the click
  was, since the big Play is out of sight from the episode list.
- **A site that cannot start it says why**: the site does not list it, lists several titles of
  that name (name one with `/idlix` in chat), or has no such episode.
- The movie pop-up has the same caret. There, Play itself streams a title that has no file here,
  which is how a title opened from a person's or a studio's list plays.

**No spoilers past where you are.** A question from a title you have started and not finished
carries your position, read from the daemon at the moment you ask (`· at 45:15 of 1:45:28`): the
followed VLC when it shows that title, else its stream on screen in the player page, else a film's
saved resume point. The chat leaves out what
happens after it and says so, unless you ask for spoilers outright. For a later message without
that part, and in `/n`, Claude reads `last_play` from `movies_get` again before it talks about the
plot, and never reuses a position from earlier in the conversation.

**Controls.** The Library / Stream switch, Back to the library (Back to Stream on a title opened
from Stream), and on the Library side the unmatched list with a count of this machine's unmatched
and pending files (`/movies/unmatched`) and Rescan the library, which starts a pass at once. Over
a grid they share one row with the filters: the switch first, a hairline, the state pills, the
kind icons and the text filter, then the Library's two buttons at the right. On a title, the
unmatched list or an empty page they are a toolbar of their own. Going back to a grid (the
Back arrow or the browser's Back) scrolls it to the row it was left at, per side, so a title
opened from far down the grid returns there and not to the first row.

**Live updates.** The page listens on `/api/movies/events` and reloads on every change, reads
everything again once a minute while the tab is visible, and while a play is followed re-reads the player
and the open title every five seconds.

### The Stream side

The Stream icon at the top of `/movies` opens `/movies?side=stream`: the same poster grid and
filters, filled from `GET /api/movies/stream` instead of the library. A title is on it only when a
provider returned a playable stream for it on this machine within the freshness window
(`NOTESD_STREAM_FRESH_DAYS`, 7 days by default) and its last try did not fail, or when it was
last played here on a streaming site (`/dramacool summer vacation 3`: such a title has no source
to verify, and stays for as long as the site is how it plays). Nothing else is shown there, so
every poster plays. A title with no file is not dimmed on this side, and there is
no `gone` pill. A title last played here from a torrent is listed too, for as long as a torrent is
how it plays: a torrent play verifies no provider's source. The title played last is first, at the top left, whatever its state; a title that
was verified but never played comes after, newest first. "Played" counts a play through any stream channel here, a
torrent soak's play on the soak screen included: such a play writes no play row, so the list orders by the later of a
title's newest play and the time its channel was last recorded (`streamed_at`), and a title the soak just proved is at
the top. The header says how many titles are
verified and over how many days.

![The Stream side: the titles verified to stream on this machine, with the same filters as the library](img/movies/stream.png)

Titles get onto it by being streamed: `/direct-stream <title>` from Claude Code (see
[streaming.md](streaming.md)) or a play from this page. Nothing fills it in the background. An
empty Stream side says so, and with direct streaming off it says how to turn it on.

**Interested.** The bookmark icon, on a Stream poster under the pointer or on a title opened from
Stream, puts the title on your watch list: the `interested` filter. That filter shows every title
you marked and have not finished yet, whether or not anything verified that it streams here, so a
title marked from a person's or a studio's pop-up is there too; such a title shows under
`interested` only, not under `all`, and its Play looks for a source when you press it. A title you
finish, or flag watched, leaves the filter; the same icon takes it off by hand. "Interested" and
"not interested" never stand together: setting one clears the other.

**Not interested.** On a Stream poster under the pointer, or on a title opened from Stream, the
crossed-eye icon marks it "not interested".
The title leaves the grid and shows only under the `not interested` filter, where the same icon
puts it back; the notice offers an undo.
A title you finish by hand (the check icon) shows under `finished` only.

A poster opens the title's page at `/movies/<id>?side=stream`, the same page as from the library
(poster, facts, people, trailer, review), with one more line under the facts naming the stream
source: provider, best quality and whether it has an English subtitle (`Stream: VidFast · 2160p ·
English subtitle`). A series' line counts its verified episodes, a film whose source failed says
`Stream: no source answered on <day>`, and a title nothing verified yet says that Play checks it.

![A series opened from the Stream side: the stream line, how it last played here, Play with its caret, the trailer, watched, interested and not interested icons](img/movies/stream-title.png)

Every title's page, on either side, also says how it was last played on this machine, which is
where Play goes again unless you name another source:

| The line | Meaning |
| --- | --- |
| `Previously played through VLC (Downloaded File)` | A file on this machine, in VLC |
| `Previously played through VidRock (Non Torrent)` | A cloud provider's stream, by its name |
| `Previously played through Magnet (Torrent)` | A torrent |
| `Previously played through Dramacool` (`Idlix`, `Lk21`, `Flicksy`) | A streaming site |
| `Never been played before` | Nothing was played here, and the title is unwatched |
| `Not played on this machine yet` | Nothing was played here, but the title is not unwatched: it was marked by hand, or its play came in with the copy of the other machine's data |
| `... · all Non Torrent stream methods failed on <day>` | Every cloud provider found nothing that day |
| `... · all Torrent stream methods failed on <day>` | Every torrent found nothing that day |
| `... · all Direct (Non Torrent and Torrent) stream methods failed, last on <day>` | Both did |

A played title's line carries the episode and the day (`· S01E03 · Nov 18, 2026`), and a kind that
failed since (`· Non Torrent found nothing on Nov 17, 2026`). A failure is what happened that day,
not a verdict: Play tries again whenever you ask. What a play with no source named does with all
this is in [streaming.md](streaming.md#what-played-last-time-plays-first).

**From streaming sites.** Under the grid, a title played on a streaming site that TMDB does not
list has its own section: the site's poster, its name, year and the episode last played. It has no
page. Its poster (or the play icon) plays the next episode on the site again, the second icon the
last episode once more, and the cross takes it off the list.

- **Play** asks the daemon to resolve the title and open the player full screen in the streaming
  Chrome, with no further click; the page says "opening in the streaming Chrome". A title last
  played from a torrent goes to the torrents first. A title last played on a streaming site still
  asks the cloud providers and the torrents first (the button says "on Dramacool, where it played
  last time"); the site, at the page it played from, is asked only when those found nothing, and
  then the other sites ([streaming.md](streaming.md#what-played-last-time-plays-first)). When
  nothing at all can play it, the source is marked stale, the page says "no provider could stream <title> now; it
  leaves the Stream grid", and the title is gone from the grid on the refresh that follows.
- **A file on this machine wins.** When a title has both a file here and a verified stream, Play
  is still the VLC Play or Resume, and a second icon beside it streams instead. The same rule
  holds on each episode row, and on the Library side a title with no file here but a verified
  stream gets a stream Play too.
- **A title no machine holds a file of** (a series only ever streamed, opened from a pop-up, a
  chat chip or a pasted address) has nothing to show on the Library side, so its page is this
  side's whatever the address says (`detailSide`): every season is listed and Play streams.
- **Series** list every season on this side, not only the seasons with a file. Every episode has
  a play icon; an episode without a verified stream is checked when you click it ("checked when
  it starts"), and one with a verified stream carries a `verified` flag naming its source.
- **The other machine** verifies its own titles, in its own database: nothing it verified shows
  here.

### Trending on torrents

Under the Stream grid there is a second, separately headed section, "Trending on torrents": the films
and series with the most seeders on the torrent indexes that you have not seen. These titles were never
asked to play, so nothing in this section is "verified to stream"; it is a shortlist to pick from, and
the Stream grid above it stays what it was (titles that actually resolved on this machine).

![Trending on torrents: under each poster the seeds the index lists; a film has a play icon](img/movies/trending.png)

**Where the list comes from.** Once a day (the job looks every hour whether the list is a day old, and
builds the first one two minutes after notesd starts) the daemon reads the torrent indexes' own top
lists with plain requests, the way the finder reads them for a play: apibay's precompiled top 100 of
each category (movies, HD movies, TV, HD TV) and the newest three pages of EZTV. YTS is not asked: it
answers only a title search. A listing becomes a title when it names an IMDb id, which TMDB maps to the
film or series (an episode's id answers its series); a listing with no IMDb id is left out, and so is a
cinema recording, a dub, a 3D release, a swarm under 5 seeds and a film over 25 GB. A series is its
best-seeded episode or pack. The first `NOTESD_TRENDING_SIZE` (100) of each kind that you have not seen
make the list, taken from the 300 most seeded listings of that kind, so it can come out shorter when
most of those are watched. Titles whose TMDB original language is Hindi or one of the other
languages of Indian cinema (`DEFAULT_TRENDING_SKIP_LANGUAGES`) are left out of the build and of every read, so one already on the list goes at
once. A title with no stored language is asked of TMDB at the build and the answer kept; until it is known, a release
name that says only a skipped language ("Telugu DVDScr") skips it. The list skews to what the
indexes' users download (mostly Western, mainstream, English); nothing is done to widen it.

**Watched and not interested.** The list holds no copy of your marks. Every read of
`GET /api/movies/trending` takes the state from the library at that moment and leaves out a title that
is finished, seen, in progress or dropped, has its watched flag, or is marked "not interested". The
poster's check and crossed-eye icons work here as on the Stream grid, take the poster off at the click,
and the next build does not list the title. The notice offers an undo, which puts it back: nothing was
deleted from the list.

**Seeds.** Each poster has a line under it: the seeds the index lists. That is the index's claim and
a dead swarm shows one too, so nothing here promises the torrent plays; no swarm is joined to check
(a daily check said "confirmed" for 188 of 197 titles and made every pass take minutes, so it was
dropped on 2026-11-20). The line under the heading says when the list was built (`Listed 7 h ago`).

**Playing one.** A poster opens the title's page, like any Stream poster. On a film a play icon beside
its line plays it from its torrent (`provider: "torrent"`, the same as the codename TM): the finder asks
the indexes by IMDb id again and picks by swarm, so it need not be the torrent the line speaks of. A
series is opened on its page, where you pick the episode.

**Refresh.** The refresh icon beside the heading builds the list again now; it turns while the pass
runs. `NOTESD_TRENDING=off` shows the section with one line saying it is off; with it off nothing is
asked of an index or TMDB. The list is also off while torrents, direct
streaming, the movie library or the TMDB credential are.

**Two machines.** Each machine builds its own list. Nothing of it is carried to the other machine.

### The Cache page

The drive icon after the Films and Series buttons of the Stream grid opens `/movies/cache`: everything
this machine keeps on disk for streaming, its torrent downloads (`NOTESD_TORRENT_DIR`, with their remux
copies, cue files and seek-preview sheets) and its cloud stream cache (`NOTESD_STREAM_CACHE_DIR`, its
seek-preview sheets included; see [Seek previews](streaming.md#seek-previews)). Only this machine's: the
other laptop's rows are never listed.

![The Cache page: the total against the torrent budget, the Downloading filter, the two bulk buttons, every title holding cache, Percy Jackson and the Olympians unfolded to its episodes](img/movies/cache.png)

- **The header** says the total against the torrent budget, split by kind: `41.2 of 40 GB · torrents
  35.8 · cloud 5.4`. Sizes are blocks on disk, as the budget's prune measures them, never a file's
  length, so a download still on its way counts what it holds. A torrent folder no row names (the prune
  sweeps those) counts in the torrent total but has no row.
- **One row per title**, largest first: poster, name and year, a magnet when it holds a torrent and a
  cloud when it holds a cloud cache, `watched` when the title is watched (marked by hand, or every
  episode or the film finished), `not interested` when marked so, its size, a button to its title page
  and a trash icon.
- **A series unfolds** (the caret) to its seasons, and a season to its episodes, folded by default and
  largest first. A season says whether every episode of it is watched; an episode its own size and
  watched tag. A season pack's files that no single episode owns (its subtitles, its extras, the
  edges of files nobody chose, the subtitles notesd kept for it) count to the season: the season's
  size is its episodes' plus that, and its tooltip says how much. An episode counts its own video,
  that video's remux, its cue files and its seek-preview sheets.
- **Playing.** A title or episode on screen or being started, a torrent held (a play, the next episode
  being fetched ahead) and a cloud cache downloading show a `playing` (or `in use`) tag and a disabled
  trash; every episode of a pack that is held is in use. The daemon refuses them too (`in_use`).
- **Downloading.** What is downloading now is listed with what is on disk: a download you asked for
  on a title's page, the next episode [fetched ahead](streaming.md#the-next-episode-fetched-ahead)
  and a cloud cache a [pause](streaming.md#a-pause-caches-the-film) started. A thin bar on its row
  shows how far it is (on a season's and a title's row, the mean of what downloads under it), and a
  tag says why it downloads: `asked` (the Download button, `direct_stream_cache`), `ahead` (the next
  episode, fetched while one plays) or `pause` (a pause in the player). A download with nothing on
  disk yet has a row of 0 B. While anything downloads the page reads the disk every 3 s instead of
  every 15 s.
- **The Downloading filter** (the arrow icon beside the bulk buttons, with how many download) lists
  only the titles, seasons and episodes downloading now, unfolded, with their bars; another click
  goes back to the full list. A picture of it is in [streaming.md](streaming.md#downloading-a-title).
- **Trash** deletes at once, with no confirmation window: the row goes, and a toast says `Deleted
  Barbie · 154 MB · Undo` for 10 seconds. Undo brings the row back untouched. The files go when the
  window closes, which is when the disk space returns.
- **Delete Watched · 12.3 GB** (the check and broom icon; the size is what it frees) deletes every
  watched film and series, and of a series not marked watched as a whole only its watched episodes.
  **Delete Not interested · 2.1 GB** (the crossed eye and broom) deletes every title marked not
  interested, whole. What is in use is left out. A bulk deletion is one undo: Undo brings back the
  whole batch.

How a deletion is carried out:

1. The page asks `POST /api/stream/disk/delete`. The daemon writes a pending record to
   `<NOTES_DATA_DIR>/movies/cache-deletions.json` naming exactly which torrent episodes and which
   caches go, and leaves them out of every reading from then on. `DELETE
   /api/stream/disk/deletions/<id>` (Undo) drops the record.
2. When the window closes the record is carried out; when the daemon stopped inside the window, at the
   next start. Something that started playing meanwhile is kept, with a log line
   (`cache page: kept the torrent 3f2a91c0 of Barbie: it plays now`).
3. A torrent is deleted the way the budget's prune deletes one, through `TorrentStreams`: with no
   episode of it left, its whole folder (remux, cue and preview files with it) and every row; in a season
   pack another kept episode still uses, the deleted episodes' rows and the files only they own (their
   preview sheets too), so the kept episodes still play from disk. A cloud cache goes through the stream
   cache (`StreamCache.remove`), its preview sheets with it.
4. Nothing is blacklisted: a deleted torrent may be fetched again. A title whose remembered torrent
   was deleted asks again at its next play.

From chat or Claude Code the `stream_disk` tool does the same: "how much cache does Dandadan take?"
(`action: "list"` with the title), "clear the cache of watched stuff" (`delete_watched`),
`delete_not_interested`, `delete` with a title (and a season, or a season and an episode), and `undo`
with the id of a deletion inside its 10 seconds. The routes are in
[http-api.md](reference/http-api.md#cache-page).

### Stream health

The heartbeat icon beside the Cache drive icon on the Stream side opens `/movies/health`: how direct-stream
plays went on this machine, read from the [play log](streaming.md#the-play-log) the daemon keeps of every
play ask. Only this machine's rows are read. The three buttons at the top choose the period: 7, 30 or 90 days.

![The Stream health page: per channel and per torrent index or cloud provider, how many asks reached the screen, the first frame, stalls per hour and the share at 1080p, then what could not be played and the latest plays](img/movies/health.png)

- **By channel.** One row for every ask, then Torrents, Cloud, and From disk, Streaming sites or No source
  named when they have asks. Each says how many asks reached the screen (`3/5` and `60%`), the median time to the first frame
  and from the ask to a player, stalls per hour played, the share of plays at 1080p or better, the share of
  the watching time (playing plus standing still) the film stood still, and how many asks got a player that never showed the film (a play
  still loading says `no picture yet` in Latest plays). The last two are left out on a phone. A play
  that reached the screen is a success however short it was: a one-minute test of a torrent counts as a
  play, never as a failure. Under each channel, its torrent indexes or cloud providers with the same
  figures, and the failed asks by what they ended with (`no torrent found ×2`).
- **Could not be played.** Every film or episode whose asks failed and that has not played since, over
  all time and not only the period: what the cloud providers and the torrents each last answered since it
  last played (`no cloud source`, `no torrent found`, `bot check`, `dub only`, `unreachable`, `no picture` when its player opened and never showed the film, `not asked`), how many asks failed and
  when the last one was. It leaves the list once it plays.
- **Latest plays.** The newest 30 asks of the period: the title (with its episode), the provider or
  index, the height, the first frame, the stalls with how long the film stood still, and how it ended
  (finished, closed, replaced by another play, session expired, daemon restarted, failed and why).
- **Soak plays on a shared line.** A soak play measured while a stream was on screen shared the line with
  it, so how it went says nothing about its torrent: it is in no figure, not in Latest plays and not in
  Could not be played, and the line at the top says how many were left out (`2 soak plays on a shared line
  not counted`). A soak play on a line of its own counts as any play.
- With nothing logged in the period the page says `Nothing was played in the last 7 days.`

The page reads `GET /api/stream/health` every 30 seconds while it is visible. From chat or Claude Code the
`direct_stream_health` tool answers the same ("how did torrents do this week?"). The route is in
[http-api.md](reference/http-api.md#stream-health).

## Playback

![A film's page while VLC plays it: "playing" on the poster and the position beside the stars](img/movies/playing.png)

Play, Continue and `movies_continue` all end in `MoviePlayer` (`src/movies/player.ts`):

1. The file must belong to this host and be on disk. Otherwise the answer is `not_on_this_machine`
   or `file_missing`.
2. The Linux path becomes a Windows path through `wslpath -w`.
3. A free port is picked, starting at `NOTESD_VLC_HTTP_PORT` and trying ten, and a fresh 32
   character password is made for this launch.
4. The Windows `vlc.exe` starts as a separate instance with its HTTP interface on `127.0.0.1` only,
   that port and password, `--start-time` at the resume second, `--fullscreen`, and VLC's own
   "continue playback?" prompt turned off. `NOTESD_VLC_EXTRA_ARGS` goes before the file. Under
   systemd VLC is started in its own scope, so restarting notesd does not close it.
5. notesd waits up to 20 seconds for the interface to answer, makes sure VLC is playing, and seeks
   when VLC is more than 5 seconds from the resume point.
6. `src/movies/vlc/foreground.ts` runs one `powershell.exe` script that finds the `vlc.exe` whose
   command line carries this launch's password and puts its window in front. The play never waits
   for it, and a film that opens behind another window is not a failed play.
7. Every `NOTESD_VLC_POLL_MS` the position is read into the play's one row. When VLC exits, the
   play closes at the last position read.

![Play on a film in progress: VLC starts and resumes where it stopped, "playing" appears on the poster and the line beside the stars follows the position](img/movies/play.gif)

Rules worth knowing:

- **Status is read with the Windows `curl.exe`.** VLC listens on Windows loopback, which WSL's NAT
  networking cannot reach from Linux, so each read is one `curl.exe` run through interop.
- **One play is followed at a time.** Starting another ends the tracking of the previous one at its
  last position and leaves that VLC open.
- **The same file is never opened twice.** Play or continue on the file notesd already follows
  starts no second VLC: the open one comes to the front and plays if it was paused
  (`already_playing`). A followed VLC that is stopped, hung, without video or no longer answering
  is not reused, and a new one starts as usual.
- **A restart of notesd does not orphan an open VLC.** At start the daemon lists the `vlc.exe`
  processes it started earlier (the same `tasklist.exe` / `powershell.exe` read as the health log,
  and off with it). Among this machine's ten newest plays, the first whose file name is in the
  command line of such a VLC that started before the play and still answers with its password, not
  stopped, is followed again: its play row is opened again and the position goes on from where VLC
  is. The window is not touched. A VLC you opened yourself is never adopted.
- **The poster shows what is on.** While a play is followed, its title's poster in the grid has a
  pulsing frame and a "playing" chip; paused it is steady and reads "paused"; a VLC without video
  reads "no picture" in amber. The title's page shows the same on its poster, and the line beside
  Play reads "playing in VLC", "paused in VLC" or "no picture in VLC" with the position. A title
  streaming in the player page is marked the same way, "playing" or "paused"
  ([streaming.md](streaming.md#the-player)).
- **notesd never stops or kills a VLC, and never touches one you opened yourself.** There is no
  stop, pause or seek command for you to send.
- **A stopped VLC keeps the last real position.** When VLC reports `stopped` (you pressed stop, or
  the film ended) the position is not overwritten with 0.
- **A VLC that never answers** within 20 seconds leaves the play recorded at its start position
  without tracking (`tracking: false`, `note: "http_timeout"`).
- **`NOTESD_VLC_EXTRA_ARGS`** is split on whitespace with no quoting, for example
  `--avcodec-hw=none`. `--http-*`, `--extraintf`, `--intf` and `-I` are rejected at start, because
  notesd owns VLC's HTTP interface.
- **A daemon restart** closes the plays the previous process left open. A VLC that is still open
  is then followed again (see above). When none is found, or the health log is off, the film
  keeps playing unfollowed; with `NOTESD_VLC_INI` set, its position is next seen through VLC's
  recent list.

`GET /api/movies/player` says whether playback works here (`available`, and a `reason` such as
`no_interop`, `no_vlc`, `no_curl`) and which play is followed. The same check feeds
`movies_playback` in `GET /api/capabilities`.
It also answers `stream` (the stream on screen), `starting` (stream plays still being started) and
`busy`, true while any of the three is there: what `scripts/install.sh` reads before it restarts
the daemon ([streaming.md](streaming.md#a-play-that-is-being-started)).

## Continue and "play something"

"Continue" (`src/movies/continue.ts`) is the series Play button, `POST /api/movies/continue` and
the `movies_continue` tool. For one title it decides, in this order:

1. Resume the most recently played file that is on this machine and in progress.
2. A film: finished answers `nothing`; a file here starts; no file here answers `missing`.
3. A series: take the first unfinished episode after the newest play (else after the highest
   finished episode, else the first). Its file is here: start it. It is not: answer `missing` with
   that episode and the later episodes that do have a file here. None left: `nothing`, caught up.

Without a title it continues the title of this machine's newest play. An episode's movie id skips
the rule: that episode plays, resumed when it was left partway, and `missing` when it has no file
here.

| `action` | Meaning |
| --- | --- |
| `resumed` | VLC opened at `position`. |
| `started` | VLC opened from the start: the next episode, or a film not started yet. |
| `already_playing` | No VLC opened: the file is already open in the VLC notesd follows. That window came to the front and plays at `position` (it was told to play if it was paused). |
| `missing` | Nothing played. `missing` is the episode with no file here; `present` lists later episodes that have one. For a film, both are empty. |
| `nothing` | Nothing played. `reason` is `finished`, `caught_up` or `no_episodes`. |
| `ambiguous` | The words fit several titles; `candidates` lists them. |
| `no_match` | No title fits, (without a title) nothing was ever played here, or (with `random`) nothing here is left to watch. |

In a request, the codenames **DM** (a film) and **DS** (a series) mean the library: "play
interstellar DM" is `movies_continue`, never a stream. The four stream codenames are in
[streaming.md](streaming.md#codenames).

"Play something" is `movies_continue` with `random: true` (`playSomething`): the server picks one
title at random among those continue would play on this machine (a file here that is not deleted,
a film not finished or a series with a next episode here) and plays it. A half-watched title is as
likely as an unwatched one and resumes. A title you marked watched is never picked. `picked_from`
says how many it chose among; calling again picks again. It exists only as the tool: the page and
the HTTP route have no random play.

## The VLC health log

`src/movies/vlc/health.ts` keeps a record of every `vlc.exe` on the machine, to explain crashes and
freezes after the fact.

- **What is sampled.** Every `NOTESD_VLC_HEALTH_MS`, `tasklist.exe` lists the `vlc.exe` processes
  (pid and working set). While one exists, `powershell.exe` adds private bytes, handle count, start
  time and command line. A VLC that notesd started is marked `ours` and carries its play: file,
  state, position, seconds paused, seconds without an HTTP answer, and whether it is hung. The
  per-launch password is redacted from logged command lines.
- **Where.** `<NOTES_DATA_DIR>/movies/vlc-health-<host>.jsonl`, one JSON object per line: `start`,
  `sample`, `idle` (the last VLC went away), `hang`, `gpu_reset`, `video_stall`, `clean_stop`,
  `incident`. It is a file, fsync'd
  line by line, and not a database table, so the lines before a WSL or Windows crash are on disk
  even though the daemon died with it. The file is capped at 5 MB with one previous file kept.
- **Incidents.** At start the tail of the log is read. If the previous run ended without a
  `clean_stop` while a VLC was being sampled, one `incident` line is written with the last 40
  samples, the hang lines, the open play, and the Windows Application Error (1000) and Application
  Hang (1002) events from 10 minutes before the last sample to 15 minutes after the last line.
- **Hangs.** When a VLC notesd started stops answering for two polls while its process is alive,
  one `hang` start line is written and the play stays open at its last position, however long the
  silence lasts. An end line follows when it answers again, exits, or tracking ends. When the
  process is gone the play closes at once. When the monitor cannot tell whether the process is
  alive (the health log is off, or there is no `powershell.exe`), a refused connection ends the
  play at once and six unanswered polls in a row (timeouts) end the tracking at the last position.
- **Driver resets.** While any `vlc.exe` exists, every sample also reads the Windows System log
  for `Display` events and writes one `gpu_reset` line per new one, with the VLC pids and the
  followed play at that moment. Event 4101 ("display driver stopped responding and has successfully
  recovered") removes every Direct3D device, and VLC 3 never rebuilds its own: it keeps answering,
  keeps its window and plays sound, with no picture. An incident lists the same events
  (`gpu_events`).
- **Video stalls.** The player reads VLC's `decodedvideo` and `displayedpictures` counters with
  every poll. Three polls in a row that say `playing` with the clock ahead and neither counter
  moved, in a play whose counters did move before, write one `video_stall` start line with the
  display-driver events of the hour before it, and `GET /api/movies/player` answers
  `video_stalled: true`, which the Movies page shows as an amber line above the grid or the title
  ("VLC lost its picture at 21:27 ... Close that VLC window and press Play again") and as "no
  picture in VLC" beside the title's Play button. The play stays open and keeps following the clock. An end line follows
  when frames come back, VLC exits or tracking ends. Only a VLC on the default `direct3d11` output
  is caught: the `direct3d9` and `directdraw` outputs freeze the same way and keep counting.
- **Reading it.** `GET /api/movies/player/health?limit=` returns the newest samples (default 200,
  at most 2000), a summary per VLC run (including memory growth per minute, and per paused minute,
  which is the leak signal), the hang lines, the stalls, the driver resets and the incidents. There
  is no page and no tool for it.
- **Tracing a problem.** The `/trace-vlc-bug` skill reads this log together with everything else
  that can explain a broken VLC: see [Tracing a VLC problem](#tracing-a-vlc-problem-trace-vlc-bug).

The monitor only reads on the Windows side. It needs `tasklist.exe`; without `powershell.exe`
samples keep pid and working set only, and there are no Windows events. It is off with
`NOTESD_VLC_HEALTH_MS=0`, with no roots, and outside WSL.

## Tracing a VLC problem: `/trace-vlc-bug`

When VLC crashes, freezes, opens a crash dialog or plays sound with no picture, type what you saw
after `/trace-vlc-bug` in any Claude Code session. It works for a VLC notesd started and for one
you opened by hand. It is a Claude Code skill (`claude/skills/trace-vlc-bug`); the chat bar has no
way to run it.

```text
/trace-vlc-bug
/trace-vlc-bug vlc crashed again
/trace-vlc-bug the movie won't play after I paused it
/trace-vlc-bug there is a hole where the video should be
/trace-vlc-bug vlc shows a black screen but I can hear the sound
/trace-vlc-bug vlc opened a crash dialog instead of the film
why did vlc die last night?
check the vlc logs
```

Leave the broken VLC open until it is done: a stuck VLC is the evidence, and the skill never
closes, restarts or replaces one. If the cure is to close it, it says so and you close it.

**What it collects.** `trace.sh` (with `collect.ps1` on the Windows side) writes one folder,
`<NOTES_DATA_DIR>/movies/vlc-traces/<stamp>/`:

| File | What it holds |
| --- | --- |
| `windows.txt` | Every `vlc.exe` (memory, handles, whether it responds, its command line with the password redacted), its windows, its frame counters read twice, the graphics driver version, display-driver events, application crashes and hangs, sleep and resume, VLC's crash dumps and the `vlcrc` lines that matter |
| `health.json` | `GET /api/movies/player/health`: samples, run summaries, driver resets, stalls, hangs, incidents |
| `player.json` | The play notesd follows now, with `video_stalled` |
| `notesd.log`, `vlc-health-tail.jsonl` | The daemon's lines about VLC; the raw tail of the health log |
| `screen*.jpg` | The desktop as it is, and two shots 2 seconds apart with each VLC in front |
| `vlc-<pid>.log` | VLC's own log, when it was started with `--logfile` |

Claude reads the screenshots too. A VLC that answers, has a window of the right size and holds
steady memory can still be showing nothing: only the frame counters and two identical screenshots
prove it.

**What it matches.** The skill holds a table of causes already found on this machine:

| What the evidence shows | Cause |
| --- | --- |
| A `Display` event 4101 during the play, then `playing` with the clock advancing and the frame counters frozen | The graphics driver reset itself and VLC lost its video device. VLC 3 never rebuilds it |
| A small "VLC media player just crashed" dialog and no film | An earlier crash left a dump; the dialog blocks playback until it is answered |
| VLC's HTTP interface stops answering while the process lives | A real hang inside VLC |
| `vlc.exe` is gone and an Application Error (1000) names it | VLC crashed; the faulting module says where |
| Memory climbs while paused | A leak during pause |
| Everything stops at the same second | WSL or Windows went down (sleep, shutdown), not VLC |
| notesd never got an answer after launch | VLC took over 20 seconds to open its interface, or a dialog was in the way |

**What comes back.** What happened, with times in WIB; the cause; the evidence that proves it;
and what to do now. It says so plainly when the evidence does not settle it. The finding is saved
as a note tagged `#vlc #bug #mcp-notes #movies` and linked to the session, and a cause that was
not in the table is added to the skill.

**Options it uses.** `trace.sh --front` brings each VLC to the front for the two screenshots and
gives focus back. `--probe` is for a paused VLC, whose frozen counters prove nothing: it plays it
for 6 seconds and pauses it again. `--hours N` widens the Windows event window (default 6).
`--wall URL` reads another daemon than the one on 7317.

**The fix measured on this machine.** `NOTESD_VLC_EXTRA_ARGS=--vout=wingdi --avcodec-hw=none`
keeps VLC off Direct3D, the one setting that played through a driver reset. The other video
outputs lost the picture or crashed.

## Two machines

Each machine keeps everything in [its own database](architecture.md#the-local-database), so
after the one-time copy of the old shared database nothing below is shared any more. The table
and the list describe two daemons pointed at one Postgres by hand.

| Shared | Per host |
| --- | --- |
| Titles, metadata, credits, episodes, trailers | Files (each row names its host) |
| Movie ids | Plays (history lists both machines' plays) |
| Watched flag, rating, review | The unmatched list (this machine's files only) |
| Posters (hotlinked TMDB URLs) | The scan, VLC, the player, the health log |
| Stream plays (history lists both machines') | Stream sources: what each machine verified |

- A file on the other machine has `available: false`. On the page its row says "on <host>" and its
  play icon is disabled; the big Play button reads "On <host>: play it on that machine".
- Playing it answers `not_on_this_machine` (HTTP 404) with the host.
- `player_unavailable` (HTTP 409) means this machine cannot start VLC, with the reason.
- "Continue" and "play something" only consider files on the machine that runs the daemon. Without
  a title, continue follows this machine's newest play, not the other's.
- A title that exists only on the other machine still shows in the grid with its state.
- A stream verified on one machine is not on the other's Stream side until that machine resolves
  it too. Stream plays are history on both, and the stream player resumes from either machine's
  last stream play.

## What you can ask

The eight tools are the same in both places. Claude Code reaches them through the `notes` MCP server
(the `/n` skill maps the phrasings below), and the wall's chat agent has all eight in its tool list
(`allowedChatTools` in `src/chat/status.ts`) plus web search. Argument details are in
[reference/mcp-tools.md](reference/mcp-tools.md#movies_list).

Every call in these tables was run with `verify.sh mcp RUN <tool> '<json>'` against the fixture
library and answered as described. "Both" means Claude Code (`/n ...`) and the wall chat. A title
can always be given as a movie id, a `movie-`/`tv-` key or words.

Differences between the two places:

- In Claude Code, movie ids in answers are links to the page. In wall chat they are chips that open
  the pop-up with Play.
- Only the pill on a title's page knows which title is open, so "this film" works there and nowhere
  else.
- `movies_continue` opens VLC on the machine that runs the daemon, whichever place asked.

![A chat answer on a title's page, with movie ids as chips](img/movies/chat-answer.png)

![The pop-up a movie id opens in chat, while VLC plays the series: "playing" on the poster and the episode and position beside Play](img/movies/chat-movie-id.png)

### Browse and filter

| Ask | Tool call | Where |
| --- | --- | --- |
| `/n what's in my movie library?` | `movies_list {}` | Both |
| `/n what haven't I watched yet?` | `movies_list {"state":"unwatched"}` | Both |
| `/n which series am I in the middle of?` | `movies_list {"state":"in_progress","kind":"tv"}` | Both |
| `/n films I finished` | `movies_list {"kind":"movie","state":"finished"}` | Both |
| `/n what did I delete halfway?` | `movies_list {"state":"dropped"}` | Both |
| `/n what did I delete without watching?` | `movies_list {"state":"removed_unwatched"}` | Both |
| `/n films I only opened once` | `movies_list {"state":"seen"}` | Both |
| `/n Blumhouse films I have` | `movies_list {"company":"Blumhouse"}` | Both |
| `/n what do I have with Margaret Qualley?` | `movies_list {"person":"Margaret Qualley"}` | Both |
| `/n the one about the beekeeper` | `movies_list {"q":"beekeeper"}` | Both |
| `/n what did I finish this year?` | `movies_list {"finished_from":"2026-01-01","finished_to":"2026-11-14"}` | Both |
| `/n A24 films I finished this year` | `movies_list {"company":"A24","finished_from":"2026-01-01"}` | Both |
| `/n the last two things I touched` | `movies_list {"limit":2}` | Both |

- `q` matches words in the title, original title and synopsis. It does not search genres, cast or
  studios; those are `person` and `company`, which match part of a name in any credit role.
- The list is ordered by the later of a title's newest play and the day it was added, newest
  first. The tool has no sort argument.
- `finished_from` and `finished_to` take `YYYY-MM-DD` (a whole day in the daemon's timezone) or an
  ISO datetime. Either one drops titles with nothing finished.
- Each title carries `movie_id`, `state`, `rating`, `progress`, `last_played_at`, `finished_at`,
  `present_here` and `url`.

### One title

| Ask | Tool call | Where |
| --- | --- | --- |
| `/n which MobLand episode did I watch last, and when?` | `movies_get {"title":"mobland"}`, read `last_play` | Both |
| `/n who directed M-WXCR and who is in it?` | `movies_get {"title":"M-WXCR"}`, read `directors`, `cast` | Both |
| `/n what did I write about How to Make a Killing?` | `movies_get {"title":"How to Make a Killing"}`, read `review` | Both |
| `/n show me the trailer of How to Make a Killing` | `movies_get {"title":"How to Make a Killing"}`, read `trailer_url` | Both |
| `/n what is M-8LOU about?` | `movies_get {"title":"M-8LOU"}`, read `asked.episode` | Both |
| `/n list MobLand season 1 with ids` | `movies_get {"title":"tv-247718","season":1}` | Both |
| `/n do I have episode 3 of MobLand?` | `movies_get {"title":"mobland","episode":3}`, read `has_file`, `present_here` | Both |
| `/n how far am I into MobLand S01E02?` | `movies_get {"title":"mobland","season":1,"episode":2}` | Both |
| `/n when did I delete The Dog Stars?` | `movies_get {"title":"The Dog Stars"}`, read `files[].deleted_at` | Both |
| `Who is the main character?` (pill on a title's page) | `movies_get` with the id on the message's first line, first `cast` entry | Wall chat |
| `Any trivia about this film?` (pill on a title's page) | `movies_get` for the year, then web search | Wall chat |
| `/n what is Citizen of a Kind about? who is the woman at the front in the thumbnail?` | `movies_get {"title":"Citizen of a Kind"}` for `overview` and `cast`, then `movies_pictures {"title":"Citizen of a Kind"}`: the poster comes back as an image Claude looks at | Both |
| `/n who is the woman on the poster of M-CNJ0?` | `movies_pictures {"title":"M-CNJ0"}`: the poster and backdrop come back as images Claude looks at (an episode's id adds its still), then `movies_get` for the cast | Both |

- `trailer_url` is the trailer on YouTube, or null when TMDB lists none; `trailer_key` is its video
  id, and each season carries its own `trailer_key`. No tool plays a trailer: Claude answers with
  the link.
- The answer has the title's facts and credits, `seasons[].episodes[]` (each with `movie_id`,
  `state`, `has_file`, `present_here`, `deleted`, `progress`), `files` (every file ever seen, deleted
  ones too), `plays` newest first and `last_play`.
- An episode's movie id answers with `asked` first, only that episode's files and plays, and the
  series as one summary line per season.
- A series with more than 60 episodes answers with a summary per season (`files_here` gives the
  episode numbers with a file here as ranges, so a gap is a missing file) until you pass `season` or
  `episode`. `episode` alone matches that number in any season.
- Words that fit several titles answer `ambiguous` with the candidates and their ids; words that
  fit nothing answer `not_found`; a movie id that names nothing answers `not_found`.
- **A question about who is pictured is answered from the picture itself.** `movies_pictures`
  returns the poster, the backdrop and (for an episode's id) the still as images; Claude matches
  what it sees to the cast from `movies_get` and says when it is inferring.

### Watch history

| Ask | Tool call | Where |
| --- | --- | --- |
| `/n what did I watch lately?` | `movies_history {}` (30 newest plays) | Both |
| `/n what did I watch today?` | `movies_history {"from":"2026-11-14"}` | Both |
| `/n what did I watch last night?` | `movies_history {"from":"2026-11-13","to":"2026-11-13"}` | Both |
| `/n when did I last watch MobLand?` | `movies_history {"title":"mobland","limit":1}` | Both |
| `/n every time I played M-5CWN` | `movies_history {"title":"M-5CWN"}` | Both |

- A play has `started_at`, `ended_at`, `position_s`, `duration_s`, `ratio`, `source`, `host`, the
  title, season, episode and episode name, `provider` for a stream play, `file_deleted` with
  `file_deleted_at`, and `movie_id` (the episode that was played, or the film).
- History lists every play in this machine's database, the other laptop's plays that were copied
  in once included (`host` says which), and survives the file's deletion. `position_s: null` means
  the position is unknown: VLC was opened without a reading, or the play ran on a streaming site,
  which reports none.
- With `title`, an episode's movie id narrows to its series, not to that episode. Use `movies_get`
  with the episode's id for one episode's plays.

### People and filmographies

| Ask | Tool call | Where |
| --- | --- | --- |
| `/n recommend other Margaret Qualley films I haven't seen` | `movies_person {"name":"Margaret Qualley","unseen_only":true}` | Both |
| `/n everything Margaret Qualley was in, and which I've seen` | `movies_person {"name":"Margaret Qualley"}` | Both |
| `/n what has Tom Hardy acted in? just the newest` | `movies_person {"name":"Tom Hardy","role":"cast","limit":1}` | Both |
| `/n what did she direct or produce?` | `movies_person {"name":"Margaret Qualley","role":"crew"}` | Both |
| `/n not that one, the other person with that name` | `movies_person {"name":"Tom Hardy","person_id":990114}` with an id from `other_people` | Both |
| `What else did this director make?` (pill on a title's page) | `movies_get` for the director's name, then `movies_person` | Wall chat |

- This tool reads a person's credits from TMDB at question time (`movies_pictures` also fetches
  its pictures from TMDB, and `movies_mark` reads TMDB once for a title key not stored yet). Each credit says `in_library`, `state`,
  `seen` (finished or seen) and `started` (in progress or dropped), newest release first, with the
  person's roles merged per title.
- `name` picks the most popular match; `other_people` lists up to four others.
- Without TMDB credentials it answers `tmdb_unavailable`; when TMDB is down, `tmdb_error`; a name
  TMDB does not know, `not_found`.
- On the fixture only the two people the fake TMDB knows can be looked up, so `role: "crew"` was
  proven as a filter (it returns an empty list for an actor), not against a director.

### Continue and play

| Ask | Tool call | Where |
| --- | --- | --- |
| `/n continue MobLand` | `movies_continue {"title":"mobland"}` | Both |
| `/n continue whatever I watched last night` | `movies_continue {}` | Both |
| `/n play M-SPKT` | `movies_continue {"title":"M-SPKT"}` (exactly that episode) | Both |
| `/n play Oldboy` | `movies_continue {"title":"Oldboy"}` | Both |
| `/n play something` / `/n I'm eating dinner, play a random movie` | `movies_continue {"random":true}` | Both |
| `Play this` (pill on a title's page) | `movies_continue` with the id on the message's first line | Wall chat |

- Answers are the actions in [Continue and "play something"](#continue-and-play-something), with a
  `message`, the `movie_id` of the episode or film it is about, and its `url`.
- `title` and `random` together answer `invalid_input`.
- Words that fit several titles do not always answer `ambiguous` here: an exact title wins, then
  the candidate played most recently. `ambiguous` comes back only when none of the candidates was
  ever played. On the fixture, `movies_get {"title":"the"}` is ambiguous while
  `movies_continue {"title":"the"}` picks The Dog Stars. The `ambiguous` action itself could not be
  produced on the fixture library.
- Errors: `not_on_this_machine`, `player_unavailable`, `file_missing`.

### Mark watched, rate, review

| Ask | Tool call | Where |
| --- | --- | --- |
| `/n mark Oldboy watched` | `movies_mark {"title":"Oldboy","watched":true}` | Both |
| `/n I haven't actually finished Oldboy` | `movies_mark {"title":"Oldboy","watched":false}` | Both |
| `/n rate Oldboy 5 stars` | `movies_mark {"title":"Oldboy","rating":5}` | Both |
| `/n remove my rating of Oldboy` | `movies_mark {"title":"Oldboy","rating":null}` | Both |
| `/n my review of M-154P: still the best corridor fight ever filmed` | `movies_mark {"title":"M-154P","review":"..."}` | Both |
| `/n I watched Oldboy, four stars, the middle drags` | `movies_mark {"title":"Oldboy","watched":true,"rating":4,"review":"..."}` | Both |
| `/n mark M-OHSV watched` | `movies_mark {"title":"M-OHSV","watched":true}` (that episode's files) | Both |
| `/n mark that file watched` | `movies_mark {"file_id":9,"watched":true}` with an id from `movies_get` `files[].id` | Both |
| `/n I watched season 1 of MobLand last year` | `movies_mark {"title":"mobland","season":1,"watched":true}`: every episode of that season is finished, the series is not | Both |
| `/n I did not finish season 1 of MobLand after all` | `movies_mark {"title":"mobland","season":1,"watched":false}` | Both |
| `/n I am not interested in M-154P` | `movies_mark {"title":"M-154P","not_interested":true}` (`false` takes it back) | Both |
| `/n I'm interested in M-154P, save it for later` | `movies_mark {"title":"M-154P","interested":true}` (`false` takes it off the list) | Both |
| `I watched House of the Dragon season 1 last year. start season 2` | `direct_stream_find`, then `movies_mark {"title":"tv-94997","season":1,"watched":true}`, then `direct_stream_play` with season 2, episode 1 | Both |
| `/n find my review that mentions Glen Powell` | `search {"query":"Glen Powell"}` (the review is a note) | Both |

- Pass exactly one of `title` or `file_id`, and at least one change.
- Rating, review, "interested", "not interested" and `season` belong to a title. An episode's movie id and a `file_id`
  take `watched` only; anything else answers `invalid_input`.
- `season` with `watched` is the page's "season finished" button: it marks that season's episodes
  (the ones TMDB lists and the ones a file names), never the series, and the answer's `season`
  says how many episodes there are, how many the call changed and how many are finished now.
  `watched: false` takes the marks back; an episode a play or a file finished stays finished. A
  season the series does not have answers `not_found`, a film `invalid_input`.
- A title the library does not hold yet (never played, no file) is marked by its title key
  (`tv-94997`, the `title_key` of `direct_stream_find` and `direct_stream_discover`): it is read
  from TMDB and stored first, as its first stream would. Such a title is not in the Library grid.
  Words find only stored titles.
- "Not interested" is the mark of [the Stream side](#the-stream-side): the title leaves the Stream
  grid and is not proposed again. "Interested" is its opposite, the watch list under the Stream
  side's `interested` filter; setting one clears the other.
- A new review replaces the earlier one in the same note; the earlier text is kept as a revision
  of that note.
- `watched: false` clears the flag and nothing else: a film whose last play reached 90 %, or whose
  file has a done signal, stays finished. Clearing the flag on a file (by `file_id` or an episode's
  id) also clears that file's done signal.
- A `file_id` that is not in the library answers `unmatched_file`; an unknown one, `not_found`.

### Refresh a title's metadata

| Phrasing | Tool call | Where it works |
| --- | --- | --- |
| `/n update Invincible, TMDB just added a new season` | `movies_refresh {"title":"Invincible"}` | Both |
| `/n refresh M-8QAR's season list` | `movies_refresh {"title":"M-8QAR"}` | Both |

- `movies_refresh` re-fetches the title from TMDB and replaces its stored metadata (overview,
  genres, companies, credits and the whole episode list) the same way `MoviesRepo.upsertTitle` does
  on a title's first stream, the owner's own marks (watched, rating, review, interested) kept.
  `seasons_added` in the answer names any season number that was not stored before the call.
- A title stored once is otherwise never re-read from TMDB (`TitleStore.ensure` and
  `MovieStreams.ensureTitle` only fetch when the row does not exist yet), so a series' later
  seasons and episodes stay as they were on the day it was first stored until `movies_refresh` is
  called. `direct_stream_play` can still stream a season or episode this title has not stored
  locally (it resolves the torrent/cloud source by title and year, not by the stored episode row),
  which is what can make a season look "missing" here while it already streams: `movies_refresh`
  is how the stored seasons list catches up.
- `tmdb_unavailable`: no TMDB credentials on this server. `tmdb_error`: TMDB could not be reached;
  answer from the library tools or web search meanwhile. `not_found`: the title is not stored yet
  (nothing to refresh) — `movies_mark` with its title key stores it first.

### Ids

| Ask | Tool call | Where |
| --- | --- | --- |
| `/n what is the id of MobLand?` | `movies_list {"q":"mobland"}` or `movies_get`, read `movie_id` | Both |
| `/n the ids of MobLand's episodes` | `movies_get {"title":"mobland","season":1}`, read `seasons[].episodes[].movie_id` | Both |
| `/n what is M-OHSV?` | `movies_get {"title":"M-OHSV"}`, read `asked.what` | Both |
| `/n we are missing M-OHSV, can we skip it?` | `movies_get {"title":"M-OHSV"}`, read `asked.episode.has_file` | Both |

### What cannot be asked

No tool does these. The first group can be done on the page or over HTTP; the rest cannot be done
at all.

- **Page or HTTP only:** list the unmatched files, assign a title to a file, start a rescan, read
  the VLC health log, see whether playback works on this machine, play one chosen file (the play
  icon of a file row, `POST /api/movies/files/:fileId/play`).
- **VLC control:** pause, stop, seek, volume, "restart from the beginning" (Play resumes unless the
  file is finished), play on the other machine.
- **Filters the tool does not have:** genre, year, rating, runtime, sort order. `movies_list`
  returns year and rating, so Claude can filter a list itself; genres are only in `movies_get`.
- **History filters:** by machine, or by one file.
- **Edits:** delete a title, a file row or a play; change a title's metadata by hand (a refresh
  from TMDB is `movies_refresh`); rate or review one episode.
- **What a title is about:** `movies_get` has TMDB's synopsis of a title and of each episode.
  An episode's whole story is the wall's book icon
  ([streaming.md](streaming.md#what-a-title-says-its-story)); a season's is its row's book icon.
- **Titles you do not have:** the watch list is the "interested" mark (`movies_mark` with
  `interested: true`, by title key for a title not stored yet), shown under the Stream side's
  `interested` filter; no tool lists it on its own. `movies_person` lists a person's films
  outside the library, `direct_stream_discover` finds titles by year, language, person, studio or
  streaming service ([streaming.md](streaming.md#finding-something-to-stream)), and "films like
  this" is a web search checked against `movies_list`. Finding such a film on pahe.ink, or finding
  and playing it on idlix, lk21, flicksy or dramacool, is in [streaming.md](streaming.md).

## Off switches and failure answers

| Situation | What answers |
| --- | --- |
| `NOTESD_MOVIES=off` | Every `/api/movies*` route: 503 `movies_off` (`GET /api/movies/player` answers `{available: false, reason: "movies_off"}`). Every tool: `movies_off: the movie library is not running on this server ...`. The page says how to turn it on. |
| `NOTESD_DIRECT_STREAM=off` | `GET /api/movies/stream` answers `{enabled: false, reason: "direct_stream_off", titles: []}`; the Stream side says how to turn it on and its stream buttons are disabled; `POST /api/stream/play` answers 503 `direct_stream_off`. |
| `NOTESD_STREAM_DOWNLOADS=off` | `POST /api/stream/downloads` answers 503 `downloads_off`; the Download buttons still show, and a click says downloads are off on this daemon. |
| `NOTESD_TRENDING=off`, or torrents, direct streaming or TMDB off | `GET /api/movies/trending` answers `{enabled: false, reason, titles: []}` and the section says so; no index, TMDB or swarm is asked. |
| No cloud provider, torrent or streaming site can play a title when Play is pressed | `POST /api/stream/play` answers 502 `no_source` with each attempt's outcome (the sites are asked last, and only when no source was named); the source is marked stale and the title leaves the Stream grid, unless it is on the `interested` list or was last played here from a torrent or a site. |
| No `NOTESD_MOVIES_ROOTS` | Nothing is scanned and the health log is off. The page, tools and playback of known files still work. An empty library says which setting to add. |
| No TMDB credentials | Files are registered, all unmatched `no_tmdb_credentials`. Assign answers 503 `tmdb_off` for a title not stored yet. `movies_person` answers `tmdb_unavailable`. |
| TMDB down | Files stay `pending` and retry every pass. Assign and TMDB search answer 502 `tmdb_error`; `movies_person` answers `tmdb_error`. |
| No `ffprobe` | New files wait until it is installed (one log line). |
| File on the other machine | `available: false`; play answers 404 `not_on_this_machine` with the host. |
| File gone from disk before the next scan | Play answers 410 `file_missing`. |
| No WSL interop, `wslpath`, `vlc.exe` or `curl.exe`; no free port; VLC would not start | Play answers 409 `player_unavailable` with `reason` (`not_linux`, `no_interop`, `no_wslpath`, `no_vlc`, `no_curl`, `no_free_port`, `launch_failed`). The Play buttons are disabled and say so. |
| Request from another origin | Writes, play, continue and sync are same-origin only. |

Routes and status codes are listed in [reference/http-api.md](reference/http-api.md#movies).

## Quirks and limits

- **"Finished by position" looks at the last play only.** Replaying a finished film and stopping
  early makes it `in_progress` again, unless its watched flag or a done signal is set. The watched
  flag is the durable way to say "finished".
- **A series in progress can appear in a "finished this year" list.** A title's `finished_at` is
  the newest moment the title or any of its files became finished, so `finished_from` /
  `finished_to` also return a series with one finished episode in the range. Check `state`.
- **Deleting is not watching.** A file deleted partway is `dropped`; deleted unplayed it is
  `removed_unwatched`. Only the watched flag, a Done folder or 90 % make it finished.
- **Move detection needs the same name and size.** A file renamed while it is moved is a delete
  and a new file, with a new row and no play history.
- **A new file takes two passes to appear**, because its size and mtime must hold still. With the
  default interval that is two to four minutes; the rescan button shortens it.
- **Unmatched files are not retried.** `no_match`, `low_confidence` and `too_short` stay until you
  assign a title by hand. Renaming the file makes it a new file, which is matched again.
- **Metadata is fetched once.** New episodes of a running series, or corrections on TMDB, do not
  arrive on their own: `movies_refresh` re-reads a title. A file whose episode TMDB did not list still gets a row and an id from its
  file name.
- **A trailer can refuse to play in the pop-up.** Some owners do not allow their videos on other
  sites, and YouTube then shows "Video unavailable" inside the player. The link in the pop-up's
  header opens it on YouTube.
- **The Haiku fallback is billed** to your `claude` login, one short call per unclear file. The
  throwaway instance of `verify.sh` pins it off.
- **Films opened from Explorer are seen late.** VLC writes its recent list when it exits, and the
  list is read on the next pass. VLC keeps only its most recent entries.
- **A recent-list entry with no position** tells nothing about how far you got. It counts as
  `in_progress` while the file exists and `seen` once it is deleted.
- **Polling, never watching.** A file change shows up after the next pass, not at once.
- **Per-machine history without a title.** "Continue" with no title follows this machine's newest
  play only.
- **Ids need their dash.** `M23T4` is not a movie id.
- **`movies_list` describes fields it does not return.** The tool description names
  `release_date`, `companies` and `available` per title; the items carry `year`, `present_here` and
  no studios. Use `movies_get` for studios and the release date.
- **Never point Play at the live daemon when testing.** It starts the real VLC. Use
  `verify.sh up --movies`.

## Where the code is

| Path | What it holds |
| --- | --- |
| `src/movies/service.ts` | `MoviesService`: the poll loop, `syncNow`, status, manual assign, the change events |
| `src/movies/sync.ts` | One pass: moves, deletes, done signals, the settle rule, probing, resolving |
| `src/movies/scan.ts` | The directory walk and `ffprobe` |
| `src/movies/parse.ts` | File and folder names to title, year, season, episode |
| `src/movies/match.ts`, `tmdb.ts`, `fallback.ts` | The confidence rule, the TMDB client, the Haiku fallback |
| `src/movies/repo.ts` | `MoviesRepo`, the only writer of the `movie_*` tables |
| `src/movies/read.ts` | The read model behind the page and the tools: list, one title, history, unmatched |
| `src/movies/state.ts` | Watch state and the resume position |
| `src/movies/ids.ts` | Movie id shape and lookup (ids are written by the database) |
| `src/movies/reviewNote.ts` | The review as a note through `NotesService` |
| `src/movies/continue.ts` | The continue rule and `playSomething` |
| `src/directStream/trending/` | The trending list: `sources.ts` (the indexes' top lists, the choice of one listing per title), `repo.ts` (`TrendingRepo`, the only writer of `stream_trending`), `job.ts` (the daily build, the off reasons) |
| `src/movies/streams.ts` | `MovieStreams`: stream plays from the player page's position reports, verified and stale sources after every resolve, the stream resume position, and how a title was last streamed (`channel`, `channelFailed`, `recordSitePlay`) |
| `src/movies/streamLive.ts` | The stream on screen, in memory, for `GET /api/movies/player` |
| `src/directStream/cacheShelf.ts`, `src/directStream/torrent/usage.ts`, `src/http/streamDiskApi.ts`, `src/mcp/streamDiskTool.ts`, `web/src/components/movies/CachePage.tsx` | The Cache page: the reading per title, season and episode, the pending deletions and their undo; how a torrent's folder is split between its episodes; the routes; `stream_disk`; the page |
| `src/movies/story.ts`, `src/movies/webStory.ts` | The story of an episode, a season or a film: written from the web first, from the dialogue only when no recap covers an episode, kept in `movie_stories` |
| `web/src/components/movies/DownloadButton.tsx`, `web/src/lib/downloads.ts` | The Download button, its menu and bar on the title page, and the polling of `GET /api/stream/downloads` |
| `src/streaming/sitePlays.ts`, `src/http/sitePlayApi.ts` | A play reported by a streaming site, and the titles TMDB does not list |
| `src/movies/guides.ts` | The pop-ups of a person, a studio and a genre: TMDB's profile and titles with the owner's marks, and `GenreGuides`, the genre guide collated once with web search |
| `src/movies/player.ts` | `MoviePlayer`: launch, resume, polling, the hang rule, the video-stall rule |
| `src/movies/vlc/launch.ts`, `http.ts`, `foreground.ts` | `vlc.exe` arguments and detection, status through `curl.exe`, bringing the window in front |
| `src/movies/vlc/recents.ts` | `[RecentsMRL]` to play observations |
| `src/movies/vlc/health.ts`, `incidents.ts` | The health log, hang lines, driver resets, video stalls, crash incidents |
| `claude/skills/trace-vlc-bug/` | The `/trace-vlc-bug` skill: `trace.sh`, `collect.ps1` and the known causes |
| `src/http/moviesApi.ts`, `moviesPlayApi.ts` | Routes: library, the Stream list, unmatched, assign, user marks, sync, events; play, continue, player, health; the stream position report is in `src/http/directStreamApi.ts` |
| `src/http/moviesGuideApi.ts` | Routes behind the names and the play menu: a person, a studio, a genre's guide, storing a listed title, a play on a named site, the pahe search |
| `src/mcp/movieTools.ts` | The eight `movies_*` tools |
| `src/mcp/instructions.ts`, `src/chat/prompt.ts`, `claude/skills/n/SKILL.md` | What Claude is told about the library in Claude Code, in wall chat and in `/n` |
| `web/src/pages/MoviesPage.tsx`, `web/src/components/movies/*` | The page, grid, title page, episode list, unmatched list, assign dialog, pill, `MovieModal`, `TrailerModal`, `StoryModal`, `EntityModal` (a person, a studio, a genre), `PlayMenu`, `TrendingSection`, `SiteTitlesSection` |
| `web/src/lib/movies.ts`, `web/src/hooks/useMovies.ts`, `web/src/moviesApi.ts` | Labels, filters and play plan; the store and its polling; the API client |
| `web/src/lib/chatSegments.ts`, `claude/mods/note-links` | Movie ids as links in wall chat and in the terminal |
| `drizzle/0032_*.sql` | `stream_trending` |
| `drizzle/0025_episode_marks.sql` | `movie_episode_marks`, the "not interested" column |
| `drizzle/0034_movie_title_channels.sql`, `drizzle/0035_movie_site_titles.sql` | How a title last played; titles TMDB does not list |
| `drizzle/0037_movie_title_interested.sql` | The "interested" column |
| `drizzle/0036_movie_title_methods.sql` | `movie_title_methods`, `movie_genre_guides` |
| `drizzle/0017_movies.sql`, `drizzle/0018_movie_ids.sql`, `drizzle/0019_movie_trailers.sql`, `drizzle/0021_stream_plays.sql` | The tables; the id sequence, function and triggers; the trailer columns; stream plays and stream sources |
| `src/config.ts` (`parseMovies`) | Every setting, its default and its validation |

## Proving a change

The feature map is `.claude/skills/verify-notesd/features/movies.md`. `verify.sh up --movies` gives
a run its own generated library, a fake TMDB and a fake `vlc.exe` / `curl.exe`, with the fallback
and the health sampler pinned off, and the journey script drives the whole chain with no model
call:

```sh
V=.claude/skills/verify-notesd/scripts/verify.sh
$V up --web --movies                                         # RUN=..., MOVIES=...
.claude/skills/verify-notesd/scripts/movies/journey.sh RUN   # ends with: journey: PASS (12 stages)
$V mcp RUN movies_continue '{"title":"MobLand"}'             # one tool by hand
$V vlc RUN at 600                                            # jump the fake VLC; the next poll records it
$V vlc RUN quit                                              # VLC "exits"; the play closes
$V down RUN
```

- Unit tests: `tests/unit/movies/` (parsing, matching, state, continue, guides and the VLC pieces), `web/src/App.movies.test.tsx` and `web/src/App.stream.test.tsx`. The Cache page: `tests/unit/directStream/cacheShelf.test.ts`, `tests/unit/mcp.streamDiskTool.test.ts`, `web/src/components/movies/CachePage.test.tsx`. Downloads, the Cache page's Downloading view and the season story end to end:
  `TORRENT_SEED_KBPS=20 verify.sh up --web --torrent` and
  `.claude/skills/verify-notesd/scripts/direct-stream/downloads.sh RUN` (see
  [streaming.md](streaming.md#proving-a-change)). The real-library pictures never show a download:
  no live run starts one for a picture.
- Integration tests: `tests/integration/movies.*.int.test.ts` (schema, repo, sync, API, stream,
  streams, channels, guides, marks, stories, forget torrent, play, continue, recents, MCP, health,
  health crash) and
  `tests/integration/trending.int.test.ts`.
- The pictures on this page come from two places (`scripts/docs/shots/movies.mjs`):
  - `npm run docs:shots -- --live movies` takes the real-library pictures from the running daemon:
    the grid, a film, the trailer pop-up, the pop-ups of the film's director (`person.png`), its
    studio (`studio.png`) and one of its genres (`genre.png`, only when that guide is already
    written: a first click is a model run) and its play menu (`play-menu.png`, opened and closed
    with no row chosen) with its torrent list (`torrents.png`: the indexes are read, no swarm is
    joined and no row's button is pressed), a series' episodes, the filter clip, and the page of the title VLC has
    open (kept as it is when VLC has nothing open). `DOCS_SHOTS_NAMES=1` retakes only the three
    pop-ups, the play menu and its torrent list. When this machine has at least one verified title it also takes the
    Stream side (`stream.png`), the Trending section under it (`trending.png`) and the page of a
    series streamed last (`stream-title.png`); it presses no Play there either. It also takes the
    Cache page (`cache.png`) with its largest series unfolded, and presses no trash. It only looks: no
    Play, no mark, no rating, no VLC started or stopped. With `DOCS_SHOTS_CHAT=1` it also asks one
    billed question for `chat-answer.png`; it stays in the chat history.
  - `npm run docs:shots -- movies` takes only `unmatched.png` and `assign.png`, from a throwaway
    instance. It never touches a picture the live run takes.
  - `DOCS_SHOTS_PLAY=1 npm run docs:shots -- --live movies` retakes `play.gif` and, from the same
    play, `playing.png`, and nothing else.
    It is the one live run that writes: it plays a film that is already in progress for a
    few seconds, which opens a VLC on screen and adds a play to the history, and it closes the
    VLC it opened and no other. A VLC that was open before stays open but is no longer followed.
    Run it only when asked.
  - `DOCS_SHOTS_PLAY=popup npm run docs:shots -- --live movies` retakes `chat-movie-id.png` and
    nothing else: the pop-up while VLC plays the series. It asks one billed question on the series'
    page for the chip, then presses Continue in the pop-up, which is a real play (the open
    episode's resume point moves by a few seconds), and closes the VLC it opened and no other. Run
    it only when asked.
- Never drive Play or `movies_continue` on the live daemon, and never give a run a root under
  `/mnt/c`.
