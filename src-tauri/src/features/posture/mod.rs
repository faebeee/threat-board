//! Security posture (README "Security posture"): numbers that show where attacks could come in and how quickly
//! the door gets closed, for all projects together and for each one.
//!
//! - **Exposure**: how long vulnerable packages stay open against a target per tier, how long exploited ones have
//!   been installed since CISA listed them, the chance from EPSS that one is exploited, and how long fixes took.
//! - **Surface**: how many packages the projects install, how many run code when installed, who can publish the
//!   direct npm dependencies and with what provenance, and how far behind the latest releases they are.
//! - **Coverage**: how much the checks saw, and what they do not look at.
mod coverage;
mod exposure;
mod surface;
mod track;

pub use track::track;

use crate::features::packages::PackageRow;
use crate::shared::model::*;
use coverage::Coverage;
use exposure::Exposure;
use serde::Serialize;
use surface::Surface;

/// The posture of a set of projects.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Posture {
    pub exposure: Exposure,
    pub surface: Surface,
    pub coverage: Coverage,
}

/// The posture of one project.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPosture {
    pub folder_id: String,
    #[serde(flatten)]
    pub posture: Posture,
}

/// The posture of all projects together and of each one.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PostureView {
    pub all: Posture,
    pub projects: Vec<ProjectPosture>,
}

fn of(s: &State, rows: &[PackageRow], folders: &[&Folder], now: i64) -> Posture {
    let ids: Vec<&str> = folders.iter().map(|f| f.id.as_str()).collect();
    Posture { exposure: exposure::exposure(s, rows, &ids, now), surface: surface::surface(s, folders), coverage: coverage::coverage(s, folders) }
}

/// The posture of every project, from the board's package rows. This computer and your software are left out: they
/// have no lockfiles of their own.
pub fn view(s: &State, rows: &[PackageRow], now: i64) -> PostureView {
    let folders: Vec<&Folder> = s.folders.iter().collect();
    PostureView {
        all: of(s, rows, &folders, now),
        projects: folders.iter().map(|f| ProjectPosture { folder_id: f.id.clone(), posture: of(s, rows, &[f], now) }).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::packages::Tier;
    use track::tests::row;

    #[test]
    fn puts_together_all_projects_and_each_one() {
        let mut s =
            State { folders: vec![Folder { id: "f".into(), ..Default::default() }, Folder { id: "g".into(), ..Default::default() }], ..Default::default() };
        s.folders[0].scan.packages = vec![Installed { ecosystem: "npm".into(), name: "a".into(), version: "1".into(), ..Default::default() }];
        let v = view(&s, &[row("f|npm|a", Tier::Act)], 0);
        assert_eq!((v.all.exposure.tiers[0].open, v.all.surface.packages), (1, 1));
        assert_eq!(v.projects.iter().map(|p| (p.folder_id.as_str(), p.posture.exposure.tiers[0].open)).collect::<Vec<_>>(), [("f", 1), ("g", 0)]);
        let json = serde_json::to_value(&v).unwrap();
        assert_eq!(json["projects"][0]["folderId"], "f");
        assert_eq!(json["all"]["exposure"]["tiers"][0]["tier"], "act");
    }
}
