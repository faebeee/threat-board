//! The shape every feature reports a risk in, and how severities sort.
use serde::Serialize;

/// A finding that is not a vulnerable package: a leaked secret, an unpinned action, software past its end of
/// life, a risky line of code.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Risk {
    /// `<folder>|risk|<id>`, which is also its key for dismissals
    pub key: String,
    /// `<kind>:<id within the kind>`
    pub id: String,
    pub folder_id: String,
    /// secret | code | action | release | eol | script | mcp | credential | extension | exposure | lookalike |
    /// deprecated | unmaintained | maintainer | software | pipeline | infra | endpoint | repo | cooldown
    pub kind: &'static str,
    /// critical | high | moderate | low | note
    pub severity: &'static str,
    pub title: String,
    pub detail: String,
    pub advice: String,
    pub places: Vec<Place>,
    pub url: String,
    /// The reason it was set aside, while that holds.
    pub dismissed: Option<String>,
    /// When to look at a dismissed risk again.
    pub review: Option<i64>,
    /// Why an earlier dismissal no longer holds.
    pub reopened: Option<String>,
    /// The app can make this change itself.
    pub fixable: bool,
}

/// Where a risk was found. Line 0 stands for the whole file.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Place {
    pub path: String,
    pub line: usize,
}

/// Takes one risk from a feature: kind, id within the kind, severity, title, detail, advice, places and a link.
/// The caller adds the folder and the dismissal state.
pub type AddRisk<'a> = dyn FnMut(&'static str, String, &'static str, String, String, String, Vec<Place>, String) + 'a;

/// Sort order of a severity, most severe first. Unknown ones sort last.
pub fn rank(severity: &str) -> u8 {
    match severity {
        "critical" => 0,
        "high" => 1,
        "moderate" => 2,
        "low" => 3,
        _ => 4,
    }
}

/// One of the known severities, or "note" for anything else.
pub fn severity(s: &str) -> &'static str {
    match s {
        "critical" => "critical",
        "high" => "high",
        "moderate" => "moderate",
        "low" => "low",
        _ => "note",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorts_the_most_severe_first() {
        let mut list = ["low", "unknown", "critical", "moderate", "high"];
        list.sort_by_key(|s| rank(s));
        assert_eq!(list, ["critical", "high", "moderate", "low", "unknown"]);
        assert_eq!((severity("high"), severity("medium")), ("high", "note"));
    }
}
