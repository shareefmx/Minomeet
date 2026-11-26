-- Backward-compatible additive migration for AI Interpreter (Beta)
-- Preserves all existing tables (`meetings`, `transcripts`, `summary_processes`, `settings`, etc.)
-- `meeting_id` is nullable during live recording and linked when the meeting row is created on stop.

CREATE TABLE IF NOT EXISTS interpreter_sessions (
    id TEXT PRIMARY KEY,
    meeting_id TEXT,
    my_language TEXT NOT NULL,
    participant_language TEXT NOT NULL,
    direction TEXT NOT NULL,
    processing_mode TEXT NOT NULL,
    translation_provider TEXT,
    tts_provider TEXT,
    status TEXT NOT NULL,
    settings_snapshot TEXT,
    started_at TEXT NOT NULL,
    ended_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_interpreter_sessions_meeting
    ON interpreter_sessions(meeting_id);

CREATE TABLE IF NOT EXISTS interpreter_segments (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    meeting_id TEXT,
    stream_id TEXT NOT NULL,
    direction TEXT NOT NULL,
    sequence_number INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    configured_source_language TEXT NOT NULL,
    detected_language TEXT,
    target_language TEXT NOT NULL,
    original_text TEXT NOT NULL,
    translated_text TEXT,
    start_time_ms INTEGER NOT NULL,
    end_time_ms INTEGER NOT NULL,
    translation_status TEXT NOT NULL,
    is_final INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES interpreter_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_interpreter_segments_session_time
    ON interpreter_segments(session_id, start_time_ms, sequence_number);

CREATE INDEX IF NOT EXISTS idx_interpreter_segments_meeting_time
    ON interpreter_segments(meeting_id, start_time_ms, sequence_number);

CREATE TABLE IF NOT EXISTS interpreter_settings (
    id TEXT PRIMARY KEY,
    config_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
