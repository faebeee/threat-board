//! Container images: which ones the projects use, whether their tags move, which parts lost support, and the
//! system packages inside them when Trivy is installed.
mod parse;
mod rows;
mod trivy;

pub use parse::{clean_yaml, compose, dockerfile, is_compose, is_dockerfile, is_image, runtimes};
pub use rows::{ImageRow, images};
pub use trivy::{has_trivy, scan};
