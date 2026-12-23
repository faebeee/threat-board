//! Recognises tracked software in what the app reads: the names in a report, the vendor and product of an entry of
//! CISA's list, and the security items of a vendor's own feed.
use super::catalog;
use crate::shared::model::{Kev, Product, Source};
use regex::Regex;
use std::sync::LazyLock;

static SECURITY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(security|vulnerab\w*|CVE-\d{4}-\d+|exploit\w*|patch(es|ed)?|malicious|compromis\w*|advisory|attack\w*)\b").unwrap());

/// Whether a text speaks of security: a CVE, a vulnerability, an exploit, a security fix.
pub fn about_security(text: &str) -> bool {
    SECURITY.is_match(text)
}

/// Finds the tracked products a text names.
pub struct Matcher {
    products: Vec<(String, Regex)>,
}

impl Matcher {
    /// One pattern per product: the catalog's names, the user's own, and a custom product's name.
    pub fn new(products: &[Product]) -> Self {
        let products = products
            .iter()
            .filter_map(|p| {
                let entry = catalog::get(&p.id);
                let mut loose: Vec<String> = p.names.iter().map(|n| n.trim().to_string()).filter(|n| !n.is_empty()).collect();
                let mut exact: Vec<String> = vec![];
                match entry {
                    Some(e) => {
                        loose.extend(e.names.iter().map(|n| n.to_string()));
                        exact.extend(e.exact.iter().map(|n| n.to_string()));
                    }
                    None => loose.push(p.name.clone()),
                }
                let word = |n: &String| format!(r"\b{}\b", regex::escape(n));
                let mut parts: Vec<String> = vec![];
                if !loose.is_empty() {
                    parts.push(format!("(?i:{})", loose.iter().map(word).collect::<Vec<_>>().join("|")));
                }
                parts.extend(exact.iter().map(word));
                Regex::new(&parts.join("|")).ok().map(|r| (p.id.clone(), r))
            })
            .collect();
        Matcher { products }
    }

    /// Ids of the products the text names, each once, in the order they were added.
    pub fn find(&self, text: &str) -> Vec<&str> {
        let mut found: Vec<&str> = vec![];
        for (id, r) in &self.products {
            if !found.contains(&id.as_str()) && r.is_match(text) {
                found.push(id);
            }
        }
        found
    }
}

/// Whether an entry of CISA's list is about a product of the catalog.
pub fn kev_names(id: &str, k: &Kev) -> bool {
    let Some(e) = catalog::get(id) else { return false };
    let (vendor, product) = (k.vendor.to_lowercase(), k.product.to_lowercase());
    e.kev.iter().any(|(v, p)| vendor == v.to_lowercase() && (p.is_empty() || product.contains(&p.to_lowercase())))
}

/// The tracked product a news source was added for, when an item of it concerns the product: every item of a
/// security feed, and the items of a general feed, such as release notes, that speak of security.
pub fn from_feed<'a>(source: Option<&Source>, products: &'a [Product], text: &str) -> Option<&'a Product> {
    let id = source?.product.as_deref()?;
    let p = products.iter().find(|p| p.id == id)?;
    let security_only = catalog::get(id).and_then(|e| e.feed).is_some_and(|f| f.1);
    (security_only || about_security(text)).then_some(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn product(id: &str, name: &str) -> Product {
        Product { id: id.into(), name: name.into(), ..Default::default() }
    }

    #[test]
    fn finds_tracked_products_by_their_names_as_whole_words() {
        let m = Matcher::new(&[
            product("1password", "1Password"),
            product("kubernetes", "Kubernetes"),
            product("slack", "Slack"),
            product("custom:acme-vpn", "Acme VPN"),
            product("nodejs", "Node.js"),
        ]);
        assert_eq!(m.find("1Password fixes a flaw in its browser extension"), ["1password"]);
        assert_eq!(m.find("Attackers abuse exposed K8s dashboards"), ["kubernetes"]);
        assert_eq!(m.find("Slack patches a token leak"), ["slack"]);
        assert_eq!(m.find("Node.js 22 fixes a flaw in HTTP parsing"), ["nodejs"]);
        // "slack" as an ordinary word is not the app, and a name inside another word does not count.
        assert!(m.find("Attackers took up the slack while defenders slept").is_empty());
        assert!(m.find("Kubernetesque tooling").is_empty());
        assert_eq!(m.find("Critical bug in acme vpn gateways"), ["custom:acme-vpn"]);
    }

    #[test]
    fn matches_cisa_entries_by_vendor_and_product() {
        let kev = |vendor: &str, product: &str| Kev { vendor: vendor.into(), product: product.into(), ..Default::default() };
        assert!(kev_names("chrome", &kev("Google", "Chromium V8")));
        assert!(!kev_names("chrome", &kev("Google", "Pixel")));
        assert!(kev_names("docker-desktop", &kev("Docker", "Desktop Community Edition")));
        assert!(!kev_names("custom:x", &kev("Docker", "Desktop")));
    }

    #[test]
    fn takes_only_security_items_from_a_general_feed() {
        let products = [product("1password", "1Password"), product("docker-desktop", "Docker Desktop")];
        let releases = Source { product: Some("1password".into()), ..Default::default() };
        let docker = Source { product: Some("docker-desktop".into()), ..Default::default() };
        assert!(from_feed(Some(&releases), &products, "1Password for Mac 8.10.40: new themes").is_none());
        assert_eq!(from_feed(Some(&releases), &products, "Fixes a security issue in autofill").map(|p| p.id.as_str()), Some("1password"));
        assert!(from_feed(Some(&docker), &products, "Docker Desktop 4.97.0 release").is_some());
        assert!(from_feed(Some(&Source::default()), &products, "Security fix").is_none());
        assert!(about_security("Fixes CVE-2026-1234") && !about_security("New dark mode"));
    }
}
