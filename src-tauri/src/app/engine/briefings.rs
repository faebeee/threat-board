//! Daily briefings: writing the briefing of the last period, worded by a local model when one is set up, and
//! finding kept ones.
use super::Engine;
use crate::app::store;
use crate::features::{briefings as briefing, summary};
use crate::shared::model::*;
use tauri::{Emitter, Runtime};
use tauri_plugin_notification::NotificationExt;

impl<R: Runtime> Engine<R> {
    /// Briefings that contain every word of the query, newest first, without their sections.
    pub fn list_briefings(&self, query: &str) -> Vec<briefing::Meta> {
        self.briefings().iter().filter(|b| b.matches(query)).map(briefing::Briefing::meta).collect()
    }

    /// One kept briefing with its sections.
    pub fn briefing(&self, id: &str) -> Option<briefing::Briefing> {
        self.briefings().iter().find(|b| b.id == id).cloned()
    }

    /// Writes the briefing for the last complete period, the 24 hours up to the set time of day, and keeps it.
    /// A local model words its headline and main points when one is set up; without one the app's wording stays.
    pub async fn write_briefing(&self, manual: bool) {
        let Ok(_job) = self.summary_job.try_lock() else {
            return;
        };
        self.status().writing_summary = true;
        let _ = self.app.emit("changed", ());
        let (settings, mut b) = {
            let s = self.lock();
            let to = briefing::period_end(now(), s.settings.briefing_minute);
            (s.settings.clone(), briefing::for_period(&s, briefing::period_start(to), to))
        };
        let facts = briefing::facts(&b);
        let mut error = None;
        if settings.summary_provider != "off" && !facts.is_empty() {
            match summary::write(&settings, facts).await {
                Ok(w) => {
                    if !w.headline.is_empty() {
                        b.headline = w.headline;
                    }
                    b.points = w.points;
                    b.model = w.model;
                }
                Err(e) => error = Some(e),
            }
        }
        b.written = now();
        {
            let mut status = self.status();
            status.writing_summary = false;
            status.summary_error = error;
        }
        if !manual && settings.notifications && (b.counts.new > 0 || b.counts.open > 0) {
            let _ = self.app.notification().builder().title("Your daily briefing").body(&b.headline).show();
        }
        self.lock().summary =
            Some(Summary { at: b.written, headline: b.headline.clone(), points: b.points.clone(), model: b.model.clone(), briefing: b.id.clone() });
        let saved = {
            let mut list = self.briefings();
            briefing::keep(&mut list, b);
            briefing::save(&store::briefings_file(&self.file), &list)
        };
        if let Err(e) = saved {
            self.status().summary_error = Some(e);
        }
        self.commit();
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;

    #[test]
    fn writes_keeps_and_finds_a_briefing() {
        let (engine, dir) = engine();
        engine.lock().settings.summary_provider = "off".into();
        tauri::async_runtime::block_on(engine.write_briefing(true));
        let list = engine.list_briefings("");
        assert_eq!(list.len(), 1);
        let id = engine.lock().summary.as_ref().unwrap().briefing.clone();
        assert!(engine.briefing(&id).is_some() && engine.briefing("nope").is_none());
        assert!(dir.path().join("briefings.json").exists());
        assert!(!engine.status().writing_summary);
    }
}
