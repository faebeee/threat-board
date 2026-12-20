//! Lenient version ordering that works across npm, Cargo, PyPI, Go, Maven and friends.
use std::cmp::Ordering;

#[derive(PartialEq, Eq, Debug)]
enum Part {
    Pre(String),
    End,
    Text(String),
    Num(u64),
}

impl Part {
    fn rank(&self) -> u8 {
        match self {
            Part::Pre(_) => 0,
            Part::End => 1,
            Part::Text(_) => 2,
            Part::Num(_) => 3,
        }
    }
}

const PRE: &[&str] = &["a", "alpha", "b", "beta", "c", "rc", "cr", "pre", "preview", "dev", "m", "milestone", "snapshot", "canary", "next"];

fn parts(v: &str) -> Vec<Part> {
    let v = v.trim().trim_start_matches(['v', 'V', '=']);
    let v = v.split('+').next().unwrap_or(v);
    let mut out = vec![];
    // In semver anything after the first dash is a pre-release, whatever it is called.
    let (core, pre) = v.split_once('-').map_or((v, None), |(c, p)| (c, Some(p)));
    push_runs(core, &mut out);
    while out.last() == Some(&Part::Num(0)) {
        out.pop(); // 1.0 == 1.0.0
    }
    if let Some(pre) = pre {
        let lower = pre.to_lowercase();
        // Maven qualifiers that mean "released"
        if !["jre", "android", "final", "ga", "release"].iter().any(|q| lower.starts_with(q)) {
            out.push(Part::Pre(String::new()));
        }
        push_runs(pre, &mut out);
    }
    out
}

fn push_runs(s: &str, out: &mut Vec<Part>) {
    let mut run = String::new();
    let mut digits = false;
    let mut flush = |run: &mut String, digits: bool| {
        if run.is_empty() {
            return;
        }
        let r = std::mem::take(run);
        out.push(if digits {
            Part::Num(r.parse().unwrap_or(u64::MAX))
        } else if PRE.contains(&r.to_lowercase().as_str()) {
            Part::Pre(r.to_lowercase())
        } else {
            Part::Text(r.to_lowercase())
        });
    };
    for c in s.chars() {
        if !c.is_alphanumeric() {
            flush(&mut run, digits);
            continue;
        }
        if !run.is_empty() && c.is_ascii_digit() != digits {
            flush(&mut run, digits);
        }
        digits = c.is_ascii_digit();
        run.push(c);
    }
    flush(&mut run, digits);
}

/// Compares two versions number by number, with pre-releases before the release. Works for semver, PEP 440 and
/// most other schemes.
pub fn compare(a: &str, b: &str) -> Ordering {
    let (a, b) = (parts(a), parts(b));
    for i in 0..a.len().max(b.len()) {
        let (x, y) = (a.get(i).unwrap_or(&Part::End), b.get(i).unwrap_or(&Part::End));
        let ord = match (x, y) {
            // A missing number counts as zero: 1 == 1.0
            (Part::Num(0), Part::End) | (Part::End, Part::Num(0)) => Ordering::Equal,
            (Part::Num(m), Part::Num(n)) => m.cmp(n),
            (Part::Pre(m), Part::Pre(n)) | (Part::Text(m), Part::Text(n)) => m.cmp(n),
            _ => x.rank().cmp(&y.rank()),
        };
        if ord != Ordering::Equal {
            return ord;
        }
    }
    Ordering::Equal
}

/// `v4` of an action is a tag that follows the newest 4.x release, so compare it as such.
pub fn concrete(ecosystem: &str, v: &str) -> String {
    let core = v.trim_start_matches('v');
    if ecosystem != crate::shared::naming::ACTIONS || core.matches('.').count() >= 2 || !core.starts_with(|c: char| c.is_ascii_digit()) {
        return v.to_string();
    }
    format!("{core}.999999")
}

/// Evaluates GitHub's range syntax, for example `>= 1.0, < 1.4.2`.
pub fn in_range(version: &str, range: &str) -> bool {
    let mut any = false;
    for clause in range.split(',').map(str::trim).filter(|c| !c.is_empty()) {
        any = true;
        let split = clause.find(|c: char| !"<>=".contains(c)).unwrap_or(clause.len());
        let (op, bound) = clause.split_at(split);
        let ord = compare(version, bound);
        let ok = match op {
            "<" => ord.is_lt(),
            "<=" => ord.is_le(),
            ">" => ord.is_gt(),
            ">=" => ord.is_ge(),
            "=" | "==" | "" => ord.is_eq(),
            _ => false,
        };
        if !ok {
            return false;
        }
    }
    any
}

/// How big a step from `from` to `to` is: "major", "minor" or "patch", by the first number that changes, and whether
/// semver allows it to break things (a new major, or any change before 1.0). None when `to` is not newer.
pub fn jump(from: &str, to: &str) -> Option<(&'static str, bool)> {
    if compare(to, from) != Ordering::Greater {
        return None;
    }
    let nums = |v: &str| -> [u64; 3] {
        let mut out = [0; 3];
        let numbers = parts(v).into_iter().take_while(|p| matches!(p, Part::Num(_)));
        for (slot, p) in out.iter_mut().zip(numbers) {
            if let Part::Num(n) = p {
                *slot = n;
            }
        }
        out
    };
    let (a, b) = (nums(from), nums(to));
    let kind = if a[0] != b[0] {
        "major"
    } else if a[1] != b[1] {
        "minor"
    } else {
        "patch"
    };
    // Before 1.0 semver promises nothing, so a minor step may break, and so may a patch step before 0.1.
    let breaking = kind == "major" || (a[0] == 0 && (kind == "minor" || a[1] == 0));
    Some((kind, breaking))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orders_versions() {
        for (lo, hi) in [
            ("1.2.3", "1.10.0"),
            ("1.0", "1.0.1"),
            ("2.0.0-beta.1", "2.0.0"),
            ("2.0.0-beta.2", "2.0.0-beta.11"),
            ("1.0rc1", "1.0"),
            ("4.17.20", "4.17.21"),
            ("v0.9.0", "0.10.0"),
            ("0", "0.0.1"),
            ("15.0.0-canary.3", "15.0.0"),
            ("31.0-jre", "32.0-jre"),
        ] {
            assert_eq!(compare(lo, hi), Ordering::Less, "{lo} < {hi}");
            assert_eq!(compare(hi, lo), Ordering::Greater, "{hi} > {lo}");
        }
        assert_eq!(compare("1.0", "1.0.0"), Ordering::Equal);
        assert_eq!(compare("1.2.3+build", "v1.2.3"), Ordering::Equal);
    }

    #[test]
    fn evaluates_ranges() {
        assert!(in_range("4.17.15", "< 4.17.21"));
        assert!(!in_range("4.17.21", "< 4.17.21"));
        assert!(in_range("1.3.0", ">= 1.0, < 1.4.2"));
        assert!(!in_range("0.9.0", ">= 1.0, < 1.4.2"));
        assert!(in_range("0.5.36", "= 0.5.36"));
        assert!(!in_range("1.0.0", ""));
    }

    #[test]
    fn sizes_an_upgrade_by_the_first_number_that_changes() {
        assert_eq!(jump("4.17.15", "4.17.21"), Some(("patch", false)));
        assert_eq!(jump("1.7.2", "1.8.2"), Some(("minor", false)));
        assert_eq!(jump("14.1.0", "15.0.3"), Some(("major", true)));
        assert_eq!(jump("0.4.1", "0.5.0"), Some(("minor", true)), "before 1.0 a minor step may break");
        assert_eq!(jump("0.0.3", "0.0.4"), Some(("patch", true)));
        assert_eq!(jump("0.4.1", "0.4.2"), Some(("patch", false)));
        assert_eq!(jump("v2", "2.1"), Some(("minor", false)));
        assert_eq!(jump("1.0.0-rc.1", "1.0.0"), Some(("patch", false)));
        assert_eq!(jump("2.0.0", "1.9.0"), None);
    }
}
