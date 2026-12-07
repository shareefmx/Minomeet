// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

export interface Summary {
    key_points: string[];
    action_items: string[];
    decisions: string[];
    main_topics: string[];
    participants?: string[];
}

export interface SummaryResponse {
    summary: Summary;
    raw_summary?: string;
}

export interface ProcessRequest {
    transcript: string;
    custom_prompt?: string;
    metadata?: {
        meeting_title?: string;
        date?: string;
        duration?: number;
    };
}
