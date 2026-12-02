#!/usr/bin/env bash
# Only ephemeral docker run fixtures; never use with the live Compose service.
set -Eeuo pipefail
name="munloom-qa-$$-$RANDOM"
seconds=${MUNLOOM_IMAGE_FIXTURE_TIMEOUT_SECONDS:-180}
[[ $seconds =~ ^[1-9][0-9]{0,3}$ ]] && ((seconds >= 1 && seconds <= 3600)) || { echo 'Invalid fixture timeout (1..3600s)' >&2; exit 2; }
# Explicit, per-invocation override for nested Docker hosts that cannot load
# docker-default. Never auto-retry with weaker confinement or affect Compose.
apparmor_args=()
case "${MUNLOOM_IMAGE_FIXTURE_APPARMOR:-default}" in
  default) ;;
  unconfined)
    apparmor_args=(--security-opt apparmor=unconfined)
    printf '%s\n' 'WARNING: AppArmor unconfined explicitly selected for ephemeral image fixtures only.' >&2
    ;;
  *) echo 'Invalid MUNLOOM_IMAGE_FIXTURE_APPARMOR (default or unconfined)' >&2; exit 2 ;;
esac
report(){
  if [[ -n ${MUNLOOM_IMAGE_FIXTURE_REPORT:-} ]]; then
    printf '%s\t%s\t%s\n' "$(date -Is)" "$name" "$1" >> "$MUNLOOM_IMAGE_FIXTURE_REPORT"
  fi
}
cleanup(){
  local rc=$?; trap - EXIT
  set +e
  # A killed Docker CLI does not guarantee the container stopped. Clean only our name.
  if ((rc!=0)); then
    echo "Image fixture failed (exit=$rc, name=$name). Removing ephemeral test container." >&2
    if ! timeout --kill-after=5s 20s docker rm -f "$name" >/dev/null 2>&1; then
      echo "Fixture cleanup could not be confirmed; inspect docker ps -a --filter name=$name" >&2
    fi
  fi
  report "exit=$rc" || true
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
report running
printf 'Image fixture: %s (deadline %ss)\n' "$name" "$seconds"
timeout --kill-after=5s "${seconds}s" docker run --name "$name" "${apparmor_args[@]}" "$@"
