//! The board: the snapshot the UI shows, each project's threat level over time, and the weekly report.
mod levels;
mod report;
mod snapshot;

pub use levels::{LevelHistory, list as level_history, record as record_levels};
pub use report::write as write_report;
pub use snapshot::{DeviceView, Snapshot, Status, UpdateView, snapshot};
