//! The app: the engine that owns the state and runs the checks, where it is stored, and the commands the window
//! calls. It puts the features together; features never depend on it.
pub mod check;
pub mod commands;
pub mod engine;
pub mod store;
