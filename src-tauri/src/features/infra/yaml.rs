//! Small helpers to read YAML values and find the line they came from.
use serde_yaml_ng::Value;

/// The value under a key of a mapping.
pub fn key<'a>(v: &'a Value, name: &str) -> Option<&'a Value> {
    v.as_mapping()?.get(name)
}

/// The value at the end of a chain of keys.
pub fn at<'a>(v: &'a Value, path: &[&str]) -> Option<&'a Value> {
    path.iter().try_fold(v, |v, k| key(v, k))
}

/// The entries of a list under a key; none when it is missing or something else.
pub fn list<'a>(v: &'a Value, name: &str) -> impl Iterator<Item = &'a Value> {
    key(v, name).and_then(Value::as_sequence).into_iter().flatten()
}

/// A string, number or boolean as text; empty for anything else.
pub fn scalar(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        _ => String::new(),
    }
}

/// The 1-based line of the first `needle` at or after line `from`, or `from` when there is none.
pub fn line_from(text: &str, needle: &str, from: usize) -> usize {
    text.lines().enumerate().skip(from.saturating_sub(1)).find(|(_, l)| l.contains(needle)).map_or(from, |(i, _)| i + 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn walks_values_and_finds_lines() {
        let v: Value = serde_yaml_ng::from_str("a:\n  b: [1, x]\n  c: true\n").unwrap();
        assert_eq!(at(&v, &["a", "c"]).map(scalar).as_deref(), Some("true"));
        assert!(at(&v, &["a", "z", "y"]).is_none());
        assert_eq!(list(&v["a"], "b").map(scalar).collect::<Vec<_>>(), ["1", "x"]);
        assert_eq!((line_from("a\nb\na", "a", 2), line_from("a", "z", 1)), (3, 1));
    }
}
