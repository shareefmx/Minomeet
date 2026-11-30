# ADR-0006: Bound live transcript segments by pause and duration

- **Status:** Observed in source; original rationale Not verified.
- **Evidence:** `transcript_settings` migration columns `live_pause_ms`, `live_max_segment_ms`, and `live_speaker_change_cut`; settings controls; audio transcription worker and segment event code.

## Observed architecture

Live transcript segmentation uses a pause threshold and a maximum segment duration. A setting can cut a segment when the audio source or speaker changes. The worker emits partial/open/update/final-style events consumed by frontend transcript services.

## Consequences visible in code

- Segment boundaries are configurable and influence latency, transcript grouping, and downstream speaker/source presentation.
- The same settings are persisted in SQLite and mirrored from frontend controls.
- Exact boundary behavior under real-time audio conditions was not tested in this documentation pass.

## Rationale and trade-offs

The original tuning targets and the reason for each default are Not verified beyond the checked-in default values and comments.
