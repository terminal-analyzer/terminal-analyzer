# capture-hooks.sh — sourced into bash to enable terminal capture
# Requires: CAPTURE_SESSION_DIR, CAPTURE_CONTROL_LOG environment variables

echo "[$(date)] hooks script SOURCED" >> /tmp/capture-hooks-load.log

# Unique log for this PID to avoid permission issues if multiple users run it
DEBUG_LOG="/tmp/capture-hooks-load-$$.log"
echo "[$(date)] hooks script SOURCED (PID: $$, TTY: $(tty))" >> "$DEBUG_LOG"
chmod 666 "$DEBUG_LOG" 2>/dev/null

# Guard against double-sourcing in SAME shell
[[ -n "$__CAPTURE_HOOKS_LOADED" ]] && return
__CAPTURE_HOOKS_LOADED=1

# Source bash-preexec
# Check if CAPTURE_LIB_DIR is set, otherwise default to relative path
LIB_DIR="${CAPTURE_LIB_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
if [[ -f "$LIB_DIR/bash-preexec.sh" ]]; then
    source "$LIB_DIR/bash-preexec.sh"
else
    echo "Error: bash-preexec.sh not found at $LIB_DIR"
    return 1
fi

# State tracking
__capture_cmd=""
__capture_start=""
__capture_cwd=""

__capture_preexec() {
    local cmd="$1"
    local cmd_b64=$(printf '%s' "$cmd" | base64 -w 0 | tr -d '\n')
    local start_ts=$(date +%s%N)
    local cwd="$PWD"

    # Save state for cross-hook correlation
    __CAPTURE_LAST_CMD="$cmd"
    __CAPTURE_LAST_START="$start_ts"
    __CAPTURE_LAST_CWD="$cwd"

    echo "[$(date)] Preexec: $cmd" >> "$DEBUG_LOG"

    # Append to control log file
    if [[ -n "$CAPTURE_CONTROL_LOG" ]]; then
        printf 'CMD_START|%s|%s|%s\n' "$start_ts" "$cwd" "$cmd_b64" >> "$CAPTURE_CONTROL_LOG"
        echo "[$(date)] Control write CMD_START rc=$?" >> "$DEBUG_LOG"
    else
        echo "[$(date)] CAPTURE_CONTROL_LOG not set" >> "$DEBUG_LOG"
    fi
}

__capture_precmd() {
    local exit_code=$?
    local end_ts=$(date +%s%N)

    # Only process if we have a matching start
    if [[ -n "$__CAPTURE_LAST_START" ]]; then
        echo "[$(date)] Postexec: exit=$exit_code" >> "$DEBUG_LOG"
        if [[ -n "$CAPTURE_CONTROL_LOG" ]]; then
            printf 'CMD_END|%s|%s|%s\n' "$__CAPTURE_LAST_START" "$end_ts" "$exit_code" >> "$CAPTURE_CONTROL_LOG"
            echo "[$(date)] Control write CMD_END rc=$?" >> "$DEBUG_LOG"
        fi

        # Reset state
        __CAPTURE_LAST_CMD=""
        __CAPTURE_LAST_START=""
    fi
}

# Register hooks
preexec_functions+=(__capture_preexec)
precmd_functions+=(__capture_precmd)
