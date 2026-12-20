//! How package names are spelled and compared across registries, and where a package's page is.

/// OSV's name for the ecosystem of GitHub Actions.
pub const ACTIONS: &str = "GitHub Actions";

/// PEP 503 name normalisation: lower case, with runs of `-`, `_` and `.` as one `-`.
pub fn py_name(s: &str) -> String {
    let mut out = String::new();
    for c in s.trim().to_lowercase().chars() {
        if matches!(c, '-' | '_' | '.') {
            if !out.ends_with('-') {
                out.push('-');
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// The spelling under which two names of the same ecosystem count as the same package.
pub fn normal_name(ecosystem: &str, name: &str) -> String {
    match ecosystem {
        "PyPI" => py_name(name),
        "Packagist" | "NuGet" => name.to_lowercase(),
        _ => name.into(),
    }
}

/// A package's page at its registry, at a version when one is given. Empty for registries without one.
pub fn registry_url(ecosystem: &str, name: &str, version: &str) -> String {
    let at = |sep: &str, end: &str| {
        if version.is_empty() { String::new() } else { format!("{sep}{version}{end}") }
    };
    match ecosystem {
        "npm" => format!("https://www.npmjs.com/package/{name}{}", at("/v/", "")),
        "PyPI" => format!("https://pypi.org/project/{}/{}", py_name(name), at("", "/")),
        "crates.io" => format!("https://crates.io/crates/{name}{}", at("/", "")),
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spells_names_the_registry_way() {
        assert_eq!(py_name(" Typing_.Extensions "), "typing-extensions");
        assert_eq!(
            (normal_name("PyPI", "Foo_Bar"), normal_name("NuGet", "Newtonsoft.Json"), normal_name("npm", "React")),
            ("foo-bar".into(), "newtonsoft.json".into(), "React".into())
        );
        assert_eq!(registry_url("npm", "@s/a", "1.0.0"), "https://www.npmjs.com/package/@s/a/v/1.0.0");
        assert_eq!(registry_url("PyPI", "Foo_Bar", ""), "https://pypi.org/project/foo-bar/");
        assert_eq!(registry_url("crates.io", "serde", "1.0.0"), "https://crates.io/crates/serde/1.0.0");
        assert_eq!(registry_url("Go", "x", "1"), "");
    }
}
