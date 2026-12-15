#!/usr/bin/env bash
# soak.sh RUN [play|held ...]: the soak screen (a torrent play asked with `screen: "soak"`, played in a second Chrome
# that never shows) on a `verify.sh up --direct-stream --torrent` run. The owner's stream is a cloud play of How to Make
# a Killing (TMDB movie 467905; the fake resolver, mode hls) whose page is played here by hand: its first position
# report, then one every 5 s behind the stages, as web/src/stream sends them (no stall, 60 s buffered).
#   play  a soak ask for The Dog Stars (movie 990002, the loopback seeder's film through the fake index) answers 200
#         with ok, page_url, session and attempts; the fake CLI got exactly one more call to open, and it is
#         `open <url>/stream/<soak session>?screen=soak --screen soak` (no --fullscreen); the soak page reports once; then
#         GET /api/movies/player still answers the owner's session as `stream` and names the soak session nowhere, no
#         movie_plays row names the soak session or the soak title, the title's channel is `torrent` with the
#         session's info hash, the soak's stream_play_log row has soak = true, and the owner's row is not ended
#         (never `replaced`).
#   held  the owner's page reports a stall and 3 s of buffer while playing: a soak ask for Bad Apples (movie 990003)
#         answers 409 {error: "soak_held", reason: "screen_pressure"} (the answer soak.py waits out and asks again),
#         opens nothing and writes no stream_play_log row for that title.
# No stage named: play held. Ends with `soak: PASS (<stages>)`; the first failed check stops it with
# `soak: FAIL at <stage>`. Nothing of the owner's is reached: the opens go to the fake CLI (calls.jsonl), the torrent
# to the loopback seeder, and WARP is pinned off. Never runs the owner's soak.py.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
V="$HERE/../verify.sh"
VERIFY_HOME="${VERIFY_HOME:-$HOME/.local/state/notesd-verify}"
RUN=${1:?usage: soak.sh RUN [play|held ...]}
shift
WANTED=("$@")
if [ ${#WANTED[@]} -eq 0 ]; then WANTED=(play held); fi
DIR="$VERIFY_HOME/$RUN"
DIRECT="$DIR/direct"
TOR="$DIR/torrent"
J="$DIR/soak-journey"
[ -s "$DIRECT/upstream.json" ] || { echo "soak: $RUN was not started with --direct-stream" >&2; exit 2; }
[ -s "$TOR/index.port" ] || { echo "soak: $RUN was not started with --torrent" >&2; exit 2; }
DB="$(cat "$DIR/db")"
URL="http://127.0.0.1:$(cat "$DIR/port")"
mkdir -p "$J"
OWNER_FILM=467905
SOAK_FILM=990002
HELD_FILM=990003
STAGE=start
CODE=""
BODY=""
OWNER=""
SOAK=""
BEAT_PID=""

stage() { STAGE=$1; echo "== $STAGE"; }
ok() { echo "   ok  $*"; "$V" note "$RUN" "soak journey $STAGE: $*"; }
pass() { echo "PASS $STAGE"; }
fail() {
  echo "soak: FAIL at $STAGE: $*" >&2
  "$V" note "$RUN" "soak journey FAIL at $STAGE: $*" || true
  exit 1
}
# api METHOD PATH [JSON]: through verify.sh (evidence saved, same-origin Origin sent); sets CODE and BODY.
api() {
  local out
  out="$("$V" api "$RUN" "$@" 2>/dev/null)"
  CODE="$(sed -n 's/^< HTTP \([0-9]*\).*/\1/p' <<<"$out" | head -1)"
  BODY="$(sed '1,/^< HTTP /d' <<<"$out")"
}
q() {
  printf 'begin read only;\n%s;\nrollback;\n' "$1" \
    | docker exec -i mcp-notes-pg-verify psql -X -q -tA -v ON_ERROR_STOP=1 -U postgres -d "$DB" \
    | sed '/^BEGIN$/d;/^ROLLBACK$/d'
}
# until_row SQL WANT: the query reads WANT within 10 s (the play log writes behind the answer), else FAIL.
until_row() {
  local got="" i
  for i in $(seq 1 20); do
    got="$(q "$1")"
    [ "$got" = "$2" ] && return 0
    sleep 0.5
  done
  fail "wanted [$2], read [$got] from: $1"
}
calls_of() { if [ -f "$DIRECT/calls.jsonl" ]; then jq -s --arg v "$1" '[.[] | select(.args[0] == $v)] | length' "$DIRECT/calls.jsonl"; else echo 0; fi; }
on_screen() { curl -sS "$URL/api/movies/player" | jq -r '.stream.session_id // empty'; }
# owner_report POSITION STALLS BUFFER_S: the owner's page reports while playing; prints the HTTP status.
owner_report() {
  curl -sS -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -H "Origin: $URL" \
    -d "{\"position_s\":$1,\"duration_s\":6000,\"paused\":false,\"buffer_s\":$3,\"stats\":{\"load\":\"ownerAAA1\",\"first_frame_ms\":800,\"played_ms\":$(($1 * 1000)),\"stalls\":$2,\"stalled_ms\":$(($2 * 2000)),\"waits\":0,\"waited_ms\":0,\"errors\":0}}" \
    "$URL/api/stream/sessions/$OWNER/position"
}
stop_beats() {
  rm -f "$J/beating"
  if [ -n "$BEAT_PID" ]; then wait "$BEAT_PID" 2>/dev/null || true; fi
  BEAT_PID=""
}
trap stop_beats EXIT
# owner_on_screen: the owner's cloud play, its page's first report, then a report every 5 s in the background.
owner_on_screen() {
  [ -z "$OWNER" ] || return 0
  echo hls >"$DIRECT/mode"
  rm -f "$DIRECT/no_subtitle"
  api POST /api/stream/play "{\"kind\":\"movie\",\"tmdb_id\":$OWNER_FILM,\"provider\":\"cloud\"}"
  [ "$CODE" = 200 ] || fail "the owner's play answered $CODE: $BODY"
  OWNER="$(jq -r .session.session_id <<<"$BODY")"
  [ "$(owner_report 5 0 60)" = 200 ] || fail "the owner's first report was refused"
  for _ in $(seq 1 20); do [ "$(on_screen)" = "$OWNER" ] && break; sleep 0.5; done
  [ "$(on_screen)" = "$OWNER" ] || fail "the owner's play ${OWNER:0:6} is not the stream on screen"
  touch "$J/beating"
  (
    p=5
    while [ -f "$J/beating" ]; do
      sleep 5
      p=$((p + 5))
      if [ -f "$J/beating" ]; then owner_report "$p" 0 60 >/dev/null || true; fi
    done
  ) &
  BEAT_PID=$!
  ok "the owner's stream ${OWNER:0:6} (cloud, movie $OWNER_FILM) is on screen and reports every 5 s"
}

stage_play() {
  stage play
  owner_on_screen
  echo ok >"$TOR/index-mode"
  local opens args hash
  opens=$(calls_of open)
  api POST /api/stream/play "{\"kind\":\"movie\",\"tmdb_id\":$SOAK_FILM,\"provider\":\"torrent\",\"screen\":\"soak\"}"
  [ "$CODE" = 200 ] || fail "the soak ask answered $CODE: $BODY"
  [ "$(jq -r '[.ok, (.page_url | type), (.session.session_id | type), (.attempts | type)] | map(tostring) | join(",")' <<<"$BODY")" = "true,string,string,array" ] \
    || fail "the soak answer is not {ok, page_url, session, attempts}: $(jq -c 'del(.attempts)' <<<"$BODY")"
  [ "$(jq -r .session.provider <<<"$BODY")" = Torrent ] || fail "the soak session's provider is $(jq -r .session.provider <<<"$BODY")"
  SOAK="$(jq -r .session.session_id <<<"$BODY")"
  hash="$(jq -r .session.torrent.info_hash <<<"$BODY")"
  ok "the soak ask played movie $SOAK_FILM from the torrent $hash as session ${SOAK:0:6}"
  [ "$(calls_of open)" = $((opens + 1)) ] || fail "expected exactly one more open, the fake CLI got $(($(calls_of open) - opens))"
  args="$(jq -s -c '[.[] | select(.args[0] == "open")][-1].args' "$DIRECT/calls.jsonl")"
  jq -e --arg sid "$SOAK" '.[0] == "open" and (.[1] | endswith("/stream/" + $sid + "?screen=soak")) and .[2:] == ["--screen", "soak"]' <<<"$args" >/dev/null \
    || fail "the soak page was opened with $args"
  ok "the fake CLI got $args: the soak screen, no --fullscreen"
  [ "$(curl -sS -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -H "Origin: $URL" \
    -d '{"position_s":5,"duration_s":600,"paused":false,"stats":{"load":"soakAAAA1","first_frame_ms":900,"played_ms":5000,"stalls":0,"stalled_ms":0,"waits":0,"waited_ms":0,"errors":0}}' \
    "$URL/api/stream/sessions/$SOAK/position")" = 200 ] || fail "the soak page's report was refused"
  until_row "select c.channel || '|' || coalesce(c.info_hash, '-') from movie_title_channels c join movie_titles t on t.id = c.title_id where t.kind = 'movie' and t.tmdb_id = $SOAK_FILM" "torrent|$hash"
  ok "the soak title's channel is torrent, info hash $hash"
  sleep 1
  api GET /api/movies/player
  [ "$(jq -r '.stream.session_id // empty' <<<"$BODY")" = "$OWNER" ] || fail "the stream on screen is $(jq -c .stream <<<"$BODY"), not the owner's ${OWNER:0:6}"
  [ "$(jq --arg s "$SOAK" '[.. | strings | select(contains($s))] | length' <<<"$BODY")" = 0 ] || fail "the player state names the soak session: $BODY"
  ok "GET /api/movies/player still answers the owner's session as stream and names the soak session nowhere"
  [ "$(q "select count(*) from movie_plays where stream_session = '$SOAK'")" = 0 ] || fail "a movie_plays row names the soak session"
  [ "$(q "select count(*) from movie_plays p join movie_titles t on t.id = p.title_id where t.kind = 'movie' and t.tmdb_id = $SOAK_FILM")" = 0 ] \
    || fail "a movie_plays row was written for the soak title"
  ok "no movie_plays row for the soak session or its title"
  until_row "select soak::text from stream_play_log where session = '$SOAK'" true
  [ "$(q "select coalesce(ended, '-') from stream_play_log where session = '$OWNER'")" = "-" ] \
    || fail "the owner's play log row is ended $(q "select ended from stream_play_log where session = '$OWNER'")"
  ok "the soak's play log row has soak = true (shared_line $(q "select shared_line::text from stream_play_log where session = '$SOAK'")); the owner's row is still open"
  pass
}

stage_held() {
  stage held
  owner_on_screen
  stop_beats
  local opens
  opens=$(calls_of open)
  [ "$(owner_report 3000 1 3)" = 200 ] || fail "the owner's stall report was refused"
  api POST /api/stream/play "{\"kind\":\"movie\",\"tmdb_id\":$HELD_FILM,\"provider\":\"torrent\",\"screen\":\"soak\"}"
  [ "$CODE" = 409 ] || fail "the soak ask under a stalling stream answered $CODE: $BODY"
  [ "$(jq -r '(.error // "-") + "|" + (.reason // "-")' <<<"$BODY")" = "soak_held|screen_pressure" ] || fail "the held answer is $BODY"
  [ "$(calls_of open)" = "$opens" ] || fail "the held ask opened a page"
  sleep 2
  [ "$(q "select count(*) from stream_play_log where kind = 'movie' and tmdb_id = $HELD_FILM")" = 0 ] || fail "the held ask wrote a play log row"
  ok "under the owner's stall the soak ask is 409 soak_held screen_pressure: no open, no play log row"
  pass
}

for s in "${WANTED[@]}"; do
  case "$s" in
    play | held) "stage_$s" ;;
    *) fail "unknown stage $s" ;;
  esac
done
STAGE=all
stop_beats
echo "soak: PASS (${WANTED[*]})"
"$V" note "$RUN" "soak journey: PASS (${WANTED[*]})"
