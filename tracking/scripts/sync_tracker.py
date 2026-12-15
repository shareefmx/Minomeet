# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT
"""Incremental & scheduled synchronization pipeline for Minomeet Master Activity Tracker."""

from __future__ import annotations

import argparse
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Any

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from backfill_history import run_backfill
from common import REPO_ROOT, load_config, load_datasets_schema, read_csv_rows, write_csv_atomic
from generate_workbook import generate_workbook
from validate_tracker import validate_all


def run_sync(
    *,
    repo_path: Path = REPO_ROOT,
    data_dir: Path | None = None,
    mode: str = "incremental",
    trigger_event: str = "manual",
    run_id: str = "",
    actor: str = "github-actions[bot]",
    max_job_fetches: int | None = None,
) -> dict[str, Any]:
    config = load_config()
    schemas = load_datasets_schema()
    target_data = Path(data_dir) if data_dir else (repo_path / "tracking")
    csv_dir = target_data / "csv"
    xlsx_path = target_data / "Minomeet_Master_Activity_Tracker.xlsx"

    fetch_budget = max_job_fetches if max_job_fetches is not None else int(config["sync"]["max_job_fetches_per_incremental_run"])
    prioritize_recent = mode in {"event", "hourly", "incremental"}

    # Snapshot last known valid state in temp backup so failures preserve existing valid tracker
    backup_dir = Path(tempfile.mkdtemp(prefix="minomeet-tracker-backup-"))
    if csv_dir.exists():
        shutil.copytree(csv_dir, backup_dir / "csv", dirs_exist_ok=True)
    if xlsx_path.exists():
        shutil.copy2(xlsx_path, backup_dir / xlsx_path.name)

    try:
        res = run_backfill(
            repo_path=repo_path,
            output_dir=target_data,
            mode=mode,
            trigger_event=trigger_event,
            run_id=run_id,
            actor=actor,
            max_job_fetches=fetch_budget,
            prioritize_recent_only=prioritize_recent,
        )

        # Mark workbook_regenerated = true in the latest automation_history row cleanly before generating workbook
        auto_csv = csv_dir / "automation_history.csv"
        auto_rows = read_csv_rows(auto_csv)
        if auto_rows:
            auto_rows[-1]["workbook_regenerated"] = "true"
            auto_spec = schemas["automation_history"]
            write_csv_atomic(auto_csv, auto_spec["columns"], auto_rows, auto_spec["sort_keys"])

        generate_workbook(csv_dir=csv_dir, output_xlsx=xlsx_path)

        ok, errs, counts = validate_all(csv_dir=csv_dir, workbook_path=xlsx_path)
        if not ok:
            raise RuntimeError(f"Tracker validation failed: {errs[:5]}")

        res["validation_passed"] = True
        res["workbook_path"] = str(xlsx_path)
        res["validated_counts"] = counts
        return res
    except Exception as exc:
        # Restore last known valid snapshot on failure
        if (backup_dir / "csv").exists():
            shutil.copytree(backup_dir / "csv", csv_dir, dirs_exist_ok=True)
        if (backup_dir / xlsx_path.name).exists():
            shutil.copy2(backup_dir / xlsx_path.name, xlsx_path)
        raise RuntimeError(f"Sync failed; preserved previous valid tracker state: {exc}") from exc
    finally:
        shutil.rmtree(backup_dir, ignore_errors=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Synchronize Minomeet Master Activity Tracker CSVs and Workbook")
    parser.add_argument("--repo", type=Path, default=REPO_ROOT)
    parser.add_argument("--data-dir", type=Path, default=None)
    parser.add_argument("--mode", default="incremental", choices=["event", "hourly", "daily", "weekly", "monthly", "full", "incremental", "backfill"])
    parser.add_argument("--trigger-event", default="manual")
    parser.add_argument("--run-id", default="")
    parser.add_argument("--actor", default="manual")
    parser.add_argument("--max-job-fetches", type=int, default=None)
    args = parser.parse_args()

    res = run_sync(
        repo_path=args.repo,
        data_dir=args.data_dir,
        mode=args.mode,
        trigger_event=args.trigger_event,
        run_id=args.run_id,
        actor=args.actor,
        max_job_fetches=args.max_job_fetches,
    )
    print(f"Sync complete cleanly: workbook={res['workbook_path']}, added={res['added']}, updated={res['updated']}, deduped={res['deduped']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
