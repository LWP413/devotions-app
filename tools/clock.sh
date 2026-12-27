#!/usr/bin/env bash
# Starts "Update app and notify" at the right times.
#
# GitHub's own timer can start hours late or skip a run, so it can't be trusted with "05:05".
# Instead, clock.yml starts this script well ahead of time and it waits. Extra starts are
# harmless: they see that an earlier one is already waiting, and stop.
set -euo pipefail

# ---- settings, in South African time ----
EVERY_DAY='05:05 05:17 05:40'      # everything on the website and Luke's channel is out at 05:00
SUNDAY='11:00 11:30 12:00 12:30 13:00 13:30 14:00 14:30 15:00'   # until the day's sermon is found
# -----------------------------------------
export TZ=SAST-2                   # UTC+2 all year
LONGEST=20400                      # GitHub stops a job after 6 hours, so wait at most 5 h 40 min
API="repos/$REPO/actions/workflows"

say() { echo "$(date '+%a %H:%M:%S') $*"; }
check_now() {
  for try in 1 2 3; do
    gh api -X POST "$API/daily.yml/dispatches" -f ref=main && { say 'Started a check.'; return; }
    sleep 20
  done
  say '::error::Could not start a check.'; return 1
}
sermon_found() {
  local newest
  newest=$(gh api "repos/$REPO/contents/app/data/sermons/index.json" -H 'Accept: application/vnd.github.raw+json' --jq '.items[0].date' || true)
  [ "${newest:0:10}" = "$(date +%F)" ]
}
# All the check times from yesterday to tomorrow, in seconds, in order.
all_times() {
  local d day t
  for d in -1 0 1; do
    day=$(date -d "$(date +%F) $d day" +%F)
    for t in $EVERY_DAY $([ "$(date -d "$day" +%u)" = 7 ] && echo "$SUNDAY"); do date -d "$day $t" +%s; done
  done
}

start=$(date +%s)
waiting=$(gh api "$API/clock.yml/runs?per_page=30" --jq "[.workflow_runs[] | select(.status != \"completed\" and .id < $RUN_ID and .id != ${AFTER:-0})] | length" || echo 0)
if [ "$waiting" != 0 ]; then say 'An earlier clock is already waiting.'; exit 0; fi

# If a check should have happened in the last 4 hours and didn't, do it now.
missed=''
for t in $(all_times); do if [ "$t" -le "$start" ] && [ "$t" -gt $((start - 14400)) ]; then missed=$t; fi; done
if [ "${CHECK_NOW:-}" = true ]; then check_now
elif [ -n "$missed" ]; then
  last=$(gh api "$API/daily.yml/runs?per_page=1" --jq '.workflow_runs[0].created_at' || true)
  if [ -n "$last" ] && [ "$(date -d "$last" +%s)" -lt "$missed" ]; then say 'A check was missed.'; check_now; fi
fi

done_until=$start
while :; do
  next=''
  for t in $(all_times); do if [ "$t" -gt "$done_until" ]; then next=$t; break; fi; done
  now=$(date +%s)
  if [ $((next - start)) -gt $LONGEST ]; then
    # Too long for this job. If it is still soon, hand over to a fresh one; otherwise the timer will start one later.
    if [ $((next - now)) -le $LONGEST ] && [ "$start" != "$done_until" ]; then
      gh api -X POST "$API/clock.yml/dispatches" -f ref=main -f "inputs[after]=$RUN_ID"; say 'Handed over to a new clock.'
    fi
    say "Finished. The next check is $(date -d "@$next" '+%a %H:%M')."; exit 0
  fi
  say "Waiting for $(date -d "@$next" '+%a %H:%M')."
  if [ "$next" -gt "$now" ]; then sleep $((next - now)); fi
  if [ "$(date -d "@$next" +%H)" -ge 11 ] && sermon_found; then say "Today's sermon has been found."; exit 0; fi
  check_now || true
  done_until=$next
done
