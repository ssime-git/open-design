#!/usr/bin/env sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
STATE_DIR="$ROOT_DIR/.od"
PID_FILE="$STATE_DIR/open-design.pid"
LOG_FILE="$STATE_DIR/open-design.log"
COREPACK_HOME="$STATE_DIR/corepack"
APP_HOST="127.0.0.1"
APP_PORT="7456"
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

pid_alive() {
  if [ -z "${1:-}" ]; then
    return 1
  fi

  kill -0 "$1" 2>/dev/null
}

listener_pid() {
  if ! command -v ss >/dev/null 2>&1; then
    return 1
  fi

  ss -ltnp "( sport = :$APP_PORT )" 2>/dev/null \
    | sed -n 's/.*pid=\([0-9][0-9]*\).*/\1/p' \
    | head -n 1
}

discover_pid() {
  pid=$(read_pid 2>/dev/null || true)
  if [ -n "${pid:-}" ] && pid_alive "$pid"; then
    printf '%s\n' "$pid"
    return 0
  fi

  listener=$(listener_pid 2>/dev/null || true)
  if [ -z "${listener:-}" ]; then
    return 1
  fi

  printf '%s\n' "$listener"
}

adopt_running_process() {
  pid=$(discover_pid 2>/dev/null || true)
  if [ -n "${pid:-}" ]; then
    printf '%s\n' "$pid" >"$PID_FILE"
    return 0
  fi
  return 1
}

is_running() {
  pid=$(discover_pid 2>/dev/null || true)
  if [ -z "${pid:-}" ]; then
    return 1
  fi

  pid_alive "$pid"
}

cleanup_stale_pid() {
  if [ -f "$PID_FILE" ]; then
    pid=$(read_pid 2>/dev/null || true)
    if [ -n "${pid:-}" ] && pid_alive "$pid"; then
      return 0
    fi
    rm -f "$PID_FILE"
  fi

  adopt_running_process || true
}

is_healthy() {
  if ! command -v curl >/dev/null 2>&1; then
    return 0
  fi

  curl -fsS "$APP_URL/api/health" >/dev/null 2>&1
}

stop_pid() {
  pid=$1
  listener=$(listener_pid 2>/dev/null || true)

  kill -TERM "$pid" 2>/dev/null || true
  if [ -n "${listener:-}" ] && [ "$listener" != "$pid" ]; then
    kill -TERM "$listener" 2>/dev/null || true
  fi

  i=0
  while :; do
    current_listener=$(listener_pid 2>/dev/null || true)
    if ! pid_alive "$pid" && [ -z "${current_listener:-}" ]; then
      break
    fi

    i=$((i + 1))
    if [ "$i" -ge 10 ]; then
      kill -KILL "$pid" 2>/dev/null || true
      if [ -n "${listener:-}" ] && [ "$listener" != "$pid" ]; then
        kill -KILL "$listener" 2>/dev/null || true
      fi
      if [ -n "${current_listener:-}" ] && [ "$current_listener" != "$pid" ]; then
        kill -KILL "$current_listener" 2>/dev/null || true
      fi
      break
    fi
    sleep 1
  done
}

run_pnpm() {
  (
    cd "$ROOT_DIR"
    COREPACK_HOME="$COREPACK_HOME" corepack pnpm "$@"
  )
}

ensure_dependencies() {
  if [ -x "$ROOT_DIR/apps/web/node_modules/.bin/next" ] \
    && [ -x "$ROOT_DIR/apps/daemon/node_modules/.bin/tsc" ]; then
    return 0
  fi

  if ! command -v corepack >/dev/null 2>&1; then
    echo "corepack is required to install dependencies automatically"
    return 1
  fi

  echo "node_modules missing, installing dependencies..."
  run_pnpm install --frozen-lockfile >>"$LOG_FILE" 2>&1
}

build_app() {
  run_pnpm --filter @open-design/web build
  run_pnpm --filter @open-design/daemon build
}

run_app() {
  cleanup_stale_pid
  if is_running; then
    pid=$(discover_pid)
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
      if ! COREPACK_HOME="$2" corepack pnpm --filter @open-design/web build; then
        exit 1
      fi
      if ! COREPACK_HOME="$2" corepack pnpm --filter @open-design/daemon build; then
        exit 1
      fi
      exec node apps/daemon/dist/cli.js --host "$3" --port "$4" --no-open
    ' sh "$PID_FILE" "$COREPACK_HOME" "$APP_HOST" "$APP_PORT" >>"$LOG_FILE" 2>&1 &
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

  adopt_running_process || true
  pid=$(discover_pid)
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

  pid=$(discover_pid)
  stop_pid "$pid"

  rm -f "$PID_FILE"
  echo "open-design stopped"
}

status_app() {
  cleanup_stale_pid
  if is_running; then
    pid=$(discover_pid)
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
