//! Reads the dependencies a Maven `pom.xml` declares. Maven has no lockfile, so what those pull in is not known.
use super::lockfiles::Pkg;
use roxmltree::{Document, Node};
use std::collections::HashMap;
use std::path::Path;

/// Parents followed on disk, for the versions and properties they set.
const MAX_PARENTS: usize = 6;

fn child<'a>(n: Node<'a, 'a>, name: &str) -> Option<Node<'a, 'a>> {
    n.children().find(|c| c.tag_name().name() == name)
}

fn text(n: Node, name: &str) -> String {
    child(n, name).and_then(|c| c.text().map(|t| t.trim().to_string())).unwrap_or_default()
}

/// What a pom and its parents set for the dependencies below them.
#[derive(Default)]
struct Context {
    properties: HashMap<String, String>,
    /// `group:artifact` -> version
    managed: HashMap<String, String>,
}

impl Context {
    /// Fills in `${name}`; None when a name is not known.
    fn resolve(&self, value: &str) -> Option<String> {
        let mut out = value.to_string();
        for _ in 0..10 {
            let Some(start) = out.find("${") else { return Some(out) };
            let end = out[start..].find('}')? + start;
            let v = self.properties.get(&out[start + 2..end])?.clone();
            out.replace_range(start..=end, &v);
        }
        None
    }

    /// Adds what a pom sets. The nearest pom is added first and wins.
    fn add(&mut self, project: Node) {
        let parent = child(project, "parent");
        let own = |name: &str| Some(text(project, name)).filter(|t| !t.is_empty()).or_else(|| parent.map(|p| text(p, name))).unwrap_or_default();
        for name in ["version", "groupId"] {
            self.properties.entry(format!("project.{name}")).or_insert(own(name));
        }
        if let Some(p) = parent {
            self.properties.entry("project.parent.version".into()).or_insert(text(p, "version"));
        }
        for p in child(project, "properties").into_iter().flat_map(|p| p.children()).filter(Node::is_element) {
            self.properties.entry(p.tag_name().name().into()).or_insert(p.text().unwrap_or_default().trim().into());
        }
        let managed = child(project, "dependencyManagement").and_then(|m| child(m, "dependencies"));
        for d in managed.into_iter().flat_map(|m| m.children()).filter(Node::is_element) {
            self.managed.entry(format!("{}:{}", text(d, "groupId"), text(d, "artifactId"))).or_insert(text(d, "version"));
        }
    }
}

/// The declared dependencies of a pom with their versions, and how many have a version that is set elsewhere, such
/// as in an imported bill of materials. `path` is where the pom is, to find its parents.
pub fn pom(source: &str, path: Option<&Path>) -> Result<(Vec<Pkg>, usize), String> {
    let doc = Document::parse(source).map_err(|e| e.to_string())?;
    let project = doc.root_element();
    let mut context = Context::default();
    context.add(project);
    let mut at = path.map(Path::to_path_buf);
    let mut next = child(project, "parent").map(|p| text(p, "relativePath"));
    for _ in 0..MAX_PARENTS {
        let (Some(dir), Some(relative)) = (at.as_deref().and_then(Path::parent), next.take()) else { break };
        let mut file = dir.join(if relative.is_empty() { "../pom.xml" } else { &relative });
        if file.is_dir() {
            file.push("pom.xml");
        }
        let Ok(source) = std::fs::read_to_string(&file) else { break };
        let Ok(doc) = Document::parse(&source) else { break };
        context.add(doc.root_element());
        next = child(doc.root_element(), "parent").map(|p| text(p, "relativePath"));
        at = Some(file);
    }
    let mut out = vec![];
    let mut unknown = 0;
    for d in child(project, "dependencies").into_iter().flat_map(|d| d.children()).filter(Node::is_element) {
        let name = context.resolve(&format!("{}:{}", text(d, "groupId"), text(d, "artifactId")));
        let Some(name) = name else {
            unknown += 1;
            continue;
        };
        let version = Some(text(d, "version")).filter(|v| !v.is_empty()).or_else(|| context.managed.get(&name).cloned());
        // A range such as [1.0,2.0) does not say what is installed.
        match version.and_then(|v| context.resolve(&v)).filter(|v| !v.is_empty() && !v.contains(['[', '(', ','])) {
            Some(version) => out.push(Pkg { name, version, direct: true, dev: text(d, "scope") == "test", via: vec![] }),
            None => unknown += 1,
        }
    }
    Ok((out, unknown))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_versions_from_properties_and_parents() {
        let dir = tempfile::tempdir().unwrap();
        let parent = "<project><groupId>a</groupId><version>1</version><properties><log.v>2.14.1</log.v></properties><dependencyManagement><dependencies><dependency><groupId>g</groupId><artifactId>managed</artifactId><version>${log.v}</version></dependency></dependencies></dependencyManagement></project>";
        std::fs::write(dir.path().join("pom.xml"), parent).unwrap();
        std::fs::create_dir(dir.path().join("app")).unwrap();
        let dep = |a: &str, rest: &str| format!("<dependency><groupId>g</groupId><artifactId>{a}</artifactId>{rest}</dependency>");
        let source = format!(
            "<?xml version=\"1.0\"?><project xmlns=\"http://maven.apache.org/POM/4.0.0\"><parent><groupId>a</groupId><version>1</version></parent><dependencies>{}{}{}{}{}</dependencies></project>",
            dep("log", "<version>${log.v}</version>"),
            dep("managed", ""),
            dep("junit", "<version>4.12</version><scope>test</scope>"),
            dep("bom", ""),
            dep("range", "<version>[1,2)</version>"),
        );
        let (got, unknown) = pom(&source, Some(&dir.path().join("app/pom.xml"))).unwrap();
        let short: Vec<_> = got.iter().map(|p| (p.name.as_str(), p.version.as_str(), p.dev)).collect();
        assert_eq!((short, unknown), (vec![("g:log", "2.14.1", false), ("g:managed", "2.14.1", false), ("g:junit", "4.12", true)], 2));
        assert_eq!(pom(&source, None).unwrap().1, 4, "without its parent");
        assert!(pom("<project", None).is_err());
    }
}
