# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT
"""Deterministic generator for tracking/Minomeet_Master_Activity_Tracker.xlsx from canonical CSVs."""

from __future__ import annotations

import argparse
import os
import re
import sys
import tempfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.chart import BarChart, LineChart, PieChart, Reference
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from common import REPO_ROOT, fmt_ist, fmt_utc, load_config, load_datasets_schema, now_utc, read_csv_rows

NUMERIC_INT_COLS = {
    "duration_seconds", "files_changed", "lines_added", "lines_removed",
    "commits_ahead_main", "commits_behind_main", "review_count", "approved_count",
    "commits_count", "changed_files", "additions", "deletions", "jobs_count",
    "failed_jobs_count", "steps_count", "assets_count", "total_downloads",
    "size_bytes", "download_count", "cumulative_downloads", "delta_since_prev_snapshot",
    "files_touched", "files_count", "lines_total", "lines_hit", "lines_missed",
    "records_collected", "records_updated", "duplicates_prevented",
    "api_errors_count", "missing_or_conflicting_count", "pr_number", "issue_number",
    "run_number", "run_attempt", "alert_number",
}
NUMERIC_FLOAT_COLS = {
    "size_mb", "pass_rate_percent", "line_coverage_percent",
    "frontend_coverage_percent", "backend_coverage_percent",
    "completeness_percent", "value",
}
URL_COLS = {"source_url", "download_url", "deployment_url"}
INT_STR_RE = re.compile(r"^-?\d+$")
FLOAT_STR_RE = re.compile(r"^-?\d+(?:\.\d+)?$")


def _to_number_if_metric(col: str, val: str) -> Any:
    if not val:
        return ""
    if col in NUMERIC_INT_COLS and INT_STR_RE.match(val):
        try:
            return int(val)
        except ValueError:
            return val
    if col in NUMERIC_FLOAT_COLS and FLOAT_STR_RE.match(val):
        try:
            return float(val)
        except ValueError:
            return val
    if col == "score_or_level" and FLOAT_STR_RE.match(val):
        try:
            return float(val)
        except ValueError:
            return val
    return val


def _apply_status_conditional_formatting(ws: Any, cell_range: str, status_styles: dict[str, dict[str, str]]) -> None:
    for status_text, spec in status_styles.items():
        fill = PatternFill(start_color=spec["bg"], end_color=spec["bg"], fill_type="solid")
        font = Font(name="Calibri", size=10, bold=True, color=spec["fg"])
        rule = CellIsRule(operator="equal", formula=[f'"{status_text}"'], stopIfTrue=True, fill=fill, font=font)
        ws.conditional_formatting.add(cell_range, rule)


def _style_status_cell_static(cell: Any, val: str, status_styles: dict[str, dict[str, str]]) -> None:
    spec = status_styles.get(str(val).strip())
    if spec:
        cell.fill = PatternFill(start_color=spec["bg"], end_color=spec["bg"], fill_type="solid")
        cell.font = Font(name="Calibri", size=10, bold=True, color=spec["fg"])
        cell.alignment = Alignment(horizontal="center", vertical="center")


def _render_data_sheet(
    wb: openpyxl.Workbook,
    sheet_name: str,
    columns: list[str],
    rows: list[dict[str, str]],
    *,
    subtitle: str,
    config: dict[str, Any],
    table_idx: int,
    sync_ts_utc: str,
) -> None:
    ws = wb.create_sheet(title=sheet_name)
    palette = config["brand_palette"]
    status_styles = config["status_styles"]
    ws.views.sheetView[0].showGridLines = True

    thin_border = Border(
        left=Side(style="thin", color=palette["border_muted"]),
        right=Side(style="thin", color=palette["border_muted"]),
        top=Side(style="thin", color=palette["border_muted"]),
        bottom=Side(style="thin", color=palette["border_muted"]),
    )

    max_col = max(1, len(columns))
    end_col_letter = get_column_letter(min(max_col, 16))

    # Row 1: Title Banner
    ws.merge_cells(f"A1:{end_col_letter}1")
    ws["A1"] = f"MINOMEET AI — {sheet_name}"
    ws["A1"].font = Font(name="Calibri", size=13, bold=True, color="FFFFFF")
    ws["A1"].fill = PatternFill(start_color=palette["primary_background"], end_color=palette["primary_background"], fill_type="solid")
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 28

    # Row 2: Subtitle / provenance
    ws.merge_cells(f"A2:{end_col_letter}2")
    ws["A2"] = f"{subtitle} | Records: {len(rows)} | Generated UTC: {sync_ts_utc} | Back to MASTER DASHBOARD"
    ws["A2"].hyperlink = "#'MASTER DASHBOARD'!A1"
    ws["A2"].font = Font(name="Calibri", size=9, italic=True, color=palette["primary_indigo"])
    ws["A2"].fill = PatternFill(start_color=palette["secondary_background"], end_color=palette["secondary_background"], fill_type="solid")
    ws["A2"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 20

    ws.row_dimensions[3].height = 6

    # Row 4: Table Headers
    header_fill = PatternFill(start_color=palette["primary_indigo"], end_color=palette["primary_indigo"], fill_type="solid")
    header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    ws.row_dimensions[4].height = 24
    col_widths: list[int] = []
    for c_idx, col_name in enumerate(columns, start=1):
        cell = ws.cell(row=4, column=c_idx, value=col_name)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = thin_border
        col_widths.append(max(12, min(48, len(col_name) + 4)))

    status_col_indices = [
        idx for idx, name in enumerate(columns, start=1)
        if name in {"status", "severity", "category", "status_tag", "tracker_type"}
    ]

    if not rows:
        ws.merge_cells(start_row=5, start_column=1, end_row=5, end_column=max_col)
        empty_cell = ws.cell(
            row=5,
            column=1,
            value="No records collected for this view yet — see DATA QUALITY worksheet for source availability details.",
        )
        empty_cell.fill = PatternFill(start_color=status_styles["UNAVAILABLE"]["bg"], end_color=status_styles["UNAVAILABLE"]["bg"], fill_type="solid")
        empty_cell.font = Font(name="Calibri", size=10, italic=True, color=status_styles["UNAVAILABLE"]["fg"])
        empty_cell.alignment = Alignment(horizontal="left", vertical="center", indent=1)
        ws.row_dimensions[5].height = 22
    else:
        even_fill = PatternFill(start_color=palette["secondary_background"], end_color=palette["secondary_background"], fill_type="solid")
        odd_fill = PatternFill(start_color=palette["worksheet_background"], end_color=palette["worksheet_background"], fill_type="solid")
        link_font = Font(name="Calibri", size=10, color=palette["accent_indigo"], underline="single")
        body_font = Font(name="Calibri", size=10, color=palette["text_dark"])

        for r_offset, row_data in enumerate(rows):
            excel_row = 5 + r_offset
            ws.row_dimensions[excel_row].height = 20
            row_fill = even_fill if r_offset % 2 == 1 else odd_fill
            for c_idx, col_name in enumerate(columns, start=1):
                raw_val = row_data.get(col_name, "")
                typed_val = _to_number_if_metric(col_name, raw_val)
                cell = ws.cell(row=excel_row, column=c_idx, value=typed_val)
                cell.border = thin_border
                cell.fill = row_fill
                cell.font = body_font
                cell.alignment = Alignment(
                    horizontal="right" if isinstance(typed_val, (int, float)) else "left",
                    vertical="center",
                    wrap_text=False,
                )

                if col_name in URL_COLS and isinstance(raw_val, str) and raw_val.startswith("https://"):
                    cell.hyperlink = raw_val
                    cell.font = link_font

                if c_idx in status_col_indices:
                    _style_status_cell_static(cell, str(raw_val), status_styles)

                if r_offset < 150:
                    disp_len = len(str(raw_val)) + 3
                    if disp_len > col_widths[c_idx - 1]:
                        col_widths[c_idx - 1] = min(52, disp_len)

        last_row = 4 + len(rows)
        for s_idx in status_col_indices:
            s_letter = get_column_letter(s_idx)
            _apply_status_conditional_formatting(ws, f"{s_letter}5:{s_letter}{last_row}", status_styles)

        ref = f"A4:{get_column_letter(max_col)}{last_row}"
        tbl_name = f"Tbl_{re.sub(r'[^A-Za-z0-9]', '_', sheet_name)}_{table_idx}"[:60]
        tab = Table(displayName=tbl_name, ref=ref)
        tab.tableStyleInfo = TableStyleInfo(
            name="TableStyleMedium2",
            showFirstColumn=False,
            showLastColumn=False,
            showRowStripes=True,
            showColumnStripes=False,
        )
        ws.add_table(tab)

    for c_idx, width in enumerate(col_widths, start=1):
        ws.column_dimensions[get_column_letter(c_idx)].width = width

    ws.freeze_panes = "A5"
    ws.sheet_properties.tabColor = palette["accent_indigo"]


def _build_dashboard(
    wb: openpyxl.Workbook,
    csv_data: dict[str, list[dict[str, str]]],
    config: dict[str, Any],
    sync_ts_utc: str,
) -> None:
    ws = wb.active
    ws.title = "MASTER DASHBOARD"
    palette = config["brand_palette"]
    status_styles = config["status_styles"]
    ws.sheet_properties.tabColor = palette["highlight_yellow"]
    ws.views.sheetView[0].showGridLines = True

    thin_border = Border(
        left=Side(style="thin", color=palette["border_muted"]),
        right=Side(style="thin", color=palette["border_muted"]),
        top=Side(style="thin", color=palette["border_muted"]),
        bottom=Side(style="thin", color=palette["border_muted"]),
    )

    # Banner
    ws.merge_cells("A1:K1")
    ws["A1"] = "MINOMEET AI — MASTER LIFECYCLE, RELEASE & CI/CD AUDIT DASHBOARD"
    ws["A1"].font = Font(name="Calibri", size=16, bold=True, color="FFFFFF")
    ws["A1"].fill = PatternFill(start_color=palette["primary_background"], end_color=palette["primary_background"], fill_type="solid")
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 34

    ws.merge_cells("A2:K2")
    ws["A2"] = f"Repository: shareefmx/Minomeet  |  Website: https://minomeet.in  |  Last Tracker Sync (UTC / IST): {sync_ts_utc} / {fmt_ist(sync_ts_utc)}"
    ws["A2"].font = Font(name="Calibri", size=10, bold=True, color=palette["highlight_yellow"])
    ws["A2"].fill = PatternFill(start_color=palette["primary_indigo"], end_color=palette["primary_indigo"], fill_type="solid")
    ws["A2"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 22

    # Compute scalar helper facts for fields not easily represented as single COUNTIF (e.g. latest version, compliance text, completeness weight)
    commits = csv_data["git_commits"]
    versions = csv_data["version_history"]
    releases = csv_data["release_history"]
    coverage = csv_data["code_coverage"]
    compliance = csv_data["compliance"]
    dq = csv_data["data_quality"]
    auto_hist = csv_data["automation_history"]
    deploys = csv_data["deployment_history"]

    created_date = commits[0]["author_date_utc"] if commits else "UNAVAILABLE"
    latest_verified_ver = next((v["version"] for v in reversed(versions) if v.get("is_conceptual_baseline") == "false"), "UNAVAILABLE")
    latest_pub_rel = next((r["version"] for r in reversed(releases) if r.get("is_draft") == "false"), "UNAVAILABLE")
    latest_succ_dep = next((d["created_at_utc"] for d in reversed(deploys) if d.get("status") == "SUCCESS"), "UNAVAILABLE")
    latest_auto = auto_hist[-1] if auto_hist else {}
    latest_cov = coverage[-1] if coverage else {}
    fe_cov = next((c["frontend_coverage_percent"] for c in reversed(coverage) if c.get("frontend_coverage_percent")), "UNAVAILABLE")
    be_cov = next((c["backend_coverage_percent"] for c in reversed(coverage) if c.get("backend_coverage_percent")), "UNAVAILABLE")
    comb_cov = next((c["line_coverage_percent"] for c in reversed(coverage) if c.get("line_coverage_percent")), "UNAVAILABLE")
    scorecard_score = next((c["score_or_level"] for c in compliance if c.get("framework") == "OpenSSF Scorecard" and c.get("check_name") == "Overall Score"), "UNAVAILABLE")
    gold_status = next((f"Gold ({c['score_or_level']})" for c in compliance if c.get("framework") == "OpenSSF Best Practices" and "Gold" in c.get("check_name", "")), "UNAVAILABLE")
    reuse_status = next((c["status"] for c in reversed(compliance) if "REUSE" in c.get("framework", "")), "UNAVAILABLE")
    completeness_avg = round(sum(float(r["completeness_percent"]) for r in dq if FLOAT_STR_RE.match(r.get("completeness_percent", ""))) / max(1, len(dq)), 2)

    if commits:
        from common import parse_iso_dt
        dt0 = parse_iso_dt(commits[0]["author_date_utc"])
        dt1 = parse_iso_dt(commits[-1]["author_date_utc"])
        dev_days = f"{(dt1 - dt0).days} days ({commits[0]['author_date_utc'][:10]} to {commits[-1]['author_date_utc'][:10]})" if dt0 and dt1 else "UNAVAILABLE"
    else:
        dev_days = "UNAVAILABLE"

    distinct_authors = len({c["author_name"] for c in commits if c.get("author_name")})

    # Formula-backed KPI Sections on rows 4..39
    kpi_sections: list[tuple[str, list[tuple[str, Any, str, str]]]] = [
        (
            "1. PROJECT & REPOSITORY OVERVIEW",
            [
                ("Project Creation Date (First Commit UTC)", created_date, "git_commits.csv", "COMPLETED"),
                ("Total Development Duration", dev_days, "git_commits.csv", "COMPLETED"),
                ("Latest Verified Application Version", latest_verified_ver, "VERSION HISTORY", "SUCCESS"),
                ("Latest Successful Published Release", latest_pub_rel, "RELEASE HISTORY", "SUCCESS"),
                ("Latest Successful Release/Deployment", latest_succ_dep, "DEPLOYMENT HISTORY", "SUCCESS"),
                ("Total Commits (All Accessible Refs)", '=COUNTA(\'GIT COMMITS\'!A5:A100000)', "GIT COMMITS", "COMPLETED"),
                ("Total Contributors (Distinct Git Authors)", distinct_authors, "GIT COMMITS", "COMPLETED"),
                ("Total Remote Branches", '=COUNTA(\'BRANCH HISTORY\'!A5:A100000)', "BRANCH HISTORY", "COMPLETED"),
                ("Total Pull Requests", '=COUNTA(\'PULL REQUESTS\'!A5:A100000)', "PULL REQUESTS", "COMPLETED"),
            ],
        ),
        (
            "2. DELIVERY, BUILD & CI/CD RELIABILITY",
            [
                ("Total GitHub Releases (incl. Draft)", '=COUNTA(\'RELEASE HISTORY\'!A5:A100000)', "RELEASE HISTORY", "COMPLETED"),
                ("Total Platform Builds Tracked", '=COUNTA(\'BUILD HISTORY\'!A5:A100000)', "BUILD HISTORY", "COMPLETED"),
                ("Successful Builds", '=COUNTIF(\'BUILD HISTORY\'!X5:X100000,"SUCCESS")', "BUILD HISTORY", "SUCCESS"),
                ("Failed Builds", '=COUNTIF(\'BUILD HISTORY\'!X5:X100000,"FAILED")+COUNTIF(\'BUILD HISTORY\'!X5:X100000,"ERROR")', "BUILD HISTORY", "FAILED"),
                ("Cancelled Builds", '=COUNTIF(\'BUILD HISTORY\'!X5:X100000,"CANCELLED")', "BUILD HISTORY", "CANCELLED"),
                ("Build Success Rate (%)", '=IF((COUNTIF(\'BUILD HISTORY\'!X5:X100000,"SUCCESS")+COUNTIF(\'BUILD HISTORY\'!X5:X100000,"FAILED")+COUNTIF(\'BUILD HISTORY\'!X5:X100000,"ERROR"))=0,"UNAVAILABLE",ROUND(100*COUNTIF(\'BUILD HISTORY\'!X5:X100000,"SUCCESS")/(COUNTIF(\'BUILD HISTORY\'!X5:X100000,"SUCCESS")+COUNTIF(\'BUILD HISTORY\'!X5:X100000,"FAILED")+COUNTIF(\'BUILD HISTORY\'!X5:X100000,"ERROR")),2))', "Formula", "COMPLETED"),
                ("Total CI/CD Workflow Executions (Attempts)", '=COUNTA(\'CI CD WORKFLOWS\'!A5:A100000)', "CI CD WORKFLOWS", "COMPLETED"),
                ("CI/CD Success Rate (%)", '=IF((COUNTIF(\'CI CD WORKFLOWS\'!O5:O100000,"SUCCESS")+COUNTIF(\'CI CD WORKFLOWS\'!O5:O100000,"FAILED")+COUNTIF(\'CI CD WORKFLOWS\'!O5:O100000,"ERROR"))=0,"UNAVAILABLE",ROUND(100*COUNTIF(\'CI CD WORKFLOWS\'!O5:O100000,"SUCCESS")/(COUNTIF(\'CI CD WORKFLOWS\'!O5:O100000,"SUCCESS")+COUNTIF(\'CI CD WORKFLOWS\'!O5:O100000,"FAILED")+COUNTIF(\'CI CD WORKFLOWS\'!O5:O100000,"ERROR")),2))', "Formula", "COMPLETED"),
                ("Average Build Duration (sec)", '=IFERROR(ROUND(AVERAGEIF(\'BUILD HISTORY\'!T5:T100000,">0"),1),"UNAVAILABLE")', "BUILD HISTORY", "COMPLETED"),
                ("Average Deployment Duration (sec)", '=IFERROR(ROUND(AVERAGEIF(\'DEPLOYMENT HISTORY\'!L5:L100000,">0"),1),"UNAVAILABLE")', "DEPLOYMENT HISTORY", "COMPLETED"),
            ],
        ),
        (
            "3. QUALITY, BUGS & CODE COVERAGE",
            [
                ("Total Bugs Identified (Issues + Fixes)", '=COUNTA(\'BUG TRACKER\'!A5:A100000)', "BUG TRACKER", "BUG"),
                ("Bugs Resolved", '=COUNTIF(\'BUG TRACKER\'!V5:V100000,"RESOLVED")', "BUG TRACKER", "RESOLVED"),
                ("Open GitHub Issues", '=COUNTIF(\'ISSUE TRACKER\'!V5:V100000,"IN PROGRESS")', "ISSUE TRACKER", "ISSUE"),
                ("Critical Unresolved Issues", '=COUNTIFS(\'ISSUE TRACKER\'!I5:I100000,"CRITICAL",\'ISSUE TRACKER\'!V5:V100000,"IN PROGRESS")', "ISSUE TRACKER", "INFO"),
                ("Total Test & Verification Job Runs", '=COUNTA(\'TEST RESULTS\'!A5:A100000)', "TEST RESULTS", "COMPLETED"),
                ("Test Job Pass Rate (%)", '=IF((COUNTIF(\'TEST RESULTS\'!T5:T100000,"SUCCESS")+COUNTIF(\'TEST RESULTS\'!T5:T100000,"FAILED"))=0,"UNAVAILABLE",ROUND(100*COUNTIF(\'TEST RESULTS\'!T5:T100000,"SUCCESS")/(COUNTIF(\'TEST RESULTS\'!T5:T100000,"SUCCESS")+COUNTIF(\'TEST RESULTS\'!T5:T100000,"FAILED")),2))', "TEST RESULTS", "SUCCESS"),
                ("Latest Frontend Coverage (%)", float(fe_cov) if FLOAT_STR_RE.match(str(fe_cov)) else "UNAVAILABLE", "Codecov API", "SUCCESS"),
                ("Latest Rust Backend Coverage (%)", float(be_cov) if FLOAT_STR_RE.match(str(be_cov)) else "UNAVAILABLE", "Codecov API", "WARNING"),
                ("Latest Genuine Combined Coverage (%)", float(comb_cov) if FLOAT_STR_RE.match(str(comb_cov)) else "UNAVAILABLE", "Codecov API", "SUCCESS"),
            ],
        ),
        (
            "4. SECURITY, COMPLIANCE & DOWNLOADS",
            [
                ("Open Critical Code Scanning Findings", '=COUNTIFS(\'SECURITY AUDIT\'!F5:F100000,"CRITICAL",\'SECURITY AUDIT\'!O5:O100000,"<>RESOLVED")', "SECURITY AUDIT", "INFO"),
                ("Open High/Medium/Low Code Scanning Findings", '=COUNTIFS(\'SECURITY AUDIT\'!C5:C100000,"code-scanning-alert",\'SECURITY AUDIT\'!O5:O100000,"<>RESOLVED")', "SECURITY AUDIT", "WARNING"),
                ("Resolved Security Findings", '=COUNTIFS(\'SECURITY AUDIT\'!C5:C100000,"code-scanning-alert",\'SECURITY AUDIT\'!O5:O100000,"RESOLVED")', "SECURITY AUDIT", "RESOLVED"),
                ("Total Dependency Updates Tracked", '=COUNTA(\'DEPENDENCY HISTORY\'!A5:A100000)', "DEPENDENCY HISTORY", "COMPLETED"),
                ("Latest OpenSSF Scorecard (/10)", float(scorecard_score) if FLOAT_STR_RE.match(str(scorecard_score)) else "UNAVAILABLE", "COMPLIANCE", "SUCCESS"),
                ("OpenSSF Best Practices Status", gold_status, "COMPLIANCE", "SUCCESS"),
                ("REUSE / SPDX Compliance Status", reuse_status, "COMPLIANCE", "SUCCESS"),
                ("Total Release Asset Downloads (Snapshot)", '=SUM(\'RELEASE ASSETS\'!N5:N100000)', "RELEASE ASSETS", "COMPLETED"),
                ("Historical Data Completeness (%)", completeness_avg, "DATA QUALITY", "WARNING" if completeness_avg < 90 else "SUCCESS"),
            ],
        ),
        (
            "5. AUTOMATION HEALTH & SYNC MONITORING",
            [
                ("Last Successful Synchronization (UTC)", latest_auto.get("completed_at_utc", sync_ts_utc), "AUTOMATION LOG", latest_auto.get("health_status", "SUCCESS")),
                ("Last Attempted Synchronization (UTC)", latest_auto.get("started_at_utc", sync_ts_utc), "AUTOMATION LOG", "COMPLETED"),
                ("Latest Tracked Master Event Timestamp", '=INDEX(\'MASTER ACTIVITY LOG\'!C5:C100000,COUNTA(\'MASTER ACTIVITY LOG\'!A5:A100000))', "MASTER ACTIVITY LOG", "COMPLETED"),
                ("New Records Collected (Latest Sync)", int(latest_auto.get("records_collected") or 0), "AUTOMATION LOG", "COMPLETED"),
                ("Records Updated (Latest Sync)", int(latest_auto.get("records_updated") or 0), "AUTOMATION LOG", "COMPLETED"),
                ("Duplicates Prevented (Latest Sync)", int(latest_auto.get("duplicates_prevented") or 0), "AUTOMATION LOG", "SUCCESS"),
                ("API Errors (Latest Sync)", int(latest_auto.get("api_errors_count") or 0), "AUTOMATION LOG", "SUCCESS" if int(latest_auto.get("api_errors_count") or 0) == 0 else "WARNING"),
                ("Missing / Unavailable Sources", latest_auto.get("missing_sources", "none"), "DATA QUALITY", "WARNING" if latest_auto.get("missing_sources") else "SUCCESS"),
                ("Synchronization Duration (sec)", int(latest_auto.get("duration_seconds") or 0), "AUTOMATION LOG", "COMPLETED"),
                ("Tracker Health Status", latest_auto.get("health_status", "SUCCESS"), "AUTOMATION LOG", latest_auto.get("health_status", "SUCCESS")),
                ("Next Expected Scheduled Sync", "Hourly (:15 UTC) / Daily Security & Downloads (03:00 UTC)", "activity-tracker.yml", "PENDING"),
            ],
        ),
    ]

    sec_fill = PatternFill(start_color=palette["accent_indigo"], end_color=palette["accent_indigo"], fill_type="solid")
    sec_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    lbl_font = Font(name="Calibri", size=10, bold=True, color=palette["text_dark"])
    val_font = Font(name="Calibri", size=10, bold=True, color=palette["primary_indigo"])
    src_font = Font(name="Calibri", size=9, color=palette["text_muted"])

    # Place Left column block A:E (sections 1, 2, 3) and Right column block G:K (sections 4, 5) for executive visual layout
    def _write_block(start_row: int, col_offset: int, sections: list[tuple[str, list[tuple[str, Any, str, str]]]]) -> int:
        r = start_row
        c_lbl, c_val, c_src, c_st = col_offset, col_offset + 2, col_offset + 3, col_offset + 4
        for sec_title, items in sections:
            ws.merge_cells(start_row=r, start_column=col_offset, end_row=r, end_column=col_offset + 4)
            sc = ws.cell(row=r, column=col_offset, value=sec_title)
            sc.fill = sec_fill
            sc.font = sec_font
            sc.alignment = Alignment(horizontal="left", vertical="center", indent=1)
            ws.row_dimensions[r].height = 24
            r += 1
            for lbl, val, src, st in items:
                ws.merge_cells(start_row=r, start_column=c_lbl, end_row=r, end_column=c_lbl + 1)
                lc = ws.cell(row=r, column=c_lbl, value=lbl)
                lc.font = lbl_font
                lc.fill = PatternFill(start_color=palette["secondary_background"], end_color=palette["secondary_background"], fill_type="solid")
                lc.border = thin_border
                ws.cell(row=r, column=c_lbl + 1).border = thin_border

                vc = ws.cell(row=r, column=c_val, value=val)
                vc.font = val_font
                vc.alignment = Alignment(horizontal="right" if isinstance(val, (int, float)) or str(val).startswith("=") else "left", vertical="center")
                vc.border = thin_border

                srcc = ws.cell(row=r, column=c_src, value=src)
                srcc.font = src_font
                srcc.border = thin_border

                stc = ws.cell(row=r, column=c_st, value=st)
                stc.border = thin_border
                _style_status_cell_static(stc, st, status_styles)
                ws.row_dimensions[r].height = 20
                r += 1
            r += 1
        return r

    left_end = _write_block(4, 1, kpi_sections[:3])
    right_end = _write_block(4, 7, kpi_sections[3:])
    _apply_status_conditional_formatting(ws, "E4:E45", status_styles)
    _apply_status_conditional_formatting(ws, "K4:K35", status_styles)

    # Chart Staging Tables placed neatly in columns M..Z (rows 4+) so every chart binds to real worksheet cells!
    chart_base_row = max(left_end, right_end) + 2
    ws.merge_cells(start_row=chart_base_row - 1, start_column=1, end_row=chart_base_row - 1, end_column=11)
    hdr_charts = ws.cell(row=chart_base_row - 1, column=1, value="EXECUTIVE ANALYTICS CHARTS (12 LIVE CHARTS DRIVEN BY CANONICAL CSV AGGREGATES)")
    hdr_charts.fill = PatternFill(start_color=palette["primary_background"], end_color=palette["primary_background"], fill_type="solid")
    hdr_charts.font = Font(name="Calibri", size=12, bold=True, color=palette["highlight_yellow"])
    hdr_charts.alignment = Alignment(horizontal="left", vertical="center", indent=1)

    # Aggregate 12 chart datasets cleanly
    monthly_commits: Counter[str] = Counter()
    for c in commits:
        if c.get("author_date_utc"):
            monthly_commits[c["author_date_utc"][:7]] += 1
    monthly_prs: Counter[str] = Counter()
    for pr in csv_data["pull_requests"]:
        if pr.get("created_at_utc"):
            monthly_prs[pr["created_at_utc"][:7]] += 1
    months = sorted(set(monthly_commits) | set(monthly_prs))

    rel_timeline = [(r["version"], int(r.get("assets_count") or 0), int(r.get("total_downloads") or 0)) for r in releases[-15:]]

    build_status_counts = Counter(b.get("status", "UNKNOWN") for b in csv_data["build_history"])

    ci_monthly_ok: Counter[str] = Counter()
    ci_monthly_total: Counter[str] = Counter()
    for wf in csv_data["ci_cd_workflows"]:
        m = (wf.get("created_at_utc") or "")[:7]
        if m and wf.get("status") in {"SUCCESS", "FAILED", "ERROR"}:
            ci_monthly_total[m] += 1
            if wf["status"] == "SUCCESS":
                ci_monthly_ok[m] += 1

    bug_monthly_found: Counter[str] = Counter()
    bug_monthly_fixed: Counter[str] = Counter()
    for b in csv_data["bugs_and_issues"]:
        if b.get("tracker_type") == "BUG":
            m = (b.get("reported_at_utc") or "")[:7]
            if m:
                bug_monthly_found[m] += 1
            if b.get("status") == "RESOLVED" and b.get("resolved_at_utc"):
                bug_monthly_fixed[b["resolved_at_utc"][:7]] += 1

    cov_pts = [
        (c["timestamp_utc"][:10] + ":" + c["commit_sha"][:6], float(c["line_coverage_percent"]))
        for c in coverage
        if FLOAT_STR_RE.match(c.get("line_coverage_percent", ""))
    ]
    if len(cov_pts) > 25:
        step = max(1, len(cov_pts) // 25)
        cov_pts = cov_pts[::step]

    sec_counts = Counter(s.get("severity", "INFO") for s in csv_data["security_audit"] if s.get("record_kind") == "code-scanning-alert")
    if not sec_counts:
        sec_counts["NONE"] = 0

    plat_ok: Counter[str] = Counter()
    plat_fail: Counter[str] = Counter()
    for b in csv_data["build_history"]:
        p = b.get("platform", "Unknown")
        if b.get("status") == "SUCCESS":
            plat_ok[p] += 1
        elif b.get("status") in {"FAILED", "ERROR"}:
            plat_fail[p] += 1
    plat_names = sorted(set(plat_ok) | set(plat_fail) | {b.get("platform", "") for b in csv_data["build_history"]})

    dep_monthly: Counter[str] = Counter()
    for d in deploys:
        if d.get("status") == "SUCCESS" and d.get("created_at_utc"):
            dep_monthly[d["created_at_utc"][:7]] += 1

    dl_top = [(r["version"], int(r.get("total_downloads") or 0)) for r in releases if int(r.get("total_downloads") or 0) > 0][-12:]
    if not dl_top:
        dl_top = [(r["version"], 0) for r in releases[-5:]]

    cat_counts = Counter(ev.get("category", "UNKNOWN") for ev in csv_data["master_activity_log"]).most_common(10)

    dq_pts = [(row["dataset_name"], float(row["completeness_percent"])) for row in dq if FLOAT_STR_RE.match(row.get("completeness_percent", ""))]

    # Helper to write a compact chart data block cleanly in columns N..
    def _write_chart_table(start_row: int, start_col: int, headers: list[str], data_rows: list[tuple[Any, ...]]) -> tuple[int, int]:
        for idx, h in enumerate(headers):
            c = ws.cell(row=start_row, column=start_col + idx, value=h)
            c.font = Font(name="Calibri", size=9, bold=True, color="FFFFFF")
            c.fill = PatternFill(start_color=palette["primary_indigo"], end_color=palette["primary_indigo"], fill_type="solid")
        for r_i, dr in enumerate(data_rows or [("No Data", 0)], start=1):
            for c_i, val in enumerate(dr):
                ws.cell(row=start_row + r_i, column=start_col + c_i, value=val).font = Font(name="Calibri", size=9)
        return start_row, start_row + max(1, len(data_rows))

    sr = 4
    sc = 14  # Column N onwards (chart source data tables)

    def _add_bar(title: str, anchor: str, headers: list[str], rows_t: list[tuple[Any, ...]], chart_type: str = "col") -> None:
        nonlocal sr
        r0, r1 = _write_chart_table(sr, sc, headers, rows_t)
        ch = BarChart()
        ch.type = chart_type
        ch.title = title
        ch.style = 10
        ch.width = 16
        ch.height = 8.5
        data_ref = Reference(ws, min_col=sc + 1, max_col=sc + len(headers) - 1, min_row=r0, max_row=r1)
        cats_ref = Reference(ws, min_col=sc, min_row=r0 + 1, max_row=r1)
        ch.add_data(data_ref, titles_from_data=True)
        ch.set_categories(cats_ref)
        ws.add_chart(ch, anchor)
        sr = r1 + 2

    def _add_line(title: str, anchor: str, headers: list[str], rows_t: list[tuple[Any, ...]]) -> None:
        nonlocal sr
        r0, r1 = _write_chart_table(sr, sc, headers, rows_t)
        ch = LineChart()
        ch.title = title
        ch.style = 10
        ch.width = 16
        ch.height = 8.5
        data_ref = Reference(ws, min_col=sc + 1, max_col=sc + len(headers) - 1, min_row=r0, max_row=r1)
        cats_ref = Reference(ws, min_col=sc, min_row=r0 + 1, max_row=r1)
        ch.add_data(data_ref, titles_from_data=True)
        ch.set_categories(cats_ref)
        ws.add_chart(ch, anchor)
        sr = r1 + 2

    def _add_pie(title: str, anchor: str, headers: list[str], rows_t: list[tuple[Any, ...]]) -> None:
        nonlocal sr
        r0, r1 = _write_chart_table(sr, sc, headers, rows_t)
        ch = PieChart()
        ch.title = title
        ch.style = 10
        ch.width = 16
        ch.height = 8.5
        data_ref = Reference(ws, min_col=sc + 1, min_row=r0, max_row=r1)
        cats_ref = Reference(ws, min_col=sc, min_row=r0 + 1, max_row=r1)
        ch.add_data(data_ref, titles_from_data=True)
        ch.set_categories(cats_ref)
        ws.add_chart(ch, anchor)
        sr = r1 + 2

    anchors = [
        f"A{chart_base_row}", f"G{chart_base_row}",
        f"A{chart_base_row + 18}", f"G{chart_base_row + 18}",
        f"A{chart_base_row + 36}", f"G{chart_base_row + 36}",
        f"A{chart_base_row + 54}", f"G{chart_base_row + 54}",
        f"A{chart_base_row + 72}", f"G{chart_base_row + 72}",
        f"A{chart_base_row + 90}", f"G{chart_base_row + 90}",
    ]

    _add_bar("1. Monthly Development Activity (Commits & PRs)", anchors[0], ["Month", "Commits", "PRs"], [(m, monthly_commits[m], monthly_prs[m]) for m in months])
    _add_bar("2. Version Release Timeline (Assets per Release)", anchors[1], ["Version", "Assets"], [(v, a) for v, a, _ in rel_timeline])
    _add_pie("3. Build Success vs Failure Breakdown", anchors[2], ["Status", "Count"], sorted(build_status_counts.items()))
    _add_line("4. CI/CD Reliability Trends (Success %)", anchors[3], ["Month", "Success %"], [(m, round(100 * ci_monthly_ok[m] / ci_monthly_total[m], 2)) for m in sorted(ci_monthly_total)])
    _add_bar("5. Bug Discovery vs Resolution", anchors[4], ["Month", "Identified", "Resolved"], [(m, bug_monthly_found[m], bug_monthly_fixed[m]) for m in sorted(set(bug_monthly_found) | set(bug_monthly_fixed))])
    _add_line("6. Code Coverage Progression (%)", anchors[5], ["Commit", "Line Coverage %"], cov_pts)
    _add_bar("7. Security Findings by Severity (Code Scanning)", anchors[6], ["Severity", "Count"], sorted(sec_counts.items()), chart_type="bar")
    _add_bar("8. Platform-Specific Build Reliability", anchors[7], ["Platform", "Success", "Failed"], [(p, plat_ok[p], plat_fail[p]) for p in plat_names])
    _add_bar("9. Deployment & Release Publication Frequency", anchors[8], ["Month", "Successful"], sorted(dep_monthly.items()))
    _add_bar("10. Release Asset Download Trends", anchors[9], ["Version", "Downloads"], dl_top)
    _add_bar("11. Activity Volume by Category", anchors[10], ["Category", "Events"], cat_counts, chart_type="bar")
    _add_bar("12. Historical Data Completeness (%)", anchors[11], ["Dataset", "Completeness %"], dq_pts, chart_type="bar")

    for col_idx, w in [(1, 24), (2, 18), (3, 28), (4, 18), (5, 16), (6, 3), (7, 24), (8, 18), (9, 28), (10, 18), (11, 16), (12, 3), (13, 3)]:
        ws.column_dimensions[get_column_letter(col_idx)].width = w
    for c_extra in range(14, 18):
        ws.column_dimensions[get_column_letter(c_extra)].width = 18

    ws.freeze_panes = "A4"


def generate_workbook(*, csv_dir: Path, output_xlsx: Path) -> Path:
    config = load_config()
    schemas = load_datasets_schema()
    sync_ts_utc = fmt_utc(now_utc())

    csv_data: dict[str, list[dict[str, str]]] = {
        name: read_csv_rows(csv_dir / f"{name}.csv") for name in schemas
    }

    wb = openpyxl.Workbook()
    _build_dashboard(wb, csv_data, config, sync_ts_utc)

    # Render exact 02..31 worksheets in exact config order
    sheet_map = [
        ("MASTER ACTIVITY LOG", "master_activity_log", "Consolidated 51-column chronological software lifecycle ledger.", None),
        ("VERSION HISTORY", "version_history", "Version timeline from conceptual baseline v0.0.0 to latest discovered tag/release.", None),
        ("GIT COMMITS", "git_commits", "Complete accessible Git commit history with DCO and product area tags.", None),
        ("CODE CHANGES", "code_changes", "File-level Additions/Modifications/Renames/Deletions across commits.", None),
        ("BRANCH HISTORY", "branches", "Remote repository branch state and PR linkage.", None),
        ("PULL REQUESTS", "pull_requests", "Pull request lifecycle, reviews, merges, and line deltas.", None),
        ("CI CD WORKFLOWS", "ci_cd_workflows", "All GitHub Actions workflow runs and preserved retry attempts.", None),
        ("WORKFLOW JOBS", "workflow_jobs", "Individual job executions, runners, durations, and failed steps.", None),
        ("BUILD HISTORY", "build_history", "Platform/architecture matrix builds including unsupported target tracking.", None),
        ("RELEASE HISTORY", "release_history", "GitHub Releases including drafts, prereleases, and integrity assets.", None),
        ("RELEASE ASSETS", "release_assets", "Installers, updaters, SHA-256 checksums, SBOMs, and Sigstore bundles.", None),
        ("TAG HISTORY", "tag_history", "Git tags and parity with GitHub Releases.", None),
        ("DEPLOYMENT HISTORY", "deployment_history", "Desktop release distribution & Vercel/website deployment records.", None),
        ("WEBSITE UPDATES", "website_updates", "shareefmx/minomeet-website commits, PRs, and validation runs.", None),
        ("BUG TRACKER", "bugs_and_issues", "Identified defects, fixes, and regressions (Issues + fix commits).", lambda r: r.get("tracker_type") == "BUG"),
        ("ISSUE TRACKER", "bugs_and_issues", "GitHub repository issue lifecycle.", lambda r: r.get("tracker_type") == "ISSUE"),
        ("ERROR LOG", "error_log", "Sanitized build, test, and workflow job failure records.", None),
        ("FEATURE HISTORY", "feature_history", "Features, enhancements, and refactors grouped by Minomeet domain.", None),
        ("TEST RESULTS", "test_results", "Automated frontend, Rust, integration, lint, and fuzz test runs.", None),
        ("CODE COVERAGE", "code_coverage", "Historical Codecov line coverage & frontend/backend flag breakdowns.", None),
        ("SECURITY AUDIT", "security_audit", "CodeQL/Semgrep code scanning alerts & security workflow executions.", None),
        ("DEPENDENCY HISTORY", "dependency_updates", "Dependabot PRs and Cargo/npm/Actions dependency upgrades.", None),
        ("COMPLIANCE", "compliance", "OpenSSF Scorecard, OpenSSF Best Practices Gold, REUSE, DCO, and SonarCloud.", None),
        ("SIGNING AND UPDATER", "signing_updater", "Cosign/Provenance/Minisign vs OS code signing & notarization boundaries.", None),
        ("DOCUMENTATION", "documentation", "README, CHANGELOG, docs/ updates, and GitHub Wiki availability.", None),
        ("PERFORMANCE", "performance", "Build durations and release installer size measurements.", None),
        ("DOWNLOAD STATISTICS", "download_statistics", "Point-in-time GitHub Release asset download snapshots and deltas.", None),
        ("AUTOMATION LOG", "automation_history", "Master Activity Tracker execution, deduplication, and health records.", None),
        ("DATA QUALITY", "data_quality", "Explicit record of unavailable, partial, or conflicting source metrics.", None),
        ("CONFIG AND LEGEND", "config_and_legend", "Status palette, brand colors, KPI formulas, platform matrix & confidence rules.", None),
    ]

    for idx, (sheet_name, dataset_key, subtitle, pred) in enumerate(sheet_map, start=1):
        cols = schemas[dataset_key]["columns"]
        rows = csv_data[dataset_key]
        if pred is not None:
            rows = [r for r in rows if pred(r)]
        _render_data_sheet(
            wb,
            sheet_name,
            cols,
            rows,
            subtitle=subtitle,
            config=config,
            table_idx=idx,
            sync_ts_utc=sync_ts_utc,
        )

    output_xlsx.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{output_xlsx.stem}_", suffix=".xlsx.tmp", dir=str(output_xlsx.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        wb.save(tmp_path)
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, output_xlsx)
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)

    return output_xlsx


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate Minomeet_Master_Activity_Tracker.xlsx from canonical CSVs")
    parser.add_argument("--csv-dir", type=Path, default=REPO_ROOT / "tracking" / "csv")
    parser.add_argument("--output", type=Path, default=REPO_ROOT / "tracking" / "Minomeet_Master_Activity_Tracker.xlsx")
    args = parser.parse_args()
    out = generate_workbook(csv_dir=args.csv_dir, output_xlsx=args.output)
    print(f"Generated workbook cleanly: {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
