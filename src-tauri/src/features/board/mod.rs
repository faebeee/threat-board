//! The board: the snapshot the UI shows, each project's threat level over time, the weekly report, and the prompt
//! that asks a coding agent to fix a project.
mod levels;
mod prompt;
mod report;
mod snapshot;

pub use levels::{LevelHistory, list as level_history, record as record_levels};
pub use prompt::{AgentPrompt, Scope as PromptScope, prompt as agent_prompt};
pub use report::write as write_report;
pub use snapshot::{DeviceView, Snapshot, Status, UpdateView, snapshot};
