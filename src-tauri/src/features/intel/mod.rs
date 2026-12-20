//! Intel: news sources and published advisories, grouped by event and matched against what the projects use.
mod feeds;
mod group;
mod mentions;
mod merge;
mod rows;

pub use feeds::{Input, discover, fetch_rss, fetch_x, interpret, new_source, offer_defaults};
pub use group::assign as group;
pub use mentions::{index, mentions};
pub use merge::{apply_fetched, merge_advisories, merge_news, x_due};
pub use rows::{AdvisoryRow, NewsRow, advisory_rows, news_rows};
