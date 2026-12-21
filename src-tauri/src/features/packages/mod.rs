//! Vulnerable packages: matches installed versions against OSV, GitHub and CISA, ranks them by how much they
//! concern each project, lists what is installed, and exports SBOM and VEX files.
mod advisories;
mod dismiss;
mod export;
mod inventory;
mod matching;
mod ranking;

#[cfg(test)]
pub use advisories::parse_vuln;
pub use advisories::{advisories, epss, kev, osv_details, osv_match};
pub use dismiss::{Decision, dismiss};
pub use export::write as export;
pub use inventory::{Inventory, inventory};
pub use matching::{apply_matches, installed, stale};
#[cfg(test)]
pub use ranking::Install;
pub use ranking::{Finding, PackageRow, Tier, packages};
