#!/usr/bin/env bash
# Headless launch smoke test for the native shell.
# Verifies the app starts and stays alive for a few seconds without crashing.
# Usage: smoke.sh <path-to-binary>
set -euo pipefail

BIN="${1:?usage: smoke.sh <path-to-binary>}"
if [ ! -f "$BIN" ]; then
  echo "smoke: binary not found: $BIN" >&2
  exit 1
fi
if [ ! -x "$BIN" ]; then
  chmod +x "$BIN" 2>/dev/null || true
fi

RUNNER=()
if [ "$(uname -s)" = "Linux" ]; then
  if command -v xvfb-run >/dev/null 2>&1; then
    RUNNER=(xvfb-run -a)
  fi
fi

LOG="$(mktemp)"
"${RUNNER[@]}" "$BIN" >"$LOG" 2>&1 &
PID=$!

# Give the window + child webview time to initialize.
sleep 8

if kill -0 "$PID" 2>/dev/null; then
  echo "SMOKE OK: app stayed alive for 8s (pid $PID)"
  kill "$PID" 2>/dev/null || true
  wait "$PID" 2>/dev/null || true
  rm -f "$LOG"
  exit 0
fi

echo "SMOKE FAIL: app exited before 8s" >&2
cat "$LOG" >&2
rm -f "$LOG"
exit 1