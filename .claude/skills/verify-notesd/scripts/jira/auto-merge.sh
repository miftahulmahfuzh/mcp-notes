#!/usr/bin/env bash
# auto-merge.sh RUN: the Jira watch entry's auto-merge journey (features/jira-watch.md) on a throwaway
# daemon. Start the run with the Jira settings set (the queue runs only then), Claude pointed at a path that
# is not executable and session ingest off (seeded sessions must never be summarized by a billed model), and
# keep the four exported for this script: its restart stage starts the daemon again from this shell's
# environment. Never against the live daemon on 7317, its switch, or a real ticket session.
#
#   export JIRA_WATCH_BASE_URL=http://127.0.0.1:9 JIRA_WATCH_REPO_DIR="$PWD" NOTESD_CLAUDE_BIN=/nonexistent/claude NOTESD_SESSIONS=off
#   V=.claude/skills/verify-notesd/scripts/verify.sh; $V up
#   .claude/skills/verify-notesd/scripts/jira/auto-merge.sh <RUN>
#
# It seeds five ticket sessions (jira_watch_issues and the session tables, a live-registry file per session
# held alive by a sleep, a fake tmux pane id for each), switches auto-merge on and off and resumes
# the queue over HTTP, writes each merge's prompt and reply the way the ingester would, and checks what the
# queue typed into the fake tmux (calls.log), the run's database and GET /api/jira/sessions. Nothing reaches
# Jira, a real tmux or a real Claude Code session, and no model is called. Each wait is bounded by the queue's
# 30 s tick; a run takes about five minutes. The first failed check stops it with `journey: FAIL at <stage>`;
# a pass ends with `journey: PASS (<n> stages)`. Run from the checkout under test.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
V="$HERE/../verify.sh"
VERIFY_HOME="${VERIFY_HOME:-$HOME/.local/state/notesd-verify}"
RUN=${1:?usage: auto-merge.sh RUN}
DIR="$VERIFY_HOME/$RUN"
[ -f "$DIR/port" ] && [ -f "$DIR/db" ] || { echo "journey: no run $RUN under $VERIFY_HOME" >&2; exit 2; }
for var in JIRA_WATCH_BASE_URL JIRA_WATCH_REPO_DIR NOTESD_CLAUDE_BIN NOTESD_SESSIONS; do
  printenv "$var" >/dev/null || { echo "journey: export $var as it was given to up (see the header)" >&2; exit 2; }
done
[ ! -x "$NOTESD_CLAUDE_BIN" ] || { echo "journey: NOTESD_CLAUDE_BIN must point nowhere, not at a real claude" >&2; exit 2; }
[ "$NOTESD_SESSIONS" = off ] || { echo "journey: NOTESD_SESSIONS must be off (no ingest or summary over seeded sessions)" >&2; exit 2; }
# Only ever against a verify run's recording fake tmux.
grep -q 'fake-tmux.sh' "$DIR/env.sh" || { echo "journey: $RUN does not run the fake tmux; refusing" >&2; exit 2; }

DB="$(cat "$DIR/db")"
PORT="$(cat "$DIR/port")"
TMUXD="$DIR/tmux"
CALLS="$TMUXD/calls.log"
REG="$DIR/claude/sessions"
HOST="$(hostname)"
KEYS=(AM-1 AM-2 AM-3 AM-4 AM-5)
SIDS=(
  a0000000-0000-4000-8000-000000000001
  a0000000-0000-4000-8000-000000000002
  a0000000-0000-4000-8000-000000000003
  a0000000-0000-4000-8000-000000000004
  a0000000-0000-4000-8000-000000000005
)
NODES=(J1-AA J1-BB J1-CC J1-DD J1-EE)
PANES=(%71 %72 %73 %74 %75)
SOURCES=(watch manual watch watch watch)
AGES=(50 40 30 20 10) # minutes since each session opened: AM-1 is the oldest
REPLIES=(
  $'JIRA-SESSION-RESULT: ready-fix\n\nFixed on fix/AM-1: the root cause, the change and its proof (seeded).'
  $'JIRA-SESSION-RESULT: ready-no-fix\n\nNothing to change in this repository: the gateway answers 500 (seeded).'
  $'JIRA-SESSION-RESULT: blocked\n\nCould not reproduce; a question for you below (seeded).'
  $'Fixed and pushed fix/AM-4. Waiting for you to merge (seeded, an old prompt with no result line).'
  $'JIRA-SESSION-RESULT: ready-fix\n\nFixed on fix/AM-5: the root cause, the change and its proof (seeded).'
)
STAGE=start
STAGES=0
CODE=""
BODY=""
declare -A HOLDER=()

cleanup() {
  local p
  for p in "${HOLDER[@]}"; do kill "$p" 2>/dev/null || true; done
}
trap cleanup EXIT

stage() { STAGE=$1; STAGES=$((STAGES + 1)); echo "== $STAGE"; }
ok() { echo "   ok  $*"; "$V" note "$RUN" "auto-merge journey $STAGE: $*"; }
fail() {
  echo "journey: FAIL at $STAGE: $*" >&2
  "$V" note "$RUN" "auto-merge journey FAIL at $STAGE: $*" || true
  exit 1
}
# sq TEXT: TEXT as a SQL string literal.
sq() { local s=${1//\'/\'\'}; printf "'%s'" "$s"; }
# q SQL: the query's value(s) from the run's database, in a read-only transaction.
q() {
  printf 'begin read only;\n%s;\nrollback;\n' "$1" \
    | docker exec -i mcp-notes-pg-verify psql -X -q -tA -v ON_ERROR_STOP=1 -U postgres -d "$DB" \
    | sed '/^BEGIN$/d;/^ROLLBACK$/d'
}
# wait_q SQL WANT [SECONDS]: poll until the query prints WANT.
wait_q() {
  local sql=$1 want=$2 secs=${3:-75} got="" i
  for ((i = 0; i < secs * 2; i++)); do
    got="$(q "$sql")"
    if [ "$got" = "$want" ]; then return 0; fi
    sleep 0.5
  done
  fail "waited ${secs}s for [$sql] = [$want], last [$got]"
}
# api METHOD PATH [JSON]: through verify.sh (loopback Origin, evidence saved); sets CODE and BODY.
api() {
  local out
  out="$("$V" api "$RUN" "$@" 2>/dev/null)"
  CODE="$(sed -n 's/^< HTTP \([0-9]*\).*/\1/p' <<<"$out" | head -1)"
  BODY="$(sed '1,/^< HTTP /d' <<<"$out")"
}
# sent: the keys whose merge_state is 'sent', comma-separated.
SENT="select coalesce(string_agg(key, ',' order by key), '') from jira_watch_issues where merge_state = 'sent'"
# state_of KEY: SQL for that ticket's merge_state ('' when null).
state_of() { echo "select coalesce(merge_state, '') from jira_watch_issues where key = $(sq "$1")"; }
# count PATTERN: lines of calls.log matching the Perl regex (0 when nothing was called yet).
count() {
  [ -f "$CALLS" ] || { echo 0; return; }
  grep -cP "$1" "$CALLS" || true
}
# typed PANE: how many times something was pasted into that fake pane.
typed() { count "^(-S\t[^\t]*\t)?paste-buffer\t.*\t-t\t$1\$"; }
# wait_typed PANE N: poll calls.log until that pane was pasted into N times (10 s).
wait_typed() {
  local i got=""
  for ((i = 0; i < 20; i++)); do
    got="$(typed "$1")"
    if [ "$got" = "$2" ]; then return 0; fi
    sleep 0.5
  done
  fail "$1 was pasted into $got times, want $2"
}
# live I STATUS: session I runs in its fake pane with that registry status (idle: waits for you; busy: works).
live() {
  local i=$1 status=$2 pid
  pid=${HOLDER[$i]:-}
  if [ -z "$pid" ]; then
    sleep 3600 </dev/null >/dev/null 2>&1 &
    pid=$!
    HOLDER[$i]=$pid
  fi
  mkdir -p "$REG"
  printf '{"pid":%d,"sessionId":"%s","cwd":"%s","kind":"interactive","entrypoint":"cli","status":"%s","tmux":"verify:@%d.%s","updatedAt":%s}\n' \
    "$pid" "${SIDS[$i]}" "$JIRA_WATCH_REPO_DIR" "$status" "$((70 + i))" "${PANES[$i]}" "$(date +%s%3N)" >"$REG/.$pid.tmp"
  mv "$REG/.$pid.tmp" "$REG/$pid.json"
}
# merge_reply I TEXT: what the ingester stores once session I answered the queue: the queue's prompt as
# seq 2, one second after it was sent, and the session's reply as seq 2, two seconds after.
merge_reply() {
  local i=$1 sid sent
  sid="$(sq "${SIDS[$i]}")"
  sent="(select merge_sent_at from jira_watch_issues where key = $(sq "${KEYS[$i]}"))"
  sleep 3
  "$V" exec "$RUN" "insert into cc_session_prompts (session_id, seq, at, text) values ($sid, 2, $sent + interval '1 second', 'p'); insert into cc_session_replies (session_id, seq, at, text) values ($sid, 2, $sent + interval '2 seconds', $(sq "$2"))" \
    >/dev/null 2>&1 || fail "writing the merge reply of ${KEYS[$i]} failed (see the newest exec evidence)"
}
# field JQ: the jq filter's compact output on the last BODY.
field() { jq -c "$1" <<<"$BODY"; }

stage seed
sql=""
for i in 0 1 2 3 4; do
  at="now() - interval '${AGES[$i]} minutes'"
  sql+="insert into cc_sessions (session_id, node_id, host, repo, cwd, name, entrypoint, started_at, last_active_at, summary, summary_sha, summarized_at, prompts_version, replies_version) values ($(sq "${SIDS[$i]}"), $(sq "${NODES[$i]}"), $(sq "$HOST"), 'agentic', $(sq "$JIRA_WATCH_REPO_DIR"), $(sq "${KEYS[$i]}"), 'cli', $at, $at, 'seeded', 'seeded', $at, 3, 1);"
  sql+="insert into jira_watch_issues (key, summary, issue_created_at, status, attempts, \"window\", session_id, source, seen_at, spawned_at) values ($(sq "${KEYS[$i]}"), $(sq "Seeded ticket ${KEYS[$i]}"), $at, 'spawned', 1, $(sq "verify:$((70 + i))"), $(sq "${SIDS[$i]}"), $(sq "${SOURCES[$i]}"), $at, $at);"
  sql+="insert into cc_session_prompts (session_id, seq, at, text) values ($(sq "${SIDS[$i]}"), 1, $at, $(sq "Work on Jira ticket ${KEYS[$i]} alone (seeded first prompt)."));"
  sql+="insert into cc_session_replies (session_id, seq, at, text) values ($(sq "${SIDS[$i]}"), 1, $at + interval '5 minutes', $(sq "${REPLIES[$i]}"));"
done
"$V" exec "$RUN" "$sql" >/dev/null 2>&1 || fail "seeding the five sessions failed (see the newest exec evidence)"
for i in 0 1 2 3; do live "$i" idle; done
live 4 busy
ok "five ticket sessions seeded in fake panes ${PANES[*]}; AM-5 busy"

stage defaults
api GET /api/jira/sessions
[ "$CODE" = 200 ] || fail "GET /api/jira/sessions answered $CODE"
got="$(jq -cS '.auto_merge' <<<"$BODY")"
[ "$got" = '{"current":null,"enabled":false,"halted":null,"queued":[]}' ] || fail "auto_merge on a database never switched: $got"
got="$(field '[.sessions[] | {key, report, merge}] | sort_by(.key)')"
want='[{"key":"AM-1","report":"ready-fix","merge":null},{"key":"AM-2","report":"ready-no-fix","merge":null},{"key":"AM-3","report":"blocked","merge":null},{"key":"AM-4","report":null,"merge":null},{"key":"AM-5","report":"ready-fix","merge":null}]'
[ "$got" = "$want" ] || fail "reports: $got"
ok "switch off, nothing queued, each session's report read from its last reply"

stage off-sends-nothing
sleep 35
[ "$(count "^(-S\t[^\t]*\t)?paste-buffer\t")" = 0 ] || fail "something was typed with the switch off"
ok "35 s with the switch off and two ready sessions: nothing typed"

stage refused-off-this-machine
for path in /api/jira/auto-merge /api/jira/auto-merge/resume; do
  code="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Origin: http://notesd-verify.example' \
    -H 'Content-Type: application/json' --data '{"enabled":true}' "http://127.0.0.1:$PORT$path")"
  [ "$code" = 403 ] || fail "POST $path from a foreign page answered $code, want 403"
done
[ "$(q "select coalesce((select auto_merge from jira_watch_state where id = 1), false)")" = f ] || fail "a refused POST changed the switch"
ok "both routes answer 403 to a foreign Origin; the switch is still off"

stage invalid-body
api POST /api/jira/auto-merge '{"enabled":"yes"}'
[ "$CODE" = 400 ] || fail "a string for enabled answered $CODE, want 400"
[ "$(field '.error')" = '"invalid_body"' ] || fail "error was $(field '.error')"
ok "a body that is not {enabled: boolean} answers 400 invalid_body"

stage switch-on
api POST /api/jira/auto-merge '{"enabled":true}'
[ "$CODE" = 200 ] || fail "switching on answered $CODE"
[ "$(field '.auto_merge.enabled')" = true ] || fail "answer: $BODY"
[ "$(field '.auto_merge.halted')" = null ] || fail "answer: $BODY"
[ "$(q "select auto_merge from jira_watch_state where id = 1")" = t ] || fail "the switch is not stored"
wait_q "$SENT" AM-1 75
ok "switched on; the oldest ready session AM-1 was claimed (merge_state sent)"

stage typed-into-the-oldest
wait_typed "${PANES[0]}" 1
[ "$(count "^(-S\t[^\t]*\t)?set-buffer\t.*\t--\tp\$")" -ge 1 ] || fail "the prompt does not start with the line p"
[ "$(count 'JIRA-MERGE-RESULT:')" -ge 1 ] || fail "the prompt does not ask for a JIRA-MERGE-RESULT line"
after="$(awk -F'\t' -v p="${PANES[0]}" 'found { print; exit } /paste-buffer/ && $NF == p { found = 1 }' "$CALLS")"
grep -qP "^(-S\t[^\t]*\t)?send-keys\t-t\t${PANES[0]}\tEnter\$" <<<"$after" || fail "Enter was not sent on its own after the paste: [$after]"
[ "$(count "^(-S\t[^\t]*\t)?(switch-client|select-window|select-pane)\t")" = 0 ] || fail "the owner's tmux client was moved"
api GET /api/jira/sessions
[ "$(field '.auto_merge.current')" = '"AM-1"' ] || fail "current: $(field '.auto_merge.current')"
[ "$(field '.sessions[] | select(.key == "AM-1") | .merge.state')" = '"sent"' ] || fail "AM-1 merge: $(field '.sessions[] | select(.key == "AM-1") | .merge')"
ok "the prompt was pasted into ${PANES[0]} once, Enter sent separately, no client switched; current AM-1"

stage one-in-flight
sleep 35
[ "$(typed "${PANES[1]}")" = 0 ] || fail "AM-2 was typed into while AM-1 was out"
[ "$(typed "${PANES[0]}")" = 1 ] || fail "AM-1 was typed into $(typed "${PANES[0]}") times"
ok "35 s with AM-1 out: nothing else typed, AM-1 not typed again"

stage merged-then-next
merge_reply 0 $'JIRA-MERGE-RESULT: merged\n\nOn main, deployed to staging, verified there, ticket commented and moved to fixed (seeded).'
wait_q "$(state_of AM-1)" merged 75
[ "$(q "select merge_done_at is not null from jira_watch_issues where key = 'AM-1'")" = t ] || fail "AM-1 has no merge_done_at"
wait_q "$SENT" AM-2 75
api GET /api/jira/sessions
[ "$(field '.sessions[] | select(.key == "AM-1") | .merge.state')" = '"merged"' ] || fail "AM-1 merge: $(field '.sessions[] | select(.key == "AM-1") | .merge')"
[ "$(field '.sessions[] | select(.key == "AM-1") | .last_prompt_by')" = '"auto"' ] || fail "AM-1 last_prompt_by: $(field '.sessions[] | select(.key == "AM-1") | .last_prompt_by')"
[ "$(field '.auto_merge.current')" = '"AM-2"' ] || fail "current: $(field '.auto_merge.current')"
wait_typed "${PANES[1]}" 1
ok "AM-1 recorded merged with its time, typed by auto; then AM-2 (started by hand) was sent"

stage restart-keeps-waiting
"$V" restart "$RUN" >/dev/null || fail "verify.sh restart failed"
PORT="$(cat "$DIR/port")"
sleep 40
[ "$(typed "${PANES[1]}")" = 1 ] || fail "AM-2 was typed into $(typed "${PANES[1]}") times across the restart"
[ "$(q "$(state_of AM-2)")" = sent ] || fail "AM-2 is $(q "$(state_of AM-2)") after the restart"
api GET /api/jira/sessions
[ "$(field '.auto_merge.enabled')" = true ] || fail "the switch did not survive the restart: $(field '.auto_merge')"
[ "$(field '.auto_merge.current')" = '"AM-2"' ] || fail "current after restart: $(field '.auto_merge.current')"
ok "after a daemon restart the switch is still on and AM-2 is still waited for, never typed again"

stage failed-halts
merge_reply 1 $'JIRA-MERGE-RESULT: failed\n\nStep: deploy_staging. The job timed out; everything is left as it was (seeded).'
wait_q "$(state_of AM-2)" failed 75
[ "$(q "select coalesce(auto_merge_halted_key, '') from jira_watch_state where id = 1")" = AM-2 ] || fail "no halt stored for AM-2"
api GET /api/jira/sessions
[ "$(field '.auto_merge.halted.key')" = '"AM-2"' ] || fail "halted: $(field '.auto_merge.halted')"
[ "$(field '.auto_merge.halted.reason | length > 0')" = true ] || fail "the halt has no reason"
live 4 idle
sleep 35
[ "$(typed "${PANES[4]}")" = 0 ] || fail "AM-5 was typed into while the queue was halted"
ok "AM-2 recorded failed and the queue halted at AM-2; AM-5, ready meanwhile, was not typed into"

stage resume
api POST /api/jira/auto-merge/resume
[ "$CODE" = 200 ] || fail "resume answered $CODE"
[ "$(field '.auto_merge.halted')" = null ] || fail "resume answer: $BODY"
[ "$(q "$(state_of AM-2)")" = failed ] || fail "resume changed AM-2 to $(q "$(state_of AM-2)")"
wait_q "$SENT" AM-5 75
wait_typed "${PANES[4]}" 1
ok "resume cleared the halt only (AM-2 stays failed) and the queue went on to AM-5"

stage never-typed
[ "$(typed "${PANES[2]}")" = 0 ] || fail "AM-3 (blocked) was typed into"
[ "$(typed "${PANES[3]}")" = 0 ] || fail "AM-4 (no result line) was typed into"
[ "$(typed "${PANES[0]}")" = 1 ] || fail "AM-1 was typed into $(typed "${PANES[0]}") times"
[ "$(typed "${PANES[1]}")" = 1 ] || fail "AM-2 was typed into $(typed "${PANES[1]}") times"
ok "blocked AM-3 and unmarked AM-4 never typed into; AM-1 and AM-2 once each"

stage switch-off
api POST /api/jira/auto-merge '{"enabled":false}'
[ "$CODE" = 200 ] || fail "switching off answered $CODE"
[ "$(field '.auto_merge.enabled')" = false ] || fail "answer: $BODY"
[ "$(q "select auto_merge from jira_watch_state where id = 1")" = f ] || fail "the switch is not stored off"
[ "$(q "$(state_of AM-5)")" = sent ] || fail "switching off dropped AM-5's merge: $(q "$(state_of AM-5)")"
ok "switched off; the merge already out (AM-5) is still followed"

"$V" note "$RUN" "auto-merge journey PASS ($STAGES stages)"
echo "journey: PASS ($STAGES stages)"
