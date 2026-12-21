#!/usr/bin/env bash
# Read one systemd EnvironmentFile value without evaluating shell expressions.
config_value() {
 awk -v key="$2" '$0 ~ "^[[:space:]]*" key "[[:space:]]*=" {
   sub(/^[^=]*=[[:space:]]*/, ""); sub(/[[:space:]]*$/, "");
   if ($0 ~ /^".*"$/ || $0 ~ /^\047.*\047$/) $0=substr($0,2,length($0)-2);
   value=$0
 } END {print value}' "$1"
}
