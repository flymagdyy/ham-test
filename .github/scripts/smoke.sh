#!/usr/bin/env bash
# حم ١٤ smoke test: install, launch, start native playback, open the player, judge PASS/FAIL.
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

JSON='{"id":"omar","url":"https://flymagdyy.github.io/ham-test/audio14/omar.webm","fallback":"https://flymagdyy.github.io/ham/media/omar/narration.mp3","title":"omar"}'

# A) plain start-service, then look at what the system says about it
say "===== start-service ====="
adb shell "am start-service -n com.flymagdyy.ham.v14/.PlaybackService -a com.flymagdyy.ham.v14PLAY --es data '$JSON'" 2>&1 | tee -a "$REPORT"
sleep 4
say "SERVICES_A=$(adb shell dumpsys activity services com.flymagdyy.ham.v14 | grep -c PlaybackService)"
say "----- service record (A) -----"
adb shell dumpsys activity services com.flymagdyy.ham.v14 | grep -A12 PlaybackService | head -40 >> "$REPORT"
say "----- app log after start-service -----"
adb logcat -d --pid="$PID" > lc_a.txt 2>&1
tail -60 lc_a.txt >> "$REPORT"
say "----- crash / exception lines -----"
adb logcat -d > lcall.txt 2>&1
grep -iE 'FATAL|Exception|IllegalState|SimpleCache|Caused by|Background start not allowed' lcall.txt | tail -40 >> "$REPORT"

# B) the same intent as a foreground service
say "===== start-foreground-service ====="
adb shell "am start-foreground-service -n com.flymagdyy.ham.v14/.PlaybackService -a com.flymagdyy.ham.v14PLAY --es data '$JSON'" 2>&1 | tee -a "$REPORT"
sleep 10
say "SERVICES_B=$(adb shell dumpsys activity services com.flymagdyy.ham.v14 | grep -c PlaybackService)"
adb shell dumpsys media_session > ms.txt 2>&1
say "SESSIONS_B=$(grep -c 'com.flymagdyy.ham.v14' ms.txt)"
adb logcat -d > lc_b.txt 2>&1
grep -iE 'Background start not allowed|ForegroundServiceStartNotAllowed|Ham14|ExoPlayer|PlaybackService|AndroidRuntime' lc_b.txt | tail -40 >> "$REPORT"

# C) if nothing started, press play in the app's own UI
if ! grep -q 'com.flymagdyy.ham.v14' ms.txt; then
  say "===== UI tap fallback ====="
  for Y in 45 50 40; do
    adb shell input tap $((W * 60 / 100)) $((H * Y / 100))
    sleep 10
    adb shell dumpsys media_session > ms.txt 2>&1
    if grep -q 'com.flymagdyy.ham.v14' ms.txt; then say "UI_TAP_WORKED=$Y"; break; fi
    say "UI_TAP_TRY=$Y NO_SESSION"
  done
fi

say "waiting 35s for playback to settle"
sleep 35
adb shell dumpsys media_session > ms.txt 2>&1
adb shell dumpsys audio > audio.txt 2>&1
say "===== full state lines ====="
grep -A3 'state=PlaybackState' ms.txt | head -20 >> "$REPORT"
say "===== dumpsys media_session ====="
grep -i -B2 -A10 'ham.v14' ms.txt | head -40 >> "$REPORT"
say "===== dumpsys audio (players) ====="
grep -iE 'state:started|state:stopped|piid' audio.txt | tail -20 >> "$REPORT"

# open the player from the mini player near the bottom
for Y in 88 92 84; do
  adb shell input tap $((W / 2)) $((H * Y / 100))
  sleep 5
  FOCUS=$(adb shell dumpsys window | grep mCurrentFocus | head -1)
  case "$FOCUS" in *PlayerActivity*) say "FOCUS_AFTER_MINI_TAP=$FOCUS"; break ;; esac
  say "MINI_TAP_TRY=$Y FOCUS=$FOCUS"
done

PLAYING=$(grep -cE 'state=PlaybackState \{state=3|state=3,' ms.txt)
SESSIONS=$(grep -c 'com.flymagdyy.ham.v14' ms.txt)
AUDIO_STARTED=$(grep -c 'state:started' audio.txt)
say "SESSION_LINES=$SESSIONS"
say "PLAYING_LINES=$PLAYING"
say "AUDIO_STARTED_LINES=$AUDIO_STARTED"

RESULT=FAIL
if [ "$PLAYING" -gt 0 ]; then RESULT=PASS; say "PASS_BY=media_session"; fi
if [ "$RESULT" = FAIL ] && [ "$AUDIO_STARTED" -gt 0 ]; then RESULT=PASS; say "PASS_BY=audio_track"; fi
say "RESULT=$RESULT"

case "$FOCUS" in
  *PlayerActivity*) say "PLAYER_SCREEN=yes" ;;
  *) say "PLAYER_SCREEN=no" ;;
esac
