# Coverage check

This report records static cross-checks against the checked-out source. Counts do not imply successful runtime behavior. No tests, builds, or platform runtime checks were run during this pass.

## Inventory cross-checks

| Inventory | Source count | Documented count | Result / caveat |
|---|---:|---:|---|
| Tauri handler registrations | 285 unique names in `generate_handler!` | 285 command rows in [05-tauri-commands-and-events](05-tauri-commands-and-events.md) | Match; 0 unmatched handler names in a set comparison. One entry is macOS-conditional. |
| Literal frontend command names outside handler list | 5 | Listed in IPC notes and [known issues](11-known-issues-and-limitations.md) | Gaps: `api_get_auto_generate_setting`, `builtin_ai_get_models_directory`, `check_microphone_permission`, `check_system_audio_permission`, `open_system_settings_pane`. They may be stale or have dynamic/native alternatives; runtime result is Not verified. |
| Literal event names | 69 unique names in emitter/listener scan | 69 event rows | Match. Scan includes 63 names emitted in Rust and 42 listened to in frontend; names can appear in both sets. Dynamic event names may be missed. Payload cells summarize visible source expressions/fields rather than generated runtime schemas. |
| SQL migrations | 16 files | 16 covered in schema history | Match by migration file count. |
| `CREATE TABLE` names across migrations | 14 unique names | 13 durable tables in ER diagram, plus `settings_new` identified as a migration-only table | Match when excluding the temporary migration table. |
| SQLite view | 1 (`transcript_segments`) | 1 view described with the ER diagram | Match. |
| Main React screens in `App.tsx` | 5 | 5 in [06-frontend](06-frontend.md) | Match: Home, Meetings, Recording, Notes, Settings. |
| Next route page files | 4 | 4 in [06-frontend](06-frontend.md) | Match: `/`, `/feedback`, `/meeting-details`, `/settings`. |
| Primary modal mounts in `App.tsx` | 11 | 11 in [06-frontend](06-frontend.md) | Match for direct mounts; additional dialog files are listed separately. |
| Visible Settings tabs | 8 | 8 in [features/settings](features/settings.md) | Match. `beta` exists in the type but not in the rendered tab array. |
| Top-level `AppSettings` fields | 46 | 46 rows in [features/settings](features/settings.md) | Match by interface field scan. Nested setting objects and browser/session storage keys are inventoried separately. |
| Desktop feature pages | 16 requested feature areas | 16 pages under `features/` | Match. Each page includes sections 1–11 and two or three Mermaid diagrams. |
| Web companion page routes | 5 `page.tsx` files | 5 route pages documented | Match for `/`, `/download/`, `/changelog/`, `/privacy/`, and `/terms/`. |
| Mermaid diagrams embedded in Markdown | 55 total (50 desktop, 5 web companion) | 55 standalone `.mmd` files in `diagrams/` | Match by exact content comparison. `mmdc` was not available, so no SVG exports were generated. |

The sibling `minomeet-website` checkout was inspected read-only and its source, routes, tests, package graph, and deployment workflow are summarized in `web-companion/`. The companion inventory has four test files; tests were not run.

## Measurement scope

The file/line/byte scan and `du -sh` output are recorded verbatim in [02-repository-map](02-repository-map.md). The scan excludes `.git`, dependency/build output, generated frontend output, `vendor/`, and `docs/`; it includes source-adjacent JSON and fixture data. Size values describe this checkout at documentation time.

Static test inventory in [09-testing](09-testing.md): 64 frontend test files, 453 textual test-call matches, and 567 Rust test attributes across 87 source files. These are source-scan estimates, not test-run results; coverage was not measured.

## Gaps and limits

- Five frontend literal invoke names do not match the registration inventory, as listed above.
- `services/interpreter.ts` uses dynamic command dispatch, so a literal call-site scan cannot identify each target.
- Event payload summaries are source-level shapes. Conditional branches and dynamic payload construction mean they are not a versioned IPC schema.
- Full browser storage inventory is a literal-key scan plus manually resolved key families; dynamic key construction can escape static scans.
- The migrations declare 14 table names over time. `settings_new` is a temporary migration table, not a final durable table.
- Windows/Linux runtime paths, builds, audio capture, OAuth, signing, updater behavior, and model redistribution terms are Not verified. See [known issues](11-known-issues-and-limitations.md).
