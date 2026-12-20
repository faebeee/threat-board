//! Which folders a scan skips, how paths are shown, and which files are tests.
use std::path::Path;

/// Folders that hold installed or generated code, not the project's own.
const SKIP_DIRS: &[&str] = &[
    "node_modules",
    "target",
    "vendor",
    "dist",
    "build",
    "out",
    "venv",
    "env",
    "site-packages",
    "__pycache__",
    "Pods",
    "DerivedData",
    "coverage",
    "bower_components",
];

/// Whether a folder of this name holds installed or generated code that no scan reads.
pub fn is_skipped(name: &str) -> bool {
    SKIP_DIRS.contains(&name)
}

/// `p` relative to `root`, as it is shown and stored.
pub fn relative(root: &Path, p: &Path) -> String {
    p.strip_prefix(root).unwrap_or(p).to_string_lossy().into_owned()
}

/// Whether a relative path belongs to tests, by the usual folder and file names.
pub fn is_test(path: &str) -> bool {
    let p = format!("/{}", path.to_lowercase());
    ["/test/", "/tests/", "/__tests__/", "/e2e/", "/spec/", ".test.", ".spec.", "_test.go", "/test_", "/conftest.py"].iter().any(|m| p.contains(m))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_tests_and_generated_folders_apart() {
        assert!(is_skipped("node_modules") && !is_skipped("src"));
        assert_eq!(relative(Path::new("/a"), Path::new("/a/b/c.ts")), "b/c.ts");
        assert_eq!(relative(Path::new("/x"), Path::new("/a/b")), "/a/b");
        for t in ["src/a.test.ts", "tests/x.py", "pkg/a_test.go", "Spec/a.rb", "conftest.py"] {
            assert!(is_test(t), "{t}");
        }
        assert!(!is_test("src/contest.ts") && !is_test("src/latest.ts"));
    }
}
