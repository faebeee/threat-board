//! The containers list: each image of each project, where it is used, and what is known about it.
use super::parse::{is_floating, runtimes};
use crate::features::eol;
use crate::shared::findings::Place;
use crate::shared::model::*;
use serde::Serialize;
use std::collections::BTreeMap;

/// One image of one project, for the containers list.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageRow {
    key: String,
    folder_id: String,
    image: String,
    floating: bool,
    places: Vec<Place>,
    /// Sentences about parts that lost support.
    notes: Vec<String>,
    scan: Option<ImageScan>,
}

/// Every image each project uses, with where, whether its tag moves, and which of its parts lost support.
pub fn images(s: &State) -> Vec<ImageRow> {
    let mut out = vec![];
    for f in &s.folders {
        let mut by_image: BTreeMap<&str, Vec<Place>> = BTreeMap::new();
        for i in &f.scan.threats.images {
            by_image.entry(&i.image).or_default().push(Place { path: i.path.clone(), line: i.line });
        }
        for (image, places) in by_image {
            let use_ = ImageUse { image: image.into(), ..Default::default() };
            let notes = runtimes(&use_)
                .iter()
                .filter_map(|r| {
                    let c = eol::cycle_of(s.cycles.get(&r.product)?, &r.version)?;
                    let (over, when) = eol::support(c)?;
                    Some(format!("{} {}: support {} {when}", eol::label(&r.product), c.cycle, if over { "ended" } else { "ends" }))
                })
                .collect();
            out.push(ImageRow {
                key: format!("{}|{image}", f.id),
                folder_id: f.id.clone(),
                image: image.into(),
                floating: is_floating(image),
                places,
                notes,
                scan: s.image_scans.get(image).cloned(),
            });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_each_image_once_per_project() {
        let use_ = |image: &str, line| ImageUse { image: image.into(), path: "Dockerfile".into(), line };
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.threats.images = vec![use_("node:12", 1), use_("node:12", 9), use_("redis", 2)];
        let mut s = State { folders: vec![f], ..Default::default() };
        s.cycles.insert("nodejs".into(), vec![Cycle { cycle: "12".into(), eol: "past".into(), ..Default::default() }]);
        let rows = images(&s);
        assert_eq!(rows.len(), 2);
        assert_eq!((rows[0].image.as_str(), rows[0].places.len(), rows[0].floating), ("node:12", 2, false));
        assert_eq!(rows[0].notes, ["Node.js 12: support ended some time ago"]);
        assert!(rows[1].floating && rows[1].notes.is_empty());
    }
}
