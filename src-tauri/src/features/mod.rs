//! One module per feature of the board, each a vertical slice from reading files or services to what the board
//! shows. A feature's `mod.rs` is its public API: other features and the app use only what it exports.
//!
//! Features depend on `shared` and on each other without cycles; `conventions.rs` checks both.
pub mod board;
pub mod briefings;
pub mod changes;
pub mod code;
pub mod containers;
pub mod endpoints;
pub mod eol;
pub mod fix;
pub mod github;
pub mod health;
pub mod history;
pub mod infra;
pub mod intel;
pub mod machine;
pub mod maintainers;
pub mod packages;
pub mod paths;
pub mod posture;
pub mod projects;
pub mod reach;
pub mod releases;
pub mod risks;
pub mod secrets;
pub mod services;
pub mod software;
pub mod summary;
