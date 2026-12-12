#!/bin/bash
# Installed ahead of grep, rg and find on PATH. A recursive search over an rclone mount
# downloads every file (grep, rg) or lists every folder remotely (find), which can take
# minutes, so that one case is refused with a short explanation. Everything else runs the
# real tool unchanged. Mounts are read from /proc/self/mountinfo, which costs no remote call.
set -f

tool="${0##*/}"
real="${MEOWBERT_GUARD_REAL_DIR:-/usr/bin}/$tool"
mountinfo="${MEOWBERT_GUARD_MOUNTINFO:-/proc/self/mountinfo}"
# More files than this named on remote storage in one grep is treated like a recursive search.
max_remote_files=100

[[ -n "$MEOWBERT_SLOW_SEARCH" || ! -r "$mountinfo" ]] && exec "$real" "$@"
info=$(<"$mountinfo")
[[ "$info" == *" - fuse.rclone"* ]] || exec "$real" "$@"

mount_points=()
mount_types=()
while IFS= read -r line; do
  fields=($line)
  rest="${line#* - }"
  # mountinfo writes spaces and other special characters as octal escapes such as \040.
  mount_points+=("$(printf '%b' "${fields[4]}")")
  mount_types+=("${rest%% *}")
done <<< "$info"

# Whether the deepest mount containing the path is an rclone mount.
on_remote() {
  local best="" best_type="" index point
  for index in "${!mount_points[@]}"; do
    point="${mount_points[index]}"
    if [[ "$1" == "$point" || "$1" == "${point%/}"/* ]] && (( ${#point} >= ${#best} )); then
      best="$point"
      best_type="${mount_types[index]}"
    fi
  done
  [[ "$best_type" == fuse.rclone* ]]
}

absolute() {
  realpath -m -- "$1" 2>/dev/null && return
  [[ "$1" == /* ]] && printf '%s\n' "$1" || printf '%s\n' "$PWD/$1"
}

refuse() {
  {
    echo "$tool: $1 is on remote storage, where $2 and can take minutes."
    echo "Find files with the folder search tool (search_drive_folder) if this task has it, then read or grep the files it returns. Otherwise name the files or a small folder."
    echo "To run this command anyway, put MEOWBERT_SLOW_SEARCH=1 in front of it."
  } >&2
  exit 2
}

# Sets remote_dir to the first operand that is a folder on remote storage, and counts the
# operands that are files there.
remote_dir=""
remote_file_count=0
inspect_operands() {
  local operand resolved
  for operand in "$@"; do
    resolved="$(absolute "$operand")"
    on_remote "$resolved" || continue
    if [[ -d "$resolved" ]]; then
      [[ -n "$remote_dir" ]] || remote_dir="$operand"
    elif [[ -e "$resolved" ]]; then
      remote_file_count=$((remote_file_count + 1))
    fi
  done
}

cwd_on_remote() {
  on_remote "$(absolute .)"
}

# Splits arguments into options and operands. $1 lists the short options that take a value,
# $2 the long ones (space separated). Sets operands, has_pattern_option and recursive.
operands=()
has_pattern_option=""
recursive=""
split_arguments() {
  local value_shorts="$1" value_longs=" $2 " argument cluster letter index
  shift 2
  while (( $# > 0 )); do
    argument="$1"
    shift
    case "$argument" in
      --) operands+=("$@"); return ;;
      --regexp|--file) has_pattern_option=1; shift ;;
      --regexp=*|--file=*) has_pattern_option=1 ;;
      --recursive|--dereference-recursive|--directories=recurse) recursive=1 ;;
      --*) [[ "$value_longs" == *" $argument "* ]] && shift ;;
      -?*)
        cluster="${argument#-}"
        for (( index = 0; index < ${#cluster}; index++ )); do
          letter="${cluster:index:1}"
          [[ "$letter" == [ef] ]] && has_pattern_option=1
          if [[ "$value_shorts" == *"$letter"* ]]; then
            # The value is the rest of the cluster, or the next argument when nothing follows.
            (( index == ${#cluster} - 1 )) && shift
            break
          fi
          [[ "$letter" == [rR] ]] && recursive=1
        done
        ;;
      *) operands+=("$argument") ;;
    esac
  done
}

# The pattern is the first operand unless an option already gave one.
drop_pattern_operand() {
  [[ -z "$has_pattern_option" && ${#operands[@]} -gt 0 ]] && operands=("${operands[@]:1}")
}

guard_grep() {
  split_arguments "efmABCdD" "--max-count --after-context --before-context --context --include --exclude --exclude-dir --exclude-from --devices --directories --binary-files --color --label" "$@"
  drop_pattern_operand
  inspect_operands "${operands[@]}"
  [[ -n "$remote_dir" ]] && refuse "$remote_dir" "a recursive search downloads every file under it"
  [[ -n "$recursive" && ${#operands[@]} -eq 0 ]] && cwd_on_remote && refuse "This folder" "a recursive search downloads every file under it"
  (( remote_file_count > max_remote_files )) && refuse "This list of $remote_file_count files" "searching them downloads every one"
}

guard_rg() {
  local lists_files="" argument
  for argument in "$@"; do
    [[ "$argument" == "--" ]] && break
    [[ "$argument" == "--files" ]] && lists_files=1
  done
  split_arguments "efgtTmABCjMdEr" "--glob --iglob --type --type-not --type-add --max-count --after-context --before-context --context --threads --max-columns --max-depth --max-filesize --encoding --sort --sortr --color --colors --replace --pre --pre-glob --ignore-file --path-separator --engine --context-separator --field-match-separator --field-context-separator" "$@"
  [[ -n "$lists_files" ]] || drop_pattern_operand
  inspect_operands "${operands[@]}"
  [[ -n "$remote_dir" ]] && refuse "$remote_dir" "a search downloads every file under it"
  # With no path, rg reads its input when that is a pipe, socket or file, and searches the
  # folder otherwise.
  if (( ${#operands[@]} == 0 )) && [[ -n "$lists_files" || ! ( -p /dev/stdin || -S /dev/stdin || -f /dev/stdin ) ]] && cwd_on_remote; then
    refuse "This folder" "a search downloads every file under it"
  fi
}

guard_find() {
  local starts=() max_depth="" previous=""
  while (( $# > 0 )); do
    case "$1" in
      -H|-L|-P|-O*) shift ;;
      -D) shift 2 ;;
      *) break ;;
    esac
  done
  while (( $# > 0 )) && [[ "$1" != -* && "$1" != "(" && "$1" != "!" ]]; do
    starts+=("$1")
    shift
  done
  for argument in "$@"; do
    [[ "$previous" == "-maxdepth" ]] && max_depth="$argument"
    previous="$argument"
  done
  # Listing one or two levels is a handful of remote calls.
  [[ "$max_depth" =~ ^[0-2]$ ]] && return
  (( ${#starts[@]} == 0 )) && starts=(".")
  inspect_operands "${starts[@]}"
  [[ -n "$remote_dir" ]] && refuse "$remote_dir" "walking it lists every folder with a remote call (add -maxdepth 1 or 2 to look at one level)"
}

case "$tool" in
  grep) guard_grep "$@" ;;
  rg) guard_rg "$@" ;;
  find) guard_find "$@" ;;
esac
exec "$real" "$@"
