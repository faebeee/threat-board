//! Projects: finds a folder's lockfiles, reads them into installed packages, and records which packages the
//! source code imports.
mod lockfiles;
mod scan;

pub use lockfiles::{ecosystem, flagged_in_text, parse, parse_text};
pub use scan::{scan, traceable};
