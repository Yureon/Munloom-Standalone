#!/usr/bin/env python3
"""Bounded, fail-closed Standalone qualification runner (GitHub hosted Linux).
The ordered inventory is shared by QA and deployment; QA-only cases preserve
Stage 135's existing deployment-path exclusions. No test retries or skips on failure.
"""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import time

# (node arguments, QA-only). Preserve the expired-session variant separately.
CHECKS = (
    (('--experimental-vm-modules', 'tools/standalone/check.mjs', '@SITE@'), False),
    (('tools/standalone/source-smoke.mjs', '@SITE@'), False),
    (('--experimental-vm-modules', 'tools/standalone/remote-storage-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/remote-library-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage83-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage84-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage85-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage86-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage90-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage96-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage97-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage98-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage99-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage100-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage101-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage102-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage103-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage104-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage105-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage106-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage107-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage108-smoke.mjs', '@SITE@'), True),
    (('tools/standalone/stage109-smoke.mjs', '@SITE@'), True),
    (('tools/standalone/stage110-smoke.mjs', '@SITE@'), True),
    (('tools/standalone/stage111-smoke.mjs', '@SITE@'), True),
    (('tools/standalone/stage112-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage113-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage114-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage115-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage116-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage117-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage118-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage119-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage120-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage121-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage122-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage122-resume-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage122-text-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage123-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage128-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage129-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage130-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage131-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage132-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage133-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage134-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage134-disk-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage135-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage138-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage138-cont-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage139-range-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage139-cache-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage139-disk-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage140-storage-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage140-lifetime-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage140-backup-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage140-sync-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage141-facet-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage141-recovery-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage141-accessibility-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage141-recovery-language-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/performance-regression.mjs', '@SITE@'), False),
    (('tools/standalone/remote-text-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage9-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage10-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage11-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage12-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage13-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage14-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage15-smoke.mjs', '@SITE@'), False),
    (('--experimental-vm-modules', 'tools/standalone/stage16-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage17-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage18-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage19-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage20-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage21-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage22-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage23-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage24-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage25-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage26-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage27-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage28-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage29-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage30-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage32-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage33-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage34-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage35-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage36-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage36b-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage36c-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage37-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage38-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage39-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage40-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage40-smoke.mjs', '@SITE@', '--expired-session'), False),
    (('tools/standalone/stage41-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage42-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage43-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage44-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage45-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage46-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage47-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage48-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage49-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage54-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage55-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage56-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage58-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage59-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage60-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage61-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage62-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage63-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage64-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage65-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage66-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage67-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage68-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage69-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage70-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage71-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage72-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage73-smoke.mjs', '@SITE@'), False),
    (('tools/standalone/stage74-smoke.mjs', '@SITE@'), False),
)


def commands(mode, site):
    if mode not in ("qa", "release"):
        raise ValueError("invalid qualification mode")
    return [["node", *(str(site) if arg == "@SITE@" else arg for arg in args)]
            for args, qa_only in CHECKS if mode == "qa" or not qa_only]


def run_check(command, label, seconds=180, heartbeat=30):
    started = time.monotonic()
    print(f"===== START {label} (limit={seconds}s) =====", flush=True)
    with subprocess.Popen(["timeout", "--kill-after=10s", f"{seconds}s", *command]) as child:
        while True:
            try:
                status = child.wait(timeout=heartbeat)
                break
            except subprocess.TimeoutExpired:
                print(f"===== RUNNING {label} ({time.monotonic()-started:.0f}s) =====", flush=True)
    elapsed = round(time.monotonic()-started, 2)
    print(json.dumps({"check": label, "exit": status, "seconds": elapsed}), flush=True)
    if status != 0:
        print(f"::error::{label} failed (exit={status}, limit={seconds}s)", flush=True)
    return status if status >= 0 else 128 - status


def run_suite(mode, site):
    suite = commands(mode, site)
    for index, command in enumerate(suite, 1):
        name = next(Path(arg).name for arg in command if arg.endswith(".mjs"))
        if "--expired-session" in command:
            name += " --expired-session"
        status = run_check(command, f"{index}/{len(suite)} {name}")
        if status:
            return status
    print(f"QUALIFICATION PASS: {mode} {len(suite)}/{len(suite)}", flush=True)
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("qa", "release"))
    parser.add_argument("site", type=Path)
    parser.add_argument("--list", action="store_true", help="show commands without executing")
    args = parser.parse_args()
    if args.list:
        print(json.dumps(commands(args.mode, args.site)))
        return 0
    if not (args.site / "standalone-assets.json").is_file():
        parser.error("built static site is missing its manifest")
    return run_suite(args.mode, args.site.resolve())


if __name__ == "__main__":
    sys.exit(main())
