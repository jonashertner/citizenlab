#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ "$(uname -s)" = Darwin ] && [ -x macos/gerecht ] && [ -f macos/gerecht.mmap ]; then
    program=./macos/gerecht
    database=macos/gerecht.mmap
else
    make all
    program=./build/gerecht
    database=build/gerecht.mmap
fi
logfile=$(mktemp -t gerecht-labor.XXXXXXXX)
child=
cleanup() {
    if [ -n "$child" ]; then kill "$child" 2>/dev/null || true; fi
    rm -f "$logfile"
}
trap cleanup EXIT
trap 'exit 0' HUP INT TERM
"$program" "$database" 0 > "$logfile" &
child=$!
address=
attempt=0
while [ "$attempt" -lt 60 ]; do
    address=$(sed -n 's/^GERECHT? \(http:\/\/127\.0\.0\.1:[0-9][0-9]*\) .*/\1/p' "$logfile")
    [ -n "$address" ] && break
    kill -0 "$child" 2>/dev/null || { echo 'Das Labor konnte nicht starten.'; exit 1; }
    sleep 0.1
    attempt=$((attempt + 1))
done
[ -n "$address" ] || { echo 'Keine lokale Adresse erhalten.'; exit 1; }
printf 'GERECHT? %s\nZum Beenden dieses Terminalfenster schliessen oder Ctrl+C drücken.\n' "$address"
if [ "${GERECHT_OPEN_BROWSER:-1}" != 0 ] && [ "$(uname -s)" = Darwin ]; then open "$address"; fi
wait "$child"
