//! Decides whether a dismissal still holds. A dismissal is a decision made on the facts of the day:
//! it ends at its review date, or as soon as one of those facts gets worse.
use crate::shared::model::{Basis, Dismissal};

/// Rise in exploit prediction, in absolute terms, that reopens a dismissed finding.
const EPSS_RISE: f32 = 0.1;
/// Review periods the app accepts, in days. Longer ones are cut to a year.
pub const MAX_REVIEW_DAYS: i64 = 365;

/// Whether a dismissal still holds, as the board shows it.
#[derive(Debug, Default, PartialEq)]
pub struct Verdict {
    /// The reason, while the dismissal holds.
    pub dismissed: Option<String>,
    pub status: Option<String>,
    /// Review date of a dismissal that holds.
    pub review: Option<i64>,
    /// Why a dismissal no longer holds.
    pub reopened: Option<String>,
}

/// `now` is the current time; `facts` what is true of the finding today, if it has such facts.
pub fn judge(d: Option<&Dismissal>, now: i64, facts: Option<&Basis>) -> Verdict {
    let Some(d) = d else {
        return Verdict::default();
    };
    match reopen(d, now, facts) {
        Some(why) => Verdict { reopened: Some(why), ..Default::default() },
        None => Verdict { dismissed: Some(d.reason.clone()), status: Some(d.status.clone()), review: (d.review > 0).then_some(d.review), reopened: None },
    }
}

fn reopen(d: &Dismissal, now: i64, facts: Option<&Basis>) -> Option<String> {
    if d.review > 0 && now >= d.review {
        return Some("The review date you set has passed".into());
    }
    let (was, is) = (d.basis.as_ref()?, facts?);
    if is.kev && !was.kev {
        return Some("CISA added it to the list of exploited vulnerabilities after you dismissed it".into());
    }
    if is.called && !was.called {
        return Some("Your code names an affected function now, and it did not when you dismissed it".into());
    }
    if is.imported && !was.imported {
        return Some("Your code imports it now, and it did not when you dismissed it".into());
    }
    let (before, after) = (was.epss.unwrap_or(0.0), is.epss.unwrap_or(0.0));
    if after >= before + EPSS_RISE {
        return Some(format!("Its chance of exploitation rose from {} to {} since you dismissed it", percent(before), percent(after)));
    }
    None
}

fn percent(p: f32) -> String {
    if p < 0.01 { "under 1%".into() } else { format!("{}%", (p * 100.0).round()) }
}

/// The dismissal to store: `review_days` of 0 or less means no review date.
pub fn dismissal(status: &str, reason: &str, review_days: i64, now: i64, basis: Option<Basis>) -> Dismissal {
    let days = review_days.min(MAX_REVIEW_DAYS);
    Dismissal {
        status: if status.is_empty() { "other".into() } else { status.into() },
        reason: reason.into(),
        at: now,
        review: if days > 0 { now + days * 86_400 } else { 0 },
        basis,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn basis(imported: bool, kev: bool, epss: f32) -> Basis {
        Basis { imported, kev, epss: Some(epss), called: false }
    }

    #[test]
    fn holds_while_nothing_got_worse() {
        let d = dismissal("not_reachable", "Our code doesn't reach it", 90, 1000, Some(basis(false, false, 0.02)));
        assert_eq!(d.review, 1000 + 90 * 86_400);
        let v = judge(Some(&d), 2000, Some(&basis(false, false, 0.05)));
        assert_eq!(
            v,
            Verdict { dismissed: Some("Our code doesn't reach it".into()), status: Some("not_reachable".into()), review: Some(d.review), reopened: None }
        );
        assert_eq!(judge(None, 2000, None), Verdict::default());
    }

    #[test]
    fn reopens_when_a_fact_gets_worse() {
        let d = dismissal("accepted", "Accepted risk", 0, 1000, Some(basis(false, false, 0.02)));
        let why = |facts: Basis| judge(Some(&d), 2000, Some(&facts)).reopened.unwrap_or_default();
        assert!(why(basis(false, true, 0.02)).starts_with("CISA added it"));
        assert!(why(basis(true, false, 0.02)).starts_with("Your code imports it now"));
        assert!(why(Basis { called: true, ..basis(false, false, 0.02) }).starts_with("Your code names an affected function now"));
        assert_eq!(why(basis(false, false, 0.31)), "Its chance of exploitation rose from 2% to 31% since you dismissed it");
        assert_eq!(why(basis(false, false, 0.11)), "", "a rise under 10 points is not enough");
        // Things getting better never reopen it.
        let kev = dismissal("accepted", "Accepted risk", 0, 1000, Some(basis(true, true, 0.9)));
        assert!(judge(Some(&kev), 2000, Some(&basis(false, false, 0.0))).reopened.is_none());
    }

    #[test]
    fn reopens_at_the_review_date() {
        let d = dismissal("planned", "Fix planned", 30, 0, None);
        assert!(judge(Some(&d), 29 * 86_400, None).dismissed.is_some());
        assert_eq!(judge(Some(&d), 30 * 86_400, None).reopened.as_deref(), Some("The review date you set has passed"));
        assert_eq!(dismissal("", "x", 5000, 0, None).review, MAX_REVIEW_DAYS * 86_400);
        assert_eq!(dismissal("", "x", 0, 0, None).status, "other");
    }

    #[test]
    fn old_dismissals_without_facts_only_end_by_date() {
        let d = Dismissal { status: "accepted".into(), reason: "Accepted risk".into(), ..Default::default() };
        assert!(judge(Some(&d), 5, Some(&basis(true, true, 1.0))).dismissed.is_some());
    }

    #[test]
    fn reads_dismissals_saved_by_older_versions() {
        let old: std::collections::BTreeMap<String, Dismissal> = serde_json::from_str(r#"{"a":"Our code doesn't reach it","b":"Something else"}"#).unwrap();
        assert_eq!((old["a"].status.as_str(), old["a"].reason.as_str(), old["a"].basis.is_none()), ("not_reachable", "Our code doesn't reach it", true));
        assert_eq!(old["b"].status, "other");
        let d = dismissal("mitigated", "Already mitigated", 30, 7, Some(basis(true, false, 0.5)));
        let back: Dismissal = serde_json::from_str(&serde_json::to_string(&d).unwrap()).unwrap();
        assert_eq!(back, d);
    }
}
