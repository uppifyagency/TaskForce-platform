import { shellQuote } from "../primitives/shell-quote.js";

/** Shell functions that find the browser holding a profile and record its PID. */
export function browserRunningFunction(profile: string, pidFile: string) {
  const flag = shellQuote(`--user-data-dir=${profile}`);
  const profileQuoted = shellQuote(profile);
  return [
    // Match the configured flag in either NUL-separated argv or Chromium's one-line
    // setproctitle. Searching for the whole flag keeps spaces and " --" inside the path.
    // Bash built-ins only: this runs for every process on the computer, and where starting a
    // program is slow (a phone, gVisor) tr, grep and readlink per process took most of a screen open.
    "  read_cmdline() {",
    "    text=",
    "    argv=()",
    '    { mapfile -d "" -t argv <"/proc/$1/cmdline"; } 2>/dev/null || return 0',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion
    '    [ "${#argv[@]}" -gt 0 ] || return 0',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion
    "    printf -v text '%s\\n' \"${argv[@]}\"",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion
    '    text="${text%"${text##*[!$\'\\n\']}"}"',
    "  }",
    "  has_arg() {",
    "    [[ $'\\n'\"$1\"$'\\n' == *$'\\n'\"$2\"$'\\n'* || \" $1 \" == *\" $2 \"* ]]",
    "  }",
    "  has_prefix() {",
    '    [[ $\'\\n\'"$1" == *$\'\\n\'"$2"* || " $1" == *" $2"* ]]',
    "  }",
    "  browser_matches() {",
    "    case \"$1\" in ''|0|*[!0-9]*) return 1 ;; esac",
    '    kill -0 "$1" 2>/dev/null || return 1',
    '    read_cmdline "$1"',
    `    browser_flag=${flag}`,
    '    if ! has_arg "$text" "$browser_flag"; then return 1; fi',
    '    case "$(readlink "/proc/$1/exe" 2>/dev/null)" in */bash|*/dash|*/sh|*/timeout) return 1 ;; esac',
    // Browser.close reads --remote-debugging-port from this PID. Renderers inherit
    // --user-data-dir (and sometimes the port) but always carry --type=.
    // Drop the profile flag first so "--type=" or a port inside that path is not a flag.
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion
    '    text="${text%%"$browser_flag"*}${text#*"$browser_flag"}"',
    "    if ! has_prefix \"$text\" '--remote-debugging-port='; then return 1; fi",
    "    if has_prefix \"$text\" '--type='; then return 1; fi",
    `    mkdir -p "$(dirname ${pidFile})" 2>/dev/null || true`,
    `    printf %s "$1" >${pidFile} 2>/dev/null || true`,
    "    return 0",
    "  }",
    "browser_running() {",
    `  tracked=$(cat ${pidFile} 2>/dev/null || true)`,
    `  lock=$(readlink ${profileQuoted}/SingletonLock 2>/dev/null || true)`,
    // Pid files and SingletonLock miss the browser after a supervisor restart or a wrapper
    // whose lock does not point at the process that still has --user-data-dir.
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion
    '  for pid in "$tracked" "${lock##*-}"; do',
    '    if browser_matches "$pid"; then return 0; fi',
    "  done",
    "  if [ -d /proc ]; then",
    "    for proc_dir in /proc/[0-9]*; do",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion
    '      pid="${proc_dir#/proc/}"',
    '      if browser_matches "$pid"; then return 0; fi',
    "    done",
    "  fi",
    "  return 1",
    "}",
  ];
}
