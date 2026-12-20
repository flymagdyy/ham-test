#!/usr/bin/env bash
# حم ١٤ smoke test on the emulator: install, launch, start playback, open the player.
# Writes everything to ci-report.txt so the next step can print it and judge PASS/FAIL.
set +e

REPORT=ci-report.txt
: > "$REPORT"
say() { echo "$@" | tee -a "$REPORT"; }

APK=work/app/build/outputs/apk/debug/app-debug.apk
adb shell svc power stayon true >/dev/null 2>&1

adb install -r "$APK" 2>&1 | tee -a "$REPORT"
say "INSTALL_EXIT=$?"

adb shell am start -W -n com.flymagdyy.ham.v14/.MainActivity 2>&1 | tee -a "$REPORT"
sleep 15
say "PID=$(adb shell pidof com.flymagdyy.ham.v14 | tr -d '\r')"
say "FOCUS_AFTER_LAUNCH=$(adb shell dumpsys window | grep mCurrentFocus | head -1)"

# start playback the same way the web layer does: the service's PLAY intent
JSON='{"id":"omar","url":"https://flymagdyy.github.io/ham-test/audio14/omar.webm","fallback":"https://flymagdyy.github.io/ham/media/omar/narration.mp3","title":"omar"}'
adb shell "am start-foreground-service -n com.flymagdyy.ham.v14/.PlaybackService -a com.flymagdyy.ham.v14PLAY --es data '$JSON'" 2>&1 | tee -a "$REPORT"
say "SERVICE_EXIT=$?"
sleep 20

say "===== dumpsys media_session ====="
adb shell dumpsys media_session > ms.txt 2>&1
cat ms.txt >> "$REPORT"

say "===== logcat (app) ====="
adb logcat -d > lc.txt 2>&1
grep -iE 'Ham14|ExoPlayer|AudioTrack|MediaSession|AndroidRuntime|ham\.v14' lc.txt | tail -120 >> "$REPORT"

SIZE=$(adb shell wm size | tr -d '\r' | sed 's/.*: //')
W=$(echo "$SIZE" | cut -dx -f1)
H=$(echo "$SIZE" | cut -dx -f2)
say "SCREEN=$SIZE"

# open the full player by tapping the mini player at the bottom of the list
adb shell input tap $((W / 2)) $((H * 96 / 100))
sleep 8
FOCUS=$(adb shell dumpsys window | grep mCurrentFocus | head -1)
say "FOCUS_AFTER_TAP=$FOCUS"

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
