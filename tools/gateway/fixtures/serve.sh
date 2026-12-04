#!/bin/sh
set -eu
case "${1:-}" in
  smb)
    printf '%s\n%s\n' 'fixture-upstream-only' 'fixture-upstream-only' | smbpasswd -s -a fixture >/dev/null
    exec smbd --foreground --no-process-group --configfile=/fixture-service/smb.conf
    ;;
  ftp|ftps) exec python3 -u /fixture-service/ftp.py "$1" ;;
  *) exit 2 ;;
esac
