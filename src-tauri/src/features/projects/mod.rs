//! Projects: finds a folder's lockfiles, reads them into installed packages, and records which packages the
//! source code imports. Also what the user decides about a project: its name, importance and checks.
mod lockfiles;
mod maven;
mod scan;
mod settings;

pub use lockfiles::{ecosystem, flagged_in_text, parse, parse_text};
pub use scan::{scan, traceable};
pub use settings::{ProjectInput, sort, update};
