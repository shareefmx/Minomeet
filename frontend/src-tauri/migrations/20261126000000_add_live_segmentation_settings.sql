-- Migration: Add live segmentation timing settings to transcript_settings
ALTER TABLE transcript_settings ADD COLUMN live_pause_ms INTEGER NOT NULL DEFAULT 2000;
ALTER TABLE transcript_settings ADD COLUMN live_max_segment_ms INTEGER NOT NULL DEFAULT 15000;
ALTER TABLE transcript_settings ADD COLUMN live_speaker_change_cut INTEGER NOT NULL DEFAULT 1;
