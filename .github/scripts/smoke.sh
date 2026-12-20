#!/usr/bin/env bash
# حم ١٤ smoke test on the emulator: install, launch, start playback from the app's own UI,
# open the player, and judge PASS/FAIL. Everything lands in ci-report.txt.
set +e

REPORT=ci-report.txt
: > "$REPORT"
say() { echo "$@" | tee -a "$REPORT"; }

APK=work/app/build/outputs/apk/debug/app-debug.apk
adb shell svc power stayon true >/dev/null 2>&1

adb install -r "$APK" 2>&1 | tee -a "$REPORT"
say "INSTALL_EXIT=$?"

adb shell am start -W -n com.flymagdyy.ham.v14/.MainActivity 2>&1 | tee -a "$REPORT"
sleep 18
PID=$(adb shell pidof com.flymagdyy.ham.v14 | tr -d '\r')
say "PID=$PID"
say "FOCUS_AFTER_LAUNCH=$(adb shell dumpsys window | grep mCurrentFocus | head -1)"

SIZE=$(adb shell wm size | tr -d '\r' | sed 's/.*: //')
W=$(echo "$SIZE" | cut -dx -f1)
H=$(echo "$SIZE" | cut -dx -f2)
say "SCREEN=$SIZE"

# press «اسمع الحكاية» on the featured card, the way a user starts a story
for Y in 46 50 42; do
  say "TAP_PLAY_AT=${W}x$((H * Y / 100))"
  adb shell input tap $((W * 65 / 100)) $((H * Y / 100))
  sleep 12
  adb shell dumpsys media_session > ms.txt 2>&1
  if grep -q 'com.flymagdyy.ham.v14' ms.txt; then
    say "SESSION_FOUND_AFTER_TAP=$Y"
    break
  fi
done

sleep 6
adb shell dumpsys media_session > ms.txt 2>&1
say "===== dumpsys activity services ====="
adb shell dumpsys activity services com.flymagdyy.ham.v14 >> "$REPORT" 2>&1

say "===== logcat (app pid) ====="
adb logcat -d --pid="$PID" > lc_pid.txt 2>&1
tail -150 lc_pid.txt >> "$REPORT"
say "===== logcat (crash + ham tags) ====="
adb logcat -d > lc.txt 2>&1
grep -iE 'Ham14|ExoPlayer|AudioTrack|MediaSessionService|AndroidRuntime|FATAL|ham\.v14' lc.txt | tail -120 >> "$REPORT"

# open the full player from the mini player near the bottom of the list
for Y in 88 92; do
  say "TAP_MINI_AT=${W}x$((H * Y / 100))"
  adb shell input tap $((W / 2)) $((H * Y / 100))
  sleep 6
  FOCUS=$(adb shell dumpsys window | grep mCurrentFocus | head -1)
  say "FOCUS_AFTER_MINI_TAP=$FOCUS"
  case "$FOCUS" in *PlayerActivity*) break ;; esac
done

PLAYING=$(grep -cE 'state=PlaybackState \{state=3|state=3,' ms.txt)
SESSIONS=$(grep -c 'com.flymagdyy.ham.v14' ms.txt)
say "SESSION_LINES=$SESSIONS"
say "PLAYING_LINES=$PLAYING"

RESULT=FAIL
if [ "$PLAYING" -gt 0 ]; then RESULT=PASS; fi
say "RESULT=$RESULT"

case "$FOCUS" in
  *PlayerActivity*) say "PLAYER_SCREEN=yes" ;;
  *) say "PLAYER_SCREEN=no" ;;
esac
