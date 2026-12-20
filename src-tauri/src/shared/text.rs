//! Small wording helpers shared by the features that write sentences.
use chrono::{Local, TimeZone};

/// "1 project", "3 projects".
pub fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// A day in local time, such as "18 December 2026". Empty for an impossible time.
pub fn day(at: i64) -> String {
    Local.timestamp_opt(at, 0).single().map_or_else(String::new, |d| d.format("%-d %B %Y").to_string())
}

/// A day in local time with a short month, such as "18 Dec 2026". Empty for an impossible time.
pub fn short_day(at: i64) -> String {
    Local.timestamp_opt(at, 0).single().map_or_else(String::new, |d| d.format("%-d %b %Y").to_string())
}

/// How long before `now` something happened, in whole days: "less than a day ago", "1 day ago", "3 days ago".
pub fn days_ago(at: i64, now: i64) -> String {
    match (now - at).max(0) / 86_400 {
        0 => "less than a day ago".into(),
        1 => "1 day ago".into(),
        n => format!("{n} days ago"),
    }
}

/// The text with its first letter in upper case.
pub fn capitalize(s: &str) -> String {
    let mut c = s.chars();
    c.next().map_or_else(String::new, |f| f.to_uppercase().chain(c).collect())
}

/// The text with its first letter in lower case.
pub fn lower_first(s: &str) -> String {
    let mut c = s.chars();
    c.next().map_or_else(String::new, |f| f.to_lowercase().chain(c).collect())
}

/// The line number, counted from 1, of a byte offset in a text.
pub fn line_of(text: &str, at: usize) -> usize {
    text[..at].bytes().filter(|b| *b == b'\n').count() + 1
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_counts_days_and_cases() {
        assert_eq!((plural(1, "project", "projects"), plural(0, "project", "projects")), ("1 project".into(), "0 projects".into()));
        let noon = Local.with_ymd_and_hms(2026, 12, 18, 12, 0, 0).unwrap().timestamp();
        assert_eq!((day(noon), short_day(noon)), ("18 December 2026".into(), "18 Dec 2026".into()));
        assert_eq!(days_ago(noon - 3600, noon), "less than a day ago");
        assert_eq!(days_ago(noon - 86_400, noon), "1 day ago");
        assert_eq!(days_ago(noon - 3 * 86_400, noon), "3 days ago");
        assert_eq!(days_ago(noon + 99, noon), "less than a day ago");
        assert_eq!((capitalize("elevated"), lower_first("Rated critical")), ("Elevated".into(), "rated critical".into()));
        assert_eq!((capitalize(""), lower_first("")), (String::new(), String::new()));
        assert_eq!((line_of("a\nb\nc", 0), line_of("a\nb\nc", 4)), (1, 3));
    }
}
