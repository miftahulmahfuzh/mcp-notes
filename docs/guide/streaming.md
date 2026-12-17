# Streaming and download sites

notesd plays what the library does not hold in two ways:

- **Streaming sites.** Four sites are searched and driven in a real Chrome on your screen, each by
  its own skill, and pahe.ink is searched for downloads.
- **Direct streaming.** A film or an episode plays in notesd's own player page, from a cloud
  provider, a torrent or this machine's cache, with no site, countdown or advert in between.

Every command:

| Site | Skill | What it does | Chat bar |
| --- | --- | --- | --- |
| pahe.ink (downloads) | `/pahe <title> [year]` | Finds the title's page and links each release, BluRay first | Yes, through `WebFetch` |
| idlix (streaming) | `/idlix <title> [year] [season N episode M]` | Finds the title, starts the film or one episode, shows it full screen | Yes, through `streaming_play` |
| lk21 (streaming) | `/lk21 <title> [year]` | The same | Yes, through `streaming_play` |
| flicksy (streaming) | `/flicksy <title> [year]` | The same | Yes, through `streaming_play` |
| dramacool (streaming, Asian dramas) | `/dramacool <title> [year] <episode>` | Finds the drama, starts the episode, shows it full screen | Yes, through `streaming_play` |
| A cloud source or a torrent, no site (streaming) | `/direct-stream <title> [year] [season N episode M]` | Finds the title, resolves a stream, plays it full screen in our own player | Yes, through `direct_stream_play` |
| An aggregator site's providers, or a magnet's index | `/update-cloud-source <site url or magnet>` | Reads the site's provider templates, adds the ones the registry lacks, probes each; for a magnet, names its index and keeps its trackers | No: it writes this machine's provider list and probes for minutes |
| A stream that went wrong | `/report-stream-bug [folder] [what you saw]` | Collects the stream's evidence, compares a reference download with the stream host, names the cause, saves a `#stream-bug` note | No: it reads this host's evidence and the daemon's log |
| A subtitle that does not fit | `/sync-subtitle [movie id, title or player address]` | Hears the film with Whisper, judges the subtitle's text and timing against it, re-times or replaces it | No: it runs Whisper on this laptop for up to a few minutes |
| Cloudflare WARP on the Windows side | `/warp [status\|on\|off]` | Reads or switches WARP and names the Wi-Fi network | Yes, through `warp` |
| A site not listed here | `/create-streaming-skill <name> <homepage>` | Adds a streaming site as a new skill of the same kind | No: it changes this repository |

The site skills only look a title up and drive a browser on your screen: no film file is fetched
from a site. A play that names no source goes to direct streaming first; the sites are its last
resort, asked only when every cloud provider and every torrent found nothing
([The streaming sites, last](#the-streaming-sites-last)). Direct
streaming does download, to this machine only: the [stream cache](#caching-a-film-or-an-episode),
[torrents](#torrents), and the [downloads you ask for](#downloading-a-title) on a title's page.

## What sets it apart

![notesd's own player: the film, the English subtitle the page draws, icon controls, and no site around it](img/streaming/player.png)

| | What it does | Where |
| --- | --- | --- |
| One player, nothing around it | A stream plays in a page notesd serves: no site, countdown, pop-up or advert. Every request goes through a pass-through that reaches only the stream's own hosts | [The player](#the-player), [Sessions and the pass-through](#sessions-and-the-pass-through) |
| Three sources, one command | A cloud provider, a torrent or this machine's cache, asked in the order that last worked for the title | [What played last time plays first](#what-played-last-time-plays-first) |
| The original language, never a dub | A stream's audio tags are read, then its first segment; for a cloud file with no tags Whisper listens to 30 seconds of it | [The resolver](#the-resolver), [The audio-language check](#the-audio-language-check) |
| A proper copy | On a stream's first play a model looks at two frames; a cinema recording or a burned-in betting logo is passed over from then on, without holding the play up | [The picture check](#the-picture-check) |
| A torrent picked by its swarm | The trackers are asked before a swarm is joined, the best three torrents are opened side by side, and the one that delivers plays while it downloads. Asking again tries the next ones | [Playing from a torrent](#playing-from-a-torrent) |
| An English subtitle, one way or another | The stream's own track, a file in the torrent, the track inside the video file, two subtitle services, another provider's file, and Whisper as the last resort. An outside file is re-timed to the audio, and `/sync-subtitle` checks one against what is said | [Subtitles for a torrent](#subtitles-for-a-torrent), [`/sync-subtitle`](#sync-subtitle-a-subtitle-checked-against-the-films-audio) |
| A stream that mends itself | An expired token is refreshed, a network error is ridden out, a host that stalls is left for another provider, and a pause downloads the film | [How a provider delivers](#how-a-provider-delivers), [A pause caches the film](#a-pause-caches-the-film) |
| The next episode is already here | While an episode plays, the one after it is fetched to this machine | [The next episode, fetched ahead](#the-next-episode-fetched-ahead) |
| A title kept for later | The Download button on a title's page, a season row or an episode row: a 1080p torrent first, else the cloud, made whole with its subtitle and seek previews, and kept until you delete it | [Downloading a title](#downloading-a-title) |
| A picture on the timeline | Hovering the player's timeline shows the frame at that point, from the stream's own preview track or from the film on this machine, made in the background one at a time | [Seek previews](#seek-previews) |
| Asked in your own words | "Play one of Nolan's films", "a Korean mafia film from this year TM", "resume One Piece from episode 730": people, studios, services, languages, genres and six codenames. A title chosen for you is never one you have seen | [Finding something to stream](#finding-something-to-stream), [Codenames](#codenames) |
| It knows the story | A season's story and an episode's are written from published recaps found on the web, one section per episode, with the sources named | [What a title says](#what-a-title-says-its-story) |
| A broken stream explains itself | Every request of a play is logged. `/report-stream-bug` measures your connection against the stream host and names the cause | [Reporting a stream bug](#reporting-a-stream-bug-report-stream-bug) |

The player pictures in this guide show the trailer of Sintel (© Blender Foundation, CC BY 3.0) in a
throwaway daemon, and the download and story pictures its fixture library with fixed numbers (see
[Proving a change](#proving-a-change)); the Movies page pictures are the owner's real library, as in
[movies.md](movies.md).

Contents: [What sets it apart](#what-sets-it-apart) · [pahe.ink](#paheink) ·
[The streaming sites](#the-streaming-sites) · [What you can ask](#what-you-can-ask) ·
[How a film is started](#how-a-film-is-started) · [The streaming Chrome](#the-streaming-chrome) ·
[In the chat bar](#in-the-chat-bar) · [Adding a site](#adding-a-site) ·
[Failure answers](#failure-answers) · [Direct streaming](#direct-streaming) ([Anime](#anime) ·
[The picture check](#the-picture-check) · [The audio-language check](#the-audio-language-check) ·
[The player](#the-player) · [Seek previews](#seek-previews) ·
[Finding something to stream](#finding-something-to-stream) ·
[Codenames](#codenames) · [What played last time plays first](#what-played-last-time-plays-first) ·
[What a title says](#what-a-title-says-its-story) ·
[`/update-cloud-source`](#update-cloud-source-providers-from-another-site) ·
[Caching](#caching-a-film-or-an-episode) · [The next episode](#the-next-episode-fetched-ahead) · [Downloading](#downloading-a-title) ·
[Reporting a stream bug](#reporting-a-stream-bug-report-stream-bug)) · [Torrents](#torrents)
([Playing from a torrent](#playing-from-a-torrent) · [Subtitles](#subtitles-for-a-torrent) ·
[`/sync-subtitle`](#sync-subtitle-a-subtitle-checked-against-the-films-audio) ·
[A pasted magnet](#a-magnet-the-owner-pasted)) · [Where the code is](#where-the-code-is) ·
[Proving a change](#proving-a-change)

## pahe.ink

```text
/pahe no other choice
/pahe ready or not 2019
```

- **In Claude Code** the `/pahe` skill (`claude/skills/pahe`) runs `search.mjs`, which fetches
  `https://pahe.ink/?s=<title>` and reads only the search results, not the page's menus and
  featured posts.
- **In the chat bar** the same request, or "find it on pahe" after a recommendation, reads that
  page with `WebFetch`.

The answer is a link per matching release, BluRay first, then WEB-DL. A result matches when its
name is the asked title, and its year is the asked year when one was given and the result has one; without a year, a
remake and its original are both shown. The search is fuzzy, so most results are unrelated: with
no exact match the answer shows up to three near misses, or says the site does not have the title
and gives the search link. A link is never built by hand, because the addresses are irregular,
and the lookup stops at the title's page: the download buttons behind it are not followed.

## The streaming sites

The streaming skills run one command, `claude/streaming/cli.mjs`, with a module per site in
`claude/streaming/sites/`:

| | idlix | lk21 | flicksy | dramacool |
| --- | --- | --- | --- | --- |
| Address | `https://z3.idlixku.com` (`IDLIX_ORIGIN`; the scripts follow it to its next numbered host) | `https://tv12.lk21official.cc` (`LK21_ORIGIN`) | `https://flicksy.pro` (`FLICKSY_ORIGIN`) | `https://dramacool9.com.ro` (`DRAMACOOL_ORIGIN`) |
| A plain request | Refused: Cloudflare answers 403 to `curl`, `WebFetch` and a headless browser | Answered | Answered | Answered |
| Search | The site's own `/api/search`, asked from inside the streaming Chrome | The search host named on the home page (`data-search_url`), asked directly | The site's own TMDB pass-through (`/api/tmdb/search/multi`), asked directly | The site's own search page (`/?s=`), its first 20 titles |
| A film's page | `/movie/<slug>` | `/<slug>` | `/watch/movie/<TMDB id>`, the player page | None of its own: a film is a title with one episode |
| A series | `/series/<slug>`: a link; one episode starts when asked for (`/series/<slug>/season/<n>/episode/<n>`) | Forwards to another site: a link, not started | `/series/<TMDB id>`: a link, not started | `/<slug>`: a link, and every title is one; one episode starts when asked for (`/<slug>-episode-<n>.html`, as the title's page links it) |
| Before the film | A 7-second countdown, then an advert with "Skip Ad" after about 10 seconds | Nothing | Nothing | Nothing; the player's host lays adverts over it, which are left alone |
| The player | In the page itself | In a frame from another host, inside a second one | In a frame from another host (FrameXTV, the first of the site's servers) | In a frame from another host (vidbasic, the site's "Fast Server"), inside a second one of that host |
| Time to a playing film | About 25 seconds | 6 to 20 seconds | About 6 seconds | About 9 seconds |

idlix and lk21 move between hosts (`z2`, `z3`; `tv11`, `tv12`). idlix's old host forwards to the
new one, and its scripts follow: a tab opened on the known host that lands on another numbered
host of the same name (`cdp.ps1` answers `moved` with where) makes that host the site. Set the
`*_ORIGIN` variable when a site has moved somewhere the scripts cannot follow: see
[configuration](reference/configuration.md#streaming-sites).

**A site this network does not reach.** Some sites are only reached through Cloudflare WARP, and
some refuse it: with WARP on, lk21's Cloudflare answers "you have been blocked" to the real
Chrome and to a plain request alike, and with it off both go through (2026-11-18; idlix answers
either way). So when a site does not answer (a search request fails, or a play ends with an `error` and not a
`stage`: the page never loads, Chrome could not be driven, idlix's page shows no play button) and WARP is
installed on the Windows side, the command switches it the other way round (`warp-cli connect` or
`disconnect`), waits until it is there and asks the site once more. When that worked WARP stays
that way and `warp` in the answer says so; when it did not, WARP is put back and the first
failure is the answer. WARP carries the whole laptop's traffic, so it is touched only after a
site failed, and never for a cloud stream (for a torrent, see [Cloudflare WARP for
torrents](#cloudflare-warp-for-torrents)). `NOTESD_STREAM_WARP=off` stops it. A tab left on Chrome's own error page by the failed try is closed and opened again, so the
second try really loads the site.

flicksy has no catalogue of its own: its search is TMDB's, so every title TMDB lists is found, and
whether a film plays is up to the server its page embeds. That server is one of the providers
`/direct-stream` asks too, and it serves the copy it has: a film not in English may be a dub,
which `/direct-stream` would pass over and flicksy plays as is. Only the site's first server is
played; its "Switch server" menu is left alone.

dramacool holds Asian dramas with English subtitles, and every title on it is a list of episodes:
a drama, a show, and a film too, which is a title with one episode. A later season is a title of
its own ("Love Wins All Season 2 (2026)"), found under the series' name or its full one. Only the
site's first server is played; its other server buttons are left alone. The player's host lays
small adverts over the picture, also in full screen. They are not closed for you: their "Close"
opens an advertising page, sometimes in the place of the episode. Close them with the mouse, or
ask for the episode again when one took the page.

A result matches when its English or original-language name is the asked title, and its year is
the asked year when one was given and the result has one. A link is never built by hand: it counts only when the site's
search returned it.

## What you can ask

Every line below works in Claude Code. The same words work in the wall's chat bar, except
`/create-streaming-skill` ([Adding a site](#adding-a-site)).

### `/pahe`: a download page

```text
/pahe no other choice
/pahe ready or not 2019
/pahe mobland
find no other choice on pahe
is ready or not on pahe? the 2019 one
get me the pahe link for that film
/pahe the second one
```

| You type | What comes back |
| --- | --- |
| `/pahe no other choice` | Both releases of No Other Choice (2025), BluRay first, then WEB-DL, each a link |
| `/pahe ready or not 2019` | Only the 2019 film, not the 2026 sequel |
| `/pahe that one`, after a recommendation | The film from the conversation, with its year |
| A title pahe does not have | "pahe.ink does not have it under that name", with the search link, or up to three near misses |

### `/idlix`, `/lk21`, `/flicksy`, `/dramacool`: find it, play it

```text
/idlix no other choice
/idlix love of your life
/lk21 love of your life
/lk21 ready or not 2019
/idlix la brea
play it on idlix
put that one on lk21
/lk21 the first one
```

| You type | What happens |
| --- | --- |
| `/idlix no other choice` | One film matches: it starts, full screen, in the streaming Chrome (about 25 seconds) |
| `/lk21 love of your life` | The same on lk21 (6 to 20 seconds) |
| `/flicksy impetigore` | The same on flicksy (about 6 seconds) |
| `/lk21 ready or not 2019` | The 2019 film starts. The year is what tells a remake from its original when both carry the same name |
| A title two films share, with no year | Several films match: the answer lists them with their years and asks which one |
| `the 2019 one`, after that | That film starts, played by the link from the list |
| `/idlix la brea` | A series: its link, with the number of seasons. Nothing starts |
| `/idlix OP 787` | One Piece episode 787 starts. The site says it is in season 18 |
| `/idlix la brea season 2 episode 3` | That episode starts |
| `/dramacool summer vacation 3` | Episode 3 of the drama starts (about 9 seconds) |
| `/dramacool summer vacation` | The drama's link. Nothing starts: every title on dramacool needs an episode, a film episode 1 |
| `play it on lk21`, after a recommendation | The film from the conversation |

Lookups, which start nothing:

```text
is la brea on idlix?
find no other choice on lk21
where can I stream no other choice?
is love of your life on idlix or lk21? which has the better quality?
which of the films you recommended are on lk21?
```

| You type | What comes back |
| --- | --- |
| `is la brea on idlix?` | The link, "series, 3 seasons" |
| `where can I stream no other choice?` (chat bar) | One line per site, each with its link and quality |
| A title no site has | It says so, per site, and offers near misses when there are any |

Together with the film library and the web:

```text
recommend comedies like How to Make a Killing, then put the first one I have not seen on idlix
which of those are on pahe?
what did this director make? find the newest one on lk21
```

The rules behind those answers:

- **`/idlix <title>`, `/lk21 <title>` or `/flicksy <title>` puts the film on** when exactly one film matches.
  `/dramacool <title> <episode>` puts that episode on when exactly one drama matches.
- **A question is a lookup.** "Is it on idlix?" answers with the link and starts nothing.
- **Several matches start nothing.** The answer lists them; say which one and it is played by
  its link.
- **A series without an episode is a link only**, and on lk21 it lives on another site. On
  flicksy a series is always a link.
- **An episode on dramacool** (`cli.mjs dramacool --play <title> --episode <n> [--season <n>]`).
  The title comes from the site's search; its page is read with a plain request, and the episode
  is the one that page links under "All Episodes". A title is one season, read from its address
  (`-season-2-`; 1 without), so two seasons of one name with no season asked answer
  `several_episodes`.
- **An episode on idlix** (`cli.mjs idlix --play <title> --episode <n> [--season <n>]`,
  `streaming_play` with `episode`). The series comes from the site's search, as always. Then the
  site's own episode API (`/api/series/<slug>/season/<s>/episode/<n>`, asked inside the streaming
  Chrome) says which season has the episode: the named season, or every season the series lists,
  because a long anime numbers its episodes through the seasons and only the site knows where
  (One Piece 787 is in season 18). The episode starts only when exactly one matching series has
  it. `skipped_play` says why not: `no_match` (no series of that name), `episode_lookup_failed`
  (the site could not be asked; `episode_error` says why), `no_episode`, `several_episodes` (two series of that name, or
  an episode number every season has: `episode_candidates` lists them and one is then played by
  its link), `no_video`, or `no_episodes` on a site that plays none. An episode's address is
  the series page the search returned plus the season and episode the site confirmed; it is
  never guessed.
- **A recommendation is not a request.** A film is never started because it was suggested.
- **A film in the library plays in VLC** (`movies_continue`), unless you name the site.
- **A play that started is kept with its title.** A later play that names no source still goes to
  direct streaming first, and comes back to that site, at the title's page there, only when no
  cloud provider and no torrent has it ([The streaming sites, last](#the-streaming-sites-last)).

### `/direct-stream`: straight from a cloud source or a torrent

```text
/direct-stream saltburn
/direct-stream dune 2021
this is a LOTR night. let's /direct-stream the first one
/direct-stream the bear season 2 episode 3
/direct-stream M-23T4
can I stream saltburn directly?
resume one piece from episode 730
stream a johnny depp movie. the more recent the better
let's watch some spanish series. pick one for me, one released this year
let's stream the most recent Shudder movie
what are Blumhouse's movies released this year? play one
```

| You type | What happens |
| --- | --- |
| `/direct-stream saltburn` | One film matches: it is resolved and plays full screen in the streaming Chrome, English subtitle on when a source has one |
| `/direct-stream dune 2021` | The 2021 film. Without the year, Dune matches three titles: the answer lists them and starts nothing |
| `this is a LOTR night. let's /direct-stream the first one` | Claude names the film first (The Lord of the Rings: The Fellowship of the Ring, 2001), then streams it |
| `/direct-stream the bear` | A series: its seasons, and a question about which episode. Nothing starts |
| `/direct-stream the bear season 2 episode 3` | That episode plays |
| A film no source can stream | `no_source`, with what each provider, index and torrent did. Nothing starts |
| `can I stream saltburn directly?` | A lookup: the match, and whether this laptop has a recently verified source |
| `resume one piece from episode 730` | The 730th episode, whatever season TMDB files it under; the answer names the season and episode |
| `stream a johnny depp movie. the more recent the better` | Claude lists his films newest first, picks one you have not seen, plays it and says which and why |
| `what are Blumhouse's movies released this year?` | A list, marked seen or not. Nothing starts until you add "play one" |

Requests that name no title are in [Finding something to stream](#finding-something-to-stream).

- **`/direct-stream` streams even a film you have.** Without it, a library film plays in VLC.
- **A question is a lookup**, and **a recommendation is not a request**.
- **"Pick one for me" and "play one" are requests.** Claude chooses from the list it found, plays
  that title and says which one and why. The list it chooses from never holds a title you have
  seen or marked not interested. "Rewatch one of Nolan's movies" does choose among the ones you
  have seen, and a title you name plays whether you have seen it or not.
- **It continues where the last stream stopped.**

### `/create-streaming-skill`: another site

```text
/create-streaming-skill "/lk21" the homepage is https://tv12.lk21official.cc/ .
note: we can search directly on the homepage without being redirected to a dedicated search page
search item url https://tv12.lk21official.cc/love-your-life-2026

/create-streaming-skill rebahin https://rebahin.example/ search is a pop-up, like idlix
add another streaming site, same as lk21: https://example.tv/
/lk21 stopped working, look at the site again
```

Give it the skill's name and the homepage. An example film page and a word on how the search
behaves save it a step. What it does is in [Adding a site](#adding-a-site).

## How a film is started

1. The streaming Chrome window comes to the front and opens the film's page.
2. The site's play button is pressed. On idlix the advertising tab that press opens is closed,
   the countdown is waited out and the site's own "Skip Ad" is pressed when the advert offers it.
   On lk21 the press goes to the player inside its frame, and the player's own play is pressed
   again when the first press only set it up. On flicksy the press goes to the player inside
   its frame, once the frame is the asked film's. On dramacool the frame's address is read from
   the episode's page first, and the press goes to the JW Player inside that frame; when the site's
   advertising sent the tab to an advert's address in place of the episode, the episode's page is
   opened again, up to six looks; the player is
   given a size that follows its frame, since its host sizes it once, in pixels.
3. Once the film is running, the window goes full screen and the player is stretched over it.

Things that are not obvious:

- **The film plays in the streaming Chrome, not in your own browser.** A link opens a fresh page,
  and a page that is already playing cannot be handed over through one.
- **That Chrome runs an ad blocker you installed.** uBlock Origin Lite is in its profile
  (`%LOCALAPPDATA%\notesd-stream-chrome`), added by hand from the Chrome Web Store: Chrome 157
  loads no extension from a script, and needs no Google sign-in for the store. With it idlix's
  advert does not come and dramacool's overlays and advert tabs stay away. The scripts still work
  without it, and press nothing on an advert but idlix's own "Skip Ad" button.
- **Full screen is the F11 kind.** A page's own full-screen button is refused for a click that
  does not come from the keyboard or mouse, so the whole window goes full screen and a style
  stretches the player over it. F11 leaves it; Esc removes the style and shows the page.
- **The player stops two pixels short of the screen.** A video that covers the whole screen
  exactly is handed by Chrome to a full-screen overlay that draws nothing of the page over it:
  the player's subtitles and controls were in the page and not on the screen (idlix,
  2026-11-18). Two pixels less and they are drawn.
- **A hidden page stops a countdown.** Chrome is started with
  `--disable-features=CalculateNativeWinOcclusion`, so a window covered by another still counts
  as visible, and the window is brought to the front. Minimizing it during the wait stops the
  flow; the answer says at which stage, and asking again starts over.
- **One film at a time.** Starting a film on a site closes every other tab of the streaming
  Chrome: the other sites', the daemon's own player page, and a tab a resolver or a gate left
  open. Going the other way,
  the daemon's own player page (`/direct-stream`, a stream from the wall) closes the streaming
  sites' tabs when it starts a film with sound, and only those: a site's film would go on playing
  behind it, and a resolver's tab is left alone.

## The streaming Chrome

`claude/streaming/cdp.ps1` is the Windows half. WSL cannot reach Windows loopback, so the part
that talks to Chrome runs in Windows PowerShell, as with VLC.

- It uses a Chrome with its own profile folder, `%LOCALAPPDATA%\notesd-stream-chrome`, and
  DevTools port 9333. Chrome refuses a debugging port on the default profile, so your everyday
  Chrome, its tabs and its logins are never touched.
- When that Chrome is not running it is started minimized, and it stays open afterwards: about
  4 seconds cold, under a second warm.
- One call evaluates one JavaScript expression, in the site's tab or in an embedded frame whose
  address matches a pattern, and prints the reply. Options bring the window to the front, make
  it full screen, close every tab that is not on the site, or close only the tabs on named hosts.
- It never touches a Chrome it did not start, and never closes one.
- A soak play (`screen: "soak"`) never comes here: it plays in a second Chrome notesd starts itself, with the profile
  `notesd-soak-chrome` and port 9334, off-screen and muted (see [The soak screen](#the-soak-screen)).

## In the chat bar

The chat bar has no shell, so the daemon runs the same command for it through two MCP tools
(also available to Claude Code):

- `streaming_find` asks one site or all of them for a title and returns the links; with
  `episode` it also says which season of a series has it.
- `streaming_play` starts a film or one episode: by site and title, or by the link of a result.

"/idlix no other choice" or "put it on lk21" in the chat bar calls `streaming_play`; "where can
I watch it?" calls `streaming_find`. The bar never starts a film it was not asked to start. The
tools work on the machine with Windows Chrome; on the other one `streaming_play` answers with
the error and the bar gives the link. `NOTESD_STREAMING=off` turns both tools off.

## Adding a site

`/create-streaming-skill <name> <homepage> [what you know]` adds a streaming site end to end:
the skill, the site module, the chat bar's side, tests and this guide. Claude Code only, from any
repository; it works in `~/mcp-notes`. The sample commands are under
[What you can ask](#create-streaming-skill-another-site).

What the skill (`claude/skills/create-streaming-skill`) makes Claude do, in order:

1. **Ask the site with a plain request.** A real page back means lookups need no browser
   (lk21). A Cloudflare 403 means everything goes through the streaming Chrome (idlix).
2. **Find the search request** the site's search box makes, and read real answers: the fields
   for title, year, kind and slug, and how a page's address is built from the slug.
3. **Find the player:** in the page or in a frame from another host, what starts it, what the
   site shows before the film, and when the film is really running.
4. **Write the site module**, `claude/streaming/sites/<name>.mjs`: `search`, `titlePath`,
   `start` and `playerSelector`, plus `episodes` for a site that plays episodes and `details`
   for one whose pages describe a title. Add it to `sites/index.mjs`, to `STREAMING_SITES`
   (`src/streaming/service.ts`), to the last-resort order (`FILM_SITE_ORDER` or
   `EPISODE_SITE_ORDER` in `src/streaming/fallback.ts`), to the play menu's lists
   (`STREAMING_SITES` in `web/src/moviesApi.ts`, `EPISODE_SITES` in `web/src/lib/movies.ts`) and
   its `*_ORIGIN` to the configuration reference.
5. **Add the skill folder:** a `SKILL.md` copied from lk21's and a short `search.mjs` that calls
   `cli.mjs`, and its name in `SKILL_NAMES` (`scripts/install.sh`).
6. **Name the site** in the chat prompt and the MCP instructions, so the chat bar knows it.
7. **Tests and docs**, then prove it live: a lookup, a series, no result, and two plays in a
   row, from the terminal and through the daemon.

It tells you before the first play test, because a Chrome window takes over the screen and plays
with sound. It also carries what went wrong on the first two sites: an advertising tab that
froze a countdown, a first press that only set a player up, a full-screen button that refuses
automated clicks, and a daemon that could not find PowerShell.

## Failure answers

| Answer | Meaning |
| --- | --- |
| `streaming_off` | `NOTESD_STREAMING=off`, or the daemon was started without the tools |
| `no_chrome` | Chrome is not installed on the Windows side |
| `chrome_not_reachable`, `no_tab` | Chrome did not start, or the site's page did not load in time (with WARP installed, it is switched the other way round and the site asked once more) |
| `moved` | The tab opened on the site's address landed on another host that is not the same site by its name; idlix's own moves (`z2` to `z3`) are followed and never answer this |
| `the site answered HTTP 403` | Cloudflare is now refusing the real Chrome too |
| `playing: false` with `stage: no_player` | The player did not appear: lk21's, flicksy's or dramacool's frame after eight tries, dramacool's episode page with no frame address after six looks, or idlix's player after 55 seconds. The player changed (on flicksy, its first server is no longer FrameXTV), or the page is not a film |
| `skipped_play`: `no_match`, `several_matches`, `series` | Nothing was started: no film of that name, several (say which one and it is played by its link), or a series with no episode named |
| `cdp_failed` | Chrome answered on its port and the call into the tab failed; ask again |
| `not a title page on <origin>` | The link given to play is not a film or episode page of that site |
| `streaming script failed` | From the chat bar or a tool: the command did not answer within 3 minutes |
| `the page has no play button` | idlix's page changed, or it is a series page |
| `playing: false` with `stage` | Where the flow stopped: `countdown`, `advert`, `play_button`, `loading`, `film` (the player is there and did not start), `other_frame` (flicksy's or dramacool's frame still held another film) |
| A host that does not resolve | The site moved: set its `*_ORIGIN` |

A failure never falls back to a guessed link.

## Direct streaming

Direct streaming plays a film straight from the stream host a provider uses, in a page notesd
serves, with no site, countdown or advert in between. A provider is an embed address keyed by the
TMDB id, such as `https://vidfast.pro/movie/{id}`. Resolving opens that address out of sight in
the streaming Chrome, notes the manifest it asks for and the headers it sent, and closes the tab;
playing hands the manifest to notesd's player page through the daemon. It needs `NOTESD_MOVIES`
on, and `NOTESD_DIRECT_STREAM=off` turns it off: every `/api/stream/*` route then answers
`direct_stream_off` and no Chrome tab is opened for it.

### The resolver

`claude/streaming/direct/cli.mjs resolve <movie|tv> <tmdb id> [season episode]` opens each
provider's embed in a background tab of the streaming Chrome, muted, and keeps the first one that
loads a stream: the manifest, the `Referer`, `Origin` and `User-Agent` its request carried, and the
subtitle tracks seen (separate `.vtt`/`.srt` requests and tracks inside the manifest). Providers are
tried in the order described under **The order** below (`order.mjs`). A
provider whose page shows a bot check is recorded as `bot_check` and the next one is tried.

**A dub is never a source.** The daemon passes the title's original language (TMDB's
`original_language`, kept on `movie_titles.original_language`) as `--audio-lang`, and the resolver
asks each stream what it speaks (`audio.mjs`) before keeping it:

| What the stream says | What happens |
| --- | --- |
| Its manifest names audio tracks and one is the original language | Kept; the player selects that track, whatever the manifest's default is |
| It names languages and none is the original (an English dub of a Korean series) | The provider is recorded as `dubbed` and the next one is tried |
| Nothing names a language | Kept: it cannot be told apart from the original |

A stream with one muxed audio has no track list, so its first media segment is read instead: the
programme table of an MPEG-TS segment, or the track header of an MP4 one (at most three small
requests, with the headers the manifest request carried). `dubbed` is about the title, not the
provider, so it leaves the provider's health alone. When every stream is a dub the answer is
`no_source`. A dub's separate English subtitle file is not wasted: when the stream that is kept
has no English subtitle of its own, the file is added to its tracks (`borrowed_from` names the
provider it came from).

**The owner can set a title's audio language.** TMDB's original language is not always what is
spoken: Léon: The Professional is a French production shot in English, so every English release
was refused as `dubbed`. `direct_stream_play`'s `audio_lang` (and `POST /api/stream/play`'s) stores
a language on the title (`movie_titles.audio_language`, through `MoviesRepo.setAudioLanguage`)
before the play resolves; `MovieStreams.originalLanguage` answers it in place of TMDB's from then
on, so the resolver, the torrent probe, the cloud audio check and the subtitles all follow it.
`movies_get` shows it as `audio_language`; `audio_lang: "original"` clears it. It is set only when
the owner asks: a dub is still never chosen on our own.

Providers are data, `providers.seed.json`, ten templates read
from fmovies. `--deadline-s <n>` stops trying providers once `n` seconds have passed (the answer is
`deadline`, which says nothing about the title). `cli.mjs open <url> --fullscreen` puts a daemon page
full screen in the streaming Chrome and starts the player with sound, as a click would.

**A title that is not in English looks for a subtitle.** When the first stream that resolves has
no subtitle to show, it is held and up to four more providers are asked: the first with an
English track, or with a single unnamed subtitle file (the player shows such a file by default),
wins; otherwise the held stream plays. Its attempt reads `held: no English subtitle`. Once a
stream is held, a provider that was tried on this machine and never gave a stream is not asked. An English title, `--only` and a title whose language is not known take the first
stream. When the provider with the English track has the shorter picture (a 960p cinema
recording found after a 1080p stream), the taller stream plays and takes that provider's English
subtitle file (`borrowed_from`); only a separate file can be lent, not a track inside a manifest.

**1080p by default.** A stream shorter than 1000 lines (a 720p) that would play is held while the
providers after it that gave this machine a 1080p stream before, quickly (a median of 20 s at most,
no failure since), are asked, for 25 seconds at most in all. The first of them with a 1080p stream
plays (`taller than the held <provider>`); otherwise the held stream plays as soon as the wait ends.
The held attempt reads `held: 720p, asking <providers> for 1080p (25 s at most)`. Nothing is waited
for when no provider after it ever gave a 1080p stream here, and `--only` takes the first stream.

**The order** (`order.mjs`): first the provider `DEFAULT_STREAM_FIRST_PROVIDER` names
(`cinemaos.live`: it reaches a stream in 7 to 11 s, where a list of embeds can take a minute),
while it earns the place: after three failures in a row, or a play whose delivery was bad, it is
ordered like the others until it gives a stream again. It comes after an anime's embeds, and
after the provider a title last played through, which is still asked alone first. Then a
provider that never gave a stream on this machine and failed five
times in a row goes last of all (it is still tried); then English subtitle (the seed's "has one"
stands even when the last title it resolved had none), delivery, health, quality, speed.

**A provider that keeps failing rests.** A provider whose own page does not load (its name no longer resolves, the
connection fails, its origin answers 5xx: Cloudflare's 521, 522 and 523) has no stream to wait for: the sniffer
ends the watch 3 s after it sees that, and the attempt reads `no_stream`,
`unreachable: HTTP 523; 8 requests, ...`. Seven such providers cost a title nobody carries 39 s each. Once a
provider's last five tries or more here failed in a row with its own answer (no stream, its page not loading, or a
bot check), it is not asked at all, whatever it gave before: its attempt is `skipped`,
`resting: it failed 5 times in a row (its page does not load); asked again after 2026-11-20 10:00 UTC` (or
`it shows a bot check`, `it gave no stream`), and its health is left as it was. It is asked again a day after its
last failure, then after two days, four, up to a week, so a provider that came back is found by an ordinary
resolve, and one stream resets its count; `--only` (a provider the owner names, `/update-cloud-source`'s probe,
the daily canary) asks it at any time. An `error` (the sniffer or Chrome failed on this machine) says nothing of the
provider and never starts a rest (`order.mjs` `restingUntil`).

A page that loads with no stream counts toward the rest only for a title that demonstrably exists: another cloud
provider resolved it in the same resolve, a cloud provider or a torrent streamed that film or episode on this
machine before (a verified source, or a stream play that is not a streaming site's), or it is one of
`known-titles.json` (the canary, `/update-cloud-source`'s probe), which the providers carry by construction. A
`no_stream` for a title nobody streamed is not recorded at all: it neither adds to the count nor resets it, so a
provider is not put to rest by titles no source has (Smashy, VidRock, NexaStream and MovieVault each rested a
week that way). An unreachable page, a bot check and an `error` count as before, and the rest lengths are
unchanged (`repo.ts` `countsTowardRest`, asked by the service's `recordHealth` through the `titleStreamed` hook).

**Side by side once the play goes badly.** The providers are asked one after another, and a provider that
loads but has no stream of the title takes its full 35 s to say so: thirteen of them cost A Story About Fire
(which nobody carries) 456 s; asked side by side it took 219 s. So once two providers have given nothing, the next ones in the order are asked
four at a time, each in its own background tab, muted like every sniff. They are still read in the order above,
so the answer is the one a resolve one after another would give, only sooner, and a provider that was begun
ahead and never needed is told to stop (a stop file its sniffer looks for; its tab closes) before the answer
goes out; its health is not touched. The first two providers are always asked alone, so a title the best
provider has costs no second tab. Not with `--only`, and not once a stream is held for want of a subtitle
(`LOOKAHEAD_AFTER`, `LOOKAHEAD_WIDTH` in `resolve.mjs`).

**What counts as a stream.** An HLS answer whose text is not a playlist (no `#EXTM3U`: a relay's
error page, a bare list of addresses) is not a stream, and the next provider is tried.

**What the sniffer does to a page, and what it calls a bot check.** A player that waits is pressed
once every five seconds from the eighth, up to four times, in the middle of the page as it is
laid out (a player that starts only from its own centred button, vidsrc.sh's, is missed by a
fixed point). `bot_check` is a page titled like a challenge, a `cf-mitigated: challenge` answer,
a request to Cloudflare's `/cdn-cgi/challenge-platform/`, hCaptcha or reCAPTCHA, or a player's own
puzzle: vidsrc.sh (behind VidSrc, VidMov and VidFyi) shows a slide or rotate puzzle before it
makes the stream, asked from `/vs_captcha/`. Once one is seen the presses stop and the sniff ends
five seconds later; nothing solves it. A host named `cap.<site>` is a Cap widget's own server
(hexa.su's "Verification Required") and counts the same. A tab the provider's page opens by itself
during the sniff is closed at once and counted (`advert tabs closed` in a `no_stream` attempt's
detail). Only a tab opened by the sniffed tab or its frames is closed: a tab that was there before,
the owner's included, is never touched.

**A playlist the page built for itself is not the stream.** A player may write its master
playlist into a `blob:` address (VidMario's for an episode). Only an http(s) address can be
played from outside the page, so such a playlist is skipped, and it is read for one thing: of the
real playlists the page went on to load, the tallest it names is kept, with that height.

**An episode from a whole-series player is not a stream.** A provider that lacks the episode asked
may fall back to a second player in a nested frame that is given the series alone and plays
whatever it starts with (NexaStream for Breaking Bad S01E99, which does not exist: a frame at
`.../play/tt0903747`). That is another episode, so the attempt reads `no_stream`,
`the stream came from <host>, a whole-series player whose address names no episode`, and the next
provider is tried. It is told by the frame the stream's request came from (its `Referer`): the
frame's address names the title (the TMDB id or an IMDb id) and not both the season and the
episode (`seriesPlayerFrame` in `resolve.mjs`). A frame whose address names no title says nothing
and is kept, and a film is never refused this way.

**Where subtitles are found.** Tracks inside the manifest; `.vtt` and `.srt` requests the page
made, also when the file's address is a relay's parameter (`fetch?url=...%2Fx.vtt&ref=...`) or the
request is a text track; and the list a page's subtitle service answered with (`sub.vdrk.site`,
`sub.wyzie.io`: a JSON list of files per language), since a page loads a file only when the viewer
picks its language. A player's seek-preview file is never a subtitle: it is WebVTT too, but its
cues are picture addresses (`thumbs/sprite-001.jpg#xywh=160,0,160,90`), told by its name (`thumbs`,
`thumbnails`, `sprite`, `storyboard`) or by its cues. The first one the page loaded is kept as the
session's preview track instead ([Seek previews](#seek-previews)).

### Anime

A long anime does not fit the ordinary providers. TMDB files One Piece in seasons with episode
numbers that run on (episode 730 is season 17, episode 730), and each provider reads those two
numbers its own way: on VidFast season 17, episode 38 is episode 666, because its seasons are
another catalogue's. So an anime goes to **anime embeds** first: providers keyed by the AniList
id and the episode counted through the whole series, asked for the subtitled version (Japanese
audio, an English subtitle file).

- **The embeds** are `claude/streaming/direct/anime.seed.json` (`id_kind: "anilist"`; the episode
  template has `{id}` and `{episode}`, no season), loaded into the registry beside the provider
  seed. Today: vidnest.fun's `/anime/{id}/{episode}/sub` and `/animepahe/{id}/{episode}/sub`.
- **The mapping** (`src/directStream/anime.ts`): for a title whose original language is Japanese,
  the daemon asks `api.ani.zip` (`NOTESD_ANIME_MAP_URL`) for the AniList entry of the TMDB id
  (the answer is kept in memory for six hours, five minutes when the index did not answer), and takes the entry's episode that aired on the day TMDB gives for the episode
  asked. Exactly one episode must have aired that day; otherwise the title has no anime key. When
  none aired that day, the one episode that aired the day before or after is taken (TMDB files One
  Piece 787 on the Saturday, the index on the Sunday). The resolver gets it as
  `--anime <AniList id>:<episode>`.
- **The order.** With an anime key the anime embeds are tried first, then the ordinary providers
  with TMDB's season and episode. Without one (not Japanese, the index does not know the title,
  a later season that AniList keeps as its own entry) only the ordinary providers are tried.
- **The subtitle.** The embed's subtitle file names no language; the template asked for the
  subtitled version, so it is taken as English and shown by default.
- **A film.** A Japanese film the index lists as a movie goes to the same embeds, as episode 1
  of its AniList entry.

### Providers and their health

- The providers are data. `claude/streaming/direct/providers.seed.json` is checked in; the daemon
  loads it into this machine's `stream_providers` table at every start. Each machine has its own
  registry: a provider added with `/update-cloud-source` on one laptop is not on the other.
  An entry changed in the file updates its row. A provider added from a site keeps the site's
  address in `origin_site` and is never rewritten or deleted by the seed. A seed provider the file no
  longer names is deleted at the next start, with its health rows; the plays and sources that name
  it stay. A seed entry that changed after the provider was last tried here (a new address) sets
  its failures in a row to 0 at the next start, so it is ordered and asked like a fresh provider
  instead of resting on the failures of its old host; its counts stay.
- Health is per machine, in `stream_provider_health`: for each provider the last outcome
  (`resolved`, `no_stream`, `bot_check`, `error`), counts, failures in a row, the last success and
  failure, the last ten times to a stream, the manifest kind, the best quality and whether an
  English subtitle was seen. It is written after every resolve, and the resolver reads it to
  choose its order.
- A provider skipped because it only plays in its own page (`browser_only`), or because it has no
  episode address, is not a failure: its health is left alone.
- An episode address is kept in the seed only when it passed a control check
  (`cli.mjs resolve tv <id> <season> <episode> --only <name>`, by hand): the provider resolves a real
  episode and does not resolve one the series does not have (Breaking Bad S01E99), so it cannot
  be an address that ignores the episode. Nine seed providers have one (2026-11-19): VidUp,
  VidFast and VidLink without an English subtitle, VidNest, HyperLink, Smashy, VidRock and
  NexaStream with one, and Movies111 without. A seed provider's host may only forward now
  (Smashy to `anyembed.xyz`, HyperLink and NexaStream from `vidsrc.wtf` to `viduki.net`); the
  template stays the address the aggregator site links, which still answers. A host that is
  gone is replaced by where the provider went: `111movies.com` is a parked domain, and
  Movies111 is `player.vidmario.net/embed/...` (where `111movies.net` forwards the old
  addresses).
- The seed holds the ten fmovies providers that still give a stream here. Fourteen were taken out
  of it: seven dead (Videasy and VidKing shut down, their names no longer answer anywhere; Peachify,
  CloudBox, UltraBox, UpCloud and CloudPlay sit behind Cloudflare with an origin that is down,
  error 521 to 523), and seven that only ever showed a puzzle or a bot check and never resolved
  (VidMov, VidFyi and VidSrc behind vidsrc.sh, NonTongo, MediaHub, StreamVault at `hexa.su`,
  StreamBoxHD at `autoembed.me`). MovieVault resolves at `www.rivestream.app` (late) and Movies111
  at `player.vidmario.net`. `/update-cloud-source` on ww6-fmovies.com would add the fourteen back
  as site providers; they then rest after five failures in a row like any other.

### How a provider delivers

A resolve says a provider names a stream. Only a play says whether its host then hands the
segments over: One Piece 787 resolved on HyperLink in 19 s, and its host then answered 97 of 130
segment requests with 503. So each provider also has a **delivery** verdict on this machine, read
from the [stream evidence log](#reporting-a-stream-bug-report-stream-bug) every time it is needed
and never stored (`src/directStream/delivery.ts`).

- **A run** is one session's time on one provider: its media requests through the pass-through,
  and the player's `stalled` and `recovering` lines. A request the player gave up (a seek) or
  notesd refused itself is left out.
- **Bad:** a quarter or more of at least 12 media requests failed (a 4xx or 5xx, or no answer),
  or the player stalled 3 times or more at 2 or more per ten minutes. **Good:** 12 requests or
  more and neither. A shorter run says nothing.
- The newest run of the last three days gives the verdict, so a host that got better is seen as
  soon as something plays from it again. A play from the cache makes no request and says nothing.
- **The order.** The daemon writes each verdict into the health file a resolve reads, and the
  resolver tries a provider with a bad delivery after the others of its subtitle tier
  (`order.mjs`: English subtitle, then delivery, then health, quality, speed). `--skip <name,name>`
  leaves providers out altogether.
- **While it plays.** The player counts a stall when the film waits for data for 1.5 s or more
  (a seek gets 5 s more; a pause is not a wait), again every 10 s while it stays frozen, and
  each network recovery. Three within two minutes, and
  it asks `POST /api/stream/sessions/<id>/source`: the daemon resolves the title again without
  the provider on screen, while the film plays on. When another provider answers, the session
  takes its source under the same id and the page loads it at the position it had reached; the
  log says `source: HyperLink -> VidNest Anime at 312 s`. The session never goes back to a
  provider it left, a token refresh included. With no other source the film stays as it is
  (`source kept: no_other_source`). At most two moves per session, one ask per two minutes;
  a `?muted=1` check never moves, and a play from the cache goes back to the live stream. These asks
  are the page's own (`auto`), so the rules of [A play that moves by itself](#a-play-that-moves-by-itself)
  apply: a provider the owner named stays, and with no other cloud provider the play goes to a torrent.
  A torrent asks after four stalls, and moves only when its swarm cannot keep up (same section).
- **By hand.** The shuffle button, or S, asks for another source at once and as often as wanted
  (a poor picture, a cinema recording): the same route, without the page's own limits. The line
  over the picture says `Looking for another source…`, then `Source: <provider>` or `No other source`.
  On a torrent session the button is `Another torrent (S)` and moves to the next torrent: the line
  says `Looking for another torrent…`, then `Torrent: <release name>` or `No other torrent`.
- `direct_stream_sources` shows each provider's `delivery` (`verdict`, `requests`, `failed`,
  `stalls`, `median_kbps`, `at`), null when nothing played from it lately.

### A play that moves by itself

Two things used to be only recorded while the film went on: a picture or audio check that finished
behind the play (the checks hold a play four seconds at most) and found a watermark, a cinema
recording or a dub; and a torrent that kept stalling. Now the play moves, with nobody asking, to the
next good source of the same title, under the same session id and at the position the film reached
(`autoSwitch` in `src/directStream/service.ts`).

- **A torrent heard as a dub.** A torrent whose file tags no audio language is heard behind the play
  ([A torrent whose file tags no language](#a-torrent-whose-file-tags-no-language)); a dub moves the play the
  same way, to the next torrent, and is never tried again for the title. A pasted torrent stays.
- **A check behind the play.** The verdict is kept as always; the session remembers the move and
  makes it at the page's next position report of the film playing, never while it is paused. Another
  cloud provider first, each stream looked at whole, the rejected providers passed over; the move is
  made only to one that passed. With no cloud provider left, a torrent.
- **A torrent that keeps stalling.** The page asks after four stalls within two minutes
  (`POST /api/stream/sessions/<id>/source` with `{auto: "stalled"}`). The daemon leaves the torrent
  where it is when its swarm delivers at least the film's bitrate (the file's bytes over its length)
  or its file is whole: those stalls are not the swarm's. Otherwise the stalled torrent is left out of
  the title's asks like a swarm that did not deliver, the session's other candidates are tried
  (a swarm that delivers first, then 1080p before 720p), then the indexes again, and with no torrent
  that plays, a cloud provider.
- **A stream that cannot be played.** The page asks the same route with `{auto: "broken"}` when a
  cloud stream cannot be played at all. The rules below apply to it as to a stall ask, and the
  reason reads `the stream stopped playing`.
- **Where it may go.** Original language only, as every play. A provider the owner named ("from
  VidLink") never moves by itself (`named_provider`); NTM and NTS stay among the cloud providers, TM,
  TS and a pasted magnet among the torrents. A play with no source named may go either way.
- **How often.** One move at a time (`switching`), at most two per session (`limit`); then the play is
  left as it is and the log says so. A cloud play's own stall asks count among the two.
- **What the page does.** The answer to each position report carries the session's `source_rev`.
  When it goes up the page reads the session again and loads the new stream where the film was, as it
  does after the shuffle button; the line over the picture says
  `Switched to another source: dubbed audio` (or `a burned-in watermark`, `a cinema recording`,
  `the torrent kept stalling`, `the stream kept stalling`, `the stream stopped playing`,
  `the torrent was blacklisted`; two faults are joined, `a cinema recording and dubbed audio`), and
  the session's `source_note` holds it.
- **The log.** One line per move with its reason:
  `direct stream: <title> switched by itself from Alpha to Beta (dubbed audio; 1 of 2)`, and one when
  a play stays (`stays on <source> (<why>): no other source plays it now`).
- **Not covered.** A play carried on after a daemon restart forgets how it was started, so a named
  provider's play may then move. A cached play that starves goes back to the live stream as before,
  outside the two moves.

### The picture check

A resolve knows a stream's size, subtitles and sometimes its language, and nothing of what the
picture looks like. The Shadow's Edge resolved to a "960p" recording made in a cinema with a
betting site's logo burned in, and then to a Hindi dub with another. So the first time a
provider's stream of a title is about to play, the daemon looks at it
(`src/directStream/picture.ts`):

1. `ffmpeg` reads two frames, 4 and 15 minutes in, from the manifest with the `Referer`, `Origin`
   and `User-Agent` the resolve captured (what the pass-through sends), scaled to 960 wide.
2. One model call (`NOTESD_STREAM_PICTURE_MODEL`, default haiku, the owner's login) answers
   `clean`, `watermark` (a logo, address or advert burned in by whoever copied it), `recording`
   (filmed off a cinema screen) or `unsure`. Black bars, subtitles, a studio's logo and anything
   that belongs to the scene are not faults.
3. `watermark` and `recording` reject the stream: its provider is skipped and the title is
   resolved again, up to three rejections in one play. When nothing passes, the first stream found
   plays: a poor picture is better than none. The provider's attempt reads
   `picture: watermark (1XBET logo top right)`.

- **A play waits four seconds for the look, no longer** (`CHECK_HEAD_MS` in `service.ts`). A kept
  verdict answers at once, so a provider rejected before is left out from the start and a clean
  one plays straight away. A first look takes 10 to 40 seconds, so it finishes behind the play:
  the page opens on the stream that resolved, its attempt reads `checks: running behind the play`
  until the verdict is in, and the daemon's log then says
  `direct stream: <title> from <provider>, checked behind the play: picture: watermark (...); the next play passes this provider over`.
  The play then moves by itself, at the page's next report of the film playing, to the next proper
  copy at the same position ([A play that moves by itself](#a-play-that-moves-by-itself)); the next
  play of the title skips the provider from the start, unless it is the provider the title is
  remembered by (below). Of 36 first looks
  in three days 34 were clean, and waiting for them was the largest delay between a resolve and
  the page: 8 to 53 seconds. A cache and the shuffle button wait for the whole look: nobody waits
  for a page there, and a cache keeps what it resolves.
- The verdict is kept per title (per episode) and provider in
  `<data dir>/movies/stream-pictures.json` on this machine, so a title is paid for once per
  provider. A rejected one is looked at again after 14 days (a proper copy may have replaced it),
  a clean one after 60. `unsure` is never kept, and nothing here fails a play: a model that does
  not answer, or cannot tell, is `unsure`, which plays.
- **A stream no frame can be read from plays.** It is `unsure`, like a picture the model cannot
  judge: only a verdict passes a provider over, nothing is remembered against the stream, and no
  other provider is asked because of it. The stream is asked for the first bytes of one segment
  (10 s at most) so the attempt can say which it is: `no frame could be decoded, and the stream
  host delivers` (fragmented MP4 in HEVC, an encrypted one) or `no frame could be read from the
  stream`. A host that then does not hand its segments over is left by the player itself
  ([How a provider delivers](#how-a-provider-delivers)). `ffmpeg` reads the manifest first; for
  an HLS stream it cannot open, the daemon fetches the segment itself and hands ffmpeg the
  transport stream inside it (some hosts wrap every segment in a small picture file).
- It runs for a play, an episode change, a cache and a move to another source (the shuffle
  button lands on the next proper copy, not the next recording). A token refresh looks at nothing
  but keeps away from rejected providers. A provider the owner named (`provider`), a probe and a
  resolve that only reads a subtitle are not looked at. Neither is the provider that streamed the
  title last time, which a play asks alone first (`rememberedCloud` in `service.ts`): its stream is
  not looked at or heard, and a verdict kept against it does not pass it over. The kept verdicts
  apply once the other providers are asked.
- It adds at most four seconds to a provider's first play of a title.
  `NOTESD_STREAM_PICTURE_MODEL=off` turns it off, and the audio-language check below with it.

### The audio-language check

The resolver's **"A dub is never a source"** check above reads a stream's audio-track tags. A cloud
`.mp4` often has none at all — `ffprobe` reports zero tracks — so a film dubbed into English passes it
undetected. Whisper hears the language actually spoken whatever the tags say, so the first time a
cloud provider's stream of a foreign-language title is about to play, the daemon listens to it
(`src/directStream/audioLang.ts`), beside the picture check and under the same four-second wait
(`vetted` in `service.ts`): a kept verdict passes a dubbing provider over before the play, and a
first hearing that takes longer finishes behind the play and is kept for the next one; a dub heard
there moves the play by itself to a provider serving the original
([A play that moves by itself](#a-play-that-moves-by-itself)).

1. ~30 s of audio, 10 minutes in, is cut to a 16 kHz mono WAV, the format the Whisper worker reads,
   the way Wyzie Synced and `/sync-subtitle` cut a cloud stream
   ([What the film's sound is read from](#what-the-films-sound-is-read-from)): an HLS stream from its
   own segments first (its audio rendition, else its smallest one, fetched with the `Referer`,
   `Origin` and `User-Agent` the resolve captured; MPEG-TS cut at its sync, so a host that wraps
   every segment in a small picture file is read too, or fragmented MP4 behind its map part), and
   by ffmpeg on the manifest with the same headers only when that gives nothing. A clip that comes
   back empty or shorter than a second is `unsure`. An encrypted stream is never cut from its
   segments: ffmpeg reads it from the manifest, and it is `unsure` only when that gives nothing.
2. The Whisper worker's `detect` task answers which language it heard and how sure it is (the
   daemon's one worker, `src/directStream/torrent/subtitles/whisper.ts`; a play's `detect` goes ahead
   of transcriptions waiting their turn, once the one in progress ends).
3. The heard language and the title's original are normalized to two-letter codes. The original
   (or a reading under 0.6 confidence, or nothing heard) is `original`/`unsure` and plays; a
   confident other language is `dubbed`, and the provider is passed over for the next, exactly as a
   rejected picture is. The provider's attempt reads `audio: dubbed (the audio is spoken en, not the
   original zh)`.

- On the cloud side it runs **only when the title's original language is known and is not English** — there
  is no dub into English of an English film to hear. A torrent whose tags say its language is checked on its
  real tracks instead; one whose tags say nothing is heard as below.
- The verdict is kept per title (per episode) and provider in
  `<data dir>/movies/stream-audio.json` on this machine, heard again after 60 days. `unsure` is never
  kept, and nothing here fails a play: audio that cannot be read or a language not heard clearly is
  `unsure`, which plays. When every provider is a dub, the first stream found plays as a fallback,
  labelled `audio: dubbed` — a dub is better than nothing.
- It needs Whisper installed (the same Python as the torrent tier) and the picture check on:
  without Whisper, or with `NOTESD_STREAM_PICTURE_MODEL=off`, the check is off and cloud plays are
  unchanged. `NOTESD_STREAM_AUDIO_CHECK=off` turns it off by itself.

#### A torrent whose file tags no language

A torrent's file is refused when its audio tags name only other languages than the original
([Playing from a torrent](#playing-from-a-torrent)), but a file whose tags name nothing (or only `und`) passed:
`Eternally.Yours.S01E07.1080p.ColdFilm.mkv` is a Russian voice-over of an English series, and it played, then
became the title's remembered torrent. So such a torrent is heard too, behind the play
(`hearTorrent` in `service.ts`, `TorrentSource.hearAudio`):

1. ~30 s of the file is cut from the daemon's own file route, 5 minutes after where the play starts (those
   pieces are fetched for the play soon anyway; never past the middle of a film whose length is known), and
   passed through the same Whisper `detect` as a cloud stream (`AudioLangCheck.hear`).
2. It runs for **any title whose original language is known, English included**: a voice-over into Russian of
   an English series is the case it is for. A first hearing never holds the page: the torrent's attempt gets
   `audio heard: dubbed (the audio is spoken ru, not the original en)` once it is in.
3. What was heard is kept on the torrent, per info hash, in `stream_torrent_marks` (a dub is a dub for every
   title; `unsure` is not kept). A torrent heard speaking another language than a title's original is never
   tried again for that title: not by the finder's round, the shuffle button, the next episode fetched ahead,
   a play from disk or the remembered torrent.
4. A dub moves the play by itself, at the page's next report of the film playing, to the next torrent (or,
   for a play with no source named, a cloud provider): [A play that moves by itself](#a-play-that-moves-by-itself),
   with `dubbed audio (heard ru)` over the picture.
5. **A pasted magnet still plays what was pasted** (as does Play this one in the
   [torrent candidates list](#the-torrent-candidates-of-a-title)): the dub is said in its attempt and the log, and
   kept on the torrent, and the play stays.

It needs the shared Whisper worker; `NOTESD_STREAM_AUDIO_CHECK=off` turns it off with the cloud check (the
picture check is not needed for it). Each probed file's tag languages are kept in the same row, for the
candidates list.

### Sessions and the pass-through

A resolve makes a session, kept in the daemon's memory: a 32-character random id, the source, and
the hosts it may reach. It ends 4 hours after its last request or 24 hours after it began, and a
restart ends every session (the player page then carries its play on in a fresh one: see "A daemon
restart" under [The player](#the-player)). At most 32 sessions live at once; one more ends the
oldest. The player page reads it from `GET /api/stream/sessions/<id>`.

Stream hosts check `Referer`, which a page cannot set, so every request the player makes goes
through `/api/stream/sessions/<id>/p?u=<address>`:

- **Only the session's hosts.** The hosts the resolve returned (the manifest's, the
  subtitles' and the seek-preview track's), plus a host named inside a playlist or manifest fetched through the same session,
  or by a redirect one of them answered. Anything else is refused with 403 `forbidden_host` before
  any request is made, and an unknown or ended session gets 403 `unknown_session`. It is not an
  open proxy.
- **Only the captured headers.** `Referer`, `Origin` and `User-Agent` as the real Chrome sent them,
  plus the player's `Range`. No cookie and nothing invented; Node's fetch adds only its usual
  transport headers (`accept`, `accept-encoding`).
- **Every address comes back through it.** HLS playlists (address lines and `URI="..."`
  attributes) and DASH manifests (`BaseURL`, `Location`, segment templates, `SegmentURL`,
  `Initialization`) are rewritten; a template's `$Number$`-style fields are left for the player to
  fill in. Media streams through as it arrives, with the host's status, which is also in the
  `X-Notesd-Upstream` header, so the player can tell an expired token from a refused session.
- **Subtitles.** An `.srt` track is turned into WebVTT on the way, since a page shows only WebVTT.
- When a token expires mid-film, `POST /api/stream/sessions/<id>/refresh` resolves again and keeps
  the same session and page.

### A stream with no English subtitle

Some providers stream a title with no English track at all. When a cloud session is read (a
resolve, a play from the stream cache, a move to the cache on a pause, another source, a refresh)
and its source has no English subtitle to show (no English track, and not the lone unnamed file
the page shows by default), the daemon asks the subtitle services a torrent asks: Wyzie Subs first
when `WYZIE_API_KEY` is set (by the IMDb id, else the TMDB id; a plain file before a
hearing-impaired one, then the more downloaded), then the OpenSubtitles add-on
(`NOTESD_TORRENT_SUBTITLE_URL`, by the IMDb id).

- **Kept per title on this machine**, under `<NOTES_DATA_DIR>/movies/stream-subs/<movie-550 |
  tv-1396-s1e2>/`, and served by `GET /api/stream/subs/<title>/<name>`. A later play of the title
  here, from any provider or from the cache, shows the kept file and asks nothing. The other
  machine asks for its own.
- **It never holds up a play** for more than 4 s. A slower answer arrives behind the play: the
  session's `subtitle_rev` goes up and the open page loads the subtitle (see [The player](#the-player)).
- **In the session** it is one more entry of `subtitles`, named `English (Wyzie)` or
  `English (OpenSubtitles)`, with a local address. It is never fetched through the pass-through and
  never part of the resolved source.
- **Re-timed** to the stream's audio by [Wyzie Synced](#wyzie-synced-a-subtitle-re-timed-to-the-audio);
  a sync that fails leaves the file as it is.
- A title the services have nothing for is not asked about again for six hours (five minutes when
  a service did not answer at all). Wyzie's 400 `Invalid id` (a TMDB id it cannot map: a film TMDB
  lists without an IMDb id, which the add-on cannot be asked about either) and its 404 are "nothing",
  not a failure. A stream with an
  English subtitle of its own is left exactly as it is: no request, no sync. A torrent session has
  its own subtitle tiers (see [Subtitles for a torrent](#subtitles-for-a-torrent)).
- An episode's story reads the outside file when the resolved source has no English track.

**When the services have nothing: Whisper.** A cloud stream used to end there. In the subtitle soak
of 2026-11-20 that left three of fourteen such plays with nothing to read, the owner's Chasing the
Moon among them: TMDB lists it without an IMDb id, so Wyzie answers `400 Invalid id` and the
add-on cannot be asked. Such a session now gets what a torrent's last tier gives
([Whisper: the last resort](#whisper-the-last-resort)): a track named **English (Whisper)** that
grows while the film plays (`src/directStream/cloudWhisper.ts`, the torrent tier itself fed from
the stream).

- **When.** The services answered "none" (within the 4 s the play waits, or later: then
  `subtitle_rev` goes up), or may not be asked because they had nothing for the title in the last
  six hours. A service that only failed to answer leads here too, for that session.
- **The audio** is what Wyzie Synced reads: this machine's cache of the stream, else the
  provider's stream, cut in five-minute stretches
  ([What the film's sound is read from](#what-the-films-sound-is-read-from)). The stretch the play
  starts in comes first. An English film is transcribed, any other translated.
- **The feed** is `GET /api/stream/subs/<title>/cues/whisper`, read by the page as a torrent's cue
  feed is; the session's subtitle carries `growing: true`. On The Raid's Indonesian stream the
  first lines were there 27 s after the session was read, and each further five minutes of film
  took about 12 s.
- **Kept per title**, in `<title>/notesd-cues/whisper.jsonl` with its progress in
  `<title>/notesd-whisper/`, so a replay carries on and a finished one cuts nothing. It is never the
  title's chosen subtitle: a later play asks the services first again.
- **Never re-timed and never checked**: it is cut from this audio, and `/sync-subtitle` cannot read a
  growing track.
- **Limits.** A transcript is not a subtitle: names come out as heard, and a translation is rough.
  The provider's stream is downloaded a second time for it, at the smallest rendition, while the
  session is open. `NOTESD_TORRENT_WHISPER=off` turns it off with the torrent tier (one switch, one
  installation); without Whisper's Python such a stream plays with no subtitle, as before.

### Stream evidence

Every answer the pass-through gives goes to this machine's evidence log,
`<data dir>/movies/stream-evidence-<host>.jsonl`, as one JSON line. The line is written once the
body has ended, broken off, or been dropped by the player. It holds:

- the session id and the provider
- the stream host and the path, never the query, which is where the signed tokens are
- the stream host's status and what the player got
- the time until the stream host answered, the bytes sent, the duration and the throughput in kbit/s
- how it ended (`end`, `aborted`, `error`, `refused`), with the error

A request notesd turns away (an unknown or ended session, a host the session may not reach) is
logged too. Each session created, each refresh (and each refresh that failed), each move to
another source or torrent and each move onto the cache is a `session` line.

The player page posts every line it adds to its own log to
`POST /api/stream/sessions/<id>/events`: refreshes, recoveries, errors and subtitle failures. Each
line goes with the position and the seconds buffered ahead, and lands in the same log as a `player`
line. `GET /api/stream/evidence?session=<id>` reads the log back.

The log is written in batches in the background. A write that fails is counted, logged at most
once a minute (`[notesd] stream evidence: could not write ...`), and never fails or delays an
answer. Like the VLC health log it is capped at 5 MB. When it is full it becomes
`stream-evidence-<host>.1.jsonl` and a new file starts.

`POST /api/stream/evidence/snapshot` copies one session's evidence into a new folder,
`<data dir>/movies/stream-reports/<stamp>-<first 6 characters of the id>/`, with three files:

- `session.json`: the source, meaning the provider, the attempts, the hosts and the refreshes
- `evidence.jsonl`: the session's records
- `player.json`: the page's lines

The body may name the session (`{"session_id": "<id>"}`). Without one the snapshot takes the
stream on screen, else the session of the newest record; with no record at all the folder ends in
`-none`.

Take a snapshot while the session lives. Sessions are kept only in memory, and once a session
ends only its log lines are left (`complete: false`). No header value captured by the resolve is
written anywhere in the evidence, only the header names.

The two POSTs are same-origin only. A script with no browser sends the origin of the address it
calls:

```sh
curl -s -X POST -H 'Origin: http://127.0.0.1:7317' -H 'content-type: application/json' \
  -d '{}' http://127.0.0.1:7317/api/stream/evidence/snapshot
```

### The play log

Each play this machine is asked for leaves one row in `stream_play_log`, when the title is known
(`several_matches` and a play with no title name nothing, so they leave none). The row is written
behind the play by `PlayLog` (`src/directStream/playLog/`), through `PlayLogRepo`, the table's only
writer. A write that fails is one line in the daemon's log, `[notesd] play log: ...`, and is dropped:
the log never fails, delays or changes a play.

What makes a row: a play (`via: play`: the tools, the play menu, `POST /api/stream/play`), a cache
played from the Cache page (`cache`), and the player's previous and next buttons (`episode`). A page
carrying its play on after a restart is no new ask: the row the daemon's start closed as `restart`
is open again under the new session, with one more refresh and the new page load counted on it, and
when there is no such row (or the carry-on finds nothing to play) nothing is written (`continue` is
only on older rows).

- **Answered.** The row holds when the ask began, the title, how the source was named (`asked`:
  `provider`, `cloud`, `torrent`, or none), the session, the channel (`cloud`, `torrent`, `cache`),
  the provider, the milliseconds from ask to answer and the height that plays. A torrent adds its
  info hash, the index that listed it, the seeds it listed and the film's bitrate. The outcome is
  `no_picture` until the page first reports, then `played`. A `played` row is a play that worked,
  however short: most plays here are tests.
- **Failed.** No session was made: `failure` is the outcome word (`no_source`, `resolve_failed`,
  `open_failed`, `torrent_off`, ...), `failure_detail` its message with every query and magnet cut
  off, and `cloud_failure` and `torrent_failure` the word each channel ended with (`no_stream`,
  `bot_check`, `dubbed`, `no_source` when the indexes listed no torrent worth trying, `error`, ...;
  empty when that channel was not asked). Over time these say which titles no torrent, or no cloud
  source, can play. An ask the daemon's own stop cuts short (a restart in the middle of a resolve) is
  `failure` `error`, `failure_detail` `the daemon stopped during the ask`, and `error` on every channel it
  asked: it says nothing about the title.
- **A streaming site took it.** Outcome `site`, the site as the provider.

The player page adds its counters to every position report (`stats`: first-frame time, playing time,
stalls and stalled time, torrent waits and waited time, player errors, each since the page loaded,
with a random id of the load). The page measures them with `performance.now()`, never the wall
clock. A stall is one freeze the page's stall timer confirms (`STALL_MIN_MS`), however long it lasts,
timed from the moment the film stood still until it moves again; a pause, a seek's own wait within
the grace and the first load are not stalls, and a torrent's wait for a missing part (`waiting for
the torrent`) is a wait, never a stall. Playing time is only the time the film advanced. Errors are
the network errors the player rode out (one per episode of restarts) and the streams it declared
broken. A page load gets a new id when the page loads, and again when the same page moves to
another session (the episode buttons, a carry-on after a restart), so one id never spans two
sessions. The daemon keeps the latest of each page load and sums the loads, so a
reload adds to the play instead of starting it over. The row is written on the first report, then
at most every 30 s while the film plays, on a source switch and at the end. A paused page's `beat`
for the stream on screen writes nothing: its counters wait in memory for the next write.

A row is closed with how the play ended: `finished` (the film ended), `closed` (the page closed),
`replaced` (another play's page took the screen, or a newer soak play took the soak screen), `expired`
(the session ended in memory), `restart` (the daemon started and found it open), or `yielded` (a soak
play that gave the line to the stream on screen). A closed row whose page reports again is open
again. It also keeps the provider it ended on, the automatic and owner-asked source switches, the
refreshes, why the daemon last moved it, and where the English subtitle came from (the stream, the
cache, a subtitle from outside the stream, a torrent's subtitle tier, or none). A soak play's row
says `soak`, and `shared_line` when a stream was on screen during its ask (see
[The soak screen](#the-soak-screen)).

### Direct streaming answers

| Answer | Meaning |
| --- | --- |
| `direct_stream_off` | `NOTESD_DIRECT_STREAM=off`, `NOTESD_MOVIES=off`, or the daemon was started without it. Nothing is resolved and Chrome is not started |
| `no_source` | No provider resolved the title and no torrent played (and, with no source named, no streaming site started it); `attempts` lists each provider's outcome, then each torrent index and torrent tried, then each site asked. Each kind's failure is kept with its day and shown on the title's page ([What played last time plays first](#what-played-last-time-plays-first)) |
| `no_source`, one attempt `Release date` | The film is not released yet, or the episode has not aired, by TMDB's day (`is not released yet: TMDB gives 2028-10-01`). Nothing was asked: no provider, no cache, no torrent index. Until that day a stream or a torrent of the title is a trailer or a fake: The Batman: Part II (2028) "resolved" on a cloud provider as a Hindi and English stream, and Dune: Part Three's torrents were trailers. A title with no known day, and a day that is today, play as usual; a magnet the owner pasted always plays. Nothing is marked stale |
| `pending` | Not an error: `direct_stream_play` answered `started: false, pending: true` because the play outlasted 45 s. See [A play that is being started](#a-play-that-is-being-started) |
| `torrent_off` | A play asked for the torrent source (`provider: "torrent"`) while torrents are off on this machine (`NOTESD_TORRENT=off`) |
| `resolve_failed` | The resolve could not run: `reason` is `no_chrome`, `chrome_not_reachable`, `script_failed` (its detail ends with the script's last 8 lines of stderr, magnets, address queries and secrets cut: `; stderr: ... TypeError: ...`), `bad_output` (the resolver's answer could not be read), `deadline`, `torrent_gone` (a torrent session's refresh), or what the resolver said |
| `open_failed` | The title resolved, but the player page could not be opened in the streaming Chrome |
| `unknown_session` | The session id is wrong, the session ended, or the daemon restarted since |
| `forbidden_host` | The address is not on a host the session may reach |
| `upstream_error` | The stream host did not answer, or redirected too often |
| `invalid_session` | An evidence route was given something that is not a stream session id |
| `snapshot_failed` | The snapshot folder could not be written; the evidence log is untouched. For the report button nothing is remembered, so a later click tries again |
| `already_reported` | The report button: this stream session was reported before; `dir` is the first report's folder and no window opens |
| `no_tmux` | The report button: the snapshot was written to `dir`, but no tmux server is running to open Claude Code in |
| `spawn_failed` | The report button: the snapshot was written to `dir`, but the claude binary could not be run or tmux refused the window (`message`) |
| `report_off` | The report button: this daemon has no evidence log to snapshot |

### A play that is being started

A play is in flight from the moment it is asked for until its player page reports: a cloud resolve
(up to minutes through many providers), a torrent's indexes and swarms, the page being opened.

- **One play per title.** A second ask for the same film or episode from the same source (no
  provider, `cloud`, `torrent`, or one provider's name) while the first is in flight joins it: one
  resolve, one page. A pasted magnet is part of what is asked: the same magnet again joins, another
  magnet for the same title is its own play.
- **It counts as busy.** `GET /api/movies/player` lists it in `starting`
  (`{kind, tmdb_id, season, episode, title, provider, since, stage}`; `stage` says what is being
  done: `asking the cloud providers`, `asking the torrent indexes`,
  `opening 3 torrents: <releases>`, `opening the player page`, and others such as
  `asking <provider>, which streamed it last time`, `asking idlix: no cloud provider or torrent could stream it`
  and `opened: waiting for the player page`) and
  answers `busy: true`, though
  `stream` is still null. A play whose page was opened stays there until the page reports (it is
  then `stream`), says it closed, or 30 s pass. `scripts/install.sh` reads `busy` and does not
  restart the daemon under it ([install.md](install.md#it-never-restarts-under-a-film)).
- **The tool answers within 45 s.** Claude Code gives an MCP request 60 s, and the daemon's `/mcp`
  answers only when the tool is done; a torrent play that took 95 s was answered
  `The operation timed out.` and its attempts were lost. `direct_stream_play` now waits 45 s
  (`PLAY_ANSWER_MS` in `src/mcp/directStreamTools.ts`) and then answers
  `{started: false, pending: true, since, waited_s, stage, attempts}` with the attempts finished
  so far. The play goes on in the daemon and opens the player by itself. The same call again joins
  it, or answers its outcome (kept 10 minutes for that, the newest 50): `started: true`, or the error with every
  attempt. An outcome is answered once, to whichever caller takes it first: a call that joined the play and got its
  outcome takes the kept copy too, so the next ask is a new play (a pasted magnet tried again a minute later used to
  be answered the earlier failure with no swarm joined). A session's outcome is answered only while that session lives and its page has not said
  it closed or ended: an ask after the play ended plays the title again. `POST /api/stream/play` (the Movies page) waits for the play as before.
- **A play that started nothing is in the daemon's log**, whoever waited:
  `direct stream: play of TMDB movie 818647 (torrent) started nothing after 96.2 s: no_source, 8 attempt(s)`,
  then one line per attempt (`direct stream:   attempt Torrent: <release>: no_stream after 20 s (...)`).
  A play that never made a session has no snapshot; these lines are its record.

### The player

`/stream/<session id>` is the page a direct-stream play opens in the streaming Chrome. It is a
separate small bundle (`web/stream.html`, `web/src/stream/`), not part of the wall.

- **Full screen is the page's own.** The resolver's `open --fullscreen` calls the page's `start()`
  the way a click would, and `start()` asks Chrome for full screen before it plays. So a double
  click on the picture, F, the full-screen icon, Esc or F11 all leave it, from the first play on. A
  window made full screen as F11 does can only be left with F11, so the window is made full
  screen only as a fallback: when the page did not get the screen, or for a `?muted=1` check.
- **Its name.** The tab and the line over the picture read `Saltburn (2023)` for a film and
  `Doctor X: Mafia in White S01E01` for an episode.

- **It plays what the session names.** The page reads `GET /api/stream/sessions/<id>` and plays its
  manifest through the pass-through: HLS with hls.js, DASH with dash.js, a plain file in the
  browser itself. Both libraries are npm packages built into the page, each fetched only when the
  manifest needs it. Nothing comes from a CDN.
- **English subtitles are on by default.** An English track inside the manifest comes first, then
  a separate English `.vtt` or `.srt` from the resolve (an `.srt` is converted to WebVTT in the
  page). A subtitle file whose first answer fails is asked for once more before the track is left
  out. The files are read side by side and the film waits for them 3 s at most: a file a slow
  subtitle host still holds joins the menu when it arrives, and is shown then only where a
  subtitle would have been on by default. With no English track, a source's only subtitle is shown when it names no language (no
  tag, and a label that is empty or generic, such as "Subtitle", "CC" or "Track 1"); otherwise subtitles start off and the
  others can still be picked.
- **The page draws the subtitles itself.** Every text track is kept `hidden`, so its cues run and
  Chrome draws nothing; the page reads the active cues (WebVTT tags taken out) into
  `window.notesdStream.caption` and shows them in its own layer over the picture, clear of the
  control bar. Chrome's own drawing sat on the last line under the bar. The `<video>` is styled
  `opacity: 0.999`: in full screen with the controls faded, Chrome on Windows hands an opaque
  video to a hardware overlay drawn over the rest of the page, which hid every subtitle.
- **A subtitle that changes while the film plays.** The answer to each position report carries the
  session's `subtitle_rev`. When it is no longer the number the page read with the session, the
  page reads the session again and loads its subtitle files anew, without touching the film: a
  subtitle re-timed by [Wyzie Synced](#wyzie-synced-a-subtitle-re-timed-to-the-audio) (the line
  over the picture says `Subtitles synced` and the delay below goes back to 0), or an outside
  subtitle that arrived after the play started. Subtitles the viewer turned off stay off.
- **Subtitle delay.** G shows the subtitles 50 ms earlier and H 50 ms later, as in VLC (hold the
  key to go on); the line over the picture reads `Subtitle delay +250 ms`. It is for a subtitle
  that came from another provider than the picture. The delay is kept per film and per episode
  in the page's storage (60 seconds either way at most), so the next play of that film or
  episode starts with it, and `window.notesdStream.subtitleDelayMs`
  holds it.
- **Quality** is Auto at first; the menu lists every rendition the manifest offers, highest first.
- **Audio.** When the manifest names several audio tracks, the page selects the one in the
  title's original language (the session's `audio.track`), never the manifest's default.
- **From the cache.** A session on this machine's stream cache plays its local files, with a drive
  icon beside the title (see "Playing from the cache").
- **From a torrent.** A torrent session plays the file from this machine's disk as it downloads,
  with a magnet, the peers and the download speed beside the title (see "The player page on a
  torrent").
- **Position.** The film starts at the session's `resume_s`. The page reports
  `{ position_s, duration_s, ended, paused }` to `POST /api/stream/sessions/<id>/position` every
  5 seconds while it is open (a paused page sends a `beat`, which only says it is still there), on
  pause, on play, at the end, and once more as it closes (`closed`). A failed report is ignored,
  a 503 `store_failed` included (the database did not take it; the daemon logs one line and the
  next report writes the position); from a good answer the page reads `subtitle_rev` (see above), `source_rev` (the daemon moved the
  play to another source by itself: [A play that moves by itself](#a-play-that-moves-by-itself))
  and `preview_rev` ([Seek previews](#seek-previews)).
- **On the Movies page.** Those reports are also what the Movies page shows: the title's poster
  has a pulsing frame and a "playing" chip while it streams, and a steady one that reads "paused"
  while it is paused, on the Stream side and in the Library. The title's page shows the same on its
  poster, the line beside Play reads "playing in the stream player" or "paused in the stream
  player" with the position, and a series names the episode and marks its row. The mark goes when
  the film ends or the page closes, and 20 seconds after a page falls silent.
- **An expired token.** When the stream host answers 401, 403 or 410 through the pass-through (the
  answer carries `X-Notesd-Upstream`), the page calls `POST /api/stream/sessions/<id>/refresh`,
  reads the session again and carries on from where it was. It does this at most three times for
  one session (the count starts over when the page moves to another episode), and stops with a message when a refreshed stream is refused before it plays. A 403
  without that header is notesd's own: the page does not refresh. When the daemon no longer knows
  the session (it restarted), the play is carried on (below); else the page says the session has
  ended. HLS and DASH behave the same: hls.js reports the
  refused load through its error event, dash.js through a response interceptor, and a refusal
  that arrives from the replaced player after the refresh began is dropped.
- **A network error.** When a load fails for another reason than a refused token (hls.js's
  `fragLoadError`, `fragLoadTimeOut`, `levelLoadError`, `manifestLoadError` and the rest of its
  network errors, a dash.js download error, a plain file's network error), the page stays on the
  film, which plays on from what it has loaded, and shows a spinner (`stage: "recovering"`). After
  2, 4, 8, 16 and 16 seconds it loads again from where the film is; the first piece that loads ends
  the recovery and the count starts over. Only when the fifth restart fails too does the page give
  the stream up: a cloud play first asks the daemon for another source
  ([A play that moves by itself](#a-play-that-moves-by-itself): another cloud provider, then a
  torrent unless the play was NTM or NTS; a provider named by hand stays), a cached play goes
  back to the live stream ([Playing from the cache](#playing-from-the-cache)), and with none, or on
  a torrent play, it stops with the message, such as
  `Playback stopped (networkError fragLoadError).` Positions are still
  reported meanwhile, and each try is a line in the page's log
  (`recovering 2/5 after networkError fragLoadError at 1312.4 s`, then `recovered at 1320 s`), which
  the page sends to the daemon with its other log lines.
- **A daemon restart.** Sessions live in the daemon's memory, so a restart ends the one on screen.
  The page keeps what it knows of its play (the film or episode, the provider or the torrent's info
  hash, the position) in memory and in the tab's `sessionStorage`. When a position report answers
  404 `unknown_session`, the session read at load answers 403, notesd refuses a segment, or the
  daemon cannot be reached, the page asks `POST /api/stream/continue` for a fresh session for the
  same play. The film plays on from its buffer meanwhile, and the line over the picture reads
  `Reconnecting to notesd…`. While the daemon is down the page asks again every 5 s; only after 3
  minutes does it say the stream has ended. The daemon picks the source as a replay would: this
  machine's finished download of a torrent, else that very torrent again with no index asked; this
  machine's stream cache of the title, else the provider it streamed from, alone; and when that
  has nothing now, what a play with no source named finds. While it does (a torrent can take 90 s),
  `GET /api/movies/player` lists it under `starting` (`carrying on after a restart`) and says `busy`, so
  a second restart does not end it. The page then plays the new session
  at the position the film reached (paused if it was), its address changes to the new session,
  and the position reports go to it. The first of those opens a new `movie_plays` row; the old
  session's row was closed at the daemon's start at its last position. A reload of the tab after a
  restart carries the play on the same way. Not covered: a `?muted=1` check, and a page whose tab
  storage is gone (another tab, a closed window) after the restart, which says the stream has ended.
- **Buffer.** An HLS play keeps up to 120 seconds loaded ahead of the picture, so a slow stretch of
  the stream host is ridden out. A `?muted=1` check keeps 30 seconds, so the expiry check still finds
  pieces that are not loaded when the token runs out. A DASH play keeps dash.js's own amount.
- **Sound.** A play from `/direct-stream` or the movies page opens the page full screen and then
  calls its `start()` the way a click would, so the film starts with sound. If the browser still
  will not start it with sound, the page starts it muted and the speaker icon shows it.
- **`?muted=1`** (the playback checks): muted from the start, never unmuted, never full screen.
- **Controls** are icons only and hide after 2.5 seconds without the mouse: play, for a series the
  previous and the next episode, back and forward 10 seconds, position, mute, another source
  (not on a cached play), subtitles, quality, full screen. Keys: Space or K, the left and right
  arrows, M, S (another source), C (subtitles on or off), G and H (subtitle delay), F, Shift+P and
  Shift+N for the previous and the next episode, and Esc to close a menu.

  ![The quality menu, the subtitle delay key and a seek, in the player](img/streaming/player.gif)

- **Seek previews.** With the pointer on the timeline, a box above it shows the time there and,
  where the session has one, the frame of the film at that point ([Seek previews](#seek-previews)).

- **Previous and next episode.** A series' session names the episodes before and after its own
  (TMDB's order, specials left out, never an episode that has not aired), and the two buttons show
  which (`Next episode (S17E731)`); a side with no episode is greyed out, and a film has neither
  button. A press asks the daemon (`POST /api/stream/sessions/<id>/episode`) to resolve that
  episode while the one on screen keeps playing, with a spinner in the button. When a stream is
  found the page plays the new session from where that episode was left, without leaving full
  screen, and its address changes to the new session; the play of the episode it left is closed.
  When none is found nothing changes, and a line beside the title says why.
- **Autoplay of the next episode.** An episode played to its end goes straight on to the next one:
  the page sends its `ended` report, then does what the next button does, so it stays full screen
  and the end of a season goes on to the next season's first episode (S01's last to S02E01). Not on
  a soak page, not for a film, and not after the last aired episode. A series stored before a newer
  season was listed would end at its last stored episode, since a stored title is otherwise never
  re-read: when the episode playing is the last one stored, the daemon reads the series from TMDB
  again (at most once every 12 hours per title, `NEIGHBOR_REFRESH_MS` in `src/movies/streams.ts`) and
  answers from the new list; TMDB down or no credential leaves the stored list as it is.
- **Report.** When the page stops with an error, a bug icon sits under the message. A click asks
  the daemon (`POST /api/stream/sessions/<id>/report`) to write the session's evidence snapshot at
  once (sessions live in memory and tokens expire), then to open a new window in the most recently
  used tmux session, named `stream-bug-<first 6 characters of the session id>`, running Claude Code
  in the mcp-notes checkout on `/report-stream-bug <snapshot folder>`. It runs in `auto` permission
  mode, so it collects, diagnoses and saves its note without waiting for you, while the permission
  classifier still checks what it runs (the evidence holds text from the stream hosts). The page
  sends its own error and log lines with the click, kept in the folder as `report.json`, so a
  session the daemon has lost (a restart) is still reported, marked incomplete. One report per
  session: `report.json` remembers it across restarts, and a second click opens nothing (`Already
  reported`). With no tmux running, or a claude binary that cannot be run, the snapshot is kept and
  the page says the report was saved but not opened, with the folder; a later click opens it on the
  same folder.

The page keeps its state on `window.notesdStream` (`stage`: `loading`, `ready`, `refreshing`,
`recovering` or `error`; `kind`, `levels`, `level`, subtitle
choice, `refreshes`, `errors`, the last position sent and a short log; `cached`, `torrent` and
`cachedRanges` for a play from this machine's disk; `previews`, the session's preview frames), for
scripts that check a play, and its `start()`.

### Seek previews

![The pointer on the timeline: the frame at 0:40 from the stream's own preview track, and the time under it](img/streaming/player-preview.png)

With the pointer on the player's timeline, a box above it shows the time at that point and, where
the session has one, the frame of the film there: a picture 240 px wide, taken within 10 seconds of
that time. Where the session has no frame for that point, or its picture does not load, the box
shows the time alone, never a broken picture. The box follows a drag of the position too, goes when
the pointer leaves the timeline or the controls hide, and never takes a click. While the box is up,
the subtitle moves up to sit just above it, so neither covers the other, and goes back when the box
goes.

The frames come from the first of three sources that has any for the session:

1. **The stream's own preview track.** Many players load a WebVTT file whose cues are pictures,
   each a part of a larger sheet (`thumbs/sprite-001.jpg#xywh=160,0,160,90`, see "Where subtitles
   are found"). The resolver keeps the first one the page loaded as the source's `thumbnails`, with
   the headers of that request. The daemon reads it once per session through the same headers, with
   a size limit and a time limit, and lists a frame per cue. The page fetches each picture through
   the pass-through (`img=1`), which asks only the hosts the track named, takes only an `image/*`
   answer under a size limit, and records it in the stream evidence as `image`, never as part of the
   provider's delivery. A track that cannot be read, is too large or names no picture gives no
   frame. It covers the whole film at once, so it is asked first.
2. **A torrent's video on this machine:** the file as it downloads, or its remux.
3. **The stream cache the session plays from**, ready or still downloading. A session that streams a title through
   a provider gets no frame from a cache of that title on this machine: that copy may come from another provider
   whose timeline is slightly offset.

For the last two the daemon makes the frames itself, with ffmpeg, from the video on disk:

- **Sheets.** A frame every 10 seconds, 240 px wide, up to 36 frames (6 minutes of film) to one
  JPEG. A sheet is made only once its whole stretch is on disk, so the frames grow sheet by sheet
  with the download (on a torrent, with the grey bar), and the film has all its frames when its last
  sheet is made.
- **One at a time, out of the way.** One preview ffmpeg runs at a time for the whole daemon, at low
  CPU priority, the film on screen first. A whole cache or a whole torrent download that nobody plays
  gets its sheets in the background too, so an episode fetched ahead has its frames before it plays.
- **Only what is on disk.** A cache is read from its files. A torrent's file that is still
  downloading is read only where its pieces are on disk: a sheet that would need a missing piece
  stops and is tried once more of the file is there. For a frame the torrent is never held in the
  swarm, no file is selected and no piece is asked for. No preview build makes a network request.
- **A failure is a missing picture.** A sheet is written to a temporary name and renamed when it
  is whole. ffmpeg that is missing, fails or runs past its time limit leaves nothing, and the sheet is
  tried again a fixed number of times, then left. Each failure is one line in the daemon's log; the
  play, its manifest and the download are never touched.
- **Kept.** Finished sheets stay beside the video and survive a restart; after one, only the
  missing sheets are made.

The sheets of a cloud cache are in its folder, `<cache id>/previews/`; those of a torrent's file or
its remux in `<NOTESD_TORRENT_DIR>/<info hash>/notesd-previews/<file index>/`. They count in the
size on disk of their cache or download (the torrent budget, the
[Cache page](movies.md#the-cache-page)) and go with it: a cache cleared, a download deleted whole or
one episode of a season pack deleted takes its sheets along.

What is not done: a cloud stream with no preview track and no cache on this machine gets no frames,
since making them would mean hundreds of requests to the stream host for one film; the box shows the
time alone there. A cache made from a stream with a preview track keeps nothing of the provider's
pictures. VLC plays and the streaming sites' own players have no previews.

The page reads `GET /api/stream/sessions/<id>/previews` once the session loads, and again whenever
the session or the answer to a position report carries a higher `preview_rev`, so new sheets show
on the open page without a reload. It never asks that route on a timer, and fetches a sheet only
when the pointer comes near a frame of it. `NOTESD_STREAM_PREVIEWS=off` starts no build, and the
route answers no frame.

### `/direct-stream`

`/direct-stream <title>` in Claude Code (the `claude/skills/direct-stream` skill) and the same
words in the chat bar end in the same MCP tools (a request that names no title goes through
`direct_stream_discover` first: [Finding something to stream](#finding-something-to-stream)):

- `direct_stream_find` looks the title up and says, per match, whether this laptop has a source
  verified inside the freshness window. It resolves nothing and opens nothing.
- `direct_stream_play` looks the title up, then hands one film or one episode to the daemon's
  stream service: resolve, then the player page full screen in the streaming Chrome, from the
  last stream position.

**Finding the title.** The lookup (`src/directStream/lookup.ts`) reads titles already stored
first (the library, and titles streamed before), then TMDB's film and series search. A movie id
(`M-23T4`, of a title or one episode) or a title key (`movie-550`) is taken as is. Words match a
title in one of three ways, tried in this order:

1. **Its name.** Its English or original name is the asked title, and its year is the asked year
   when one was given: the rule of `claude/streaming/match.mjs`, ported, and a test keeps the two
   equal.
2. **A name you gave it.** A stored title keeps the other names you have used for it
   (`movie_titles.aliases`, normalized), and they match like its own name.
3. **A TMDB alternative title.** When no name matches, the alternative titles of the search's
   first 5 hits are read (one request each), and a hit matches when one of them is the asked
   title. This is how "Doctor X" finds "Doctor X: Mafia in White".

A site and TMDB sometimes disagree on a name: lk21 lists "Doctor X: Age of the White Mafia", TMDB
only "Doctor X: Mafia in White". Then nothing matches, and the answer is `no_match` with
`did_you_mean`: the search's other hits, or, when the search found nothing at all, the hits for a
shorter form of the name (the part before its subtitle, else the first two words of a name of
four words or more). A near miss is
never played unasked. When you pick one, Claude plays it by its `title_key` and passes the name
you first used as `asked_as`; it is stored as an alias on this machine, so the same words find
the title directly from then on.

**A series without an episode** carries on from what you watched (`src/directStream/episodePick.ts`).
The episode states are the ones the Movies page shows, from every play in `movie_plays` (streams
and VLC), so the progress survives sessions and restarts:

| What was played | What starts | `picked` |
| --- | --- | --- |
| Nothing | Season 1, episode 1 | `first` |
| Nothing, and you marked episodes finished ("I watched season 1 last year") | The first episode that is not finished | `next` |
| The episode played last is unfinished | That episode, from the position it stopped at | `resume` |
| The episode played last is finished | The first unfinished episode after it, into the next season | `next` |

Specials (season 0) are never picked. When the stored episode list has nothing left, TMDB's
current list is read first, since a series still airing has newer episodes than the stored ones.
A named season and episode always wins over the pick.

**A season named without an episode** ("play House of the Dragon season 2") is `season` alone
(`pickEpisodeInSeason`). The same states decide, inside that season only:

| In that season | What starts | `picked` |
| --- | --- | --- |
| Nothing played or marked | Its first episode | `first` |
| The episode played last is unfinished | That episode, from the position it stopped at | `resume` |
| Episodes are finished, others are not | The first unfinished one after the last played | `next` |
| Every episode is finished | Its first episode again: naming a season you have seen asks to see it again | `first` |

A season no list holds answers `no_such_season`, and an episode that airs after today `not_aired`.

**An episode named by one number** ("One Piece episode 730") is passed as `absolute_episode`, and
the daemon maps it to TMDB's season and episode (`pickAbsoluteEpisode` in `episodePick.ts`) from
the stored episode list, or TMDB's when the series is not stored or the stored list is shorter.
The number can be read two ways: the n-th episode counted over seasons 1 and up, which is how a
file named `One Piece - 730` is placed, and the episode whose own number is n, since a long
anime's numbers run on across seasons.

| The list says | Answer |
| --- | --- |
| The n-th episode is also numbered n (One Piece), or no episode is numbered n (a series whose seasons restart at 1) | That episode plays: `picked: "absolute"`, with its `season` and `episode` |
| The n-th episode and the episode numbered n differ (a list with a gap; episode 12 of a series whose second season has 13) | `episode_unclear` with both as `candidates`. Nothing starts |
| The series has fewer than n episodes | The one episode numbered n plays when there is exactly one; otherwise `no_such_episode`, with the count |
| The episode airs after today | `not_aired`, with its air date |

Specials (season 0) never count.

Nothing starts when several titles match (the candidates come back with their years), when no
title matches (`no_match`), when no episode is left after the last one played (`caught_up`), when
the next episode airs after today (`not_aired`, with its air date), or when no provider resolves:
then the answer is `no_source` with each provider's outcome (`no_stream`, `bot_check`, `error`,
`dubbed`, `unplayable`, `skipped_browser_only`, `skipped_no_template`), followed by the torrent
source's `Index:` and `Torrent:` attempts when it was tried, and by one `Site: <name>` attempt per
streaming site asked when no source was named
([The streaming sites, last](#the-streaming-sites-last)). When a site starts it, the answer is
`started: true` with `play.site` and no session. A play that outlasts 45 seconds answers
`started: false` with `pending: true` ([A play that is being started](#a-play-that-is-being-started)). `torrent_off`, `resolve_failed` and
`open_failed` are errors of their own. With direct streaming off, every `direct_stream_*` tool
answers `direct_stream_off`.

### Finding something to stream

`direct_stream_discover` answers requests that describe a title instead of naming one. It reads
TMDB and the library and starts nothing; Claude then plays one title with `direct_stream_play`,
by its `title_key`.

| You say | Filter |
| --- | --- |
| a film, a series | `kind` (both when left out) |
| this year, 2019, the nineties | `year`, or `year_from` and `year_to` |
| Spanish, Korean, Indonesian | `language`: the original language, as an English name or a code |
| an actor; "Nolan's", "directed by" | `person`, with `role` `cast` or `director` (`crew`, `any`) |
| Blumhouse, A24 | `company`: a production company |
| Shudder, Netflix | `service`: a streaming service, read from one country's catalogue (`region`, default `US`) |
| the most recent | `sort: "newest"` (the default is `popular`) |
| horror, action, comedy | `genre`: one or several English names; a title must have every one |
| mafia, zombies, bloody | `keyword`: one or several words for what it is about; a title carrying any one passes |

- **Names become TMDB ids inside the tool.** A person is the first match of TMDB's person
  search; a studio's name stands for the company called exactly that, else for the companies
  whose name starts with the words (6 at most; else the first whose name contains them) (TMDB files Blumhouse as Blumhouse Productions, Blumhouse
  Television and others; a title by any of them passes); a service is the entry called exactly
  that, else the first that starts with the words, else the first whose name contains them, in
  TMDB's watch-provider list for the region.
  `filters` says what was understood, and `other_people`, `other_companies` and `other_services`
  list what else the name fits; `person_id`, `company_id` or `service_id` picks one of those.
- **"Chinese" is two of TMDB's languages.** TMDB codes Mandarin `zh` and Cantonese `cn`, so
  `language: "Chinese"` asks for both (`filters.language` is `["zh", "cn"]`): a Hong Kong film is
  as Chinese as a mainland one. "Mandarin" and "Cantonese" ask for one. "Kdrama" is `kind: "tv"`
  with `language: "Korean"`.
- **A genre is read per kind**, from TMDB's own list for films or for series (`genreNamed` in
  `src/directStream/discover.ts`), since the two lists differ. For a series "action" and
  "adventure" are Action & Adventure, "sci-fi" and "fantasy" are Sci-Fi & Fantasy, "war" is War &
  Politics, and there is no Horror, Thriller or Romance. A kind that lacks an asked genre is left
  out when the other kind has it; asked for alone, the answer is `invalid_input` with that kind's
  genres, and the word goes in `keyword` instead. `filters.genres` says what was understood, per
  kind. A person's titles are filtered by the genre ids their credits carry.
- **A keyword is a hint.** Each word stands for TMDB's keyword of that name and the ones that hold
  it as a whole word ("mafia": mafia, sicilian mafia, japanese mafia; 8 at most), listed in
  `filters.keywords`. TMDB tags few titles, and recent or non-English ones least: on 2026-11-17 no
  Korean film of the year carried mafia, gangster or organized crime. So when no title carries a
  keyword, the list comes back with the other filters alone and `filters.keywords_dropped: true`,
  and Claude chooses by synopsis, by what it knows, or with a web search. Asking a close genre too
  (`genre: "crime"`) keeps that fallback list near the request. `keyword` cannot be combined with
  `person`.
- **A misspelt person is still found** when the name is a letter or two off. TMDB's search answers
  nothing for "park bo yeung"; the tool then searches "park bo y" and "park bo" and keeps the names
  within one letter per five of the asked one, closest first: Park Bo-young, with
  `filters.person.asked_as` holding the words asked.
- **Every title is marked against the library**, in the shape `movies_person` uses: `in_library`,
  `state`, `seen`, `started`, plus `not_interested`, `interested` (on your watch list: a good one
  for Claude to choose) and `stream.verified` (this machine has a
  source verified inside the freshness window; a series counts when any episode has one).
- **`unseen_only` leaves out what you have seen or marked not interested**, and `left_out` counts
  them (`{seen, not_interested}`). Claude passes it whenever it chooses a title for you, so a
  watched film cannot be the pick; it leaves it out for a rewatch and for a question about what
  there is. A list asked without it that still holds seen titles says so in `next`. When every
  title that fits was seen, the list is empty and Claude says so and picks nothing.
- **Only released titles.** The window never reaches past today, and a person's undated credits
  are left out: a title that is not out cannot be streamed.
- **A person's titles come from their filmography**, filtered here by kind, role, year and
  language, since TMDB cannot filter series by person. So `person` cannot be combined with
  `company` or `service`.
- **A service is a streaming catalogue, not a list of originals.** "The most recent Shudder
  movie" is the newest film Shudder offers in that country. TMDB has no search for TV networks:
  a network that is not also a streaming service is asked for as `company`.
- One page per kind is read (20 titles), then merged; `limit` is 20 by default and 40 at most.

The ten requests the tool was built for, each run against the fake TMDB of
`verify.sh up --discovery` (the year is this year's):

| You say | Tool calls |
| --- | --- |
| let's watch some spanish series. pick one for me. find the one that was released this year | `direct_stream_discover {kind: "tv", language: "Spanish", year}`, then `direct_stream_play {title: <title_key>}` |
| stream a johnny depp movie. the more recent the better | `direct_stream_discover {person: "Johnny Depp", role: "cast", kind: "movie", sort: "newest"}`, then play the first |
| let's start resume one piece from episode 730 | `direct_stream_play {title: "one piece", absolute_episode: 730}` |
| i wanna rewatch penguin. let's stream it | `direct_stream_play {title: "the penguin", kind: "tv", season: 1, episode: 1}` |
| let's stream the most recent Shudder movie | `direct_stream_discover {kind: "movie", service: "Shudder", sort: "newest"}`, then play the first |
| what are Blumhouse's movie that was released this year? play one | `direct_stream_discover {company: "Blumhouse", kind: "movie", year}`, then play one |
| play one of Nolan's movie | `direct_stream_discover {person: "Christopher Nolan", role: "director", kind: "movie"}`, then play one |
| i watched House of The Dragon season 1 last year. start season 2 | `direct_stream_find`, `movies_mark {title: <title_key>, season: 1, watched: true}`, `direct_stream_play {title: <title_key>, season: 2, episode: 1}` |
| i want to watch Joko Anwar's movie. play one | `direct_stream_discover {person: "Joko Anwar", role: "director", kind: "movie"}`, then play one |
| let's watch James Gunn's superman | `direct_stream_discover {person: "James Gunn", role: "director", kind: "movie"}`, then `direct_stream_play {title: <the title_key of Superman>}` |

Where Claude chooses the title, the lookup also carries `unseen_only: true`. When the title Claude
picked answers `no_source`, it picks another from the list, at most twice
more. This matters most with TM/TS ("play some chinese action movie TM", "play any comedy movie
released on 2025 TM", "play something from torrent"): a torrent's swarm can be dead for one title
and alive for the next, so trying the next title on the list is what makes an open-ended torrent
request likely to land, rather than stopping at the first title's bad luck. A title you name
yourself keeps the old behaviour: its `no_source` is reported and you are asked, never swapped for
another title. After a season is marked finished with `movies_mark`, a series named without an
episode starts at the first episode that is not finished, so "continue House of the Dragon" also
starts season 2.

### Codenames

Six words name where a title is watched from. Each is one whole upper-case word, usually the last
of a request, and never part of a title. A request without one names no source, and the title
then plays the way it last played on this machine
([What played last time plays first](#what-played-last-time-plays-first)).

| Codename | Source | Kind | How it plays |
| --- | --- | --- | --- |
| DM | the library (a file you downloaded) | film | `movies_continue`, VLC ([movies.md](movies.md#continue-and-play-something)) |
| DS | the library | series | `movies_continue`, VLC |
| NTM | a cloud provider, never a torrent | film | `direct_stream_play` with `provider: "cloud"` |
| NTS | a cloud provider, never a torrent | series | `direct_stream_play` with `provider: "cloud"` |
| TM | a torrent | film | `direct_stream_play` with `provider: "torrent"` |
| TS | a torrent | series | `direct_stream_play` with `provider: "torrent"` |

- **`provider: "cloud"` is cloud only.** This machine's stream cache first (it was made from a
  cloud provider), then every cloud provider, with the picture check. A finished torrent download
  of the title is passed over, and a cloud `no_source` is the answer: no index is asked and no
  torrent is tried, where a play with no provider goes on to the torrent source.
- **`provider: "torrent"` is torrent only**, as before
  ([Playing from a torrent](#playing-from-a-torrent)).
- **A codename at the start of a remark** ("TM shadow edge is smooth af") says what was played
  and how. It asks for nothing, and a request later in the same message keeps it.
- **Where the words are told to Claude:** the MCP server's instructions (every Claude Code
  session), the chat bar's prompt, the `/direct-stream` skill, the `/n` skill (DM and DS) and the
  description of `direct_stream_play`.

The ten requests the codenames were written for, each run against the fake TMDB of
`verify.sh up --discovery --torrent` by `direct-stream/codenames.sh` (the year is this year's):

| You say | Tool calls |
| --- | --- |
| play some chinese action movie TM | `direct_stream_discover {kind: "movie", language: "Chinese", genre: "action"}`, then `direct_stream_play {title: <title_key>, provider: "torrent"}` |
| TM shadow edge is smooth af. let's play jackie chan's movie before this one now | The first sentence is a remark (The Shadow's Edge, 2025, played from a torrent) and its codename carries to the request. `direct_stream_discover {person: "Jackie Chan", role: "cast", kind: "movie", sort: "newest"}`; take the first film with a `release_date` before The Shadow's Edge's, leaving out galas and voice roles; `direct_stream_play {title: <title_key>, provider: "torrent"}` |
| continue OP TS | `direct_stream_play {title: "OP", provider: "torrent"}` (OP is a name the library holds for One Piece; no episode, so it carries on) |
| there is a spanish movie called smth like looking through your window . TM | Work the title out first (Through My Window, 2022), then `direct_stream_play {title: "Through My Window", year: 2022, provider: "torrent"}` |
| play one of indonesian horror movie released this year TM | `direct_stream_discover {kind: "movie", language: "Indonesian", genre: "horror", year}`, then play one with `provider: "torrent"` |
| play one of thai comedy movie released on 2025 TM | `direct_stream_discover {kind: "movie", language: "Thai", genre: "comedy", year: 2025}`, then play one with `provider: "torrent"` |
| play one of Kdrama with bloody action genre TS | `direct_stream_discover {kind: "tv", language: "Korean", genre: "action", keyword: ["gore", "bloody", "violence", "revenge"]}`, then `direct_stream_play {title: <title_key>, provider: "torrent"}` |
| what is the most recent park bo yeung project? let's watch it TS | `direct_stream_discover {person: "Park Bo-young", sort: "newest"}` (no `kind`: films and series together); the first entry where she is not Self; `direct_stream_play {title: <title_key>, provider: "torrent"}` |
| i miss korean mafia movies. play one released this year TM | `direct_stream_discover {kind: "movie", language: "Korean", genre: "crime", keyword: ["mafia", "gangster", "organized crime"], year}`, then play one with `provider: "torrent"` |
| play House of Dragon season 2 TS | `direct_stream_play {title: "House of the Dragon", season: 2, provider: "torrent"}` |

What each one leans on:

- **1, 5, 6, 7, 9** need `genre` and `keyword`. In 7 and 9 TMDB's keywords may match nothing; the
  list then comes back without them (`keywords_dropped`) and Claude chooses by synopsis.
- **2** needs dates fine enough to order two films of one year: every listed title carries its
  full `release_date`, and `sort: "newest"` orders by it.
- **3** needs the alias (a title's other names, `movie_titles.aliases`), the carry-on pick, and a
  torrent finder that understands a long anime's numbering
  ([Playing from a torrent](#playing-from-a-torrent)).
- **4** needs no tool: Claude works the title out (its own knowledge, then a web search) and plays
  it by its real name and year. TMDB's search finds nothing for "looking through your window".
- **8** needs the misspelt person to be found, and no `kind`, so that films and series are listed
  together, newest first.
- **10** needs a season without an episode. "House of Dragon" is not the title's exact name, so
  Claude passes "House of the Dragon"; passed as typed, the answer would be `no_match` with the
  series in `did_you_mean`.

### What played last time plays first

Finding a stream is the slow part: a first play may ask two dozen providers, look at the picture of
each stream it finds, and only then turn to the torrents. So the daemon keeps, per title and per
machine, how the title was last streamed (`movie_title_channels`), and a play that names no source
goes there first. A series has one answer for all its episodes: what served episode 3 is asked
first for episode 4.

| The title last played through | A play with no source named |
| --- | --- |
| A cloud provider (`VidRock`) | Asks that provider alone. Only when it has no stream now are the others asked, without it, and then the torrents |
| A torrent | Opens that very torrent again when the same film or episode is asked (no index is asked; a remembered 720p only after the indexes found no 1080p); else, or when its swarm has nothing now, asks the torrents first. No cloud provider is tried unless they find nothing |
| A streaming site (`/idlix`, `/lk21`, `/flicksy`, `/dramacool`) | Remembers nothing for direct streaming: the play goes the way it would for a title never streamed. The site is asked again only when that finds nothing ([The streaming sites, last](#the-streaming-sites-last)) |
| Nothing yet, and its cloud search found nothing in the last 3 days | Asks the torrents first, then the cloud providers (unless the torrents also found nothing since: then the long way) |
| Nothing yet | The long way: every cloud provider, then the torrents |

- **This machine's stream cache and a finished torrent download still come first**: they need no
  search at all.
- **A named source always wins.** A codename (`play Summer Vacation TS`), `provider` in the tool or
  a provider's name is asked whatever played the title last.
- **A named kind goes where that kind last played.** What played is also kept per method
  (`movie_title_methods`: `cloud`, `torrent`, each site). So `TM`, `provider: "torrent"` or the
  [play menu](movies.md#the-play-menu)'s Torrent stream opens the very torrent that last played
  this film or this episode, with no index asked, even when a cloud provider played the title
  since; the indexes are searched when none is remembered or its swarm has nothing now. A remembered
  torrent whose release name says another height than 1080p (a 720p) goes after the indexes instead:
  they are asked for a 1080p first, and it is opened only when they have nothing that plays
  (`the torrent that played ... last time is 720p; asking the indexes for 1080p first`). The search
  and that torrent are one ask: WARP (below) is tried once around both, and the title's torrents are
  marked failed only when both found nothing. `NTM`,
  `provider: "cloud"` or Non Torrent stream asks the cloud provider that last streamed the title
  alone first, then the others without it, and never a torrent. A provider named by its own name
  (`VidLink`) is still asked alone.
- **The last success wins.** What is remembered is what last really played: the player page's first
  position report for a cloud or torrent stream, a site's player running for a site. So a title
  played once with `TS` goes to the torrents from then on, until something else plays it.
- **A remembered provider that fails says nothing of the title.** Its failure is an attempt in the
  answer and its health, and the title is not marked stale for it.
- **Failures are kept with their day**: when every cloud provider found nothing, and when every
  torrent did. A play of that kind clears its failure. They never stop a play: the title's page
  shows them, and asking again tries again.
- **A title streamed before this was kept** answers by its last stream play, so nothing has to be
  played again to be remembered.
- **A stream that breaks is left, not shown as the end.** When the player cannot play a stream at
  all (a segment that does not parse, a network error its restarts did not cure) the page asks
  the daemon for another source before it stops with the error, twice at most in one session:
  another cloud provider, then a torrent unless the play was NTM or NTS. A play whose provider was
  named by hand stays and stops with the error.
  A session that moves provider while it plays takes its play and the title's channel with it, so
  the provider that really plays is the one remembered.

![The play menu on a title's page: each row says what it remembers](img/movies/play-menu.png)

On a title's page the same memory shows in the [play menu](movies.md#the-play-menu): the caret
beside Play names the source by hand, and each row says what last played through it.

#### The streaming sites, last

The streaming sites are the worst case (the owner's choice of 2026-11-20): they play with a site's
countdown and adverts around them, in another host's frame. So a play that names no source
(no provider, no codename, no magnet) goes to direct streaming first: this machine's cache and
downloads, what streamed the title last time, every cloud provider and the torrents. Only when
that play ends with nothing to play (`no_source`, or `resolve_failed` after the torrents found
nothing too; never for a title not out yet) does the daemon ask the sites, one at a time:

1. **The site the title was last played on** (its channel, else the site that played it most
   recently), from the title's page there: no search.
2. **The others in a fixed order**, each through the streaming command's own search for the title's
   name and year, which plays only when exactly one title matches (the same path as the play
   menu's site rows, `POST /api/movies/:id/site-play`). A film: idlix, lk21, flicksy. An episode:
   idlix, dramacool. idlix plays films and episodes and is the site most played from; lk21 has the
   widest film catalogue; flicksy is the newest, last. dramacool is asked for an episode only,
   because every title there is a page of episodes and its search never starts a film on its own;
   lk21 and flicksy start no episode.

The first site whose player starts ends it. The answer is `{site, site_url, site_play, attempts}`
with no session; `attempts` holds the direct attempts and then one `Site: <name>` per site asked
(`resolved` for the one playing, `no_stream` when it does not list the title or the episode,
`skipped` when it lists several titles of that name and none was guessed, `error`). When no site
starts it either, the play fails as before with every site in its attempts. Each site asked is
one line in the daemon's log (`asked idlix for <title>: no_match after 4.2 s`).

The sites are asked inside the [play in flight](#a-play-that-is-being-started), so they hang off
its failure, not off a caller's answer: a `direct_stream_play` answered `pending` after 45 s still
ends on a site, and the next call reads that outcome. While a site is being asked the play stays in
`starting` (the daemon is busy), and a second ask joins it. A play that names its source (a
provider, `NTM`/`NTS`, `TM`/`TS`, a magnet) never asks a site: the owner named the source.

**A play on a streaming site is kept too.** `claude/streaming/cli.mjs` reports every play that
started to the daemon (`POST /api/movies/site-play`, on `127.0.0.1` and `NOTESD_PORT`; `kept` in
its answer says what became of it), whether a skill ran it in Claude Code or a streaming tool did
in the chat bar. The daemon finds the title by its name and year, among the stored titles first
and then on TMDB, stores it when it is new, and gives it one play (the site as its provider,
position unknown: a site's player is in another host's frame and reports none) and the site as
its channel. The title is then on the [Stream side](movies.md#the-stream-side) with its TMDB
poster and page, and Play there goes back to the site. An episode played on a site reads as
started and never as finished by itself; a series last played on a site carries on with the
episode after the last one played.

**A title TMDB does not list** has no title to hang the play on. It is kept by what the site's own
page says of it (`cli.mjs <site> --details <title url>`: the poster, synopsis, country, status and
genres; dramacool reads them, a site whose module reads none keeps the name and year) in
`movie_site_titles`, and shown in its own section of the Stream side, "From streaming sites".
It has no page: its poster plays the next episode on the site again.

A play started by its address alone (`--play-url`, after "which of these two?") names no title, so
the command keeps what its searches returned lately, by address
(`~/.local/state/notesd-streaming/seen.json`), and reports the play with what the search said of
that address. A name two titles share is never guessed: such a play is kept the way a title TMDB
does not list is, by what the site says of it. Only an address no search returned stays unkept
(`kept.reason`: `no_name`).

### What a title says: its story

The book icon of an episode, and the one on each season's row (see
[movies.md](movies.md#the-movies-page)), open the whole story with every spoiler, written once by
Claude and kept. It is written from what people published about the title, not from its subtitle:
a subtitle names no speaker and describes no silent action, and a story retold from one reads so.

![A season's story: one section per episode, an episode no recap covers said so, and the sources it was written from](img/streaming/season-story.png)

- **A season's story** ("Narrate the full story of S02") is one run of Claude with WebSearch as its
  only tool (`NOTESD_MOVIES_STORY_MODEL`; a minute or two, and the pop-up says so). It looks in this
  order: Wikipedia's article on the season or its "List of … episodes", the series' Fandom wiki, then
  recap sites (Dramabeans, Vulture, The A.V. Club, Den of Geek). It answers one section per aired episode,
  each built only from what a source says, and the sources it read, which the pop-up lists as links.
  An episode no source covers keeps its section, which says "No published recap was found for this
  episode."; nothing is made up for it. A section naming an episode the season does not have is
  dropped. A season's story never reads a subtitle.
- **An episode's story** goes to the web first, the same way, for that one episode. Only when no
  source covers it (an episode too new or too obscure for a recap) is it written from the episode's
  dialogue, below, as before; the pop-up's foot then says `written by <model> from <n> subtitle lines (<provider>)`,
  where a web story's says `written by <model> from <n> web sources`.
- **A film's story** follows the episode's route through the same writer: the web first, its dialogue only when no
  published recap covers it. The wall has no book icon for a film: only the route
  (`POST /api/movies/:id/story` with neither `season` nor `episode`) writes it.
- **It is kept**, in `movie_stories`: one row per film, season or episode, with its sections, its
  sources, where it came from (`web` or `dialogue`), the model and the day, written only by
  `MoviesRepo.saveStory`. A stored story opens at once and no model is asked again. The stories
  written from dialogue before 2026-11-20 were copied in, as `dialogue`. With
  `NOTESD_MOVIES_STORY_MODEL=off` none is written, and the stored ones still open.
- **When nothing tells it.** A season no source covers at all, and an episode with neither a recap
  nor an English subtitle, answer `no_story_source`, and the pop-up says so. A web run that fails
  (a timeout, an answer that does not parse) answers `story_failed`: nothing is stored, no subtitle
  is read in its place, and the next click tries again.

The dialogue, when an episode needs it, is the episode's English subtitle as a stream source
carries it, every line with the minute it is said:

- **The first read resolves a source**, as a play does but out of sight: a background tab, no
  window, no sound, no player page (5 to 40 seconds). The first English track that holds lines is
  read through the pass-through's rules (the session's hosts, the captured headers): a separate
  `.vtt` or `.srt` file first, then a track inside an HLS manifest, whose segments are joined. A
  source with no English track of its own reads the outside file a play would borrow.
- **It is kept**, in `movie_dialogues` (one row per film or episode, written only by
  `MoviesRepo.saveDialogue`).
- **What it is not.** Dialogue only: silent action is not described and the speaker is not named.

No tool hands the lines to Claude Code or the chat bar: `direct_stream_dialogue` was never called
and was removed on 2026-11-20. "What is this episode about?" is answered from `movies_get` (TMDB's
synopsis) and a web search.

### `/update-cloud-source`: providers from another site

```text
/update-cloud-source https://ww6-fmovies.com/
which stream providers do we have?
```

Given a magnet link instead of a site, the same command reads which torrent index the magnet came
from and keeps its trackers: see "What a magnet says of its index" under Torrents.

Aggregator sites are lists of provider templates. `/update-cloud-source` reads one site's list,
adds the providers the registry lacks and tries each new one on the known titles (Fight Club and
the others in `claude/streaming/direct/known-titles.json`). A site's list is read from its
scripts, and from the frames of a watch page when the scripts hold none. It runs in Claude Code only; the chat
bar can list the providers (`direct_stream_sources`) but not add one, because adding writes this
machine's provider list and probes for minutes.

1. **Read the templates, no browser.** `cli.mjs templates <site>` fetches the page with a plain
   request, then the scripts the page names and the webpack (Gatsby) chunks
   they load, on the site's own host only, likely chunks (`movie`, `details`, `player`, ...)
   first. It stops at 40 scripts, 4 MB a script, 30 MB in all and 90 seconds. A template is an
   object entry whose value builds an `https` address around one id (a film) or three (an
   episode: id, season, episode), keyed by the provider's name. An address whose one
   variable is the value of a parameter that carries another address or words (`?url=`,
   `?text=`, `?destination=`: a share button, a relay) is not a provider. ww6-fmovies.com gave all 24 of
   its servers, each with a film and an episode template.
2. **Or read the frames, in the streaming Chrome.** Only when step 1 found no template. A watch
   page of the site (`watch_page`, else the address you gave) is opened by the sniffer the
   resolver uses: a background tab, muted, the `notesd-stream-chrome` profile, closed after 20
   seconds. Each embed frame the page loaded, on another host than the site, whose address
   carries the film's TMDB id as a whole path part or query value becomes a template with `{id}`
   there (`claude/streaming/direct/frames.mjs`). The id is a known title's (a Fight Club page
   carries 550) or a number the watch page's own address carries. With `episode_page`, an
   episode's frame gives the episode template: `{season}` and `{episode}` where the season and
   episode stand, by parameter name when the address names them. A frame has no name, so the
   provider is called by its host (`vidlink.pro`). The answer's `reader` is `scripts`,
   `frames` or `page`, and so is each provider's.
   - **A site that plays in its own page** (cinemaos.live) has no frame: its watch page asks
     its own backend for the stream. When a page gave no frame template and loaded a stream by
     itself (what the resolver would keep: a playlist, a DASH manifest, an `.mp4`), the page's
     own address is the template, reader `page`, named after the site's host
     (`https://cinemaos.live/watch/movie/{id}`). Opened by the resolver's sniffer it is an embed
     like any other. A frame that carries the id always wins, and an address without an id (a
     home page that plays a trailer) is never a template. An episode page that names no episode
     gives nothing, and is never read as a film's.
   - A plain request answered with a bot check is not followed into the browser, unless you gave
     a watch page. A bot check in the streaming Chrome is the answer `bot_check`.
   - Only the frames a page loads by itself (and after the sniffer's own play click) are read.
     The site's other server buttons are not pressed, so one page usually gives one provider.
   - **A site whose plain request answers `bot_check` and whose frames never read either,
     because the sniffer's fresh navigation shows the same Cloudflare challenge again every
     time:** the owner clears it by hand first, the same way as ext.to's torrent index (see
     "ext.to's Cloudflare gate, and clearing it by hand" under
     [Torrents](#when-the-indexes-have-nothing-1337x-extto-and-rutracker)). `node claude/streaming/direct/cli.mjs gate
     <site>` brings the site's tab to the front of the streaming Chrome (`torrent/tab.ps1
     -Activate`, the same shared `notesd-stream-chrome` profile) so the owner can solve the
     challenge; it answers once the challenge is gone, or after 40 seconds (`--deadline-s <n>`). Calling
     `direct_stream_update_source` again with `from_tab: true` (or `cli.mjs templates <site>
     --from-tab`) then reads that SAME tab's current frames with a JS expression
     (`readFrameTemplatesFromTab`, `claude/streaming/direct/frames.mjs`) — no new navigation, so
     the challenge never shows again. It sees only the top page's own `<iframe>` elements (their
     `src` attribute, readable cross-origin without touching the frame's content); a frame nested
     inside another cross-origin frame is not seen this way, unlike the sniffer's. `no_tab`: no
     gated tab answered (none is open, or it is still on the challenge) — gate it again. A tab
     with no such frame whose own `<video>` has loaded is a site that plays in its own page: a
     film tab gives the `page` template; an episode tab (its path or its `season` / `episode`
     parameters say so) gives none. `from_tab` opens nothing, so it needs no watch page after a
     plain request's `bot_check`.
3. **Keep the new ones.** A provider is already known when the registry has a template with the
   same host (without `www.`), path and id parameter; `?autoPlay=true` and colours do not count.
   A new provider whose name is taken by another host is stored as `VidSrc (vidsrc.xyz)`.
   Existing rows are never changed, and nothing is written when the read failed.
4. **Probe each new one.** Each known film is resolved with only that provider
   (`resolve --only`), in the streaming Chrome out of sight; the episode only when the provider
   has an episode template and resolved a film. Health is recorded for this machine, so the
   resolver orders the new provider like the others. A probe never marks a title stale.
5. **Report** per provider: the reader that found it, resolves or not, and per title the outcome, seconds, manifest kind,
   best height and English subtitle.

| Answer | Meaning |
| --- | --- |
| `ok: true`, `added: []` | The registry already has every provider the site uses |
| `bot_check` | The site answers a plain request with a bot check, or shows one in the streaming Chrome. It is not got past |
| `no_templates` | Neither the scripts nor the frames of the page opened hold a provider template, and the page loaded no stream by itself; `detail` says what each reader read |
| `chrome_unavailable` | The streaming Chrome could not open the watch page (`no_chrome`, `chrome_not_reachable`) |
| `no_tab` | `from_tab` was asked, and no gated tab answered on the site (none is open, or it is still on the challenge) |
| `unreachable` | The address does not answer, or answers an error |
| `bad_url` | The address is not an http or https address |
| `reader_failed` | The template reader could not run, or answered something unexpected; `detail` says what |
| `busy` | Another update is still probing |
| `direct_stream_off` | Direct streaming is off, or the daemon runs without it |

**Not built:** pressing a site's server buttons. That needs, per site, the selector of its
buttons and real clicks on a page full of adverts, so the frame reader sees the server a page
loads first and no other.

**The seed and the table.** New providers go to this machine's `stream_providers` table, with the
site they came from (`origin_site`) and when (`added_at`); `providers.seed.json` is not changed.
The other laptop does not get them: run `/update-cloud-source` there too, or copy the entry into
the seed. The daemon loads the seed at every start: it adds seed providers the
table lacks, updates seed rows (`origin_site` empty) whose entry changed in the file and deletes
seed rows the file no longer names. A provider a site added is never touched and never deleted. To make a site's provider part of the
seed, copy its entry into `providers.seed.json` by hand.

| Path | What |
| --- | --- |
| `claude/streaming/direct/templates.mjs` | The script reader, and `cli.mjs templates`: scripts first, then frames |
| `claude/streaming/direct/frames.mjs` | The frame reader: a watch page's embed frames to templates, or the page's own address when it plays in itself |
| `src/directStream/updateSource.ts` | What is new, the probes, the report |
| `src/mcp/directStreamTools.ts` | `direct_stream_sources`, `direct_stream_update_source` |
| `claude/skills/update-cloud-source/` | The skill |

### Caching a film or an episode

A stream that stutters on a slow connection or a far stream host can be downloaded to this laptop
first. `direct_stream_cache` with `action: "start"` in Claude Code, or `POST /api/stream/cache`,
answers at once; the download runs in the daemon, one at a time (the rest wait, `queued`; a queued
cache that is played starts beside the running one). `action: "status"` shows one title's caches
and downloads (or the cache or download of an `id`) and `action: "list"` every cache and this
machine's unfinished [downloads](#downloading-a-title), with state and progress.

1. The title is resolved like a play, out of sight: the same resolver and provider order, the
   title's original language.
2. HLS: one rendition, the tallest, or the tallest not above `max_height` (none at or under it: the
   shortest). Its audio is the rendition the player would pick, in the title's original language.
   Every segment, the fMP4 init sections and the AES-128 keys are downloaded, and the English
   subtitle is saved as WebVTT. A plain-file source is downloaded in 4 MB byte ranges and joined.
3. Four files at a time, each tried up to six times with backoff (1, 2, 4, 8, 16 s). When the host
   refuses a token (401, 403, 410: a signed address that expired), the title is resolved again and
   the download carries on by segment index, keeping what is on disk. After three fresh resolves
   without a file in between, one more refusal stops it (`token_refused`). A fresh source of another shape (another provider,
   other segments) empties the folder and starts over.
4. Every file is written to a temporary name and renamed. A daemon restart carries unfinished
   downloads on from what is on disk.

| Source | Cached |
| --- | --- |
| HLS master or media playlist, VidNest's `master.txt`, relative addresses | yes |
| Separate audio renditions | the original-language one only |
| `EXT-X-BYTERANGE` segments, `EXT-X-MAP` init sections, `EXT-X-KEY` AES-128 (with or without IV), discontinuities, gaps | yes; each range becomes its own file, IV and media sequence are kept |
| `SAMPLE-AES`, a `KEYFORMAT` other than `identity` (DRM) | no: `cache_unsupported` |
| A playlist without `EXT-X-ENDLIST` (live) | no: `cache_unsupported` |
| DASH | no: `cache_unsupported` |
| A plain file whose host ignores byte ranges | no: `cache_unsupported` |

The files are in `<NOTES_DATA_DIR>/movies/stream-cache/<cache id>/` (`NOTESD_STREAM_CACHE_DIR`):
`master.m3u8` (the one rendition, and `audio.m3u8` when the audio is separate), `video.m3u8`,
`v-init-1.mp4`, `v-key-1.key`, `v-00001.ts` and on, `subtitle.vtt`, or `video.mp4`, plus
`cache.json` (the shape of the source; no address, since addresses carry tokens) and `previews/`,
the [seek-preview](#seek-previews) sheets made from it. The local
playlists list every segment by index, with `EXT-X-ENDLIST`, from the start, so a player can seek
anywhere while the cache downloads: `GET /api/stream/cache/<id>/f/<file>` serves a file from disk
with `Range`, and fetches one that is not on disk yet from the stream host at once, ahead of the
queue.

A cache belongs to the machine that made it (`stream_caches`, one per title and machine). A row of
another machine (copied in from the old shared database, or made by a second daemon on the same
Postgres) is listed with `available: false`, and its files and its delete answer 404
`not_on_this_machine`. `DELETE /api/stream/cache/<id>` (or `action: "clear"`) stops the download,
deletes the folder and the row. The chat bar does not cache: it is a Claude Code request. The
Movies page starts no cache; its [Cache page](movies.md#the-cache-page) lists what this machine keeps
and deletes it, a cache with the torrents beside it.

A folder under the cache root that no `stream_caches` row names (a row deleted while its folder
stayed) can be neither played nor cleared. The clean-up that runs at daemon start and with every
cache request deletes it once nothing has been written in it for three days, the time an `auto`
cache is kept; a younger one is left, since its row may still be on its way. Nothing is swept while
the one-time import of the old shared database waits to be merged: rows of this machine may come
with it.

| Answer | Meaning |
| --- | --- |
| `cache_unsupported` | The source cannot be cached (see the table) |
| `no_source`, `resolve_failed` | The resolve found no provider, or could not run |
| `download_failed` | A file kept failing after six tries, or the host answered something else than a file |
| `token_refused` | The host kept refusing fresh tokens |
| `source_changed` | The source changed shape under the download more than twice |
| `disk_error` | A file could not be written |
| `cache_exists` | This machine holds the title at another `max_height`: clear it first |
| `not_on_this_machine` | The cache's row names another machine |
| `not_found` | The cache has no file of that name |
| `upstream_error` | A file not on disk yet could not be fetched from the stream host now |
| `unknown_cache` | No cache has that id (or it was cleared) |
| `cache_failed` | A file of a failed cache was asked for, or it was asked to play: ask for the cache again |
| `cache_language` | `POST /api/stream/cache/<id>/play`: the cache was made for another language than the title's original |

### A pause caches the film

Pausing the player for 2 s or more starts the download of the film or episode on screen to this
machine, the way `direct_stream_cache` does, so a stream that stutters can be left to load.

- The page asks `POST /api/stream/sessions/<id>/cache` once per session. The cache resolves its
  own source (the usual order, the title's original language) and is marked `auto`.
- As soon as the cache knows its source, the session moves onto it under the same id and the page
  loads the local playlist at the position it had, still paused. From then on the film plays from
  the files on disk; a part not there yet is fetched from the stream host as the film reaches it.
- **The download follows the film.** It carries on from the segment the player asked for last and
  comes back for what lies before it at the end, so the stretch ahead of the pause fills first.
- **The timeline has three bars:** thin for what is not loaded, thick grey for what is loaded and
  not watched, thick white for what was watched. Loaded is what the browser holds in memory and,
  for a cached play, what is on disk (`GET /api/stream/cache/<id>/map`, asked every 4 s while it
  downloads), so the grey bar grows while the film is paused.
- A DASH stream is never cached, so its pause asks nothing, and neither does a torrent play (its
  download is already this machine's copy); a cache that fails says so in the
  page's log (`cache: download_failed`) and the film stays on the stream. A `?muted=1` check
  never asks.
- **An `auto` cache clears itself** three days after it was last written or asked for by a pause,
  so pauses do not fill the disk. Asking for the same title with `direct_stream_cache` or
  `POST /api/stream/cache` makes it the owner's: it then stays until it is cleared.

### Playing from the cache

A play looks at this machine's stream cache first (`/direct-stream`, the Movies page's Play on the
Stream side and the player's previous and next buttons alike). When the film or episode has a
cache here that is `ready` or `downloading`, and it was made for the title's original language,
the session plays the local copy:

- **A named source passes the cache over.** A play that names a provider ("from VidLink"), a
  torrent (TM, TS) or a magnet does not look at the cache; a play with no source named, or
  NTM / NTS, does.

- **Ready.** No provider is asked and the resolver does not run, so the play starts at once and
  works with the internet down. `attempts` is empty, `session.cached` is
  `{id, state: "ready", height}`, and `manifest_url` and the subtitle addresses are the cache's
  file route (`/api/stream/cache/<id>/f/...`), not the pass-through. The player buffers as far as
  hls.js goes by itself (600 s, inside its 60 MB), where a stream through the pass-through stops at
  120 s; a `?muted=1` check keeps 30 s either way.
- **Downloading.** The same local playlist. A segment not on disk yet is fetched by the file route
  when the player reaches it, so a seek past the downloaded part still plays. The buffer stays at
  120 s.
- **Failed, or none.** The play resolves as it always did. A cache made on the other machine is
  never used here; `POST /api/stream/cache/<id>/play`, which plays one cache by its id, answers it
  with 404 `not_on_this_machine` and the `host` that holds it.
- **Original language only.** A cache keeps the audio track of the stream it was made from, and it
  plays only while the title's original language is the one its resolve was told. A cache made
  before the language was known, or for another one, is passed over and the title resolves.
- **The rest is as for any stream.** The resume position, the position reports, the stream on
  screen and the history are the same; the provider recorded is the one the cache was downloaded
  from. A refresh of a cached session reads the cache again and keeps playing it; once the cache
  is cleared or failed, the refresh resolves the title and the page goes on through the
  pass-through.
- **A cached play that keeps stalling** (a part not on disk yet, fetched from a slow stream host:
  three stalls within two minutes), or that cannot be played at all, goes back to the live stream
  of the same title under the same session (`POST /api/stream/sessions/<id>/source` with
  `leave_cache: true`): the provider the cache was downloaded from first, then the others. The
  cache and its download stay as they are, and a pause does not move the play back onto it. With
  no provider streaming the title now, the play stays on the cache.
- **On the page.** A drive icon beside the title says the film plays from this machine's cache (a
  cloud with an arrow while it still downloads); its tooltip names the quality.
  `window.notesdStream.cached` holds the same.
- **In a stream bug report.** A ready cache makes no pass-through request, so the evidence log has
  no records of its segments (the cache's own downloads are not recorded there either). A snapshot's
  `session.json` names the cache in `source.cache` (`{id, state}`), with the cache's provider and no
  attempts or hosts; the page's log says `from cache <first 8 characters of the id> (<state>)`, and `/report-stream-bug`'s
  summary says the play came from the cache.

### The next episode, fetched ahead

Someone watching an episode of a series most likely watches the next one after it, and an episode
that is whole on this machine starts at once and never stutters. So while an episode plays in the
player, the daemon downloads the one after it (`src/directStream/ahead.ts`).

- **When.** Once the episode on screen is half through, by the position and the duration its page
  reports every 5 s, while it plays (a seek past the half while paused fetches nothing until it
  plays on). A page that cannot say how long the episode is counts ten minutes of playing instead
  (a pause, a closed lid and a seek count for nothing). Once per play, one episode ahead, never an
  episode that has not aired, and never for a film.
- **A cloud play** (NTS, or no codename; from a provider or from the cache) starts a stream cache
  of the next episode, as [a pause does](#a-pause-caches-the-film): marked `auto`, so it clears
  itself three days after it was last written unless it is asked for. A play streaming DASH,
  which the cache cannot hold, fetches nothing: the next episode would most likely come from the
  same provider. Any other source that cannot be cached (DRM) fetches nothing either.
- **A torrent play** (TS) fetches the next episode from a torrent: the indexes are asked and the
  torrents opened as for a play, with no page, no remux and no subtitle search. The torrent stays in
  the swarm until its file is whole, three hours at most, and is cleared with the other downloads
  after `NOTESD_TORRENT_KEEP_DAYS`.
- **The episode on screen comes first.**
  - A torrent play fetches nothing until its own file is whole on disk (asked again every 30 s).
  - A cloud play that still streams from its host gets a download of one file at a time, where
    a cache fetches four. One that plays from a ready cache gets the full four.
  - When the player says the stream keeps stalling (it asks for another source), the download
    stops, its files are kept, and nothing is fetched again for that play.
  - A download fetched ahead gives way to any other: a pause's cache or `direct_stream_cache`
    stops it, runs, and it carries on afterwards from the files on disk.
- **The next play finds it by itself.** A play looks at this machine's cache and finished torrent
  downloads before any provider, so the next button, `/direct-stream` and "resume" start the
  episode from disk; one still downloading plays what is there and fetches the rest as it is reached.
- **A season pack** holds the next episode in the torrent already on this machine. The episode gets
  its own row in the pack, marked ready when its own files are whole, so the next play finds it on
  disk, asks no index and joins no swarm.
- **A daemon restart** stops what is being fetched. A cache carries on at the next start; a torrent
  keeps what it has and is opened again when the episode is played.
- `NOTESD_STREAM_AHEAD=off` fetches nothing ahead. The daemon's log says what it does:
  `stream ahead: caching TMDB tv 37854 S18E789 while TMDB tv 37854 S18E788 plays`.

### Downloading a title

A film, a season or an episode can be put on this laptop to watch later, at the best picture it can
be had in, with nothing left to fetch when it plays: the Download button on its Stream-side title
page, a season row or an episode row (see [movies.md](movies.md#the-movies-page)), or
`direct_stream_cache` with `action: "start"` and `provider: "torrent"` in Claude Code. The answer
comes at once; the download runs in the daemon, and the title page and the
[Cache page](movies.md#the-cache-page) show its bar.

![A season downloading: the bar under the season's Download button, and one under each of its episodes](img/streaming/download-bars.png)

- **Asked for, never guessed.** A download starts only from your click or tool call, for exactly the
  film, season or episode named. A season is every episode of it that has aired and is not whole on
  this machine already; an episode that has not aired, or that TMDB gives no air date, is left out,
  and the click's notice says how many were. Nothing is downloaded in the
  background for it: the [fetch-ahead](#the-next-episode-fetched-ahead) and a
  [pause](#a-pause-caches-the-film) keep their own rules.
- **The order, when no source is named** (the button's own click):
  1. a 1080p torrent whose trackers report live seeders, picked as a play picks one;
  2. else a cloud source at 1080p or lower, through the [stream cache](#caching-a-film-or-an-episode)
     as your own cache (`max_height` 1080);
  3. else a torrent below 1080p.

  A 1080p torrent this machine already holds part of for that film or episode (the next episode
  [fetched ahead](#the-next-episode-fetched-ahead), a play you left) comes before all three: the
  download carries it on from what is on disk, by its info hash, with no index asked, and keeps it.
  When it gives nothing the order goes on as above. Best torrent (1080p) does the same; Cloud and
  Pick a torrent… download exactly what you chose.
- **Choose how to download.** The caret beside the button opens a menu titled "Choose how to
  download <name>": Best torrent (1080p), Cloud, and Pick a torrent…, which opens
  [every torrent of the film or episode](#the-torrent-candidates-of-a-title) with a download button
  on each row (a season has no pick row). A chosen kind is downloaded from that kind only: a torrent
  choice that finds nothing fails, and never turns to the cloud. Best torrent (1080p) takes a 1080p
  torrent with live seeders, else a torrent below 1080p; 2160p is never taken unless you pick it.
  `direct_stream_cache` has no "no source named": `provider: "torrent"` is Best torrent, and a
  season started without it downloads each episode from the cloud.
- **The original language.** A torrent's audio is checked as a play checks it, from the file's
  header before the bulk of it is fetched; a dub is left undownloaded and the next candidate tried.
- **The office network.** The order is the same on every network. On SSID `Employee` no torrent peer
  answers without [Cloudflare WARP](#cloudflare-warp-for-torrents), so a torrent step that found no
  peer at all with WARP off (or on only because a torrent play or another download of notesd holds
  it) switches WARP on once and asks the torrents again. A download that goes
  ahead through WARP holds it while its torrent is in the swarm and lets go when it is done, paused,
  failed or cancelled; WARP then goes back off unless a torrent play or another download still holds
  it. When WARP reached no peer either it is put back at once, a download with no source named goes
  on to the cloud, and one that asked for a torrent fails `no_peers_here`. A WARP you turned on
  yourself is never touched: the step fails as it stands, and so it does with
  `NOTESD_STREAM_WARP=off` or when WARP cannot be turned on.
- **The play on screen first.** One torrent download runs at a time. While a torrent plays in the
  player, torrent downloads pause (the download lets go of its swarm and keeps what it has) and are
  opened again by their info hash when the play ends. A cloud
  download waits in the stream cache's queue like any other cache.
- **A season pack.** For a season, a pack whose trackers report live seeders is preferred: it is
  opened once, every wanted episode's video and subtitle files are selected, and each episode gets
  its own row, so each plays from disk on its own. The audio check runs on the pack's first wanted
  episode before the rest is selected. An episode the pack lacks, or a season with no pack, is
  downloaded episode by episode in order. With no source named only a 1080p pack is taken; Best
  torrent takes a pack of any height, 1080p first; a Cloud season looks for no pack. At most three
  packs are opened. A pack whose swarm sends nothing for two hours fails the episodes it still
  carries (`download_failed`).
- **Ready to play offline.** A torrent download stays in the swarm until its file is whole and, for a
  file Chrome cannot play as is, until its [remux](#the-remux-for-files-chrome-cannot-play) is whole
  too; the [subtitle chain](#subtitles-for-a-torrent) runs to its end, and the
  [seek previews](#seek-previews) are made from the whole file. Then it leaves the swarm. A later
  play finds it on disk, asks no index and joins no swarm.
- **Kept until you delete it.** A torrent you asked for carries a kept mark
  (`stream_torrents.kept_at`): the 7-day prune and the budget's prune pass it over. It still counts
  in the total the Cache page shows against the budget, so what is not kept goes first. A cloud
  download is your own cache, which the three-day clean-up never touches. Deleting it on the Cache
  page (or with `stream_disk`) removes the files and the mark.
- **A restart** carries queued, running and paused downloads on from what is on disk. A torrent
  download carried on (after a restart or a play) whose swarm gives nothing is tried three times, a
  minute apart, before it fails.
- **Cancel.** Cancelling keeps what is on disk. A torrent loses its kept mark and is pruned like
  any other; a cloud download's cache is paused.
- **Progress.** `GET /api/stream/downloads` answers every queued, running, paused and failed download
  of this machine with its state, its source, progress from 0 to 1, bytes and error (`?title=`
  narrows it to one title and adds its finished downloads still on this machine); `active` is true while any is
  queued, running or paused (a torrent play on screen holds a download back, and the page sees it resume). The title page asks it
  once when it opens, and again every 2.5 s only while something of that title is active and the
  page is visible. `DELETE /api/stream/downloads/<id>` cancels one. The routes are in
  [http-api.md](reference/http-api.md).
- `NOTESD_STREAM_DOWNLOADS=off` starts nothing; the Download buttons still show, read no downloads (the route
  answers 503 `downloads_off`), and a click says "downloads are off on this daemon". The daemon's
  log says what each download does:
  `downloads: TMDB movie 467905 downloads from the torrent <name>, 1080p, kept until it is deleted on the Cache page`.

![The menu of a season row's Download button](img/streaming/download-menu.png)

![The Cache page's Downloading view: the bars, and why each row downloads](img/streaming/cache-downloading.png)

| Answer | Meaning |
| --- | --- |
| `no_source` | No torrent and no cloud source of the title could be downloaded |
| `no_peers_here` | A torrent asked for on the office network reached no peer: not through Cloudflare WARP either, or WARP could not be used (it is yours and already on, `NOTESD_STREAM_WARP=off`, or the switch failed); `detail` says which |
| `dubbed` | Every torrent found speaks another language than the title's original |
| `download_failed` | The download kept failing |
| `cancelled` | Cancelled on the title page or with `DELETE /api/stream/downloads/<id>`, or its cache was deleted while it downloaded; a cancelled download is no longer listed |
| `downloads_off` | `NOTESD_STREAM_DOWNLOADS=off` |
| `torrent_off`, `cloud_off` | The kind asked for is off on this daemon (`NOTESD_TORRENT=off`, or no stream cache) |
| `unknown_season` | The series lists no episode of that season |
| `invalid_body` | The request named no film, season or episode the daemon understands |
| `unknown_download` | No download has that id |
| A stream cache answer | A cloud download fails as [a cache does](#caching-a-film-or-an-episode) |

### The daily canary

The Stream side of `/movies` lists the titles that really played on this machine within the
freshness window (a cloud source verified by a play, a torrent or a site last played through) and
those marked interested. Nothing fills it in the background.

What runs in the background is a canary for the providers: a few minutes after the daemon starts,
and once a day after that, every cloud provider in the registry is asked for one known film
(Fight Club, the first film of `claude/streaming/direct/known-titles.json`) with
`resolve --only <provider>`, in a tab out of sight with no sound. Only the provider's health on
this machine is written, so the order a play tries providers in, and a provider's rest, follow
what the providers do now rather than what they did when last played. No title, source or play is
written, and a failure marks nothing stale. A provider keyed by AniList id (anime only) or one that
plays only in a browser is not asked. Nothing is asked while something plays or is being started:
the pass stops between providers and tries again an hour later. Each ask has 60 s at most, so a
play that starts meanwhile waits behind at most one. The log has one line per pass
(`[notesd] stream canary: 7 of 13 providers resolved; done`). `NOTESD_STREAM_CANARY=off` asks
nothing.

### Stream health

What the play log holds is read back per channel and per torrent index or cloud provider: start success
(asks that reached the screen, a short play included), time to answer, time to the first frame, stalls
per hour and the share at 1080p, the failures by word, the latest plays, and every film or episode that
could not be played with what the cloud and the torrents answered. The wall's Stream health page
(`/movies/health`, see [movies.md](movies.md#stream-health)), the `direct_stream_health` tool and
`GET /api/stream/health?days=N` answer the same. They only read: nothing here changes which provider or
torrent a play chooses. A failed ask whose every asked channel only answered `error` (every index or
provider timed out or could not be reached: this machine's network, not the title) still counts as a failed
ask, but never puts a title on the list of those that could not be played.
A soak play measured while a stream was on screen (`shared_line`) is left out of every figure and of that list, and
the answer counts how many were left out (`shared_line`): the line was shared, so it says nothing about the torrent.

### Reporting a stream bug: `/report-stream-bug`

When a direct-stream play lags, stops with `Playback stopped (...)`, or says its session ended, type
`/report-stream-bug` (with what you saw after it, if you like) in any Claude Code session. It is a
Claude Code skill (`claude/skills/report-stream-bug`); the chat bar has no way to run it.

```text
/report-stream-bug
/report-stream-bug the episode lagged and then stopped
/report-stream-bug /home/me/mcp-notes-data/movies/stream-reports/20261116-111500-a1b2c3
is it my internet or the stream host?
```

**What it collects.** `collect.sh` adds to the snapshot folder it is handed, or asks the daemon for
a new one (the stream on screen, else the last session); with neither it makes
`<NOTES_DATA_DIR>/movies/stream-reports/<stamp>-collect/`:

| File | What it holds |
| --- | --- |
| `session.json`, `evidence.jsonl`, `player.json` | The daemon's snapshot: the session's source, its pass-through records, the page's posted log |
| `report.json` | The page's own view, when the player's report button made the folder |
| `snapshot-answer.json` | The snapshot's answer, when the skill asked for it |
| `evidence-latest.json` | The daemon's records for the session, newer than the snapshot |
| `evidence-tail.jsonl` | The session's lines from this host's evidence log on disk, read without the daemon |
| `notesd.log` | The daemon's direct-stream and torrent lines of the last 6 hours (`--hours N`), the last 400 at most, every query string cut off |
| `network.json` | The reference download, the stream through the session, and the stream host's first answer |
| `torrent.jsonl` | A torrent session only: three samples of its swarm, 5 s apart (bytes on disk, peers, rate) |
| `missing.txt`, `summary.txt` | What could not be collected; the summary it printed, with the cause |

**My internet or the stream host?** `netcheck.mjs` downloads up to 25 MB for at most 10 seconds
from a reference host (Cloudflare's speed test), then, while the session lives, the segments of its
highest rendition through the pass-through, and times the stream host's answer at its root. It
reads the session's addresses in memory only: no signed address or token is written or printed,
and `network.json` holds hosts, statuses, sizes and times. The reference is measured when the skill
runs, not when the play broke, so the pass-through's own rates from the play weigh more when time
has passed.

**The cause.** `diagnose.mjs` tries the known causes in order and takes the first that matches:
the session ended, the torrent swarm is slow or thin (a torrent session whose swarm delivers under
1.5 times the film's bitrate, or has 5 peers or fewer and either stalled or had an earlier play
that found no torrent in time, while the file is not whole yet, on a connection that is fine),
the token expired, the provider's stream is broken, this connection is slow
(the reference failed or gave under 5 Mbps), the stream host is slow or far (the reference is fine
and the host gave under 3 Mbps, or under a quarter of the reference, or its first byte took over
1.5 s), the play started slowly (nothing failed and nothing is slow now, but the page asked for
the film 30 s or more after its session was made, or the resolve spent 30 s or more on other
providers); else the cause is new. The summary also names every step of the play that took 5 s or more,
every start of the daemon in the log window, and every torrent play with its outcome: a play that
never started has no session, so the daemon's lines are its only trace. Claude reads the evidence as well, tells you what happened, and saves
the finding as a note tagged `#stream-bug`, linked to the session it ran in.

**Without the daemon.** When the daemon does not answer, or the session has ended, the skill still
writes the evidence log's tail, the daemon's lines and the reference measurement, and the summary's
`missing:` list names what is not there.

## Torrents

A torrent is the third way direct streaming gets a film, beside a cloud provider and the stream cache: the
daemon joins the torrent's swarm, downloads the one video file (and its subtitle files) in playing order,
and serves it from its own disk to the player page.

The Stream side of the Movies page lists, once a day, the most seeded films and series on these indexes:
see [Trending on torrents](movies.md#trending-on-torrents). That job never plays, downloads or joins a
swarm; it reads the indexes' top lists.

![Trending on torrents, on the Stream side: the index's seed count](img/movies/trending.png)

### The torrent engine and its file route

The engine is WebTorrent 3, inside the daemon (`src/directStream/torrent/`). It starts with the first
torrent opened and stops after the last one leaves: while nothing is open the daemon has no torrent port, no
DHT node and no peer.

1. A torrent is opened by its info hash; its file list comes from the peers, no `.torrent` file is needed.
   Nothing is downloaded until files are chosen, and only video files (`.mp4`, `.m4v`, `.mkv`, `.webm`,
   `.mov`, `.avi`, `.ts`, `.m2ts`, `.wmv`) and subtitle files (`.srt`, `.vtt`, `.ass`, `.ssa`) can be.
   Nothing from a torrent is ever run.
2. The chosen files are written under `<NOTESD_TORRENT_DIR>/<info hash>/` (default
   `<NOTES_DATA_DIR>/movies/torrents/`), at the paths the torrent names. A torrent that names a path outside
   that folder is refused before anything is written (`unsafe_path`).
3. They download in order. `GET /api/stream/torrent/<hash>/f/<index>` answers a byte range with exactly
   those bytes: from disk once the file is whole, else through the engine, which fetches the range's pieces
   before the rest, so a seek plays as soon as its stretch arrives.
4. Pieces at a file's edge are shared with the next file, so a few edge bytes of a file that was not chosen
   are fetched too. They are deleted when the torrent leaves the swarm; the folder then holds only the
   chosen files.
5. Upload is capped at `NOTESD_TORRENT_UPLOAD_KBPS` (100 kB/s) for all torrents together. UPnP and NAT-PMP
   are off; under WSL 2 no peer can connect in, so the daemon only connects out.
6. A torrent is in the swarm only while something uses it (a stream session, the next episode
   being fetched ahead, a [download you asked for](#downloading-a-title) until its files are whole,
   or `POST /api/stream/torrent` with `files` until its release route is called). Once nothing does, a finished download leaves at once and an unfinished one three
   minutes after its last file request. While it waits it downloads nothing (its files are deselected; a
   reload's reads still fetch their own range): left downloading, the last film filled this machine's
   ~9 Mbps link for three more minutes and the next play's TMDB and index requests failed.
7. A torrent gets its `stream_torrents` row once a peer has sent its file list; one whose file list never
   comes leaves no row. A torrent that does not play (it lost the race to another, its file was refused)
   leaves its swarm with its row and its folder when its open made the row and nothing of it was played;
   a row an earlier play made stays.
   A finished download stays (`stream_torrents`, state `ready`) and plays again from disk with no swarm.
   A download not played for `NOTESD_TORRENT_KEEP_DAYS` (7) days is deleted with its folder. A download
   you asked for (`stream_torrents.kept_at`) is passed over, here and by the budget, until it is deleted on the
   Cache page; its bytes still count. Played means
   the player page reported a position of it (at most one write a minute); the daemon's own reads of the
   file (the header probe, the remux, a subtitle tier) are no play. A download never played counts from
   when it finished, else from when it was made. At start and every six hours the same clearing also
   deletes each folder under `NOTESD_TORRENT_DIR` named as an info hash that no row of this machine names
   and nothing uses; the tracker book and the tracker lists beside them stay. While the old shared database
   is still to be merged, that folder sweep is skipped: a download whose row is only there yet keeps its files.
8. The torrent folder has a budget, `NOTESD_TORRENT_BUDGET_GB` (40 GiB; `NOTESD_TORRENT_MAX_GB` is only the
   finder's limit for one release). It counts everything under each torrent's folder: the downloaded files, a
   remux's segments, subtitle cue files, kept subtitles and [seek-preview](#seek-previews) sheets (blocks on disk,
   so an unfinished download counts what it holds). At start, every six hours and after a download finishes, whole torrents are deleted until the folder
   is under it: first the downloads of titles the owner marked Watched or Not interested (whenever they were
   played), then never-played ones, oldest first, then the least recently played. A torrent played or
   finished in the last 24 hours goes only when that was not enough, and one in use (a session, the next episode
   being fetched ahead, a download still fetching) never goes. Its remux, cue and preview files go with it. Each deletion is one log line:
   `torrent: cleared <name> (4.2 GB, last played 2026-11-12): the downloads took more than the 40.0 GB budget,
   38.1 GB now`. The owner deletes one by hand on the [Cache page](movies.md#the-cache-page), the same way.
9. A season pack keeps every episode chosen from it. `stream_torrents` has one row per host, info hash and
   episode (a film is episode 0 of season 0), each with its own chosen files, state, play and length, so watching
   E02 after E01 keeps E01's file, and E01 plays again from disk. The next episode fetched ahead into the same
   pack gets its own row while the episode on screen keeps its: each is marked `ready` when its own files are
   whole, and the played mark and the grey bar follow the episode on screen. Leaving the swarm deletes only the
   files no row of the torrent chose (the edge bytes of the other episodes). The 7-day rule and the budget treat
   a pack as one torrent, dated by its most recent episode.
10. Peers are reached over TCP only, with no switch. uTP beside it made things worse from this machine, WSL 2
   behind NAT: on four well seeded swarms, 40 s each and in alternating order, TCP alone fetched 183, 226, 184
   and 251 MB, and with uTP on 18.5, 26.5, 80 and 98 MB.
11. A late peer never ends the daemon. A torrent that was left (a torrent that lost the race) may
   still get a peer's handshake bytes just after; the engine ignores a handshake for a torrent it no longer
   holds (`handshakeGuard.ts`).
12. Nor does a tracker's late answer. An HTTP tracker still sending its answer when its torrent is left (a racer that
   lost, a pack without the episode) had its read aborted with nothing to catch it, and the daemon ended
   (`DOMException [AbortError]` at bittorrent-tracker's `destroyCleanup`, during a Jujutsu Kaisen play); such a
   failure is now dropped, and any other goes to the request's own callback (`trackerGuard.ts`).

A download belongs to the machine that made it. A row of another host (copied in from the old shared
database, or made by a second daemon on the same Postgres) is listed with `available: false`, and its
file routes answer 404 `not_on_this_machine`. `NOTESD_TORRENT=off` builds nothing and every route
answers `torrent_off`. The routes are in [http-api.md](reference/http-api.md#torrents).

| Answer | Meaning |
| --- | --- |
| `no_metadata` | No peer sent the file list within 60 s |
| `unsafe_path` | The torrent names a file outside its folder; nothing of it was downloaded |
| `not_media` | A chosen file is neither a video nor a subtitle file |
| `not_selected` | That file of the torrent was not chosen, so it is not served |
| `not_in_swarm` | The download is unfinished and nothing holds it now: play it again to carry on |
| `remuxed` | The video lives as its whole remux only (its original was deleted): play the remux playlist (410) |
| `not_on_this_machine` | The download was made on another host; its files are not here |
| `torrent_off` | `NOTESD_TORRENT=off` on this machine |

### Playing from a torrent

A torrent is a source inside `/direct-stream`, not a command of its own.

- **When it is asked.** `direct_stream_play` with `provider: "torrent"` (any case; "stream it from a torrent") passes
  over the stream cache and the cloud providers: a finished download of the title plays from disk, else the torrent
  that last played this film or episode is opened again with no index asked (unless it is blacklisted or was heard
  as a dub; one that is not 1080p is opened only after the indexes had no 1080p that plays: see
  [What played last time plays first](#what-played-last-time-plays-first)), else the indexes are asked. Without a
  provider a play looks at this machine's stream cache, then at a finished torrent download, then at what streamed
  the title last time ([What played last time plays first](#what-played-last-time-plays-first)). Only a title with
  nothing remembered goes the long way: the cloud providers, and the torrent source when they answer `no_source` (or
  the resolve cannot run because the streaming Chrome is down: a torrent needs no Chrome). The Movies page's Play and
  the player's previous and next buttons go the same way.
- **How a torrent is chosen.** The title's IMDb id comes from TMDB (`external_ids`; a series is asked by its own id
  with the season and episode). The finder asks the torrent indexes and ranks what they list. An index's seed count
  is not the swarm (a film listed with 16 seeds had 3 peers), so the daemon asks the swarms themselves: it opens the
  best three torrents side by side, and for each reads the file list from the swarm (20 s at most), picks the film's
  file (an episode's file inside a season pack), starts downloading it and has ffprobe read its header through the
  daemon's file route. The header read goes on as long as the swarm delivers, up to the play's budget: it is given
  up only when the torrent received less than 512 kB in the last 15 s (`stalled before the header arrived: 0.2 MB in
  the last 15 s (...)`). A flat 30 s used to drop well seeded 1080p torrents: a YTS MP4's header is about 10 MB, and
  three racers sharing this machine's link (about 9 Mbps) each needed some 35 s; Dune: Part Two then played a 720p
  after 80 s. The file's first and last 2 MB (at least one piece each) are fetched before its middle
  (`TorrentStreams.headFirst`): ffprobe reads the start and then seeks to the end (a Matroska file's Cues and Tags,
  an MP4's moov), and webtorrent fetches a selected file front to back, so in a season pack, whose pieces are 8 to
  16 MB, the end came only after the whole episode (Babylon Berlin S01E01: 25.2 MB from 14 peers in 79 s, and no
  header). The log names the file the probe reads: `torrent: TMDB tv 66980 S01E01: <release> (<hash>): probing
  <path> (file 0 of 10, 1450 MB, 1 subtitle file beside it), its first and last pieces first`. A file whose audio
  names only languages other than the title's original is `dubbed`, as a dubbed cloud stream is; a file Chrome cannot play as is and the remux cannot help is `unplayable`; a
  torrent with no file list or too little data in time is `no_stream`. A torrent that fails makes room for the next
  one listed, up to six torrents and 90 seconds. A torrent whose swarm delivers but whose header has not come after
  45 s gives way when another torrent of the same ask waits for its slot (one of this round not opened yet, or the
  dub-named round) and at least 25 s are left for it: `no header after 45 s while it delivered (...); 2 more torrents
  waited, so it gave way`. Nothing waiting, it keeps the whole budget. A 139-file pack of A Record of a Mortal's
  Journey to Immortality took in 15.3 MB for 85 s with no header, and the two releases behind it were never tried. The dub-named round after it has its own six torrents and what
  is left of the same 90 seconds, so one ask never takes longer.
- **Asking again tries the next torrents, not the same ones.** The finder keeps up to twenty candidates, and one
  ask tries six. The torrent source remembers, per film or episode and in memory (until the daemon restarts), each
  torrent that was tried and did not play. The next ask of the same title (the Torrent Stream row again, the same
  `direct_stream_play`, the shuffle button) leaves those out and starts at the seventh, then the thirteenth. A
  failed play's last attempt, `Torrents: not tried yet`, says how many are left. A torrent whose swarm did not
  deliver is left out for half an hour, since swarms wake up; one whose file will not change (a dub, a file Chrome
  cannot play, no file of the episode) for a day. When every torrent found was tried, the ask starts over with the
  ones whose swarm failed. A pasted magnet is always tried: nothing is remembered against it.
- **The trackers are asked before a swarm is joined.** An index's seed count is its claim. Before the first torrent
  is opened the daemon asks up to sixteen UDP trackers what they hold for every candidate at once (a BEP 15 scrape,
  `find/scrape.ts`, 1.5 s at most): nothing is announced, no peer is contacted. The default trackers, the tracker
  book's and the candidates' own come first; the last six places are kept for the
  [public tracker lists](#public-tracker-lists)' trackers. A candidate for which at least two
  trackers answered and none knows a seeder is tried after all the others; it is never dropped, since DHT may still
  find peers. One tracker that does not know a torrent says nothing. `NOTESD_TORRENT_DISCOVERY=off` asks no tracker.
- **A dub-named release is a last resort, decided by the file, not the name.** A release the index name reads as a
  dub (often an Asian film on a Russian tracker) is left out of the normal ranking, but when every proper release
  fails to play the daemon tries these in their own round. Many are dual-audio and still carry the original track, so
  the header probe decides: a file whose audio includes the original language plays (the remux maps that track, so a
  dub never plays over it), and one that really is only the dub is still `dubbed`. A directly-playable dual-audio file
  whose original track is not the default is remuxed so the original plays; with the remux off and the dub as the
  default, it is refused rather than played in the wrong language. In that round one listed seed is enough.
- **A known voice-over group is a dub by name.** `Eternally.Yours.S01E07.1080p.ColdFilm.mkv` says no "dub", and its
  file tags no audio language, yet ColdFilm is a Russian voice-over studio. The groups known by name (ColdFilm,
  LostFilm, HDRezka, NewStudio, Jaskier, AlexFilm, BaibaKo, Kubik v Kube, IdeaFilm, TVShows, NovaMedia, all Russian)
  are listed once, with what each is, in `find/dubGroups.ts`: a release that names one after the title reads as a dub
  into that language and goes to the dub-named round above, unless the name also says the original is there
  (`LostFilm.Rus.Eng`) or the title is made in that language. A group is added there only once it is known to be a
  voice-over or dub studio.
- **1080p by default.** The finder puts 1080p first among the well seeded releases (then 720p, 2160p, 480p: a 2160p
  rarely streams smoothly here), ahead of whether Chrome plays the file as is: the remux costs seconds, a lower
  picture costs the whole film. A lower height plays only when no 1080p delivers within the budget.
- **Which of them plays.** Once the first header has arrived, the torrents still opening get 2 more seconds, or up to
  20 seconds when the one that arrived is of a less preferred height than one still opening (a 720p while a 1080p
  still receives: the log says `waiting up to 20 s for <release> (preferred height)`). Of those whose headers
  arrived, the one that plays is, in this order: one whose swarm delivers (a download rate at or above the film's own
  bitrate, or 6 peers or more connected for a film of at most 8 Mbps: Amélie's 18.3 Mbps BDRip had 7 peers and never
  got past its first frame on this ~9 Mbps link) before one that does not; the preferred height (1080p first); when
  neither delivers, one whose delivery ratio (its rate over the film's bitrate) is at least 1.5 times the other's (the
  Russian release of Miracle in Cell No. 7, 1.5 of 6.6 Mbps with an English subtitle file, was chosen over NOMA's 2.9 of
  3.1 Mbps and stalled 97 s in 169 s; within 1.5 times, as Confessions' ArtymKo 1.9 of 6.0 against YTS 1.0 of 2.6, the
  next step decides); one whose files hold an English subtitle file; the one with more peers connected; the one the
  finder ranked higher. Its attempt says what was
  measured: `16 seeds listed; 3 peers connected, 1.7 Mbps for a 2.6 Mbps film`. The others are `skipped` ("its header
  arrived too", "still opening when ... was chosen"), and the line names the step that decided: `was chosen: it
  delivers`, `was chosen for its height`, `was chosen: 4.1x the delivery of the next`, `was chosen for its English
  subtitle file`, `was chosen for more peers`, `was chosen in the finder's order` (plain `was chosen` when no other
  header had arrived). They leave their swarms at once, and are first in line for the
  shuffle button. Every torrent that does not play gets a log line saying why, with what its swarm gave:
  `torrent: TMDB movie 693134: <release> (2770fe27) lost: no_stream after 21 s, the swarm stalled before the header
  arrived: 0.1 MB in the last 15 s (3.2 MB received, 2 peers, 0.1 Mbps in 16 s) (from torrentio)`: a torrent that
  failed names the index that listed it, since an index asked by IMDb id can list another film under it (TorrentsDB
  lists two 2013 Korean releases under the 2019 Turkish Miracle in Cell No. 7; the title-search fit would drop them,
  but it applies only to what only a title search listed), `lost: its header arrived too
  (720p listed; 4 peers connected, ...); <release> was chosen for its height`, `lost: still opening (8.1 MB received, 5 peers, 2.2 Mbps) when <release> was
  chosen`.
- **An episode TMDB numbers on across seasons.** TMDB files One Piece episode 1000 as season 21, episode 1000;
  Torrentio, and every release named `S21E109`, count it as the 109th of that season. Asked by TMDB's number,
  Torrentio lists nothing. So the query also carries the episode's place in its season's stored list (`alt`, from
  `MovieStreams.titleNames`) whenever that differs from TMDB's number, and the running number
  (`absoluteEpisode`). Torrentio is asked by the place in the season; a release or file that names its season fits
  by either number (`episodeFitOf` in `find/release.ts`), and a name with no season fits only by the running
  number: `One Piece - 1000` is the episode, `One Piece - 109` is not.
  In a first season the running number is the episode's own, so a pack whose files carry only a bare number
  (`[SubsPlease] Sousou no Frieren - 14 [1080p].mkv`) gives up episode 14's file, when exactly one file names 14.
- **What the answer says.** `attempts` holds the cloud providers' outcomes, then `Index: <name>` for each index
  (`resolved` when it listed torrents, `no_stream` when it listed none, `error`, `bot_check`, `skipped` when it was
  not asked), then `Torrent: <release>` for each torrent opened, in the finder's order. When none plays the answer is
  `no_source` with all of them; after a resolve that could not run it stays `resolve_failed` with the torrent
  attempts added.
- **An index that keeps failing is left out for a while.** The finder remembers, for this run of the daemon, how many
  plays in a row an index answered `error` (a timeout or a failure). After three it is not asked for 30 minutes: its
  attempt is `skipped` and says so, and the play does not wait for its timeout. Then it is asked again, and one more
  failure leaves it out for another 30 minutes. An index that answers, with torrents or with none, starts from zero.
  A bot check is never counted and never skipped: it stays `bot_check`.
- **The session.** `provider` is `Torrent`, `manifest_kind` `mp4`, `manifest_url` the torrent's file route
  (`/api/stream/torrent/<hash>/f/<index>`), and `session.torrent` names the info hash, the file, the release, the
  index, the seed count and whether the file is whole on disk (`ready`) or still downloading. The daemon's log line of the
  play names the index the torrent was found in and the others that list it (`playing <release> (from knaben, also
  listed by apibay)`). The pass-through refuses
  every address for it. The play is recorded with the provider `Torrent`; a torrent play does not mark the title's
  Stream side verified (a cloud `no_source` before it still marks it stale).
- **The shuffle button** moves to the next torrent the indexes listed, without asking them again, and lets go of the
  old one. A torrent session is never moved into the stream cache: its download is already on this machine.
- **Leaving the swarm.** A session lets go of its torrent when the page closes or the film ends, when it moves to
  another torrent, after two minutes without a word from the page, and when the session ends; with no other session
  on it the daemon leaves the swarm. Reopening the page takes the torrent again. Each user of a torrent gives
  back only its own hold: an ask that opens a torrent another session is playing and cannot use it (no file of
  the episode, a dub, another torrent chosen first) never takes it out of the swarm.
- **Playing again from disk.** A title whose torrent download is whole on this machine plays from disk at once, with
  no index asked and no swarm joined (no `Index:` or `Torrent:` attempt, `torrent.state` `ready`). The file is read again first: one
  that turns out to be a dub, or that Chrome cannot play, is passed over and the play goes on as if it were not there.
  A film that lives as its remux only (see [One copy on disk](#one-copy-on-disk)) is not read again: the probe kept
  beside the remux says what it holds, and its remux plays.
- **Subtitles** come from the subtitle tiers, asked in order (kept, files, embedded, service, borrow, whisper: the
  sections below describe each) until one answers anything; every tier answers only English tracks, or the torrent's one
  subtitle file that names no language. Each tier asked is an attempt `Subtitles: <tier>` (`resolved`, `no_stream`,
  `error`, or `skipped` with the reason). The film does not wait for them: see
  [Subtitles for a torrent](#subtitles-for-a-torrent). The waiting tiers share one budget of 40 seconds from the
  moment the chain starts: one that would start after it is spent is `skipped`, and one still running when it runs
  out is an `error`. The growing tiers (the embedded track, Whisper) answer at once and fill their track in the
  background, so they are never counted.
- **Finding a torrent** (`src/directStream/torrent/find/`). The finder asks the JSON indexes all at once, each by the
  title's IMDb id and within its own timeout: Torrentio, apibay, EZTV for a series, TorrentsDB, and Peerflix for a title
  made in Spanish (each can be turned off or moved with `NOTESD_TORRENT_<NAME>_URL`). YTS has no index of its own:
  Torrentio lists its releases. TorrentsDB and Peerflix are Stremio add-ons that answer in Torrentio's shape.
  TorrentsDB lists sites Torrentio does not (knaben, rargb, sktorrent, rutor); a torrent two indexes list is one
  candidate naming both. Peerflix lists Spanish releases, nearly all dubs, so for a title made in any other language it
  gets no request and has no attempt. Every index request carries notesd's `User-Agent`; a bot check is the outcome
  `bot_check`; an index that fails or times out is `error` and the others go on. A
  connection that fails at once (`fetch failed`, before any answer) is asked once more a second later, within the
  index's time, and the error names the socket's code (`fetch failed: ECONNRESET`). The daemon gives every outgoing
  connect 2.5 s per address (`src/main.ts`) where Node gives 250 ms: while a torrent downloads, this Wi-Fi's connects
  took longer, and the indexes and TMDB failed together at a play's start with `fetch failed: ETIMEDOUT, ENETUNREACH`. It leaves
  out a release that names another title, a release or file named as a program or an archive (`... 1080p WEB
  H264-FLUX.exe`, `.scr`, `.rar`: the shape of a fake, which would only use up one of the play's six tries), a trailer,
  teaser or sample (all an unreleased film has), a dub, a cinema recording (CAM, TS, TELESYNC, HDCAM) or 3D, another episode,
  fewer seeds than `NOTESD_TORRENT_MIN_SEEDS`, or a single release larger than `NOTESD_TORRENT_MAX_GB` (a season pack
  is not measured: only the episode's file is downloaded). A release with 20 seeds or more comes first, then the
  picture height (1080p, 720p, 2160p, 480p), then a release Chrome plays as is (H.264, AAC, MP4, one audio track)
  before one that needs a remux, then more seeds. For an
  episode it keeps a torrent of that episode or a pack that holds it, and picks the episode's file inside a pack
  (never a sample).
- **A title with no IMDb id.** TMDB lists none for many small films (Chasing the Moon, 2024), and a play of one used
  to end before any index was asked. Now the indexes keyed by the id (Torrentio, apibay, EZTV, TorrentsDB,
  Peerflix when it is asked) answer `no_stream`, "not asked: no IMDb id is known for this title, and this index is asked by it", with no
  request, and the indexes asked by title and the fallback sites are asked as for any title. TMDB is asked twice for
  the id when it does not answer (a timeout, a 5xx, a 429), a failure is logged
  (`could not read the IMDb id of ... from TMDB`), and an id TMDB gave is kept for the daemon's run.
- **Indexes asked by title.** Knaben, Bitsearch and torrents-csv hold no IMDb ids, so the finder asks them by name, at
  the same time as the others: a film as its title and year (`Dune 2021`), an episode as its title and `SxxEyy`
  (numbered within the season when TMDB's number runs on across seasons). Each is its own attempt (`Index: knaben`,
  `Index: bitsearch`, `Index: torrentscsv`) with its own 8 s and its own address setting (`off` never asks it), and none
  is asked for a title with no name or a film with no year. A name search lists anything whose name holds the words, so
  a release only these three list must start with the title (after a `[group]` or `www.site - ` prefix) and go straight
  on to the film's year, give or take one (an edition word such as `Extended` may sit between), or to the episode's
  season or episode marker: for Dune (2021), `Dune Part Two 2024` is left out as `other_title`, `Dune 1984` or a release
  that names no year as `other_year`, and another episode as `other_episode`. A release an index asked by IMDb id also
  lists is held only to the usual checks. A bot check, a failure or a timeout is that index's attempt and nothing more.
- **Off.** With `NOTESD_TORRENT=off` nothing above happens: no index is asked, no swarm joined, plays are exactly as
  without torrents, and a play with `provider: "torrent"` answers 503 `torrent_off`.

### Cloudflare WARP for torrents

On the office network (Wi-Fi SSID `Employee`) no torrent peer answers: the firewall lets the trackers' and
indexes' answers through and nothing from a swarm. Cloudflare WARP wraps the machine's traffic in one tunnel to
Cloudflare, so the firewall sees the tunnel and not the peers.

**The switch.** The `warp` tool (`action` `status`, `on` or `off`) and the `/warp` skill run
`claude/streaming/warp.mjs` (`node warp.mjs status|on|off`), which reads WARP with `warp-cli.exe status` and the
Wi-Fi network with `netsh.exe wlan show interfaces` on the Windows side, switches with `warp-cli connect` or
`disconnect` and waits up to 20 s until it is there. It answers `warp` (`connected`, `disconnected`, `connecting`,
`unknown`, `not_installed`), `ssid` (null with no Wi-Fi), `changed`, and `error` (`not_installed`,
`did_not_switch`: it was asked back to where it was). The owner's switch works whatever `NOTESD_STREAM_WARP` says;
the chat bar has the tool too. A switch drops every open connection of the machine for a second or two.

**A torrent play that found no peer at all.** When every torrent a play tried ended at "no file list from the
swarm in time" (a torrent that answered with a dub, the wrong files or too little of the file means peers are
reached, and WARP is no help), on SSID `Employee` with WARP off, the daemon switches WARP on, forgets that film's or
episode's swarm failures so the same torrents are tried again, and asks once more (`torrentThroughWarp`). When that
plays, WARP stays on and the answer says so in an attempt `WARP`:

> WARP: no torrent peer answered on the office network (Employee), so Cloudflare WARP was turned on and the
> torrents asked again. WARP stays on.

When it does not, WARP is put back off and the attempt says that too. Two torrent asks at once (two titles, or
one while another is still asked) hold WARP together (`WarpHolds`): it is switched on once, and put back off only
when the last of them lets go and none played through it (`WARP stays on while another torrent play asks through
it`). `/warp off` turns it off when the owner is done. With `TORRENT_WARP_AUTO` false the same case only adds a hint ("turning WARP on (/warp on) may reach them")
and switches nothing.

**A torrent download that found no peer at all.** A [download you asked for](#downloading-a-title) gets the same
one round (`src/directStream/downloads/warp.ts`): on SSID `Employee` with WARP off, a torrent step whose every
torrent sent no file list switches WARP on and asks the torrents once more. When that finds one, the download
holds WARP while its torrent is in the swarm and lets go when it is done, paused, failed or cancelled; when it
does not, WARP is put back at once and the download goes on to its next source (a torrent asked for by hand fails
`no_peers_here`). Downloads and plays share the stream service's one `WarpHolds`, so WARP is switched on once and
goes back off only when the last holder lets go; a download that lets go while a torrent plays on screen leaves
WARP on, as a play does. A download never reaches the switch itself, only that hold. A daemon stop leaves WARP as
it is.

Never for a cloud stream or a cloud download, never on another network, and never when WARP is already on by the owner's hand: a
WARP this daemon did not switch on is never switched off by it. `NOTESD_STREAM_WARP=off`
(every `verify.sh` daemon) builds none of it.

**Measured** on kosan_baruu, 2026-11-20 (where peers answer without WARP, so this shows that the tunnel carries
BitTorrent, not yet that it gets past the office firewall). Four well seeded swarms from the Trending list,
40 s each, WARP off and on in alternating order, TCP only as the engine runs:

| Swarm | Off: MB, first peer, file list, peers | On: MB, first peer, file list, peers |
| --- | --- | --- |
| Spider-Man Brand New Day 2026 | 10.7, 3.8 s, 5.1 s, 3 | 4.8, 7.0 s, 7.7 s, 10 |
| Obsession 2026 | 11.2, 1.9 s, 2.8 s, 5 | 2.5, 9.9 s, 11.1 s, 10 |
| Primetime 2026 | 0.6, 27.8 s, 29.5 s, 3 | 10.5, 3.1 s, 4.4 s, 7 |
| Backrooms 2026 | 3.4, 2.5 s, 3.8 s, 5 | 27.8, 2.5 s, 3.3 s, 16 |

Every swarm sent its file list through WARP within 12 s, with more peers connected (7 to 16 against 3 to 5);
25.9 MB in all without it, 45.6 MB with it. The BEP 15 scrape works through the tunnel: 16 trackers answered for all
four hashes with WARP on, 15 with it off, with the same seeder counts. The rates are low both ways because a
torrent soak shared the line; the comparison, not the speed, is the result.

### The soak screen

A torrent soak asks this machine for one torrent play after another, for hours: it finds out which titles a torrent
plays here, puts them on the Stream side and fills the play log. Played on the screen, every soak title would replace
what you are watching. A play that carries `screen: "soak"` (`POST /api/stream/play`; no tool takes it, the soak
driver speaks HTTP) plays on the soak screen instead: the same player page, in a Chrome nobody sees.

**The second Chrome.** notesd starts a second Chrome itself, with its own profile
(`%LOCALAPPDATA%\notesd-soak-chrome`) and DevTools port 9334, through the same `cdp.ps1` (`-ProfileName`, `-Port`,
`-Soak`). It is started with no window at all (`--no-startup-window`: a Chrome started with a window takes the
foreground). Every soak tab is a background window of its own, opened beside the screen (to the right of every
monitor) and put back there on every soak call, since Windows may move a window that is off every monitor. It is muted
(`--mute-audio`), it may start a film without a click (`--autoplay-policy=no-user-gesture-required`), and Chrome's
background throttling is off (`--disable-background-timer-throttling`, `--disable-renderer-backgrounding`,
`--disable-backgrounding-occluded-windows`, `--disable-background-media-suspend`, native occlusion off), so a window
nobody sees still plays at full speed and its first frame and stalls mean what they mean on screen.
`claude/streaming/direct/cli.mjs open <url> --screen soak` navigates its tab and nothing else: no window is shown,
focused or made full screen, and the streaming Chrome gets no command. `cdp.ps1 -Soak` refuses `-Show`, a window state,
the tab-closing options, the streaming Chrome's profile and its port.

**Only a torrent.** A soak play names the torrent (`provider: "torrent"`) or a magnet; anything else is 400
`invalid_body`. Its page opens on a queue of its own, so it never waits behind the streaming Chrome's resolves and they
never wait behind it.

**What a soak play does not write.** Its page's reports never make it the stream on screen: `GET /api/movies/player`
keeps your stream, and your play's row in the play log is never ended `replaced`. A soak play being started is not in
`starting` and does not make the daemon `busy`, so a restart, the canary and the import never wait on the soak. It
writes no `movie_plays` row, no play event and no watch state, never pauses a download and never fetches the next
episode. It does record the title's `torrent` channel once its page first plays, so the title is listed on the Stream
side: that is what the soak is for. One soak session at a time: a new soak play lets go of the last one's torrent and
ends its row `replaced`. The soak page's address ends `?screen=soak`, and it says so when it asks to be carried on: a
soak session the daemon lost in a restart is never carried on (403 `unknown_session`), so it never comes back as a
play on screen; the driver asks for its next title. Nor does a soak page move to another episode (404 `no_episode`).

**You go first.** A soak session's subtitle borrow (a cloud provider's English subtitle, which needs a resolve in the
streaming Chrome) waits behind every resolve or open you asked for, and is skipped while a stream is on screen or one of
your plays is being started.

**WARP does not move under your stream.** On the office network (SSID `Employee`) a torrent ask whose every torrent sent
no file list switches WARP on (see [Cloudflare WARP for torrents](#cloudflare-warp-for-torrents)), and every switch
drops the machine's connections for a second or two. While a stream is on screen or a play is being started, a soak ask
does not switch it: it answers 409 `soak_held` with reason `warp_frozen`. With nothing on screen it switches as any
torrent play does, and a WARP switched on for a soak ask is put back off only once nothing is on screen or being
started.

**The soak yields the line.** The player page on screen sends how many seconds it has buffered (`buffer_s`) with each
position report. While it reported a stall in the last 30 s, or under 10 s buffered while playing in its last report, a soak ask answers
409 `soak_held` with reason `screen_pressure` and starts nothing, and a soak session already playing is ended at once:
its torrent let go, its row ended `yielded`, and the session cannot be carried on. A held ask writes no play log row and
no channel failure: it says nothing about the title.

**The play log.** A soak play's row has `soak` set. A soak ask during which a stream was on screen or a play was being
started, at any moment, also has `shared_line` set: the line was shared, so its time to the first frame and its stalls
say nothing about the torrent. The [stream health](#stream-health) view leaves `shared_line` rows out of its figures and
its could-not-be-played list and says how many it left out.

**The driver.** The owner's soak driver (`soak.py`, kept outside the repository with the soak's own files) sends
`screen: "soak"` with every ask. On 409 `soak_held` it waits, 30 s for `screen_pressure` and 120 s for `warp_frozen`,
doubled for every hold in a row and at most 10 minutes a wait, then asks for the same title again: a held ask is no row
in its log and does not move its count. A daemon that answers 503 `soak_off`, or 400 `invalid_body` naming `screen`
(one older than the soak screen), stops it with a line in its status file; it never falls back to a play on screen.
`python3 soak.py --self-test` proves this against a fake daemon.

**Measured** on 2026-12-15: the risk is that Chrome throttles a window nobody sees, so the soak player would stall and
make a good torrent look bad. `cli.mjs soak-proof --seconds 60` played a local clip (no torrent, no network: only the
window is under test) in the soak Chrome's off-screen window and played 62.231 s of media in 62.51 s of wall time,
99.6 % (it passes at 95 %), with 0 dropped frames and 3 stalls, one `waiting` at each of the clip's 3 loop restarts.
The window was 1280 by 720 at x 3440, beside a screen 1440 wide: off-screen, not minimized, not focused, and `visible`
to the page. This is a throttling proof, not a torrent comparison: a soak-screen play and an on-screen play of the same
torrent were not compared. The record is `.workflows/plan/soak-screen/phase-1-proof.json`.

**Off.** `NOTESD_SOAK_SCREEN=off` answers every soak play 503 `soak_off` and starts nothing; a play without `screen`
is the same either way.

### The player page on a torrent

![A torrent session: the magnet, 23 peers and 3.2 MB/s beside the title; on the timeline, white is watched, thick grey is on disk, thin is not downloaded yet](img/streaming/player-torrent.png)

- **Beside the title** a magnet icon, the peers and the download speed (`7 peers`, `2.0 MB/s`), read
  from `GET /api/stream/torrent/<info hash>` every 2 s while the file downloads. Its tooltip names
  the release and how much of the file is on disk. Once the whole file is on disk the magnet becomes
  a drive and the numbers go.
- **The timeline's thick grey bar** is what the browser holds and what is on disk
  (`GET /api/stream/torrent/<info hash>/map`, read with the status), put on the film's own clock,
  so it grows as pieces arrive, paused or not.
- **The page stops asking** once the download is complete or failed, and asks nothing while its tab
  is hidden (it asks again as soon as the tab shows). These are reads: the position reports are those
  of any play, and a paused page's `beat` still writes nothing.
- **A seek past what is on disk waits.** A spinner and `Fetching this part from peers` show over the
  picture until the pieces arrive (the file route fetches the pieces of the asked range first) and
  the film plays on. The page's log says `waiting for the torrent at 200 s`.

  ![A seek past what is on disk: the spinner and "Fetching this part from peers"](img/streaming/player-fetching.png)

- **A torrent that keeps stalling moves.** A torrent that buffers now and then is still filling, so
  its `stalled at` lines only go to the stream evidence log. Four stalls within two minutes, and the
  page asks the daemon by itself; the daemon moves the play only while the swarm delivers less than the
  film's bitrate and the file is not whole on disk
  ([A play that moves by itself](#a-play-that-moves-by-itself)). In the audit of 2026-11-20, 94 of
  the stall lines over 35 sessions were torrents', with two moves in all. The shuffle button,
  `Another torrent (S)`, moves to the next torrent (first the ones whose headers also arrived at the
  start), and the line over the picture names its release.
- **No pause cache.** A pause asks for no stream cache: the download is already on this machine.
- `window.notesdStream.torrent` holds `infoHash`, `name`, `index`, `seeds`, `state`, `peers`,
  `downKbps` (kilobits per second), `progress` (0 to 1) and `fetching`; `cachedRanges` holds the
  stretches on disk, in seconds. The log says `from torrent <hash start> <release> (<state>)` when
  the page opens it and `torrent <hash start> on disk` when the download completes.

### The remux for files Chrome cannot play

A torrent's file is often an MKV, or carries AC3, E-AC3 or DTS sound, or HEVC video, none of which Chrome plays as a
plain file. When the probe says the file is not one Chrome plays as is, the session plays an ffmpeg remux of it:

- **One ffmpeg per file.** It reads the file through the daemon's own file route while the torrent downloads (a read
  waits for its pieces, and the download follows ffmpeg from the start of the film), or straight from disk once the
  download is whole.
- **Video copied, sound converted.** The video is never re-encoded (HEVC is tagged `hvc1`). The audio track in the
  title's original language (else the first) becomes AAC stereo; other audio tracks and embedded subtitles are left out.
- **An HLS playlist that grows.** `index.m3u8`, `init.mp4` and fMP4 segments of about 6 s go to
  `<NOTESD_TORRENT_DIR>/<info hash>/notesd-remux/<file index>/`, served by
  `GET /api/stream/torrent/<hash>/hls/<index>/<file>`. The playlist grows a segment at a time and is closed with
  `EXT-X-ENDLIST` only once ffmpeg has read the whole file and exited cleanly (`done.json`): ffmpeg closes a playlist
  even when its input dies, so that mark alone decides.
- **On the page.** The session's `manifest_kind` is `hls` and its `manifest_url` carries `remux=1` and `total_s` (the
  film's length from the probe). The player starts at the resume position or at 0, never at a live edge; its timeline
  is the whole film; a seek past what is remuxed waits there until the remux reaches it. The torrent's map
  (`GET /api/stream/torrent/<hash>/map`) answers the remuxed stretch, so the grey bar shows how far the remux is.
- **When it is not played.** The play starts once the first segment is written. ffmpeg that writes none in time is
  read against what the swarm sent while it waited: under two segments of the film (8 MiB when its bitrate is not
  known) the swarm starved it, and the torrent is `no_stream` ("the swarm sent too little for the remux's first
  segment"), like a probe that stalled; with the bytes there it is `unplayable`. Either detail says how many MB came in
  and the swarm's peers and rate (`remuxTimeoutOutcome` in `src/directStream/torrent/source/delivery.ts`). ffmpeg that stops
  with an error first makes the torrent `unplayable` with the reason. Either way the next one is tried. Video other
  than H.264, HEVC, AV1 or VP9 (MPEG-2, VC-1, MPEG-4 Part 2) is `unplayable` without running ffmpeg.
- **Stopping and replaying.** A session that lets go of its torrent stops its ffmpeg, and the half-made remux is
  deleted once ffmpeg has exited; it starts over the next time. A finished remux stays with the download and plays again from disk with no ffmpeg; it goes when the
  download is cleared. What the probe read of the file (its streams, its length, its subtitle tracks) is kept beside
  it as `probe.json`.
- **HEVC** plays where the streaming Chrome decodes it. Where it cannot, the page stops with `mediaError ...` in its
  log, and the shuffle button (S) moves to the next torrent.
- `NOTESD_TORRENT_REMUX=off` makes such a file `unplayable` again; `NOTESD_FFMPEG_BIN` names the ffmpeg.

#### One copy on disk

A finished remux is a second copy of the film beside the file it was made from: on 2026-11-20 the torrent folder
held 41 GB, about 6 GB of it remuxes next to their originals. So once a file's remux is whole and the torrent's file
is whole too, the original is deleted and the remux is the film's one copy (`remuxOnly.ts`).

- **Whole.** `done.json` is there (ffmpeg read the whole file and exited cleanly), the playlist is closed, `init.mp4`
  and every segment it names are on disk, and the segments cover the film's length to within two segments (or 0.5%
  of a long film).
- **Nothing else needs the original.** The remux holds no subtitle stream, so when the file has an English text track
  the embedded tier would show, its cue feed must be complete first; until then the original stays. Everything else
  works from the remux: a replay from disk plays it with the probe kept beside it, and the audio cuts of Whisper, Wyzie
  Synced and `/sync-subtitle` read its own segments over the daemon's route, through the same segment reader as a cloud
  stream ([What the film's sound is read from](#what-the-films-sound-is-read-from); ffmpeg on the playlist alone seeks
  nowhere in fMP4 and reads the film's start for a stretch past its end). The OpenSubtitles hash of the file can no
  longer be made. A replay from disk knows no IMDb id either: with no kept subtitle it asks Wyzie by the TMDB id,
  and the OpenSubtitles add-on is not asked.
- **When.** Never while the torrent is in the swarm or being opened (a session playing it, the next episode of a pack
  fetched ahead): the original goes when the torrent leaves the swarm. A remux that becomes whole while nothing holds
  the torrent (a replay from disk, remuxed from the file on disk) frees its original at once. At start, every
  original already standing beside a whole remux in a torrent nothing uses is freed, and the six-hourly clearing looks
  again before it weighs the budget; one kept back at start is named in the log with the reason (`kept the original of <name> beside its remux: its English subtitle track (stream 2) is not
  extracted to the end yet, ...`). A remux made before `probe.json` was kept is read once with ffprobe from the
  original, and its probe is kept then.
- **The record.** The file's entry in its `stream_torrents` row is marked `remuxed`, so the state survives a restart.
  The torrent is no longer seeded for that file and never fetches it again: a later use of the torrent (a page
  reloaded while the pack downloads another episode) leaves it unselected, and what an edge piece of a neighbouring
  episode writes at its path is deleted when the torrent leaves the swarm. The file route answers 410 `remuxed`. Should
  the remux itself go missing, the download starts over on the next play.
- **Seek previews.** The sheets made from the original stay valid when it is deleted: they are kept
  per file index in `notesd-previews/`, not inside the remux, and stand for the same film. A film that
  already lives as its remux gets its sheets from the remux's segments.
- Each original deleted is one log line with its size: `torrent: deleted the original of <name> (<file>, 4.2 GB): its
  whole remux plays in its place, one copy on disk`. With `NOTESD_TORRENT_REMUX=off` no original is deleted, and a film
  that already lives as its remux does not play from disk.

### Subtitles for a torrent

A torrent session gets its English subtitle from the first of these that has one. The play
answer's `attempts` list each one asked as `Subtitles: <tier>`. The release's own subtitle (a file
of the torrent, the text track inside its video) is in step by construction and outranks anything
from outside it (a subtitle service's file, a borrowed one, Wyzie Synced's re-timing of one, a
Whisper transcript); only a file `/sync-subtitle` checked against the audio outranks the release's.

Every subtitle file read from bytes (the torrent's, a service's, Wyzie's) is read as UTF-8 when it is valid UTF-8,
else as Windows-1252, and then each line that shows UTF-8 read as Windows-1252 (`Â` before a non-breaking space,
`â€™` for an apostrophe, `Ã©` for `é`) is read back to its UTF-8 (`repairMojibake` in
`src/directStream/torrent/subtitles/disk.ts`). A subtitle service's file often comes double-encoded so; Blue Skies'
showed `Â (dealersÂ chattingÂ indistinctly)`. A line that does not read back is kept as it is, so right text is never
touched.

1. **Kept.** What an earlier play of the same torrent chose, from
   `<NOTESD_TORRENT_DIR>/<info hash>/.notesd-subs/`. A kept file of the release, or a checked one,
   ends the search: a replay from disk asks nothing else. A kept file from outside the release is
   shown at once, but the torrent's own file and its embedded track are still looked for, and
   either takes its place. No service is asked again.
2. **A file in the torrent.** Releases often carry `Film.en.srt`, `Film.eng.srt`, `English.srt`
   or `Subs/<film>/2_English.srt` beside the video. Those files are downloaded with the video (on
   a replay from disk, the download's record names them). A plain English file comes before an
   SDH one, SubRip before WebVTT before ASS/SSA (converted with ffmpeg), and a `forced` file is
   never used, nor a signs-and-songs one (`sign`, `signs`, `song` or `songs` in its name, outside the video's own
   name, and not `full` or `dialogue`): it holds the on-screen text and the lyrics, never the dialogue. With no English file, the torrent's one subtitle file is used when its name gives
   no language; the player shows it like an English one. A file already on disk answers at once.
   One still downloading holds nothing back: the tiers after it are asked meanwhile, and when the
   file arrives (within 5 minutes, while the session holds the torrent) it takes the place of
   what they answered, the session's `subtitle_rev` goes up, and it becomes the torrent's kept
   choice. Its attempt then says `skipped` ("not here yet"), and the daemon log says
   `the release's own subtitle of <hash start> arrived ...`.
3. **The subtitle service** (`NOTESD_TORRENT_SUBTITLE_URL`, Stremio's OpenSubtitles add-on). It is
   asked first by the video's OpenSubtitles hash (its size and its first and last 64 KiB, read
   from the torrent ahead of the rest), so the lines match this exact file. If that fails, it is
   asked by the title's IMDb id, and the English file whose name shares the most words with the
   release is taken; it is labelled "English (matched by title)". With `WYZIE_API_KEY` set, Wyzie
   Subs is asked before the add-on (by the IMDb id, else the TMDB id, for at most 12 s; machine translations are
   left out) and its file is labelled "English (Wyzie)"; when Wyzie has nothing or fails, the
   add-on is asked as above. Without an IMDb id (a title TMDB lists none for, and every replay
   from disk) the add-on is not asked.
4. **A cloud provider.** The title is resolved out of sight, as an episode's story does,
   and that provider's English subtitle is kept as `borrow.vtt`, labelled with the provider. It
   asks nothing (`no_stream`) when the torrent was the fall-through after the cloud providers
   answered `no_source`, and is `skipped` when Whisper is on and the title's original language is
   English: Whisper transcribes that audio in step, and a borrowed file may not be. Its failure
   never stops the play.

**The film starts before the search ends.** The play waits for the chain for 1.5 s
(`NOTESD_TORRENT_SUBTITLE_WAIT_MS`), which is enough for a kept file. After that the session is
answered and the page opens with no subtitle yet: the play's `attempts` hold `Subtitles: pending`
in place of the tiers, and the chain goes on behind the film. When it ends, the track is put on
the session and its `subtitle_rev` goes up; the open page reads that number in the answer to its
position reports (every 5 s), reads the session again and shows the subtitle, as it does for a
synced one. The tiers' attempts then take the place of `Subtitles: pending` in the session (a
snapshot of it lists them), and the daemon log says
`subtitles of <hash start> arrived behind the play, 21.9 s after the search began (...)`. On
2026-11-17 a film waited 22 s for this search before its first frame.

Behind the play the blocking tiers (kept, service, borrow) still share 40 s: one that would start
later is `skipped`, and the film goes on without a subtitle.

A subtitle matched by title or borrowed from a provider may be cut for another release, so its
lines can come early or late. With a Wyzie key it is re-timed behind the play (see
[Wyzie Synced](#wyzie-synced-a-subtitle-re-timed-to-the-audio)). Without one, the player's G and H
keys move the lines 50 ms at a time, and the delay is kept for the title (see
[The player](#the-player)).

A torrent whose files hold an English subtitle file is preferred when the torrents opened side by
side deliver alike (neither delivers and neither reaches 1.5 times the other's share of its bitrate) (see [Playing from a torrent](#playing-from-a-torrent), "Which of them plays").

Each kept file is served by `GET /api/stream/torrent/<hash>/sub/<name>`.

### Wyzie Synced: a subtitle re-timed to the audio

A subtitle from outside the stream is timed for some release, often not the one that plays. With
`WYZIE_API_KEY` set (a Wyzie Pro key), such a subtitle is re-timed against the film's own audio
after the play has started:

- **Which subtitles.** A torrent session's subtitle from the subtitle service or from a cloud
  provider (tiers 3 and 4, also when a replay answers it from the kept file), and a cloud
  session's outside subtitle (see [A stream with no English subtitle](#a-stream-with-no-english-subtitle)).
  A file of the torrent, the track inside its video file and a Whisper track are already in step
  and are never synced.
- **How.** ffmpeg cuts the audio from the start of the film in stretches of five minutes: from the
  torrent's own file route, which waits for bytes not downloaded yet, or from the cloud stream (this
  machine's cache of it when the session plays from the cache, else the provider's manifest with
  the headers the resolve captured). A provider's HLS stream is read segment by segment by the daemon
  itself (`src/directStream/hlsCut.ts`), since ffmpeg alone cannot read most of them: see
  [What the film's sound is read from](#what-the-films-sound-is-read-from). Silero VAD (`claude/streaming/torrent/vad.py`, run with
  Whisper's Python; no model is downloaded) finds where people talk, and those stretches of speech,
  never the audio, go to Wyzie (`POST /sync`), which tries its top five English subtitles of the
  title and answers the one that fits best, moved and stretched to fit.
- **How much of the film.** The first 30 minutes, then the first 60, then the whole film, each only
  when the one before did not line up (Wyzie's 422); a film shorter than 30 minutes goes straight
  to the whole of it. Any other failure ends the job. A stretch with under
  120 s of speech is not sent to Wyzie.
- **The synced file replaces the old one.** It is kept as the chosen subtitle (a torrent's
  `synced-<file index>.vtt`, a title's `synced.vtt`), named **English (Wyzie, synced)**, and the
  session's `subtitle_rev` goes up. The open player page reads that number in the answer to its
  position reports (every 5 s), reads the session again and loads the new file: the film, its
  position and whether subtitles are on stay as they are. The line over the picture says
  `Subtitles synced`, and the G/H delay kept for the title goes back to 0, since it was set
  against the old timing. A session that shows the release's own subtitle or a checked one by
  then keeps it: the synced file never takes the place of either, on screen or as the kept choice,
  and a job whose sessions all show such a subtitle stops before it asks Wyzie.
- **Once.** One sync per torrent file (or per title, for a cloud stream) on this machine. Its
  outcome is kept beside the subtitle (`synced-<file index>.json`, `synced.json`: the offset, the
  frame-rate fix, the confidence, never an address; a failed cut's reason is ffmpeg's last error
  line, never its command line, with no address query, header or key). After a success, or after Wyzie said no
  subtitle lines up, a replay asks nothing and plays what is kept. A failure that may pass (no
  answer, the key's limit, a cut that failed) is tried again by the next play, and so is any
  failure an older version of the outcome file recorded (`v` below 2). A job stops when the
  session lets go of the film and starts over with the next play. A subtitle `/sync-subtitle`
  checks while Wyzie answers stays, and the synced file is not kept.
- **In step already.** When the subtitle shown is Wyzie's own file and Wyzie moved it by less than
  0.6 s with no frame-rate fix (the threshold `/sync-subtitle` calls in step), no synced file is
  written: the subtitle stays as it was, and the outcome is `done` with `in_sync: true`, so it is
  not asked again. A borrowed or add-on file is replaced whatever the offset, since Wyzie's
  answer may be another subtitle.
- **Cost.** 60 requests of the key per successful sync; a refused or failed one is free.
- **Limits.** Without Whisper's Python (`scripts/install.sh` installs it; the Whisper tier itself
  may be off) nothing is synced and the daemon log says so. A cloud stream's audio is downloaded a
  second time for the cut, at the provider's speed. `NOTESD_TORRENT_WYZIE_SYNC=off` turns the whole
  thing off. Neither the key nor a download token is ever logged or kept.

### `/sync-subtitle`: a subtitle checked against the film's audio

A subtitle from outside the stream is picked by its name, and Wyzie Synced trusts a service's
answer. Neither looks at what the subtitle says. `/sync-subtitle` does: it hears the film and reads
the subtitle beside it. It is a Claude Code skill (`claude/skills/sync-subtitle`) over one tool,
`direct_stream_sync_subtitle`, for every kind of direct stream.

```text
/sync-subtitle                                   the stream on screen
/sync-subtitle M-NT38                            a film, or one episode, by its movie id
/sync-subtitle dune 2021
/sync-subtitle http://localhost:7317/stream/<session id>
/sync-subtitle 12:37                             the stream on screen, heard first where people talk
/sync-subtitle M-NT38 12:37-14:00                a range of up to three minutes
```

- **Live and idle.** With a stream of the title on screen, the audio is that stream's and the fix is
  put on its session: `subtitle_rev` goes up and the open page loads it on its next position report,
  without touching the film, and sets the G/H delay kept for the title back to 0. With none, this machine's finished torrent download of the title is
  checked, else a cloud source resolved out of sight as the dialogue reader does, and the fix is kept
  for the next play.
- **Which one, and when nothing is checked.** Idle, `source: "torrent"` or `"cloud"` (a codename in
  the request) says which to check. A series named without an episode, with none of its episodes on
  screen, answers `needs_episode`; no title and nothing on screen answers `nothing_playing`.
- **Hearing.** ffmpeg cuts a minute of audio at six places spread over the film (2%, 20%, 40%, 60%,
  80% and 93% of its length; five more between them when fewer than 30 lines were heard), and the
  daemon's Whisper worker writes down what is said in each with its times. A window whose
  bytes are not there (a torrent not downloaded that far) is passed over and named in the answer.
- **A hint is heard first.** A time in the request (`at`: `12:37`, `1:02:10`, or a range) names a
  place where people talk: a minute from ten seconds before it, or the range as asked, a minute to
  three. With no time and a stream on screen, the hint is the minute around where its player is,
  30 s behind and 30 s ahead (the position the page last reported). When 8 lines or more are said in
  the hinted stretch, only the first and the last of the six places are heard beside it. Those three
  settle the check only when three lines or more were heard in each of two stretches at least four minutes apart (a drift
  shows over a distance only) and the subtitle shown is right, in step or after its own re-timing.
  Anything else (a quiet hint, a wrong or scattered subtitle, a film of unknown length) goes on to
  the usual places, less any the hint already covers, so a candidate is never judged on the short
  round. `heard.hint` says what the hint gave and whether it was `enough`.
- **Text.** Each heard line of four words or more is looked for anywhere in the subtitle, against
  every run of one to four cues, by the longest run of words they share in order. With half the
  lines found the subtitle is of this film (`correct`); with a fifth or fewer it is not (`wrong`). On
  2026-11-18 the right file of an episode held 94% of 82 heard lines and the Pilot's file 6%.
- **A film not in English.** Whisper translates what it hears, and a translation's wording is not the
  subtitle's: the right file of The Raid held 13% of the heard lines, and another film's file as
  many, so by words every subtitle of such a film was `wrong` or `unsure` and none could be fixed.
  Where the words do not settle it, the lines' starts do (`onsetFit` in `match.ts`): a cue of the
  film's own subtitle starts where somebody starts to speak, as a heard line does. Any subtitle
  lines up with a third to half of the lines at some offset by chance, so what counts is how far
  the best offset stands out: 60% of the heard lines (of any length) must start within 0.6 s of a
  cue at one offset, and that offset must hold 10 lines, and 15% of all lines, more than the best
  offset anywhere else within 90 s. With fewer than 20 heard lines the starts are not read at all. Measured on seven streams against seventeen subtitle files
  (2026-11-20, words blanked): 9 of 12 right files were found, at the offsets the words gave for the
  English ones (a South Park file 33 s early among them), and none of 107 wrong pairings. Such a
  judgement says `matched_by: onsets` with its counts. A file cut for another edit and one that
  drifts (another frame rate) have no one offset and stay `wrong` or `unsure`. Never for a film
  heard in English.
- **Timing.** Each line found is an anchor: the cue's start beside the moment it was heard. The
  anchors give one shift (their median offset), or a shift and a stretch when the offset grows over
  the film (a 25 fps file on a 23.976 fps film). `in_step`: within 0.6 s at the start and the end,
  with 70% of the anchors agreeing. `off`: one such fix puts 70% of them right. `scattered`: no
  single fix does, so the file was cut for another edit. `by_place` gives the offset at each place
  heard: one number everywhere is a plain shift, a climb a stretch, steps another cut; every file
  stepping at the same place points at the stream, not the subtitles.
- **What it does about it.** Right and in step: nothing (`ok`). Right text, `off`: the same file is
  re-timed (`retimed`) and judged again. Wrong, missing or `scattered`: Wyzie's list (up to eight
  files) and the OpenSubtitles add-on's (up to five) are tried one by one, each judged the same way;
  the first right and in step as it is wins, and one that had to be re-timed is kept only when none
  of the next three is right as it is (`replaced`). **Nothing is changed unless a subtitle passed
  both checks**: `none_fits`, `unsure` (too little matched; a growing track cannot be read as a
  file) and `unheard` leave the player as it was.
- **Where the choice is kept.** A torrent's as `checked-<file index>-<tag>.vtt` in its
  `.notesd-subs`, its chosen track, so the `kept` tier answers it on the next play. A cloud title's
  as `checked-<tag>.vtt` in its `stream-subs` folder; when it stands in for the provider's own
  English track, `chosen.json` names that provider (`replaces`), and a session of that provider
  shows the checked file and leaves the provider's English track out. Both are named
  **English (checked)**, and neither is synced again: a Wyzie Synced job still running for the film
  is stopped before the choice is written.
- **Time and cost.** About 40 s for a 43-minute episode on disk (Whisper `small` on 8 threads), about
  half of that when a hint was enough (three minutes heard in place of six); a
  cloud stream's audio is fetched at the provider's speed. The tool answers `pending` after 45 s and
  the same call again joins the check. A check asks Wyzie's search once and reads a file per
  candidate; it never calls `/sync`, so it costs none of the key's sync requests.
- **Limits.** It needs Whisper's Python (`scripts/install.sh`); without it the tool answers
  `subtitle_check_off`. Idle, a torrent is checked only from a finished download (`no_audio`
  otherwise); one that lives as its remux only is heard from the remux's segments. A checked cloud file was judged against one provider's cut; another provider of the
  same title may run differently, and is checked on its own when asked.

#### What the film's sound is read from

Wyzie Synced and `/sync-subtitle` both cut stretches of the film's audio with ffmpeg. A torrent's
file and this machine's stream cache are read as they are. A cloud provider's stream is not that
simple: in the subtitle soak of 2026-11-20 ffmpeg could read the sound of 2 of 12 cloud streams.
Read from the segments, 11 of the same 12 were heard.

| What the stream host does | What ffmpeg alone made of it | Seen on |
| --- | --- | --- |
| Wraps every MPEG-TS segment in a small PNG | "Stream map matches no streams": no cut at all | VidNest, HyperLink |
| Fragmented MP4 named `.jpg`, `.css`, `.pdf`, the sound in a playlist of its own | The first five minutes, then nothing after any seek; a cut past the end came back with the film's first minute | VidNest |
| Answers the same playlist 200, 502 and 403 within seconds | Whatever the one try got | VidRock |

So `/sync-subtitle` answered `unheard`, and Wyzie Synced failed. Three of those failures read "only
93 s of speech in the film", which is kept as final and never tried again.

For an HLS source the daemon now fetches the segments itself (`withHlsSegments` in `hlsCut.ts`, `hlsStretch` in
`picture.ts`), with the headers the resolve captured, and hands them to ffmpeg on stdin:

- **Which playlist.** The stream's own audio playlist when the master names one
  (`#EXT-X-MEDIA:TYPE=AUDIO` with a `URI`), else the rendition with the lowest bandwidth: every
  rendition carries the same sound.
- **Which bytes.** MPEG-TS segments are cut at their sync byte, which drops a picture wrapped
  around them. Fragmented MP4 is sent behind its `#EXT-X-MAP` part.
- **To the second.** The playlist says where each segment begins, so ffmpeg skips from the first
  segment's start to the second asked for. The times the check hears lines at are the film's.
- **The end of the film** is where the playlist ends: a stretch past it is empty, and nothing wraps.
- **A host that falters.** Each playlist and segment is asked for up to five times, the pause
  growing from 1 s (the host HyperLink and VidRock share refused one request in four). A
  stretch still incomplete is a failed cut, never a short one, so it is not taken for the film's
  end: the check passes that window over, and the sync is tried again by the next play.
- **Not read this way:** an encrypted stream and one addressed by byte ranges. Those, and a source
  that is not HLS, go to ffmpeg alone as before.

**Another episode's file is ranked last.** Wyzie's list for an episode sometimes holds a file of its
neighbour: on 2026-11-18 the list for American Horror Story S01E02 held
`American.Horror.Story.S01E01.720p.BluRay.x264-DEMAND`, which won the ranking on "BluRay" and showed
the Pilot's lines until Wyzie Synced replaced it three minutes in. An entry whose names name an
episode, none of them the one asked for, now goes last (`namesOtherEpisode` in `wyzie.ts`); a season
pack's `S01EAll` and a name with no episode in it say nothing.

### The subtitle track inside the file

When the torrent holds no subtitle file, the video file's own English text track is used: SubRip,
ASS/SSA, mov_text or WebVTT, chosen by language (`eng`, `en`, or a title that says English), a full track before an SDH one,
SubRip before ASS. A forced track (only the lines spoken in another language) is used only when it
is the file's one English text track. A signs-and-songs track (its title says `Signs`, `Songs` or
`Signs & Songs`, and not `Full` or `Dialogue`, as anime releases name them) is never used, not even
alone: it holds the on-screen text and the lyrics, never the dialogue, so with no other track the
subtitle service is asked. A typeset ASS track also draws shapes behind its translated signs
(`{\p1}m 385.98 0 l 4.55 64.75 ...`, one event per frame), and ffmpeg's conversion keeps their
coordinates as text: a cue that is only such a drawing is never shown (`assDrawing.ts`; a cue feed
kept from an earlier play is read without them, and a converted `.ass` file is kept without them).
The conversion also leaves in every brace block that does not start with a backslash, and in ASS
nothing between braces is shown: a translator's note, and a release's honorifics switch
(`{*}Mr. Ijichi{*Ijichi-san}, question.`). Those blocks are taken out of the text the same way.
A typeset sign is also animated one letter at a time, each letter an event with its own position,
and the conversion drops every position, so the player stacked hundreds of letters into one
column (Jujutsu Kaisen S01E14 at 3:35). A cue of at most one visible character (invisible marks
such as U+200E not counted) is such a letter and is never shown, in a cue feed and a converted `.ass` file (`isTypesetLetter`,
`src/directStream/torrent/subtitles/assDrawing.ts`) and in a feed kept from an earlier play. Measured over
this machine's 105 stored feeds on 2026-12-17: no line of dialogue was one character.
Picture tracks (PGS, VobSub, DVB) are never turned into text:
the daemon log says `no English text subtitle track in <hash> (...)`, and the next tier, the
subtitle service, is asked.

- **It grows as the film downloads.** Subtitle packets are spread through the whole file, so ffmpeg
  can give the cues only as far as the torrent has downloaded. It reads the file from its start
  through the daemon's own file route, which waits for each piece, and every cue it writes goes into
  a cue feed: `GET /api/stream/torrent/<hash>/cues/embedded-<file index>-<stream index>`. The session's subtitle
  carries `growing: true`; the page starts the track empty and reads the feed again every 4 seconds
  from where it stopped, until the feed is `complete`.
- **A seek past what is extracted shows no line** until the extraction gets there. The extraction
  follows the download from the beginning of the file, so after a seek far ahead the lines come back
  once the torrent has filled the file up to there.
- **On disk, beside the torrent.** The feed is `<torrent folder>/notesd-cues/<track>.jsonl`. A file
  already complete on disk is read from its path at full speed, in seconds, and a complete feed is
  used again on a replay without ffmpeg. An extraction that stopped (the torrent was left, the route
  sent nothing for 5 minutes, the daemon restarted) is started over on the next play.
- **Times are the file's own** (`-copyts`): the cues are not moved by the file's start, and G/H
  still move them for the viewer.
- Whisper (the last tier) appends its cues to a feed of the same kind, `whisper-<file index>`.
- **A remuxed file.** The remux holds no subtitle stream, so a file whose remux is whole keeps its original until this
  track's feed is complete ([One copy on disk](#one-copy-on-disk)); after that the complete feed is all a replay reads.

### Whisper: the last resort

When no subtitle file in the torrent, no subtitle service, no cloud provider and no embedded text
track gives an English subtitle, the session still starts at once, with a subtitle named
**English (Whisper)** that grows while the film plays. A transcript is not a subtitle, and the name
says so.

The daemon cuts the chosen file's audio into stretches of five minutes
(`NOTESD_TORRENT_WHISPER_STRETCH_S`) with ffmpeg, reading the torrent's own file route, so a stretch
whose bytes are not downloaded yet waits for them. A CPU Whisper (faster-whisper, int8, the `small`
model, `claude/streaming/torrent/whisper.py`, one worker that loads the model once) transcribes each
stretch. A title whose original language is English is transcribed; any other is translated into
English. The cues go into the same growing cue feed as an embedded track's, and the player picks them
up as it reads the track again.

The stretch the play starts in comes first, then each one after it, then those before it, so cues
are ahead of the picture soon after the start. On the owner's laptop (22 cores, 8 threads) five
minutes of Sintel took 2.5 s and a minute of steady dialogue 2.2 s: the voice filter skips music and
silence. The worker holds about 850 MB while it runs. The daemon runs one, shared by the torrent and
cloud transcripts, the cloud audio-language check and `/sync-subtitle`, one request at a time (a request
whose caller stopped waiting is answered at once, but the next one is sent only when the worker has
finished it or its timeout ended the worker); it exits after three minutes with nothing asked, and the next request loads it again (about 1.3 s).

With the film's length known, only its last stretch may come back short: a shorter cut before it
(a host that stopped answering) is a failed stretch, left for a replay, and never read as the
film's end. Three failed stretches in a row end the transcript; a replay tries again.

When the session lets go of the torrent the stretch in progress is dropped; restarting notesd stops
the worker too, and the next start deletes the WAV of any stretch (of a sync, a transcript or a
check) that was being cut, and the empty `notesd-sync` folders. Cues already made stay in the feed, and
`<NOTESD_TORRENT_DIR>/<info hash>/notesd-whisper/` remembers the finished stretches, so a replay
carries on from there, and a file transcribed to the end plays with its finished track and runs
nothing.

Limits: a line right after a long stretch of music can be missed, a cue stays on screen at most 7 s,
names come out as heard, and the first audio stream is the one transcribed, also in a dual-audio
file whose original track is not the first (the remux plays the original; Whisper still hears the
first). A film that lives as its remux only is heard from the remux, whose one audio track is the original. `scripts/install.sh` installs Whisper ([install.md](install.md));
`NOTESD_TORRENT_WHISPER=off` turns it off.

### When the indexes have nothing: 1337x, ext.to and RuTracker

When every JSON index answers nothing usable for a title, or every candidate they listed was
already tried on an earlier ask (see "Asking again" above), the finder asks three torrent sites,
1337x, ext.to and RuTracker, side by side. Their releases go through the same filter and ranking as the indexes'.
Each site is one more attempt in the play's answer (`Index: 1337x`, `Index: ext`, `Index: rutracker`), and a site that
fails never fails the play.

- **Only through the streaming Chrome**, in a tab out of sight. `claude/streaming/torrent/tab.ps1`
  opens the site's tab in the background, or starts that Chrome minimized on the site, so nothing
  comes to the front and a film on screen stays where it is. No other client talks to these sites.
  `claude/streaming/cdp.ps1`, which then reads the tab, opens a missing or stuck tab (one left on
  Chrome's error page or a Cloudflare check for 10 s is closed and opened again) the same way, in the
  background (`New-BackgroundTab`): only a call with `-Show`, a site's film about to play, opens its
  tab in front. Before 2026-12-17 that reopen used Chrome's `/json/new`, which opens the tab in front
  and took a film off the screen while a soak or a play searched ext.to.
- **1337x** is asked with the title's words. Its search lists a row when any one word matches, so
  small words such as "the" are left out. It searches Movies or TV and reads the first two result
  pages. A row counts only when its release name is the title, by the same exact-title rule as the
  streaming sites, and names the asked year if it names a year at all.
- **ext.to** is asked by the title's IMDb id (by its words when it has none), most seeds first, with `S02E03` for an episode.
  Cloudflare answers a script's request with a check, so the tab goes to the search page itself, as
  a person would.
- **ext.to's Cloudflare gate, and clearing it by hand.** ext serves a Turnstile managed challenge
  (`cf-mitigated: challenge`), which cannot complete in a background, minimized tab: its JS is
  throttled and the widget never renders, so an automated search stays on "Just a moment" and the
  attempt is `bot_check`. The gate is cleared once, by the owner, in the streaming Chrome:

      node claude/streaming/torrent/cli.mjs ext gate

  brings ext's tab to the front and restores the window (`tab.ps1 -Activate`), the owner solves the
  Turnstile, and the `cf_clearance` cookie the Chrome profile (`notesd-stream-chrome`) keeps lets
  the daemon's later background searches of ext through until it expires. The command answers
  `{ cleared, title }` once the page is no longer a challenge, or at its deadline. A bot check never
  counts toward the index skip, so the next play asks ext again right after. The answer also
  carries `ok`, `site` and `origin`. The owner solves the widget.
- **Magnet links** come from the release pages of the five best-seeded rows that are seeded and
  are not a dub, a cinema copy or 3D, and do not name another episode. On 1337x the page carries the link. On ext.to the page
  gives it through its own "Copy magnet link" request.
- **About 40 seconds** for all three: each site has 40 s, and they are asked side by side. A bot check is the attempt's outcome `bot_check`. A machine without the Windows Chrome answers `error` with `no_chrome`.
- **RuTracker** is asked with the title's words (and a film's year), most seeders first, at
  `rutracker.net`: this network's provider blocks `rutracker.org`, and the mirror answers without
  WARP. Its search and topic pages sit behind a Cloudflare check, and the search is for logged-in
  accounts only. Both are the owner's to clear once, by hand: `cli.mjs rutracker gate` brings the
  site to the front of the streaming Chrome and waits (three minutes) until the page is a logged-in
  member's; the profile keeps the cookies. No script types a login or reads a password. Until then
  the attempt is `Index: rutracker` with `bot_check` and the detail `login_required`, which is
  never counted against the index. Its pages are windows-1251 and are decoded in the tab. A topic
  is titled the site's way (`Рассказ служанки / The Handmaid's Tale / Сезон: 1 / Серии: 1-10 из 10
  (…) [2017, США, …, WEB-DL 2160p] MVO + Original (Eng)`); `releaseName` rewrites it as
  `The Handmaid's Tale S01E01-E10 2017 WEB-DL 2160p MVO + Original (Eng)`, which the finder reads
  like any release: a season pack, and not a dub when it names the original track. A release with
  a Russian voice-over only reads as a dub and is left out before its topic page is read, so it is
  never tried (only a dub-named release from the JSON indexes goes to the last-resort round). On a
  timeout not logged in, the gate answers `waiting_for: "login"`.
  A topic's magnet carries only RuTracker's own tracker, and its swarm often lives
  there: a pack the public trackers know one seeder for had 29 on the site.
- `NOTESD_TORRENT_1337X_ORIGIN`, `NOTESD_TORRENT_EXT_ORIGIN` and `NOTESD_TORRENT_RUTRACKER_ORIGIN`
  move a site to another address, or leave it out with `off`.

To see what a site lists, by hand:

    node claude/streaming/torrent/cli.mjs 1337x sintel 2010
    node claude/streaming/torrent/cli.mjs ext sintel 2010 --imdb tt1727587
    node claude/streaming/torrent/cli.mjs ext gate          # solve ext's Cloudflare challenge by hand, once
    node claude/streaming/torrent/cli.mjs rutracker gate    # solve RuTracker's check and log in by hand, once
    node claude/streaming/torrent/cli.mjs rutracker search --title "the handmaid's tale"

### A magnet the owner pasted

When no index has a title, the owner can paste a magnet link (or a bare 40-character info hash) they
found themselves, and `direct_stream_play`'s `magnet` argument plays that exact torrent with no index
asked (`playMagnet` in `src/directStream/torrent/source/pasted.ts`, through the service's `magnetSession`).

- The owner still names the title: the magnet only says which torrent. The title gives the play its
  name, poster, resume position and the original-language check; the magnet's info hash and `tr=`
  trackers (plus the default trackers) build one `TorrentCandidate` (`candidateFromMagnet`), named
  from the magnet's `dn`, which goes through the same open, file-pick, probe, subtitle and remux path
  as an index's release.
- **The original-language rule still holds.** The file plays only when its audio is the title's
  original language and it holds a video Chrome can play. A magnet that is a dub is skipped
  (`dubbed`), and one with no video file — a soundtrack (OST), a sample, a subtitle pack — answers
  `no_source` with a single `Torrent: <name>` attempt saying so.
- Nothing is built or guessed: only a magnet the owner pasted is played, and `/direct-stream`'s skill
  never invents one.
- A magnet whose swarm sends nothing answers with what the trackers know of it ("the trackers asked
  know 1 seeder and 7 leechers for it"), so a thin swarm is told from a blocked network.

### The torrent candidates of a title

Every torrent the daemon knows for one film or episode, in one list, and the owner's blacklist
(`DirectStreamService.torrentCandidates`, `TorrentSource.listCandidates`, `torrent/candidates.ts`). On the
title page it is the button at the end of the play menu's Torrent stream row
([movies.md](movies.md#the-torrents-of-a-title)); in chat and Claude Code it is `direct_stream_torrents`; over
HTTP `GET /api/stream/torrents` ([http-api.md](reference/http-api.md#torrents)).

- **What is listed.** The indexes' candidates in the finder's order, then the dub-named ones of the last-resort
  round, the magnets pasted for it (with how their play went), this machine's `stream_torrents` rows of that film
  or episode (`played before`), the torrent the title remembers, and last the releases the finder leaves out for a
  reason worth seeing (`cam`, `few_seeds`, `dubbed`, `too_big`, `three_d`, `trailer`, `not_video`; never another
  title or episode). The indexes' answer is kept ten minutes per film or episode, a play's own included, and
  `fresh` asks them again (at most 40 s). Listing joins no swarm: the seeds are the index's claim, and the
  trackers are scraped for what they know now (2.5 s, BEP 15).
- **Per row**: the release name, its height, size, seeds, where it came from, its audio language and how that is
  known (`heard`, the file's `tags` as kept when it was last probed, what the `name` says, or `unknown`), and
  `worked`, `failed` (the reason this run of the daemon kept, or the row's error), `blacklisted`, `dub_group`,
  `heard_dub`, `dub_named`, `left_out`, `remembered` (what Torrent stream opens again first) and `on_disk`.
- **Play this one** plays that exact torrent through the pasted-magnet path (`POST /api/stream/play` with its
  info hash as `magnet`): the original-language rule still holds, and a dub heard in it is said, not moved from.
- **The blacklist** is per info hash, for every title (`stream_torrent_marks.blacklisted_at`, written by
  `TorrentMarksRepo` only). A blacklisted torrent is never a candidate again: not in the finder's rounds, the
  shuffle button, an automatic move, the next episode fetched ahead, a play from disk, the remembered torrent or a
  play carried on after a restart. Blacklisting it makes every title on this machine forget it as the torrent it
  last played through (`MoviesRepo.forgetTorrent`: its `torrent` method row goes, and a channel row naming it
  falls back to the most recent other method that played, or to nothing), so the next Torrent stream asks the
  indexes; a play on it now moves to another source at the page's next report of the film playing, a pasted one
  too. Taking it off the blacklist brings back nothing the titles forgot. A pasted magnet that is blacklisted
  still plays: the owner named it.
- **From chat.** "That's a Russian dub, blacklist it" is `direct_stream_torrents` with `action: "blacklist"`, the
  title and a reason: it blacklists the torrent a play of that title is on, else the one it last played through,
  with no index asked.

### What a magnet says of its index

```text
/update-cloud-source magnet:?xt=urn:btih:8A088FF6…&dn=…&tr=http://bt.t-ru.org/ann&tr=udp://p4p.arenabg.com:1337
```

A magnet has no link back to its page, but an index that runs its own trackers signs its magnets
with them. `direct_stream_update_source` with `magnet` (`TorrentSource.learnMagnet`,
`src/directStream/torrent/origins.ts`) reads that, plays nothing and joins no swarm:

- **The index.** `KNOWN_ORIGINS` holds, per index, the tracker hosts only its magnets carry
  (`bt*.t-ru.org` is RuTracker). The answer's `origin` names the index, whether the finder has a
  site module for it, whether it is switched on, and the gate the owner must open by hand. Tracker
  hosts that belong to no known index and no public tracker we hold come back as `unknown_hosts`:
  the `/update-cloud-source` skill then finds out who runs them and adds the index as a torrent
  site when it is one.
- **The trackers.** The index's own trackers are never added (they serve only its torrents). Each
  other tracker the daemon does not hold yet is asked for the torrent over UDP; the ones that
  answer go into the tracker book, `<NOTESD_TORRENT_DIR>/trackers.json` (per machine, at most 40).
  From then on every torrent is opened with them and they are among the trackers asked for seeders
  before a play. A silent tracker, and one that is not UDP, is left out.
- **The swarm.** `swarm` is what the trackers know of that torrent now.

### Public tracker lists

A torrent finds its first peers through its trackers. Besides the seven default trackers and the tracker book, the
daemon keeps a list read from two public lists that check their trackers themselves: ngosang's `trackers_best` and
newtrackon's `stable` (`src/directStream/torrent/trackerLists.ts`).

- **When.** A minute after the daemon starts, then every hour it looks whether the kept list is a day old, and reads
  the two lists again when it is. A daemon started again within the day reads nothing.
- **What is kept.** Only UDP trackers, and only ones this machine does not hold already. Each is asked for a BEP 15
  connect, the first step of a scrape (`udpConnector` in `find/scrape.ts`): no torrent is named, nothing is
  announced and no peer is contacted. Up to 20 that answer are kept in `<NOTESD_TORRENT_DIR>/tracker-lists.json`
  (`fetched_at`, and each tracker with the list that named it first), per machine.
- **Where they go.** Every torrent opened announces to them after its own trackers and the tracker book's, and every
  scrape before a play asks them in its last six places. Two spellings of one tracker count once.
- **When it fails.** A list that cannot be read keeps the trackers it gave last time; a day both lists are down, or no
  tracker answers (a network that drops UDP), keeps the whole file as it was. It runs beside the daemon, never in a
  play: a play only reads the kept file, and a missing or broken one is no tracker.
- **Off.** `NOTESD_TORRENT_TRACKER_LISTS=off` reads no list and adds none of its trackers, and so does
  `NOTESD_TORRENT_DISCOVERY=off`. The daemon log says which at start (`[notesd] tracker lists off: ...`).

## The rules in the code

What each part of streaming does, by the names the code uses. A change to one of these keeps the
rule it states; the few that must never change are also in the repository's `CLAUDE.md`.

- **Trending** (`src/directStream/trending/`): a daily list on the Stream side of the most seeded films and series on the torrent indexes' own top lists. No swarm is joined: the seed count is the index's claim.
  - `TrendingRepo` is the only writer of `stream_trending`, per host; a build replaces the host's rows. The list holds no watch state: `GET /api/movies/trending` reads seen, started, watched and not-interested from `movie_titles` at each request (`isFreshForTrending`), so a mark takes a title off at once. Never copy a mark into the list.
  - Plain requests with the finder's `User-Agent`. `NOTESD_TRENDING=off` (or a missing movie library, direct streaming, torrents or TMDB) is a `DisabledTrending`: nothing is asked. Tests use `TrendingJob` with injected sources, TMDB and clock.
- **Streaming sites** (`claude/streaming/*`): one command, `cli.mjs`, with a module per site in `sites/`. The `/idlix`, `/lk21`, `/flicksy` and `/dramacool` skills and the daemon's `streaming_find` / `streaming_play` tools (`src/mcp/streamingTools.ts`, through `scriptRunner` in `src/streaming/service.ts`) all run it; nothing else talks to a site.
  - The sites are the last resort of a play with no source named (owner, 2026-11-20): `DirectStreamService.playNow` asks `siteFallback` (`src/streaming/fallback.ts`) only when the direct path ended `no_source` / `resolve_failed` (every cloud provider and every torrent), inside the play in flight (so a `pending` play still falls back, a re-ask joins it, `starting()` stays busy): the site last played on at its page, then `FILM_SITE_ORDER` / `EPISODE_SITE_ORDER` through `playOnSite` (the site-play route's own code: exactly one match, never guessed). A named provider, codename or magnet never asks a site.
  - Playing drives a real Chrome on Windows through `cdp.ps1` (PowerShell, because WSL cannot reach Windows loopback), with its own profile folder. Never the owner's everyday Chrome, and never a Chrome it did not start. That profile runs uBlock Origin Lite, installed by the owner by hand (Chrome loads no extension from a script): a site's flow must work with and without its adverts.
  - The fill-screen style leaves the player 2 px short of the screen (`play.mjs`): a video covering the whole screen exactly goes to a Chrome full-screen overlay that draws no page content over it, so the player's subtitles and controls vanish. Do not make it `100vh` again.
  - A site that moves host is followed only to another numbered host of the same name (`sameFamily` in `sites/idlix.mjs`, on `cdp.ps1`'s `moved` answer). A site that does not answer is asked once more with Cloudflare WARP the other way round (`warp.mjs` `flipWarp`; `NOTESD_STREAM_WARP=off`): lk21 refuses WARP's addresses, other sites may need them. WARP stays switched only when that helped, is put back otherwise, and is never touched for a torrent or a cloud stream.
  - A link counts only when a site's search returned it; a film starts only when asked, and only when exactly one film matches.
  - `cli.mjs` reports every play that started to the daemon (`POST /api/movies/site-play`, loopback with its own header; `--no-report` when the daemon itself asked for the play). `recordSitePlay` (`src/streaming/sitePlays.ts`) finds the title by name and year (stored first, then TMDB) and writes one closed `movie_plays` row (source `stream`, the site as provider, position null) plus the `site` channel, which lists the title on the Stream side. A title TMDB does not list goes to `movie_site_titles` with what the site's page says (`--details`); it has no `movie_titles` row and no page. Never guess a title: `several_matches` and a nameless `--play-url` are left unrecorded.
  - A new site follows `claude/skills/create-streaming-skill`, and is added to `sites/index.mjs` and `STREAMING_SITES` together (a test compares them). Tests use a fake runner; `deps.streaming` unset answers `streaming_off`.
- **Direct streaming** (`src/directStream/*`, resolver in `claude/streaming/direct/*`) plays a title in its original language only. The daily canary (`canary.ts`, `NOTESD_STREAM_CANARY`) asks every cloud provider for one known film through `runResolve --only`, for its health only.
  - Every resolve carries the title's `original_language` (`--audio-lang`); a stream that names other languages only is `dubbed` and skipped, never played. `dubbed` is not provider health.
  - A provider rests after five failures in a row (`order.mjs` `restingUntil`). A `no_stream` from a page that loaded counts only for a title known to stream here (`repo.ts` `countsTowardRest`: the same resolve found a stream, the `titleStreamed` hook answers from `movie_stream_sources` and stream plays, or `runResolve`'s `known` for the canary and the probe); one that does not count is not recorded.
  - A torrent whose file tags no audio language is heard behind the play (`hearTorrent` in `service.ts`, `TorrentSource.hearAudio`, the same `AudioLangCheck.hear`), for any known original language, English too; the language heard is kept per info hash in `stream_torrent_marks` (`TorrentMarksRepo`, `torrent/marks.ts`, its only writer), and a torrent heard speaking another language than a title's original is left out of every later ask of that title (`leftOutByMarks`: `resolve`, `next`, `fromDisk`, the remembered torrent). A dub sets `pendingMove`, so the play moves by itself; a torrent the owner pasted (`session.pastedTorrent`) stays, the dub said in its attempt.
  - A cloud `.mp4` often has no audio-language tags, so a dub passes the resolver's check. The cloud audio-language check (`src/directStream/audioLang.ts`, run in `vetted`) passes ~30 s of a cloud stream's audio through Whisper's `detect` to hear the spoken language, and a provider heard dubbing a foreign film is passed over for one serving the original. Cloud-only, only when the original language is known and not English; verdict kept per title+provider; `unsure` plays; a dub still plays when nothing else does. `NOTESD_STREAM_AUDIO_CHECK=off`. A play waits `CHECK_HEAD_MS` (4 s) for this check and the picture check, never longer: a kept verdict passes a provider over before the play, a first look finishes behind it and is kept for the next play. Only a verdict rejects (`passesOver`, `passesOverAudio`): a stream no frame or no audio can be read from plays, and never costs another resolve round.
  - The stream on screen (`src/movies/streamLive.ts`, `GET /api/movies/player` `stream`) is in memory and fed only by the player page's position reports; a paused page's `beat` must not write to the database.
  - A subtitle from outside the stream (a torrent's `service` / `borrow` file; a cloud stream with no English track gets one per title, `src/directStream/outsideSubtitles.ts`) is re-timed behind the play by Wyzie Synced (`torrent/subtitles/synced.ts`), never in the play's way. Whoever replaces a session's subtitle bumps its `subtitleRev`; the page reloads on the number in the position answer. The Wyzie key and a download `tok` are never logged, thrown or kept; tests inject the fetch, the cutter and the speech detector.
  - `/sync-subtitle` (`src/directStream/subtitleCheck/*`, `direct_stream_sync_subtitle`) judges a session's or a title's subtitle against the film's own audio: Whisper hears a minute at six places, or with a hint (the `at` time the owner named, else the minute around where the player on screen is) that stretch and the film's two ends, going on to the other places unless those three settle it (never loosen that: a drift shows only over a distance, and a candidate is never judged on the short round); `match.ts` scores the text (heard lines found in the cues) and the timing (anchors' offsets: one shift, or a shift and a stretch). A subtitle is replaced or re-timed only when the new one passed both checks; `none_fits`, `unsure` and `unheard` change nothing. The choice is kept as the torrent's (`checked-<file>-<tag>.vtt`) or the title's (`checked-<tag>.vtt`, with `replaces` naming the provider whose own English track it stands in for) chosen subtitle and is never synced again. Tests inject the cutter and the transcriber.
  - The next episode is fetched while one plays (`ahead.ts`, fed by the position route through `DirectStreamService.watched`): a cloud play into the stream cache (`auto`), a torrent play from a torrent. The episode on screen comes first: a download fetched ahead gives way to every other, is `gentle` while the play still streams, and stops when the player reports stalls. A film fetches nothing; `NOTESD_STREAM_AHEAD=off` or a service built without `ahead` (every test's default) starts nothing.
  - Downloads (`src/directStream/downloads/`): `StreamDownloads` queues what the owner asked for (`POST /api/stream/downloads`, `direct_stream_cache` with `provider: "torrent"`), one row per film or episode in `stream_downloads`, whose only writer is `DownloadsRepo` (`downloads/repo.ts`). Nothing starts unasked; a season is its aired episodes not whole here (`requestSeason`). The order with no source named is pure (`plan.ts`): a 1080p torrent with live seeders (`PREFERRED_TORRENT_HEIGHT`), the cloud cache at `max_height` 1080 as the owner's (never `auto`), a torrent below 1080p; a named kind is that kind only. A new download whose order starts with the 1080p torrents first opens the 1080p torrent this host already holds part of for that film or episode (`carriedOn` in `service.ts`, `partOnDisk`), by its info hash, with no index asked; when it gives nothing the planned order goes on. The order is the same on every network: on SSID `Employee` (an injected SSID reader, `NOTESD_STREAM_DOWNLOAD_SSID` in tests and throwaway daemons) a torrent step that found no peer at all with WARP off gets one round through WARP (`downloads/warp.ts`, `WarpRounds`), which holds the stream service's one `WarpHolds` through `DirectStreamService.warpForDownloads()` and never reaches the switch's `set`; the hold is let go when the download is done, paused, failed or cancelled, and `no_peers_here` means no peer through WARP either, or WARP could not be used. A torrent download goes through `TorrentSource.fetchKept`: resolved as a play is (the audio check before the bulk of the file; a dub skipped), the subtitle chain and the remux run to their end, the torrent held until the files are whole and then let go, its rows marked by `TorrentsRepo.setKept`; `pruneNow` and `keepBudget` pass a kept torrent over. One torrent download at a time; while a torrent session plays it lets go of its swarm (row `paused`) and is opened again by its info hash after. A season with a pack is one `SeasonPackJob` (`season.ts`): one swarm, a row and a kept torrent row per episode. A restart carries on queued, running and paused rows (`StreamDownloads.start`). `NOTESD_STREAM_DOWNLOADS=off` starts nothing. Tests inject the swarm, the cache, the clock and the SSID.
  - Stories (`src/movies/webStory.ts`, `src/movies/story.ts`): `WebStoryWriter` is Claude with WebSearch as its only tool (`tools` and `allowedTools`), no MCP, a turn cap and a timeout; `parseWebStory` keeps only the sections of episodes the season has and reads an unparseable answer as `story_failed`. An episode no source covers is stored `found: false` with no text, never filled in. `MovieStories.writeSeason` never reads a subtitle; an episode's `write` reads its dialogue only when the web writer answered `found: false`. Every story is kept by `MoviesRepo.saveStory` in `movie_stories` and read back without a model. Tests inject the writer.
  - What played last time plays first: `movie_title_channels` (written by `MoviesRepo` only, per title and host, one row for all of a series' episodes) keeps the channel a title last really played through (`cloud` + provider, `torrent`, `site` + the title's page there) and when every cloud provider, and every torrent, last found nothing. It is written on success only where the play is known to run: the player page's first position report (`MovieStreams.recordPosition`) or a site's player running (`recordSitePlay`); never at resolve time. A play with no provider named asks it first (`DirectStreamService.sessionFor`: the remembered provider alone, then the others without it; the torrents first after a torrent, or for a never-played title whose cloud search failed within `CLOUD_FAILURE_KEEP_MS`); a remembered `site` channel counts as nothing remembered there. A site is replayed only after the direct path fails (below). A named provider or a codename always bypasses it; a named kind (`cloud`, `torrent`) goes first to what last played through that kind, kept per method in `movie_title_methods` (written by `recordChannel` in the same transaction): the same torrent for the same film or episode (`torrentAgain`), the same cloud provider first (`cloudAgain`). A remembered provider's failure never marks the title stale (it goes through `runResolve`, not `resolveSource`). A failure is dated and shown, and never blocks a play.
  - A play is in flight from the ask until its page reports (`DirectStreamService.begin`, `starting()`): one per title and named provider, a second ask joins it. Anything that answers a caller with a time limit goes through `playWithin` (`direct_stream_play` answers `pending` after `PLAY_ANSWER_MS`, under the MCP client's 60 s) and never cuts the play short; a play that starts nothing logs every attempt.
  - The JSON torrent indexes are asked by IMDb id side by side (`defaultIndexes`, `find/find.ts`). TorrentsDB and Peerflix are Stremio add-ons read by Torrentio's reader (`stremioAddonIndex`, `find/torrentio.ts`); Peerflix lists Spanish releases, nearly all dubs, and is asked only for a title made in Spanish. A new index gets its name in `TORRENT_INDEX_NAMES`, its `NOTESD_TORRENT_<NAME>_URL` in `TORRENT_INDEX_URL_KEYS` with a configuration row, and is set to a fake or `off` on both of `verify.sh`'s index lines (a test checks it).
  - Knaben, Bitsearch and torrents-csv (`torrent/find/knaben.ts`, `bitsearch.ts`, `torrentscsv.ts`) are asked by title, not IMDb id: a film as title + year, an episode as title + `SxxEyy` (`titleSearchText`, `find/titleSearch.ts`). A release only they list carries `titleSearch` and must pass `titleSearchExclusion` in `rank.ts` (the title, then the year ±1 or the episode's marker), else `other_title` / `other_year`; never loosen it to a substring test. Every candidate, an IMDb listing's too, must also hold the title or the original title as whole words of its name (`namesTitle` in `rank.ts`: a run of its words joins to exactly the title, a glued year allowed), never as a part of a longer word: TorrentsDB's IMDb listing for The Pit (Çukur, 2017) held The Pitt (2025), which a substring test let through. Each has its own `NOTESD_TORRENT_<NAME>_URL` (`off`); `verify.sh` pins all three `off`.
  - A torrent is chosen by its swarm, not by the index's seed count: the best three are opened side by side and `chooseOrder` (`torrent/source/delivery.ts`, raced in `source/race.ts`) picks among those whose headers arrived: delivers, height, then (neither delivering) a delivery ratio at least `RATIO_MARGIN` (1.5) times the other's, then the English subtitle file, peers, the finder's order; `chosenText` names the deciding step in every "was chosen" line. The margin is no total order, so `chooseOrder` takes the racers one at a time; never replace it with a plain sort key. The losers leave at once (`TorrentStreams.drop`). The subtitle chain holds the play for at most `SUBTITLE_HEAD_MS`, then runs behind it and bumps `subtitleRev`. An index is skipped only through `IndexHealth`, never for a `bot_check`.
  - Asking again tries the next torrents: `TorrentSource` keeps, per film or episode and in memory, the torrents that were tried and did not play (`SWARM_FAILURE_KEEP_MS` for a swarm that did not deliver, `FILE_FAILURE_KEEP_MS` for a dub or an unplayable file) and leaves them out of the next `resolve`, which also tells the finder (`tried`) so the fallback sites are asked once the JSON indexes hold nothing new. When everything was tried it starts over with the swarm failures only. A failed play ends with the attempt `Torrents: not tried yet`. A pasted magnet is never remembered against.
  - The trackers are asked before a swarm is joined (`find/scrape.ts`, a BEP 15 scrape: nothing announced, no peer contacted). A candidate at least two trackers answered for with no seeder goes last, never out. `NOTESD_TORRENT_DISCOVERY=off` asks none; tests inject the scraper or leave it unset.
  - RuTracker (`sites/rutracker.mjs`, at `rutracker.net`: this provider blocks `.org`) is the third fallback site. Its Cloudflare check and its login are the owner's to clear by hand (`cli.mjs rutracker gate`); a script never types a login. Not logged in is `login_required`, an index `bot_check`.
  - `/update-cloud-source <magnet>` (`direct_stream_update_source`'s `magnet` → `TorrentSource.learnMagnet`) reads the index a magnet's own trackers name (`KNOWN_ORIGINS` in `torrent/origins.ts`), and keeps its public UDP trackers that answer in the tracker book (`<torrent dir>/trackers.json`), added to every torrent opened and every scrape. It joins no swarm. A new index gets its line in `KNOWN_ORIGINS`, a site module and `TORRENT_SITES` together.
  - Public tracker lists (`torrent/trackerLists.ts`, `NOTESD_TORRENT_TRACKER_LISTS`, needs discovery): a minute after start and once a day, ngosang `trackers_best` and newtrackon `stable` are read and each new UDP tracker gets a BEP 15 connect only (`udpConnector` in `find/scrape.ts`: no info hash, no announce); up to 20 that answer go into `<torrent dir>/tracker-lists.json`, added after the candidate's and the book's trackers to every open (`trackersOf`) and every scrape (the last `SCRAPE_LIST_SLOTS` of `SCRAPE_MAX_TRACKERS`, `scrapeTrackerOrder`). A refresh that reads nothing or hears nothing keeps the previous file; it never runs in a play's path. `buildTrackerLists` is the one place the switches are read; tests inject the fetch, the socket and the clock, and `verify.sh` pins it off.
  - ext.to (a torrent index via the streaming Chrome, `claude/streaming/torrent/sites/ext.mjs`) sits behind a Cloudflare Turnstile that cannot complete in a background tab, so an automated search answers `bot_check`. The owner clears it by hand: `cli.mjs ext gate` foregrounds ext's tab (`tab.ps1 -Activate`), the owner solves the widget, and the `cf_clearance` cookie the `notesd-stream-chrome` profile keeps lets later background searches through.
  - `/update-cloud-source`'s frame reader has the same gate: a site whose fresh navigation re-triggers its Cloudflare challenge every time is read instead from a tab the owner already solved by hand (`claude/streaming/direct/cli.mjs gate <site>`, reusing `torrent/tab.ps1` and `torrent/browser.mjs` — origin-agnostic despite living under `torrent/`). `templates --from-tab` (or `direct_stream_update_source`'s `from_tab: true`) then reads that SAME tab's current `<iframe>` addresses with a JS expression (`readFrameTemplatesFromTab`, `claude/streaming/direct/frames.mjs`), never a new navigation — so it sees only the top page's own frames, not one nested inside another cross-origin frame, which the sniffer's fresh-navigation path still sees when the site has no challenge. `no_tab`: no gated tab answered; gate it again.
  - The torrent candidates of a title (`TorrentSource.listCandidates`, `torrent/candidates.ts`, `GET /api/stream/torrents`, `direct_stream_torrents`) join no swarm: the indexes' answer kept `CANDIDATE_LIST_TTL_MS` per film or episode (a play's own included), the trackers scraped, this host's `stream_torrents` rows (`TorrentStreams.downloadsOf`), the pasted magnets and the failure reasons this run kept. The owner's blacklist is per info hash in `stream_torrent_marks` (`TorrentMarksRepo` only); `leftOutByMarks` keeps a blacklisted torrent out of every ask, and `DirectStreamService.blacklistTorrent` clears what titles remember of it through `MoviesRepo.forgetTorrent` (the `forgetTorrent` hook) and moves a play on it (`pendingMove`).
  - A magnet the owner pasted plays that exact torrent with no index asked: `direct_stream_play`'s `magnet` arg → `DirectStreamService.magnetSession` → `TorrentSource.playMagnet`, which builds one candidate with `candidateFromMagnet` (info hash + `tr=` trackers + `dn` name) and runs it through the same open/probe/remux path. The owner still names the title (ref, poster, resume, original-language check); the original-language rule still refuses a dub or a non-video torrent (an OST). Only a pasted magnet is ever played — nothing is built or guessed.
  - A release whose index name reads as a dub is kept out of normal ranking but offered as `ranked.lastResort` (`find/rank.ts`): `TorrentSource.resolve` tries these in their own round only after every proper candidate fails, and the header probe decides by the real audio (a dual-audio file carrying the original plays; a true dub stays `dubbed`). The original audio track is always the one that plays: the remux maps it (`pickAudioStream`), and a directly-playable dual-audio file whose original is not the default is remuxed, or refused as `dubbed` when no remux can force it (`playsOriginalDirect` in `torrent/source.ts`).
  - Cloudflare WARP for torrents (`src/directStream/torrentWarp.ts`, `src/streaming/warp.ts` over `claude/streaming/warp.mjs`, the one place WARP and the SSID are read or switched): the owner switches WARP with the `warp` tool or `/warp`. A torrent ask (index or pasted magnet) where every torrent tried ended at `NO_FILE_LIST` (`noPeersAtAll`), on SSID `Employee` with WARP off, gains an attempt `WARP`: a hint, or with `TORRENT_WARP_AUTO` WARP on, the swarm failures forgotten (`TorrentSource.forgetNoPeers`) and one more ask, kept on only when that played. A torrent download the owner asked for gets the same one round (`downloads/warp.ts`), holds WARP while its torrent is in the swarm and lets go when it is done, paused, failed or cancelled; plays and downloads share one `WarpHolds`. Never for a cloud stream. `NOTESD_STREAM_WARP=off` (verify.sh pins it) builds none of it; the owner's switch works either way.
  - The soak screen (`screen: "soak"`, torrent plays only): a second Chrome, profile `notesd-soak-chrome` on its own port (`SOAK_PROFILE`, `SOAK_PORT` in `claude/streaming/chrome.mjs`; `cdp.ps1 -Soak` starts it with `--no-startup-window`, opens each tab as a background window beside the screen, and refuses `-Show`, a window state and the tab-closing options), opened only by `direct/cli.mjs open <url> --screen soak`, which never calls `start()` and never sends the streaming Chrome a command. `DirectStreamService` opens a soak page on `soakChain`, never `serial()`; keeps one soak session at a time; leaves soak out of `starting()`, `torrentsOnScreen()` and `watched()`; and answers 503 `soak_off` when `NOTESD_SOAK_SCREEN` is off. The position route (`src/http/directStreamApi.ts`) never feeds `StreamLive` from a soak session, never ends another play `replaced` for it and never calls `recordPosition`: it records the title's `torrent` channel once (`MovieStreams.recordSoakChannel`, through `MoviesRepo`). The owner's jobs run before a soak's in `serial()` (`priority` `low`), and a soak session's subtitle borrow is skipped while `screenBusy()`. `ScreenWatch` (`src/directStream/screenWatch.ts`) says when a stream is on screen or being started and when the on-screen page is under pressure (a stall within 30 s, under 10 s buffered while playing): a soak ask is then 409 `soak_held` (`screen_pressure`, or `warp_frozen` instead of a WARP switch), a playing soak session is let go and ended `yielded`, and `WarpHolds.releaseSoak` (`src/directStream/torrentWarp.ts`) puts a WARP switched for a soak ask back only once nothing is on screen or being started. `PlayLog` writes `soak` and `shared_line` (`PlayLog.shared`), and the health view leaves `shared_line` rows out. A held ask writes no row and no channel failure. Tests reach the soak Chrome only through the injected runner and `evaluate` seams.
  - Torrents (`src/directStream/torrent/*`): `TorrentsRepo` is the only writer of `stream_torrents`. A torrent is in the swarm only while something uses it, and only its video and subtitle files are selected, read or served; nothing from a torrent is ever run. Tests use `DEFAULT_TORRENT_CONFIG` (off) or a fake engine; the real-engine test seeds over loopback with DHT and trackers off.
  - A remuxed film keeps one copy (`torrent/remuxOnly.ts`, `TorrentStreams.dropOriginals`): once a file's remux is whole and its torrent file whole, the original is deleted and its file entry marked `remuxed` (by `TorrentsRepo.remuxed`), never while the torrent is in the swarm or being opened, and never before the English text track inside the file is in a complete cue feed. A `remuxed` file is never selected again, its file route answers 410, a replay from disk plays its remux with the kept `probe.json`, and the audio cuts read the remux's segments through `withHlsSegments` (`remuxAudioInput`), never ffmpeg on the playlist alone.
  - Seek previews (`src/directStream/previews/`): the sources are listed in `sources.ts` and asked in the order provider, torrent, cache; each `PreviewSource.list` never throws, and the first list that is not `none` is the session's. A `LocalVideo.input` reads only what its `coverage()` said is on disk: never a fetch, a torrent `use`, a selected file or a wait for a piece. The builder runs one ffmpeg at a time, niced, from `NOTESD_FFMPEG_BIN`, writes a sheet to `*.part` and renames it, and gives a sheet up after a fixed number of tries; a failure is a missing picture and one log line, never a change to the play. `StreamPreviews.list` (`service.ts`) is the one place a session's `preview_rev` rises: it compares the list with the last one that session was given (a route read, a look on a position report, a made sheet, or a source's `changed(session)` all go through it), and the position answer never awaits a source; the page reads the previews again on the number in the session or the position answer. A provider's track is told by its name in `resolve.mjs` (`isThumbnailTrack`; `sniff.ps1` keeps no `.vtt` body) and proven by its cues in the daemon; its pictures go through the pass-through with the captured headers, as kind `image`, and never count in `deliveryByProvider`. No table: the sheets and their index are files beside the video. Tests inject the spawn, the paths, the fetch and the clock; `DEFAULT_DIRECT_STREAM_CONFIG` has previews off.

## Where the code is

| Path | What |
| --- | --- |
| `claude/streaming/cli.mjs` | The one command: find, `--play`, `--play-url`, `--play-from` (an episode from a title page already known), `--details`; it reports each play that started to the daemon |
| `claude/streaming/sites/*.mjs`, `sites/index.mjs` | One module per site, and the list of them |
| `claude/streaming/match.mjs`, `play.mjs`, `chrome.mjs` | Title matching; the shared play flow and the fill-screen style; running `cdp.ps1` |
| `claude/streaming/cdp.ps1` | The Windows half: Chrome, tabs, frames, one expression |
| `claude/skills/pahe/`, `idlix/`, `lk21/`, `flicksy/`, `dramacool/` | The skills; `pahe/search.mjs` also holds the title parsing the others share |
| `claude/skills/create-streaming-skill/` | How to add a site |
| `src/streaming/service.ts` | `scriptRunner`: the daemon's way to run `cli.mjs` |
| `claude/streaming/warp.mjs`, `src/streaming/warp.ts`, `src/directStream/torrentWarp.ts`, `src/mcp/warpTool.ts` | Cloudflare WARP: the switch (`node warp.mjs status\|on\|off`, the SSID from `netsh`), the daemon's side of it, a torrent play that found no peer on the office network, the `warp` tool |
| `src/streaming/sitePlays.ts`, `src/streaming/fallback.ts`, `src/http/sitePlayApi.ts` | A site's play kept with its title (`recordSitePlay`), a title TMDB does not list (`siteTitleKeeper`), a title played on a named site (`playOnSite`: its remembered page first, else the site's own search); the sites as the last resort of a play with no source named (`siteFallback`, `FILM_SITE_ORDER`, `EPISODE_SITE_ORDER`); the routes the command and the Stream side call |
| `src/directStream/torrent/source.ts`, `src/directStream/torrent/source/` | `TorrentSource`: a torrent play from the finder's candidates to a session. `source.ts` re-exports every name; one module per concern under `source/`: the facade (`torrentSource.ts`), a play and the shuffle (`resolve.ts`), the side-by-side race and the chosen torrent (`race.ts`), which racer plays (`delivery.ts`), the original-language refusal (`refusal.ts`), the header probe (`probeWhileDelivering.ts`), a kept download (`kept.ts`: `fetchKept`), a season pack (`pack.ts`: `fetchPack`), a pasted magnet (`pasted.ts`, `learnMagnet.ts`), the candidates list (`listing.ts`), a replay from disk (`disk.ts`), the marks and the audio check (`hearing.ts`), what failed lately (`failures.ts`), the limits (`constants.ts`) |
| `src/directStream/torrent/find/` | The torrent finder: one module per index, the indexes asked side by side and their health (`find.ts`), release names (`release.ts`), the ranking and its exclusions (`rank.ts`, `titleSearch.ts`, `dubGroups.ts`), a pasted magnet as a candidate (`candidate.ts`) |
| `src/directStream/canary.ts` | The daily canary |
| `src/directStream/playLog/` | The play log: `PlayLog` (the counters per session in memory, the writes behind the play), `PlayLogRepo` (the only writer of `stream_play_log`), the failure words per channel (`derive.ts`) |
| `src/directStream/trending/` | The Trending list (see [movies.md](movies.md#trending-on-torrents)) |
| `src/directStream/updateSource.ts`, `claude/streaming/direct/known-titles.json`, `claude/skills/update-cloud-source/` | `/update-cloud-source`: the probe of each new provider against known titles, and the skill |
| `src/movies/streams.ts`, `src/movies/streamLive.ts` | `MovieStreams`: stream plays from the position reports, verified and stale sources, how a title last played; the stream on screen, in memory |
| `src/directStream/cacheShelf.ts`, `src/directStream/torrent/usage.ts`, `src/http/streamDiskApi.ts`, `src/mcp/streamDiskTool.ts`, `web/src/components/movies/CachePage.tsx` | The Cache page and `stream_disk` (see [movies.md](movies.md#the-cache-page)) |
| `web/src/stream/` | The player page: `StreamApp.tsx` and its keys (`keys.ts`), the daemon's API (`session.ts`), one engine per kind of stream (`hlsEngine.ts`, `dashEngine.ts`, `nativeEngine.ts`), subtitles (`subtitles.ts`), seek previews (`previews.ts`). `controller.ts` plays one session and loads another stream (an episode, a source, the cache, a fresh session, a refresh); each of its rules is in its own module, listed in `playerState.ts`: the stall count and its windows (`stallWatch.ts`), the asks for another source (`sourceSwitch.ts`), the carry-on after a daemon restart (`reconnect.ts`), the pause cache (`pauseCache.ts`), a torrent's wait for a part (`torrentWait.ts`), the subtitle files and the caption (`subtitleTracks.ts`, `captions.ts`), the preview frames (`previewFrames.ts`), the position reports and their counters (`positionReports.ts`, `playStats.ts`), the evidence log lines (`evidenceLog.ts`) |
| `claude/skills/warp/` | The `/warp` skill |
| `claude/streaming/direct/` | The resolver: `cli.mjs`, the sniffer, the provider order, `providers.seed.json`, `anime.seed.json` |
| `src/directStream/torrent/find/scrape.ts`, `src/directStream/torrent/origins.ts`, `src/directStream/torrent/trackerLists.ts` | The tracker scrape before a play (seeders the trackers know) and the connect-only check; a magnet's index by its trackers (`KNOWN_ORIGINS`) and the tracker book; the public tracker lists, read and checked once a day |
| `claude/streaming/torrent/`, `src/directStream/torrent/find-sites.ts` | 1337x, ext.to and RuTracker for the torrent finder: `cli.mjs` (search, magnets, `gate`), one module per site, `tab.ps1` (a tab in the background, or `-Activate` to the front so the owner solves ext's Cloudflare gate); the finder's index per site |
| `src/directStream/dialogue.ts` | Subtitle text to dialogue lines, and its pages (an episode's story when the web has none) |
| `src/movies/webStory.ts`, `src/movies/story.ts` | The story of a season, an episode or a film: the web writer and its parser, the dialogue fallback, the store |
| `web/src/components/movies/StoryModal.tsx` | The story pop-up: sections per episode and the sources |
| `src/directStream/anime.ts` | A Japanese title's TMDB id and air date to the AniList id and episode of the anime embeds |
| `src/directStream/` | The registry (`repo.ts`), resolves and sessions (`service.ts`, `sessions.ts`), the pass-through and its rewriting (`passThrough.ts`, `rewrite.ts`), running the resolver (`runner.ts`) |
| `src/directStream/cachePlay.ts`, `src/http/streamCachePlayApi.ts` | Playing from the stream cache: which cache may play, the session made from it, `POST /api/stream/cache/:id/play` |
| `src/http/directStreamApi.ts` | The `/api/stream/*` routes |
| `src/directStream/report.ts`, `src/http/streamReportApi.ts` | The player's report button: the snapshot, `report.json`, one tmux window per stream session (the opener is `openClaudeWindow` in `src/sessions/resume.ts`) |
| `src/directStream/cache/` | The stream cache: HLS parsing and local playlists (`hls.ts`, `plan.ts`), one download (`job.ts`), the queue, views and file answers (`service.ts`) |
| `src/http/streamCacheApi.ts`, `src/mcp/streamCacheTools.ts` | The `/api/stream/cache` routes; `direct_stream_cache` |
| `src/directStream/torrent/` | Torrents: the WebTorrent engine (`engine.ts`), the torrent folder (`store.ts`), downloads, users and the swarm (`service.ts`, which re-exports `streams/`: the lifecycle in `torrentStreams.ts`, `leave.ts`, the files and Range answers in `files.ts`, one copy beside a remux in `originals.ts`, the prune and budget in `prune.ts`), Range answers (`serve.ts`), `stream_torrents` (`repo.ts`) |
| `src/directStream/torrent/remux.ts`, `src/directStream/torrent/remuxOnly.ts`, `src/http/streamTorrentRemuxApi.ts` | The torrent remux: ffmpeg into a growing HLS playlist, its files and map; when its original may go |
| `src/directStream/previews/`, `web/src/stream/StreamApp.tsx` | Seek previews: the sources (`sources.ts`: a stream's own preview track, a torrent's file or remux, the stream cache), the ffmpeg sheet builder and its queue, the frames a session lists; the box over the player's timeline |
| `src/directStream/torrent/subtitles/` | A torrent session's subtitle tiers: the chain (`chain.ts`), kept files (`disk.ts`), files in the torrent (`files.ts`), the subtitle services (`service.ts`, `wyzie.ts`), a cloud provider's subtitle (`borrow.ts`) |
| `src/http/streamTorrentApi.ts` | The `/api/stream/torrent` routes |
| `src/directStream/torrent/subtitles/embedded.ts`, `feed.ts`, `src/http/streamTorrentCuesApi.ts` | The subtitle track inside a torrent's file: track choice, the ffmpeg extraction, the growing cue feed and its route |
| `src/directStream/torrent/subtitles/synced.ts`, `claude/streaming/torrent/vad.py` | Wyzie Synced: the `POST /sync` client, the background job and its outcome file; the speech detector |
| `src/directStream/outsideSubtitles.ts`, `titleSubtitles.ts` | A cloud stream with no English subtitle: asking the subtitle services, the per-title folder and its files |
| `src/directStream/torrent/subtitles/whisper.ts`, `claude/streaming/torrent/whisper.py` | Whisper, the last subtitle tier of a torrent session: the tier, the ffmpeg audio cutter, the worker client and the faster-whisper worker |
| `src/directStream/evidence.ts` | The stream evidence log, the pass-through's observer, snapshots |
| `src/directStream/ahead.ts` | The next episode, fetched while one plays: when, from where, and how it gives way to the episode on screen |
| `src/directStream/screenWatch.ts`, `claude/streaming/chrome.mjs` (`SOAK_PROFILE`, `SOAK_PORT`), `claude/streaming/direct/cli.mjs` (`open --screen soak`, `soak-proof`) | The soak screen: what is on screen or being started and the pressure on its line; the second Chrome and its proof run |
| `src/directStream/downloads/`, `src/http/streamDownloadsApi.ts`, `web/src/components/movies/DownloadButton.tsx`, `web/src/lib/downloads.ts` | Downloads asked for: the queue (`service.ts`), the order (`plan.ts`), a season and its pack (`season.ts`), the round through WARP on the office network (`warp.ts`), `stream_downloads` (`repo.ts`); the `/api/stream/downloads` routes; the button, its menu and bar, and the page's polling |
| `src/directStream/picture.ts` | The picture check: frames through ffmpeg, the model's verdict, the kept verdicts; `vetted` in `service.ts` resolves until one passes, waiting `CHECK_HEAD_MS` for a look when a page is waited for |
| `src/directStream/torrent/candidates.ts`, `src/http/streamTorrentCandidatesApi.ts`, `web/src/components/movies/TorrentsModal.tsx` | The torrent candidates of a title and the blacklist: the rows and their tags, the `/api/stream/torrents` routes, the title page's list |
| `src/directStream/torrent/marks.ts` | `stream_torrent_marks`: per info hash, the file's tag languages, the language heard, the owner's blacklist (`TorrentMarksRepo`, its only writer) |
| `src/directStream/audioLang.ts` | The cloud audio-language check: ~30 s of audio through ffmpeg and Whisper's `detect`, a dub told from the original, the kept verdicts; run in the same `vetted` loop |
| `src/directStream/delivery.ts` | A provider's delivery verdict from the evidence log; `switchSource` in `service.ts` moves a stalling session |
| `src/http/streamEvidenceApi.ts` | The page's log lines, the snapshot and the evidence read routes |
| `src/directStream/lookup.ts`, `match.ts` | Words, a movie id or a title key to a TMDB title; the exact-title rule |
| `src/mcp/directStreamTools.ts` | `direct_stream_find`, `direct_stream_play`, `direct_stream_sources`, `direct_stream_update_source`, `direct_stream_discover`, `direct_stream_torrents` |
| `src/directStream/discover.ts`, `episodePick.ts` | Language names, name ranking and the release window; which episode a series or an absolute number plays |
| `claude/skills/direct-stream/` | The `/direct-stream` skill |
| `claude/skills/report-stream-bug/` | The `/report-stream-bug` skill: `collect.sh`, `netcheck.mjs` (the measurement), `diagnose.mjs` (the known causes) |
| `src/directStream/subtitleCheck/` | `/sync-subtitle`: `match.ts` (text and timing of a subtitle against heard lines, re-timing), `checker.ts` (hear, judge, choose, keep), `candidates.ts` (the services' other files), `subjects.ts` (a session or a title as something to check) |
| `src/mcp/subtitleCheckTools.ts`, `claude/skills/sync-subtitle/` | `direct_stream_sync_subtitle` and the `/sync-subtitle` skill |
| `src/mcp/streamingTools.ts` | `streaming_find`, `streaming_play` |
| `src/chat/prompt.ts` | When the chat bar looks and when it plays |

## Proving a change

The feature map entry is `.claude/skills/verify-notesd/features/streaming.md`.

- Matching, result building and the tools are unit-tested with no network:
  `npx vitest run tests/unit/scripts tests/unit/streaming.test.ts tests/unit/mcp.streamingTools.test.ts`.
- A lookup on the live site is free: `node claude/streaming/cli.mjs lk21 ready or not 2019`.
  The idlix one opens the streaming Chrome, minimized.
- Playing is proven only live, and it takes over the screen and starts a film with sound:
  `node claude/streaming/cli.mjs lk21 --play <film>`. Run it when the owner expects it. A
  throwaway daemon never has the streaming tools (`deps.streaming` is unset), so they answer
  `streaming_off` there.
- Direct streaming: the feature map entry is `.claude/skills/verify-notesd/features/direct-streaming.md`.
  `verify.sh up --direct-stream` drives it against a fake resolver and a fixture stream host, never
  a provider or Chrome; every other throwaway run has it off.
- The soak screen: `scripts/direct-stream/soak.sh RUN` on `verify.sh up --direct-stream --torrent` (an owner's stream
  on screen, then a soak ask through the fake CLI: `open --screen soak`, the owner's stream kept, no play row, the
  `torrent` channel, `soak` in the play log; then a held ask); the second Chrome live by
  `node claude/streaming/direct/cli.mjs soak-proof --seconds 60`; the driver by `python3 soak.py --self-test`. See the
  feature map entry.
- `/sync-subtitle`: `npx vitest run tests/unit/directStream/subtitleCheck tests/unit/mcp.subtitleCheckTools.test.ts`
  (a fake cutter and transcriber over a made-up film; a session and a download as subjects over real
  shelves in a temporary folder). The throwaway daemon has no Whisper, so the tool answers
  `subtitle_check_off` there.
- `/report-stream-bug`: `npx vitest run tests/unit/scripts/reportStreamBug.test.ts` (a fake daemon
  and stream host; the known causes over `tests/fixtures/stream-report/`). On a throwaway daemon, the
  "/report-stream-bug" section of the feature map entry.
- The stream cache: `cache.sh RUN` on `verify.sh up --direct-stream` drives it against the fixture
  stream host's tokened HLS film (`mode` `hls_token`, `token_uses`, `fail_once`, `delay_ms`); the
  downloader's cases are `npx vitest run tests/unit/directStream/cache`.
- Torrents: `npx vitest run tests/unit/directStream/torrent` (the engine test seeds a generated torrent over
  loopback, DHT and trackers off) and `npm run test:int -- tests/integration/directStream.torrents.int.test.ts`;
  on a throwaway daemon `verify.sh up --torrent`, then `scripts/torrent/torrent.sh RUN` (the feature map's
  "Torrents" section). No throwaway daemon ever joins a real swarm.
- Downloads and the season story: `TORRENT_SEED_KBPS=20 verify.sh up --web --torrent`, then
  `scripts/direct-stream/downloads.sh RUN` (`downloads: PASS (story title season cache)`): a real torrent
  download of the fixture film and of the season pack from the loopback seeder, the bars on the title page,
  the Cache page's Downloading filter, and the season story pop-up from a story seeded into `movie_stories`;
  see the feature map entry. The pictures `download-bars.png`, `download-menu.png`, `season-story.png` and
  `cache-downloading.png` come from `npm run docs:shots -- streaming`, with `GET /api/stream/downloads` and
  `GET /api/stream/disk` answered by Playwright.
- A torrent play that starts fast (the side-by-side choice, subtitles behind the film, the pending
  answer, `starting` and the installer's check, an index left out): `scripts/torrent/speed.sh RUN` on
  `NOTESD_TORRENT_SUBTITLE_WAIT_MS=1500 verify.sh up --torrent`; see the feature map entry.
- An expired token, per engine: HLS in `scripts/stream/player.steps.mjs` (J3), DASH in
  `scripts/stream/dash-expiry.steps.mjs`, which plays an ffmpeg-made DASH film from the fixture
  stream host through the real pass-through and expires its token mid-film.
- The player page on a torrent: `torrent-player.steps.mjs` on `verify.sh up --web` (the session and
  the torrent routes faked, a 300 s film made with ffmpeg) and `torrent-live.steps.mjs` on
  `verify.sh up --web --direct-stream --torrent` (a real torrent session); see the feature map entry.
- Seek previews: `seek-previews.steps.mjs` on `NOTESD_STREAM_PREVIEWS=on TORRENT_FIXTURE_FILE=<film.mp4> verify.sh up --web --torrent`
  plays a cached film and a torrent film with this machine's ffmpeg, hovers the timeline, and checks the
  frame on screen against the frame ffmpeg gives for that time, with a far-away frame as a control; see the
  feature map entry.
- The pictures of the player in this guide: `npm run docs:shots -- streaming`
  (`scripts/docs/shots/streaming.mjs`). They come from a throwaway daemon's real page build, with
  the session, the pass-through and the torrent routes answered by Playwright the way the steps
  above do; the film is the trailer of Sintel (© Blender Foundation, CC BY 3.0), fetched once
  from download.blender.org and cut into a two-rendition HLS stream (offline, a generated test
  picture stands in). The play menu and the Trending pictures are the movies guide's
  ([movies.md](movies.md#proving-a-change)).
