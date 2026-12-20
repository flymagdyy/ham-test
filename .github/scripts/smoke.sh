#!/usr/bin/env bash
# حم ١٤ smoke test: install, launch, start playback from the app's own UI, then judge PASS/FAIL
# on the MediaSession state alone.
set +e

APK=${1:-work/app/build/outputs/apk/debug/app-debug.apk}
LABEL=${2:-cache}
REPORT=ci-report-$LABEL.txt
: > "$REPORT"
say() { echo "$@" | tee -a "$REPORT"; }

adb shell svc power stayon true >/dev/null 2>&1
adb install -r "$APK" 2>&1 | tee -a "$REPORT"
say "INSTALL_EXIT=$?"

adb shell am start -W -n com.flymagdyy.ham.v14/.MainActivity 2>&1 | tee -a "$REPORT"
sleep 15
PID=$(adb shell pidof com.flymagdyy.ham.v14 | tr -d '\r')
say "PID=$PID"
say "FOCUS_AFTER_LAUNCH=$(adb shell dumpsys window | grep mCurrentFocus | head -1)"

SIZE=$(adb shell wm size | tr -d '\r' | sed 's/.*: //')
W=$(echo "$SIZE" | cut -dx -f1)
H=$(echo "$SIZE" | cut -dx -f2)
say "SCREEN=$SIZE"

# Tap points over the featured card until the service logs that it received a play request.
played=0
for Y in 45 50 40 55 35 60; do
  for X in 60 50 70; do
    adb shell input tap $((W * X / 100)) $((H * Y / 100))
    sleep 4
    adb logcat -d > lc_try.txt 2>&1
    if grep -q 'play request' lc_try.txt; then
      say "TAP_WORKED_AT=${X}x${Y}"
      played=1
      break
    fi
  done
  if [ "$played" -eq 1 ]; then break; fi
done
say "PLAYED=$played"

if [ "$played" -eq 0 ]; then
  adb logcat -d > lc_a.txt 2>&1
  grep -iE 'Ham14|PlaybackService|FATAL|AndroidRuntime' lc_a.txt | tail -25 >> "$REPORT"
fi

say "waiting 35s for playback to settle"
sleep 35

adb shell dumpsys media_session > ms.txt 2>&1
adb shell dumpsys audio > audio.txt 2>&1
adb logcat -d > lc.txt 2>&1

say "===== app play log ====="
grep -E 'Ham14' lc.txt | tail -15 >> "$REPORT"
say "===== media session state ====="
grep -A4 'com.flymagdyy.ham.v14' ms.txt | grep -E 'package=|state=|metadata:|active item' | head -12 >> "$REPORT"
say "===== full state lines ====="
grep -A2 'state=PlaybackState' ms.txt | head -12 >> "$REPORT"
say "===== audio players ====="
grep -iE 'state:started|state:paused' audio.txt | tail -10 >> "$REPORT"

FOCUS=""
for Y in 88 84 92; do
  adb shell input tap $((W / 2)) $((H * Y / 100))
  sleep 5
  FOCUS=$(adb shell dumpsys window | grep mCurrentFocus | head -1)
  case "$FOCUS" in *PlayerActivity*) break ;; esac
done
say "FOCUS_AFTER_MINI_TAP=$FOCUS"

PLAYING=$(grep -cE 'state=PlaybackState \{state=3|state=3,' ms.txt)
SESSIONS=$(grep -c 'com.flymagdyy.ham.v14' ms.txt)
AUDIO_STARTED=$(grep -c 'state:started' audio.txt)
say "SESSION_LINES=$SESSIONS"
say "PLAYING_LINES=$PLAYING"
say "AUDIO_STARTED_LINES=$AUDIO_STARTED"

RESULT=FAIL
if [ "$PLAYING" -gt 0 ]; then RESULT=PASS; say "PASS_BY=media_session_state3"; fi
say "RESULT=$RESULT"

case "$FOCUS" in
  *PlayerActivity*) say "PLAYER_SCREEN=yes" ;;
  *) say "PLAYER_SCREEN=no" ;;
esac
