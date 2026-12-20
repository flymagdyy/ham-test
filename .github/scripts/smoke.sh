#!/usr/bin/env bash
# حم ١٤ smoke test: install, launch, start playback from the app's own UI, open the player.
# Buttons are located by their Arabic label through a uiautomator dump, not guessed pixels.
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

dump_ui() {
  # the WebView exposes its accessibility tree a few seconds after the page paints
  for i in 1 2 3 4 5 6 7 8; do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    adb shell cat /sdcard/ui.xml > ui.xml 2>/dev/null
    B=$(wc -c < ui.xml 2>/dev/null)
    say "UI_DUMP_TRY=$i BYTES=$B"
    if [ "${B:-0}" -gt 4000 ]; then break; fi
    sleep 4
  done
}

# tap the centre of the best on-screen node whose text contains the given label
tap_label() {
  LABEL="$1"
  BOX=$(python3 .github/scripts/find_node.py "$LABEL" "$H" ui.xml)
  if [ -z "$BOX" ]; then
    say "TAP_LABEL=$LABEL NOT_FOUND"
    return 1
  fi
  say "TAP_LABEL=$LABEL AT=$BOX"
  adb shell input tap $BOX
  return 0
}

dump_ui
grep -o 'text="[^"]*"' ui.xml 2>/dev/null | sort -u | head -25 >> "$REPORT"

# open the story page from its card, then press play there
# the hero card's play button is labelled «اسمع الحكاية»; tap it, and if we end up in
# another screen (overlay permission, settings) come back and try the next candidate point
PLAYED=0
for Y in 42 46 50 38; do
  adb shell input keyevent KEYCODE_BACK >/dev/null 2>&1
  sleep 2
  if tap_label "اسمع"; then
    sleep 14
    if adb shell dumpsys media_session | grep -q 'com.flymagdyy.ham.v14'; then PLAYED=1; break; fi
  fi
  say "TRY_POINT=$Y"
  adb shell input tap $((W * 60 / 100)) $((H * Y / 100))
  sleep 12
  if adb shell dumpsys media_session | grep -q 'com.flymagdyy.ham.v14'; then PLAYED=1; break; fi
done
say "PLAYED=$PLAYED"
sleep 4
dump_ui
grep -o 'text="[^"]*"' ui.xml 2>/dev/null | sort -u | head -25 >> "$REPORT"
if ! tap_label "تشغيل"; then
  say "FALLBACK_TAP_PLAY"
  adb shell input tap $((W * 50 / 100)) $((H * 55 / 100))
fi
sleep 18
adb shell dumpsys media_session > ms.txt 2>&1
adb shell dumpsys audio > audio.txt 2>&1

say "===== dumpsys activity services ====="
adb shell dumpsys activity services com.flymagdyy.ham.v14 >> "$REPORT" 2>&1

say "===== logcat (app pid) ====="
adb logcat -d --pid="$PID" > lc_pid.txt 2>&1
tail -120 lc_pid.txt >> "$REPORT"

say "===== logcat (crash + ham tags) ====="
adb logcat -d > lc.txt 2>&1
grep -iE 'Ham14|ExoPlayer|AudioTrack|MediaSessionService|FATAL|ham\.v14' lc.txt | tail -80 >> "$REPORT"

# open the full player from the mini player at the bottom of the list
dump_ui
FOCUS=""
for Y in 88 92; do
  adb shell input tap $((W / 2)) $((H * Y / 100))
  sleep 6
  FOCUS=$(adb shell dumpsys window | grep mCurrentFocus | head -1)
  say "FOCUS_AFTER_MINI_TAP=$FOCUS"
  case "$FOCUS" in *PlayerActivity*) break ;; esac
done

say "===== dumpsys audio (players) ====="
grep -iE 'player|AudioPlaybackConfiguration|state:' audio.txt | grep -i 'ham\|uid:10167\|started' | head -40 >> "$REPORT"
AUDIO_PLAYERS=$(grep -c 'com.flymagdyy.ham.v14' audio.txt)
say "AUDIO_LINES=$AUDIO_PLAYERS"
PLAYING=$(grep -cE 'state=PlaybackState \{state=3|state=3,' ms.txt)
SESSIONS=$(grep -c 'com.flymagdyy.ham.v14' ms.txt)
say "SESSION_LINES=$SESSIONS"
say "PLAYING_LINES=$PLAYING"

RESULT=FAIL
if [ "$PLAYING" -gt 0 ]; then RESULT=PASS; fi
if [ "$PLAYING" -eq 0 ] && [ "$AUDIO_PLAYERS" -gt 0 ]; then RESULT=PASS; say "PASS_BY=audio_track"; fi
say "RESULT=$RESULT"

case "$FOCUS" in
  *PlayerActivity*) say "PLAYER_SCREEN=yes" ;;
  *) say "PLAYER_SCREEN=no" ;;
esac
