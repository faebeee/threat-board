//! What the user decides about a project: its name, how much it matters, and which checks run for it.
use crate::shared::model::*;
use serde::Deserialize;

/// The most characters a name may have, so it still fits a card.
const MAX_NAME: usize = 60;

/// The settings of one project, as the window sends them.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProjectInput {
    /// Empty for the name of its folder or repository.
    pub name: String,
    pub importance: Importance,
    pub checks: Checks,
}

/// Puts the projects in the order they are listed in: the most important first, then by name.
pub fn sort(folders: &mut [Folder]) {
    folders.sort_by_key(|f| (f.importance, f.name.to_lowercase()));
}

/// Takes over the settings of a project. True when a check was turned on that did not run for it before.
pub fn update(s: &mut State, id: &str, input: ProjectInput) -> Result<bool, String> {
    let at = s.folders.iter().position(|f| f.id == id).ok_or("That project is no longer monitored")?;
    let name = input.name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.chars().count() > MAX_NAME {
        return Err(format!("Use a name of at most {MAX_NAME} characters"));
    }
    let name = if name.is_empty() { s.folders[at].own_name() } else { name };
    if s.folders.iter().any(|f| f.id != id && f.name.eq_ignore_ascii_case(&name)) && name != s.folders[at].name && name != s.folders[at].own_name() {
        return Err(format!("Another project is already called {name}"));
    }
    let mut f = s.folders[at].clone();
    f.name = name;
    f.importance = input.importance;
    f.checks = input.checks;
    let all = [Check::Code, Check::SecretHistory, Check::RepoSettings, Check::PackageHealth];
    let more = all.into_iter().any(|c| s.checks(&f, c) && !s.checks(&s.folders[at], c));
    s.folders[at] = f;
    sort(&mut s.folders);
    Ok(more)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> State {
        let folder = |id: &str| Folder { id: id.into(), path: id.into(), name: id.trim_start_matches("/w/").into(), ..Default::default() };
        State { folders: vec![folder("/w/api"), folder("/w/shop")], ..Default::default() }
    }

    #[test]
    fn renames_and_orders_projects() {
        let mut s = state();
        let input = |name: &str, importance| ProjectInput { name: name.into(), importance, ..Default::default() };
        update(&mut s, "/w/shop", input("  Web   shop ", Importance::Critical)).unwrap();
        assert_eq!(s.folders.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), ["Web shop", "api"]);
        assert_eq!((s.importance("/w/shop"), s.importance("this-computer")), (Importance::Critical, Importance::Normal));
        assert_eq!(update(&mut s, "/w/api", input("web shop", Importance::Normal)).unwrap_err(), "Another project is already called web shop");
        assert!(update(&mut s, "/w/api", input(&"x".repeat(61), Importance::Normal)).is_err());
        update(&mut s, "/w/shop", input("", Importance::Low)).unwrap();
        assert_eq!(s.folders[1].name, "shop", "an empty name brings the folder's own back");
        assert!(update(&mut s, "/w/gone", ProjectInput::default()).is_err());
    }

    #[test]
    fn a_project_overrides_the_general_checks() {
        let mut s = state();
        s.settings.code_scan = false;
        let on = ProjectInput { checks: Checks { code_scan: Some(true), ..Default::default() }, ..Default::default() };
        assert!(update(&mut s, "/w/shop", on.clone()).unwrap(), "a check to run now");
        assert!(!update(&mut s, "/w/shop", on).unwrap());
        assert!(s.checks(&s.folders[1], Check::Code) && !s.checks(&s.folders[0], Check::Code));
        s.settings.code_scan = true;
        let off = ProjectInput { checks: Checks { code_scan: Some(false), ..Default::default() }, ..Default::default() };
        assert!(!update(&mut s, "/w/shop", off).unwrap());
        assert!(!s.checks(&s.folders[1], Check::Code) && s.checks(&s.folders[0], Check::Code));
    }
}
