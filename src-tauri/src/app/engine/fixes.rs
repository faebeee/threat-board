//! Fixes: planning the change for a finding, running it in a worktree of its own, and stopping it.
use super::Engine;
use crate::app::store;
use crate::features::{fix, packages, risks};
use crate::shared::model::*;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Emitter, Runtime};
use tokio::sync::watch;

/// The most fix runs kept in the history.
const KEEP_RUNS: usize = 20;
/// The most bytes of a run's log kept.
const KEEP_LOG: usize = 16_000;

impl<R: Runtime> Engine<R> {
    /// The steps that fix a package row or a risk. Repositories monitored from GitHub have no checkout to change,
    /// so their plan is blocked.
    pub fn plan(&self, target: &str) -> Result<fix::Plan, String> {
        let s = self.lock();
        let plan = if target.contains("|risk|action:") {
            risks::risks(&s).iter().find(|r| r.key == target).and_then(|r| fix::for_action(&s, r))
        } else {
            packages::packages(&s).iter().find(|r| r.key == target).map(|r| fix::for_package(&s, r))
        };
        let mut plan: fix::Plan = plan.ok_or("This finding no longer exists")?;
        if let Some(r) = s.folders.iter().find(|f| f.id == plan.folder_id()).and_then(|f| f.remote.as_ref()) {
            plan.block(format!(
                "{} is monitored from GitHub, so there is no checkout here to change. Run the command in your own copy of the repository",
                r.repo
            ));
        }
        Ok(plan)
    }

    /// Starts the fix for a finding and returns the run's id. Its progress is sent as `fix` events; one fix runs
    /// at a time.
    pub async fn start_fix(self: Arc<Self>, target: String, tests: bool) -> Result<String, String> {
        let plan = self.plan(&target)?;
        let mut run = plan.start();
        run.target = target.clone();
        let id = run.id.clone();
        let (stop, stopped) = watch::channel(false);
        {
            let mut current = self.fix.lock().unwrap_or_else(|p| p.into_inner());
            if current.is_some() {
                return Err("Another fix is still running".into());
            }
            *current = Some((id.clone(), stop));
        }
        {
            let mut s = self.lock();
            s.fixes.retain(|f| f.target != target);
            s.fixes.insert(0, run.clone());
            s.fixes.truncate(KEEP_RUNS);
        }
        self.commit();
        let temp = store::worktrees(&self.file).join(&id);
        let _ = std::fs::create_dir_all(store::worktrees(&self.file));
        tauri::async_runtime::spawn(async move {
            let live = Mutex::new((run, Instant::now()));
            let tell = |e: fix::Event| {
                let mut l = live.lock().unwrap_or_else(|p| p.into_inner());
                let quick = matches!(e, fix::Event::Line(_)) && l.1.elapsed() < Duration::from_millis(200);
                match e {
                    fix::Event::Branch(b) => l.0.branch = b,
                    fix::Event::Message(m) => l.0.message = m,
                    fix::Event::Line(line) => {
                        l.0.log.push_str(&line);
                        l.0.log.push('\n');
                        store::keep_end(&mut l.0.log, KEEP_LOG);
                    }
                }
                if !quick {
                    l.1 = Instant::now();
                    let _ = self.app.emit("fix", &l.0);
                }
            };
            let (status, message) = fix::execute(plan, tests, temp, stopped, tell).await;
            let mut run = live.into_inner().unwrap_or_else(|p| p.into_inner()).0;
            run.status = status.into();
            run.message = message;
            run.finished = now();
            let _ = self.app.emit("fix", &run);
            if let Some(f) = self.lock().fixes.iter_mut().find(|f| f.id == run.id) {
                *f = run;
            }
            *self.fix.lock().unwrap_or_else(|p| p.into_inner()) = None;
            self.commit();
        });
        Ok(id)
    }

    /// Stops the running fix, if it is the one named.
    pub fn stop_fix(&self, id: &str) {
        if let Some((current, stop)) = &*self.fix.lock().unwrap_or_else(|p| p.into_inner())
            && current == id
        {
            let _ = stop.send(true);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;

    #[test]
    fn plans_only_findings_that_exist() {
        let (engine, _dir) = engine();
        assert_eq!(engine.plan("nowhere|npm|x").unwrap_err(), "This finding no longer exists");
        let started = tauri::async_runtime::block_on(engine.clone().start_fix("nowhere|npm|x".into(), false));
        assert!(started.is_err());
        // Stopping a run that is not running changes nothing.
        engine.stop_fix("none");
    }
}
