-- Migration: Add calendar accounts and cached events tables for Meetings feature
-- Holds NO secrets (tokens are stored securely in the OS Keychain)

CREATE TABLE IF NOT EXISTS calendar_accounts (
    id TEXT PRIMARY KEY NOT NULL,
    provider TEXT NOT NULL, -- 'google' | 'microsoft'
    email TEXT NOT NULL,
    display_name TEXT NOT NULL,
    color TEXT NOT NULL,
    connected_at TEXT NOT NULL,
    last_sync_at TEXT,
    status TEXT NOT NULL DEFAULT 'active' -- 'active' | 'reconnect_needed'
);

CREATE INDEX IF NOT EXISTS idx_calendar_accounts_provider ON calendar_accounts(provider);
CREATE INDEX IF NOT EXISTS idx_calendar_accounts_email ON calendar_accounts(email);

CREATE TABLE IF NOT EXISTS calendar_events_cache (
    id TEXT PRIMARY KEY NOT NULL, -- composite: account_id || '_' || event_id
    account_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    event_id TEXT NOT NULL,
    title TEXT NOT NULL,
    start_time TEXT NOT NULL, -- ISO UTC
    end_time TEXT NOT NULL,   -- ISO UTC
    is_all_day INTEGER NOT NULL DEFAULT 0,
    location TEXT,
    organizer TEXT,
    attendees_count INTEGER NOT NULL DEFAULT 0,
    join_url TEXT,
    join_provider TEXT, -- 'meet' | 'teams' | 'zoom' | 'webex' | 'other'
    status TEXT NOT NULL DEFAULT 'confirmed', -- 'confirmed' | 'tentative' | 'cancelled'
    web_link TEXT,
    raw_json TEXT,
    fetched_at TEXT NOT NULL,
    FOREIGN KEY (account_id) REFERENCES calendar_accounts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_account_id ON calendar_events_cache(account_id);
CREATE INDEX IF NOT EXISTS idx_calendar_events_start_end ON calendar_events_cache(start_time, end_time);
