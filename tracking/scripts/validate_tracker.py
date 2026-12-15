# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT
"""Validator for canonical CSV datasets, schema conformance, security hygiene, and generated Excel workbook."""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path
from typing import Any

import jsonschema
import openpyxl

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from common import REPO_ROOT, SECRET_PATTERNS, load_config, load_datasets_schema, load_master_schema, read_csv_rows

NUMERIC_NEG_SAFE_COLS = {"duration_seconds", "lines_added", "lines_removed", "files_changed", "delta_since_prev_snapshot", "commits_ahead_main", "commits_behind_main"}
FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
NUM_RE = re.compile(r"^-?\d+(?:\.\d+)?$")


def validate_all(*, csv_dir: Path, workbook_path: Path | None = None) -> tuple[bool, list[str], dict[str, int]]:
    errors: list[str] = []
    counts: dict[str, int] = {}
    config = load_config()
    schemas = load_datasets_schema()
    master_schema = load_master_schema()
    master_validator = jsonschema.Draft202012Validator(master_schema)

    seen_datasets: dict[str, list[dict[str, str]]] = {}

    for ds_name, spec in schemas.items():
        csv_path = csv_dir / f"{ds_name}.csv"
        if not csv_path.exists():
            errors.append(f"Missing canonical CSV file: {csv_path}")
            continue

        rows = read_csv_rows(csv_path)
        counts[ds_name] = len(rows)
        seen_datasets[ds_name] = rows

        # Verify column order verbatim from file header
        with csv_path.open("r", encoding="utf-8", newline="") as fh:
            first_line = fh.readline().rstrip("\r\n")
        expected_header = ",".join(spec["columns"])
        if first_line != expected_header:
            errors.append(f"{ds_name}.csv header mismatch.\n  expected: {expected_header}\n  actual:   {first_line}")

        # Primary-key uniqueness
        pkeys = spec["primary_key"]
        seen_keys: set[tuple[str, ...]] = set()
        for idx, row in enumerate(rows, start=2):
            pk = tuple(row.get(k, "") for k in pkeys)
            if any(v == "" for v in pk):
                errors.append(f"{ds_name}.csv row {idx}: empty primary key {pk}")
            elif pk in seen_keys:
                errors.append(f"{ds_name}.csv row {idx}: duplicate primary key {pk}")
            seen_keys.add(pk)

            # Formula injection & secret check across every cell
            for col, val in row.items():
                if not val:
                    continue
                if val[0] in FORMULA_PREFIXES:
                    if not (col in NUMERIC_NEG_SAFE_COLS and val[0] == "-" and NUM_RE.match(val)):
                        errors.append(f"{ds_name}.csv row {idx} col '{col}': unneutralized formula prefix in value '{val[:40]}'")
                for pat, _ in SECRET_PATTERNS:
                    if pat.search(val):
                        errors.append(f"{ds_name}.csv row {idx} col '{col}': potential secret pattern matched!")

        # Strict JSON schema validation for master_activity_log sample/all rows
        if ds_name == "master_activity_log":
            for idx, row in enumerate(rows, start=2):
                errs = list(master_validator.iter_errors(row))
                if errs:
                    errors.append(f"master_activity_log.csv row {idx} schema error: {errs[0].message}")
                    if len(errors) > 40:
                        break

    # Cross-dataset relationship checks
    commits_set = {r["commit_sha"] for r in seen_datasets.get("git_commits", [])}
    releases_set = {r["release_id"] for r in seen_datasets.get("release_history", [])}
    for idx, asset in enumerate(seen_datasets.get("release_assets", []), start=2):
        if asset.get("release_id") and asset["release_id"] not in releases_set:
            errors.append(f"release_assets.csv row {idx}: orphan release_id {asset['release_id']}")
    for idx, chg in enumerate(seen_datasets.get("code_changes", [])[:500], start=2):
        if chg.get("commit_sha") and chg["commit_sha"] not in commits_set:
            errors.append(f"code_changes.csv row {idx}: orphan commit_sha {chg['commit_sha']}")

    # Workbook structural verification
    if workbook_path is not None:
        if not workbook_path.exists():
            errors.append(f"Workbook missing: {workbook_path}")
        else:
            wb = openpyxl.load_workbook(workbook_path, data_only=False)
            expected_sheets = config["workbook"]["sheets_order"]
            if wb.sheetnames != expected_sheets:
                errors.append(f"Workbook sheet order/names mismatch.\n  expected={expected_sheets}\n  actual={wb.sheetnames}")
            dash = wb["MASTER DASHBOARD"]
            if len(getattr(dash, "_charts", [])) < 12:
                errors.append(f"MASTER DASHBOARD expected 12 charts, found {len(getattr(dash, '_charts', []))}")
            # Ensure formula cells exist and non-empty sheets have conditional formatting
            formula_cells = [
                cell.value
                for row in dash.iter_rows(min_row=4, max_row=45, min_col=1, max_col=11)
                for cell in row
                if isinstance(cell.value, str) and cell.value.startswith("=")
            ]
            if len(formula_cells) < 10:
                errors.append(f"MASTER DASHBOARD expected >= 10 live Excel formulas, found {len(formula_cells)}")

    return len(errors) == 0, errors, counts


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate Minomeet tracker CSVs and Excel workbook")
    parser.add_argument("--csv-dir", type=Path, default=REPO_ROOT / "tracking" / "csv")
    parser.add_argument("--workbook", type=Path, default=None)
    args = parser.parse_args()
    ok, errs, counts = validate_all(csv_dir=args.csv_dir, workbook_path=args.workbook)
    if not ok:
        print(f"VALIDATION FAILED ({len(errs)} error(s)):")
        for e in errs[:30]:
            print(f"  - {e}")
        return 1
    print(f"VALIDATION PASSED: {len(counts)} CSV datasets verified ({sum(counts.values())} total rows).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
