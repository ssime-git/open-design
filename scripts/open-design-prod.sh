#!/usr/bin/env sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
STATE_DIR="$ROOT_DIR/.od"
PID_FILE="$STATE_DIR/open-design.pid"
LOG_FILE="$STATE_DIR/open-design.log"
COREPACK_HOME="$STATE_DIR/corepack"
APP_URL="http://localhost:7456"

mkdir -p "$STATE_DIR"
mkdir -p "$COREPACK_HOME"

read_pid() {
  if [ ! -f "$PID_FILE" ]; then
    return 1
  fi

  pid=$(cat "$PID_FILE" 2>/dev/null || true)
  if [ -z "${pid:-}" ]; then
    return 1
  fi

  printf '%s\n' "$pid"
}

is_running() {
  pid=$(read_pid 2>/dev/null || true)
  if [ -z "${pid:-}" ]; then
    return 1
  fi

  kill -0 "$pid" 2>/dev/null
}

cleanup_stale_pid() {
  if [ -f "$PID_FILE" ] && ! is_running; then
    rm -f "$PID_FILE"
  fi
}

is_healthy() {
  if ! command -v curl >/dev/null 2>&1; then
    return 0
  fi

  curl -fsS "$APP_URL/api/health" >/dev/null 2>&1
}

ensure_dependencies() {
  if [ -x "$ROOT_DIR/node_modules/.bin/next" ]; then
    return 0
  fi

  if ! command -v corepack >/dev/null 2>&1; then
    echo "corepack is required to install dependencies automatically"
    return 1
  fi

  echo "node_modules missing, installing dependencies..."
  (
    cd "$ROOT_DIR"
    COREPACK_HOME="$COREPACK_HOME" corepack pnpm install --frozen-lockfile
  ) >>"$LOG_FILE" 2>&1
}

run_app() {
  cleanup_stale_pid
  if is_running; then
    pid=$(read_pid)
    echo "open-design is already running (pid $pid)"
    echo "URL: $APP_URL"
    echo "Logs: $LOG_FILE"
    return 0
  fi

  : >"$LOG_FILE"
  rm -f "$PID_FILE"

  if ! ensure_dependencies; then
    echo "dependency installation failed"
    echo "Last log lines:"
    tail -n 40 "$LOG_FILE" || true
    return 1
  fi

  (
    cd "$ROOT_DIR"
    setsid sh -c '
      echo $$ > "$1"
      exec sh -c "npm run build && node daemon/cli.js --no-open"
    ' sh "$PID_FILE" >>"$LOG_FILE" 2>&1 &
  )

  i=0
  while [ ! -f "$PID_FILE" ]; do
    i=$((i + 1))
    if [ "$i" -ge 10 ]; then
      echo "open-design failed to write a pid file"
      tail -n 40 "$LOG_FILE" || true
      return 1
    fi
    sleep 1
  done

  i=0
  while :; do
    if ! is_running; then
      echo "open-design failed to stay up"
      echo "Last log lines:"
      tail -n 40 "$LOG_FILE" || true
      rm -f "$PID_FILE"
      return 1
    fi

    if is_healthy; then
      break
    fi

    i=$((i + 1))
    if [ "$i" -ge 30 ]; then
      echo "open-design did not become healthy in time"
      echo "Last log lines:"
      tail -n 40 "$LOG_FILE" || true
      return 1
    fi
    sleep 1
  done

  pid=$(read_pid)
  echo "open-design started (pid $pid)"
  echo "URL: $APP_URL"
  echo "Logs: $LOG_FILE"
}

stop_app() {
  cleanup_stale_pid
  if ! is_running; then
    echo "open-design is not running"
    rm -f "$PID_FILE"
    return 0
  fi

  pid=$(read_pid)
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true

  i=0
  while kill -0 "$pid" 2>/dev/null; do
    i=$((i + 1))
    if [ "$i" -ge 10 ]; then
      kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
      break
    fi
    sleep 1
  done

  rm -f "$PID_FILE"
  echo "open-design stopped"
}

status_app() {
  cleanup_stale_pid
  if is_running; then
    pid=$(read_pid)
    echo "running (pid $pid)"
    echo "URL: $APP_URL"
    echo "Logs: $LOG_FILE"
  else
    echo "stopped"
  fi
}

logs_app() {
  if [ ! -f "$LOG_FILE" ]; then
    echo "log file not found: $LOG_FILE"
    return 1
  fi

  tail -n 50 -f "$LOG_FILE"
}

usage() {
  echo "usage: $0 {run|stop|restart|status|logs}"
}

cmd=${1:-}

case "$cmd" in
  run)
    run_app
    ;;
  stop)
    stop_app
    ;;
  restart)
    stop_app
    run_app
    ;;
  status)
    status_app
    ;;
  logs)
    logs_app
    ;;
  *)
    usage
    exit 1
    ;;
esac
