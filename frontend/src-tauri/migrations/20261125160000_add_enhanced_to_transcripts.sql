-- Migration: Add original_text, enhanced, and enhanced_at to transcripts table
-- Supports AI transcript enhancement and safe reverting
ALTER TABLE transcripts ADD COLUMN original_text TEXT;
ALTER TABLE transcripts ADD COLUMN enhanced INTEGER DEFAULT 0;
ALTER TABLE transcripts ADD COLUMN enhanced_at TEXT;

CREATE VIEW IF NOT EXISTS transcript_segments AS 
SELECT 
    id, 
    meeting_id, 
    transcript AS text, 
    timestamp, 
    audio_start_time, 
    audio_end_time, 
    duration, 
    speaker, 
    original_text, 
    enhanced, 
    enhanced_at 
FROM transcripts;
