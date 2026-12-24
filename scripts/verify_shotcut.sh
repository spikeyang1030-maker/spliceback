#!/usr/bin/env bash
# Exercise Shotcut in a private X server. Only use SpliceBack's own example ZIP.
set -euo pipefail
cd "$(dirname "$0")/.."
archive=${1:-dist/SpliceBack-example.zip}
editor=$(command -v "${2:-shotcut}") || { echo "Missing Shotcut executable: ${2:-shotcut}" >&2; exit 1; }
mkdir -p .cache
work=$(mktemp -d "$PWD/.cache/shotcut.XXXXXX")
echo "Scratch project and screenshots in $work"
case "${3:-restored}" in
    restored) name=restored; files=(proxy.mp4 mesa.mp4 alpine.mp4 moonrise.mp4); verifier=verify_size ;;
    short) name=short; files=(reference.mp4 last-light.mp3); verifier=verify_audio_recut ;;
    recut) name=recut; files=(mesa.mp4 alpine.mp4 moonrise.mp4); verifier=verify_source_sound ;;
    portrait) name=portrait; files=(mesa.mp4 alpine.mp4); verifier=verify_shotcut_portrait ;;
    *) echo "Expected restored, short, recut or portrait" >&2; exit 1 ;;
esac
unzip -q "$archive" "$name.mlt" "${files[@]}" -d "$work"

# Keep all keyboard input and screen capture inside this disposable desktop.
xvfb-run -a -s "-screen 0 1600x1000x24 -nolisten tcp" \
    dbus-run-session -- bash -seu -- "$work" "$editor" "$name" <<'DESKTOP'
work=$1
editor=$2
name=$3
check_project() {
    if [[ $name == portrait ]]; then
        python scripts/verify_shotcut_portrait.py project "$work/$name.mlt" --splits "$1"
        return
    fi
    local args=()
    if [[ $name != restored ]]; then args+=("--$name"); fi
    python scripts/check_shotcut.py "$work/$name.mlt" --splits "$1" "${args[@]}"
}
check_project 0
export HOME="$work/home" LC_ALL=C.UTF-8 QT_QPA_PLATFORM=xcb SDL_AUDIODRIVER=dummy
export XDG_CONFIG_HOME="$HOME/.config" XDG_DATA_HOME="$HOME/.local/share" XDG_CACHE_HOME="$HOME/.cache"
mkdir -p "$HOME/app"
openbox >"$work/openbox.log" 2>&1 &
wm=$!
trap 'kill "$wm" 2>/dev/null || true' EXIT
sleep 1

edit() {
    local n=$1 project="$work/$name.mlt" window
    shift
    cp "$project" "$work/before-$n.mlt"
    "$editor" --noupgrade --appdata "$HOME/app" "$project" >"$work/editor-$n.log" 2>&1 &
    local pid=$!
    # The splash screen can vanish during an X_QueryTree traversal. Wait for
    # Openbox to list the named project as a managed top-level window.
    for attempt in {1..140}; do
        window=$(wmctrl -l | awk -v name="$name" '$0 ~ name ".*Shotcut" {print $1; exit}')
        if [[ -n $window ]]; then break; fi
        sleep 0.25
    done
    if [[ -z $window ]]; then
        scrot "$work/blocked-$n.png"
        wmctrl -l || true
        tail -n 35 "$work/editor-$n.log"
        exit 1
    fi
    xdotool windowactivate --sync "$window"
    wmctrl -i -r "$window" -b add,maximized_vert,maximized_horz
    sleep 3
    grep -m1 'Starting Shotcut version' "$work/editor-$n.log" || true
    xdotool key --clearmodifiers --delay 350 k 0 "$@"
    sleep 1
    scrot "$work/open-$n.png"
    xdotool key --clearmodifiers --delay 500 s ctrl+s
    for attempt in {1..50}; do
        if ! cmp -s "$project" "$work/before-$n.mlt"; then break; fi
        sleep 0.2
    done
    sleep 1
    scrot "$work/saved-$n.png"
    cp "$project" "$work/saved-$n.mlt"
    check_project "$n"
    xdotool key ctrl+q
    wait "$pid"
    cmp "$project" "$work/saved-$n.mlt"
}

# First shot, then launch a fresh process and split the last shot.
edit 1 Home Next
edit 2 End Prior
DESKTOP
python "scripts/$verifier.py" editor "$work"
