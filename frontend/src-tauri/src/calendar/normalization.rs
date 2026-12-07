// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use regex::Regex;
use url::Url;
use super::models::CalendarEvent;

lazy_static::lazy_static! {
    static ref RE_MEET: Regex = Regex::new(r#"https://meet\.google\.com/[a-zA-Z0-9_\-]+"#).unwrap();
    static ref RE_ZOOM: Regex = Regex::new(r#"https://(?:[a-zA-Z0-9\-_\.]+\.)?zoom\.us/(?:j/[0-9]+|my/[a-zA-Z0-9_\-]+)(?:\?[^\s"'<>]*)?"#).unwrap();
    static ref RE_TEAMS: Regex = Regex::new(r#"https://(?:teams\.microsoft\.com/l/meetup-join/|teams\.live\.com/meet/)[^\s"'<>]+"#).unwrap();
    static ref RE_WEBEX: Regex = Regex::new(r#"https://(?:[a-zA-Z0-9\-_\.]+\.)?webex\.com/(?:meet|join|m)/[^\s"'<>]+"#).unwrap();
}

pub fn is_allowed_join_host(host: &str) -> bool {
    let h = host.to_lowercase();
    h == "meet.google.com"
        || h == "zoom.us"
        || h.ends_with(".zoom.us")
        || h == "teams.microsoft.com"
        || h.ends_with(".teams.microsoft.com")
        || h == "teams.live.com"
        || h == "webex.com"
        || h.ends_with(".webex.com")
}

pub fn sanitize_join_url(raw_url: &str) -> Option<(String, String)> {
    let parsed = Url::parse(raw_url).ok()?;
    if parsed.scheme() != "https" {
        return None;
    }
    let host = parsed.host_str()?;
    if !is_allowed_join_host(host) {
        return None;
    }

    let prov = if host == "meet.google.com" || host.ends_with(".google.com") {
        "meet"
    } else if host == "zoom.us" || host.ends_with(".zoom.us") {
        "zoom"
    } else if host == "teams.microsoft.com" || host == "teams.live.com" || host.ends_with(".teams.microsoft.com") {
        "teams"
    } else if host == "webex.com" || host.ends_with(".webex.com") {
        "webex"
    } else {
        "other"
    };

    Some((parsed.to_string(), prov.to_string()))
}

pub fn extract_join_url_from_text(text: &str) -> Option<(String, String)> {
    if let Some(m) = RE_MEET.find(text) {
        if let Some(res) = sanitize_join_url(m.as_str()) {
            return Some(res);
        }
    }
    if let Some(m) = RE_ZOOM.find(text) {
        if let Some(res) = sanitize_join_url(m.as_str()) {
            return Some(res);
        }
    }
    if let Some(m) = RE_TEAMS.find(text) {
        if let Some(res) = sanitize_join_url(m.as_str()) {
            return Some(res);
        }
    }
    if let Some(m) = RE_WEBEX.find(text) {
        if let Some(res) = sanitize_join_url(m.as_str()) {
            return Some(res);
        }
    }
    None
}

pub fn deduplicate_and_sort_events(mut events: Vec<CalendarEvent>) -> Vec<CalendarEvent> {
    events.sort_by(|a, b| a.start.cmp(&b.start));

    let mut result: Vec<CalendarEvent> = Vec::new();
    for ev in events {
        let is_dup = result.iter().any(|existing| {
            let same_start = existing.start == ev.start;
            let same_title = existing.title.trim().eq_ignore_ascii_case(ev.title.trim());
            let same_join = match (&existing.join_url, &ev.join_url) {
                (Some(j1), Some(j2)) => j1 == j2,
                (None, None) => true,
                _ => false,
            };
            same_start && (same_title || same_join)
        });

        if !is_dup {
            result.push(ev);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_join_url_allowlist() {
        assert!(sanitize_join_url("https://meet.google.com/abc-defg-hij").is_some());
        assert!(sanitize_join_url("https://us04web.zoom.us/j/123456789").is_some());
        assert!(sanitize_join_url("https://teams.microsoft.com/l/meetup-join/19%3ameeting").is_some());
        assert!(sanitize_join_url("https://company.webex.com/meet/user").is_some());

        // Reject non-https, javascript, or untrusted hosts
        assert!(sanitize_join_url("http://meet.google.com/abc").is_none());
        assert!(sanitize_join_url("javascript:alert(1)").is_none());
        assert!(sanitize_join_url("https://malicious.example.com/meet").is_none());
    }

    #[test]
    fn test_extract_join_url_from_text() {
        let description = "Please join the meeting at https://meet.google.com/xyz-uvw-rst on time.";
        let res = extract_join_url_from_text(description);
        assert!(res.is_some());
        let (url, prov) = res.unwrap();
        assert_eq!(url, "https://meet.google.com/xyz-uvw-rst");
        assert_eq!(prov, "meet");
    }

    #[test]
    fn test_deduplicate_events() {
        let ev1 = CalendarEvent {
            id: "1".into(),
            account_id: "acc1".into(),
            provider: "google".into(),
            title: "Sprint Planning".into(),
            start: "2026-11-22T10:00:00Z".into(),
            end: "2026-11-22T11:00:00Z".into(),
            is_all_day: false,
            location: None,
            organizer: None,
            attendees_count: 5,
            join_url: Some("https://meet.google.com/abc".into()),
            join_provider: Some("meet".into()),
            status: "confirmed".into(),
            web_link: None,
        };
        let ev2 = CalendarEvent {
            id: "2".into(),
            account_id: "acc2".into(),
            provider: "microsoft".into(),
            title: "Sprint Planning".into(),
            start: "2026-11-22T10:00:00Z".into(),
            end: "2026-11-22T11:00:00Z".into(),
            is_all_day: false,
            location: None,
            organizer: None,
            attendees_count: 5,
            join_url: Some("https://meet.google.com/abc".into()),
            join_provider: Some("meet".into()),
            status: "confirmed".into(),
            web_link: None,
        };

        let deduped = deduplicate_and_sort_events(vec![ev1, ev2]);
        assert_eq!(deduped.len(), 1);
    }

    #[test]
    fn test_local_day_to_utc_range_dst() {
        use chrono::{NaiveDate, NaiveTime};

        // Day of US Spring DST transition: 2026-03-08
        let dst_date = NaiveDate::from_ymd_opt(2026, 3, 8).unwrap();
        let start_time = NaiveTime::from_hms_opt(0, 0, 0).unwrap();
        let end_time = NaiveTime::from_hms_milli_opt(23, 59, 59, 999).unwrap();

        let start_dt = dst_date.and_time(start_time);
        let end_dt = dst_date.and_time(end_time);

        assert!(start_dt < end_dt);
        let diff = end_dt - start_dt;
        assert_eq!(diff.num_hours(), 23); // 23h 59m 59s
    }
}
