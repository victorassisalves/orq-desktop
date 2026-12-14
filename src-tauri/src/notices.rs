//! Notices of new pending entries, decided here and not in the page: a hidden WebView (a
//! minimized or covered window) holds its timers, so the page stops reading and could not
//! notice anything. Every good `orq pending` read, the page's or the app's own (the idle
//! reader in lib.rs), goes through `Notices::see`.
//!
//! What follows `orq queue --notify` (orq item 070): every entry `orq pending` lists that is
//! not held (an `orq answer … hold`) and whose action is not `merge` (a live merge wait has its
//! own notice), once per id while the app runs, never again even if it leaves the list and
//! comes back (item 070 choice 5); a held entry is not counted as seen, so when it stops being
//! held it gets its notice.
//!
//! The app's own choices, not orq's: the first good read after the app opens, or after the page
//! asked for another queue (even a read that failed), only learns the ids (orq notifies every
//! current wait when a new `orq queue` starts; a window that opens is not a new wait); the
//! ids are kept per queue; a late result of a queue that is no longer the current one only
//! learns its ids; and only a document the page would take (`orq-pending` v1) counts.
//!
//! The words come from the page's catalog (`NoticeText`, sent by the `notices_config` command
//! in the person's language); until it arrives, or with notices off, ids are learned and
//! nothing is said, so turning notices on brings no burst.

use serde::Deserialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

/// Most notices at once; more new entries than this get one summary notice.
pub const NOTICE_MAX: usize = 3;
/// How often the idle reader looks, the page's own poll interval.
pub const POLL: Duration = Duration::from_secs(15);
/// The page is taken as asleep when it asked for no read for this long (its poll is 15 s).
pub const IDLE: Duration = Duration::from_secs(25);

/// The words of a notice, from the page's catalog, in the person's language. `{project}`,
/// `{item}` and `{reason}` are filled in here, in one pass (a value that holds `{item}` stays
/// as it is). The summary comes ready from the page, which picks the plural form with the
/// catalog's rule (Intl.PluralRules) and formats the number: `more[n - 1]` for n up to its
/// length, `more_many` above.
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct NoticeText {
    pub title: String,
    pub body: String,
    pub body_project: String,
    pub more: Vec<String>,
    pub more_many: String,
    /// The label of a missing reason (the page's common.none).
    pub none: String,
    /// A reason code's label; a code with none shows as itself.
    pub reasons: HashMap<String, String>,
}

/// A document the page would take as a pending read: `orq-pending` or `shipmaster-pending`, version 1.
pub fn is_pending_doc(doc: &Value) -> bool {
    doc["schema"]
        .as_str()
        .is_some_and(|s| crate::orq::schema_is(s, "pending"))
        && doc["version"] == 1
}

/// `{name}` replaced from `vars` in one pass; an unknown `{name}` stays.
fn fill(template: &str, vars: &[(&str, &str)]) -> String {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        match after.find('}').map(|close| (&after[..close], close)) {
            Some((name, close)) if vars.iter().any(|(k, _)| *k == name) => {
                out.push_str(
                    vars.iter()
                        .find(|(k, _)| *k == name)
                        .map(|(_, v)| *v)
                        .unwrap_or(""),
                );
                rest = &after[close + 1..];
            }
            _ => {
                out.push('{');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// What the page says: notices on or off, and their words.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct NoticeConfig {
    pub on: bool,
    pub text: NoticeText,
}

/// One notice to show.
#[derive(Clone, Debug, PartialEq)]
pub struct Notice {
    pub title: String,
    pub body: String,
}

#[derive(Default)]
pub struct Notices {
    config: Option<NoticeConfig>,
    /// The ids already notified (or learned) per queue, as the page names it.
    seen: HashMap<String, HashSet<String>>,
    /// The queue of the last status or pending read asked.
    current: Option<String>,
    /// The next good pending read of `current` only learns.
    first: bool,
    /// When the page last read pending (not the idle reader): the idle reader waits while the
    /// page reads, and reads at its own pace (POLL) while it sleeps.
    last_read: Option<Instant>,
}

impl Notices {
    pub fn configure(&mut self, config: NoticeConfig) {
        self.config = Some(config);
    }

    /// Notices on, with words: only then does the idle reader read.
    pub fn on(&self) -> bool {
        self.config.as_ref().is_some_and(|c| c.on)
    }

    /// A status or pending read of `queue` was asked: another queue than the last one makes
    /// its next good pending read only learn (also A→B→A when B was never read well).
    pub fn asked(&mut self, queue: &str) {
        if self.current.as_deref() != Some(queue) {
            self.current = Some(queue.to_string());
            self.first = true;
        }
    }

    /// The page asked for a read (any sub, whatever its result): it is awake.
    pub fn read_at(&mut self, now: Instant) {
        self.last_read = Some(now);
    }

    /// The queue the idle reader reads now, if any: notices on, a queue known, and no
    /// pending read for `IDLE`.
    pub fn idle_queue(&self, now: Instant) -> Option<String> {
        if !self.on() {
            return None;
        }
        let quiet = self.last_read.is_none_or(|t| now.duration_since(t) >= IDLE);
        if quiet {
            self.current.clone()
        } else {
            None
        }
    }

    /// The notices of a good pending read of `queue`. A result of a queue that is no longer the
    /// current one (it came back late, after the page asked for another) only learns its ids:
    /// it changes neither which queue is current nor its first read.
    pub fn see(&mut self, queue: &str, doc: &Value) -> Vec<Notice> {
        if self.current.is_none() {
            self.asked(queue);
        }
        let first = if self.current.as_deref() == Some(queue) {
            std::mem::take(&mut self.first)
        } else {
            true
        };
        let ids = self.seen.entry(queue.to_string()).or_default();
        let mut fresh = vec![];
        for e in doc["entries"].as_array().into_iter().flatten() {
            let Some(id) = e["id"].as_str().filter(|s| !s.is_empty()) else {
                continue;
            };
            if ids.contains(id) || e["held"] == Value::Bool(true) || e["action"] == "merge" {
                continue;
            }
            ids.insert(id.to_string());
            if !first {
                fresh.push(e);
            }
        }
        let Some(cfg) = self.config.as_ref().filter(|c| c.on) else {
            return vec![];
        };
        let t = &cfg.text;
        let word = |v: &Value| match v {
            Value::String(s) => s.clone(),
            Value::Null => String::new(),
            v => v.to_string(),
        };
        let reason_of = |v: &Value| {
            let code = word(v);
            if code.is_empty() {
                t.none.clone()
            } else {
                t.reasons.get(&code).cloned().unwrap_or(code)
            }
        };
        let mut out: Vec<Notice> = fresh
            .iter()
            .take(NOTICE_MAX)
            .map(|e| {
                let reason = reason_of(&e["reason"]);
                let body = if e["item"].is_null() {
                    &t.body_project
                } else {
                    &t.body
                };
                Notice {
                    title: t.title.clone(),
                    body: fill(
                        body,
                        &[
                            ("project", &word(&e["project"])),
                            ("item", &word(&e["item"])),
                            ("reason", &reason),
                        ],
                    ),
                }
            })
            .collect();
        if fresh.len() > NOTICE_MAX {
            let n = fresh.len() - NOTICE_MAX;
            let body = t.more.get(n - 1).unwrap_or(&t.more_many).clone();
            out.push(Notice {
                title: t.title.clone(),
                body,
            });
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn text() -> NoticeText {
        NoticeText {
            title: "shipmaster: precisa de você".into(),
            body: "{project} {item}: {reason}".into(),
            body_project: "{project}: {reason}".into(),
            more: vec![
                "E mais 1 pendência nova.".into(),
                "E mais 2 pendências novas.".into(),
            ],
            more_many: "E mais de 2 pendências novas.".into(),
            none: "—".into(),
            reasons: HashMap::from([("refused".into(), "sessão recusou".into())]),
        }
    }
    fn on() -> Notices {
        let mut n = Notices::default();
        n.configure(NoticeConfig {
            on: true,
            text: text(),
        });
        n
    }
    fn entry(id: &str) -> Value {
        json!({"id": id, "project": "p1", "item": "901", "reason": "refused", "action": "rerun", "held": false})
    }
    fn doc(entries: Vec<Value>) -> Value {
        json!({"schema": "orq-pending", "version": 1, "entries": entries})
    }
    fn bodies(v: &[Notice]) -> Vec<String> {
        v.iter().map(|n| n.body.clone()).collect()
    }

    #[test]
    fn the_first_read_only_learns_and_each_new_id_is_said_once_in_the_page_words() {
        let mut n = on();
        assert!(n.see("/a", &doc(vec![entry("a1")])).is_empty());
        let mut e = entry("a2");
        e["item"] = json!("902");
        let got = n.see("/a", &doc(vec![entry("a1"), e.clone()]));
        assert_eq!(
            got,
            [Notice {
                title: "shipmaster: precisa de você".into(),
                body: "p1 902: sessão recusou".into()
            }]
        );
        assert!(n.see("/a", &doc(vec![entry("a1"), e])).is_empty());
    }

    #[test]
    fn held_and_merge_are_not_said_a_project_wait_is_and_an_unknown_reason_shows_its_code() {
        let mut n = on();
        n.see("/a", &doc(vec![]));
        let mut h = entry("h");
        h["held"] = json!(true);
        let mut m = entry("m");
        m["action"] = json!("merge");
        let p = json!({"id": "p", "project": "p1", "item": null, "reason": "stale_base", "action": "fix_base"});
        assert_eq!(
            bodies(&n.see("/a", &doc(vec![h, m, p]))),
            ["p1: stale_base"]
        );
    }

    #[test]
    fn an_id_that_leaves_and_comes_back_is_not_said_again() {
        let mut n = on();
        n.see("/a", &doc(vec![]));
        assert_eq!(n.see("/a", &doc(vec![entry("x")])).len(), 1);
        assert!(n.see("/a", &doc(vec![])).is_empty());
        assert!(n.see("/a", &doc(vec![entry("x")])).is_empty());
    }

    #[test]
    fn another_queue_asked_even_unread_makes_the_next_read_only_learn() {
        let mut n = on();
        n.see("/a", &doc(vec![entry("a1")]));
        n.asked("/b"); // B asked, its read failed: never seen
        n.asked("/a"); // the page asks for A again (handle() does it before each read)
        assert!(
            n.see("/a", &doc(vec![entry("a1"), entry("away")]))
                .is_empty(),
            "back on A: learns"
        );
        assert_eq!(
            n.see("/a", &doc(vec![entry("a1"), entry("away"), entry("new")]))
                .len(),
            1
        );
    }

    #[test]
    fn off_or_without_words_nothing_is_said_but_ids_are_learned() {
        let mut n = Notices::default();
        n.see("/a", &doc(vec![]));
        assert!(
            n.see("/a", &doc(vec![entry("x")])).is_empty(),
            "no words yet"
        );
        n.configure(NoticeConfig {
            on: false,
            text: text(),
        });
        assert!(
            n.see("/a", &doc(vec![entry("x"), entry("y")])).is_empty(),
            "off"
        );
        n.configure(NoticeConfig {
            on: true,
            text: text(),
        });
        assert_eq!(
            n.see("/a", &doc(vec![entry("x"), entry("y"), entry("z")]))
                .len(),
            1,
            "only z"
        );
    }

    #[test]
    fn more_than_three_new_three_notices_and_a_summary_singular_or_plural() {
        let mut n = on();
        n.see("/a", &doc(vec![]));
        let four: Vec<Value> = (1..=4).map(|k| entry(&format!("n{k}"))).collect();
        let got = n.see("/a", &doc(four));
        assert_eq!(got.len(), 4);
        assert_eq!(got[3].body, "E mais 1 pendência nova.");
        let mut m = on();
        m.see("/a", &doc(vec![]));
        let five: Vec<Value> = (1..=5).map(|k| entry(&format!("n{k}"))).collect();
        assert_eq!(
            m.see("/a", &doc(five))[3].body,
            "E mais 2 pendências novas."
        );
    }

    #[test]
    fn the_idle_reader_reads_only_with_notices_on_a_queue_known_and_the_page_quiet() {
        let t0 = Instant::now();
        let mut n = Notices::default();
        n.asked("/a");
        assert_eq!(n.idle_queue(t0), None, "no words: off");
        n.configure(NoticeConfig {
            on: true,
            text: text(),
        });
        assert_eq!(n.idle_queue(t0).as_deref(), Some("/a"), "never read: due");
        n.read_at(t0);
        assert_eq!(
            n.idle_queue(t0 + Duration::from_secs(14)),
            None,
            "the page reads"
        );
        assert_eq!(
            n.idle_queue(t0 + IDLE).as_deref(),
            Some("/a"),
            "the page is asleep"
        );
        n.configure(NoticeConfig {
            on: false,
            text: text(),
        });
        assert_eq!(n.idle_queue(t0 + IDLE), None);
    }

    /// A late result of the queue the page left only learns: current stays the new one.
    #[test]
    fn a_late_result_of_another_queue_only_learns_and_keeps_the_current_queue() {
        let mut n = on();
        n.asked("/a");
        n.see("/a", &doc(vec![entry("a1")]));
        n.asked("/b");
        // A's read that was running comes back now, with a new entry: learned, not said.
        assert!(n.see("/a", &doc(vec![entry("a1"), entry("a2")])).is_empty());
        assert_eq!(n.idle_queue(Instant::now()).as_deref(), Some("/b"));
        // B's first read still only learns.
        assert!(n.see("/b", &doc(vec![entry("b1")])).is_empty());
        assert_eq!(n.see("/b", &doc(vec![entry("b1"), entry("b2")])).len(), 1);
    }

    #[test]
    fn a_held_entry_that_stops_being_held_gets_its_notice() {
        let mut n = on();
        n.see("/a", &doc(vec![]));
        let mut h = entry("h");
        h["held"] = json!(true);
        assert!(n.see("/a", &doc(vec![h])).is_empty());
        assert_eq!(n.see("/a", &doc(vec![entry("h")])).len(), 1);
    }

    #[test]
    fn placeholders_fill_in_one_pass_and_a_missing_reason_reads_as_none() {
        let mut n = on();
        n.see("/a", &doc(vec![]));
        let mut e = entry("x");
        e["project"] = json!("p{item}{reason}{x");
        e["reason"] = Value::Null;
        assert_eq!(
            bodies(&n.see("/a", &doc(vec![e]))),
            ["p{item}{reason}{x 901: —"]
        );
    }

    #[test]
    fn a_summary_beyond_the_forms_the_page_sent_uses_more_many() {
        let mut n = on();
        n.see("/a", &doc(vec![]));
        let six: Vec<Value> = (1..=6).map(|k| entry(&format!("n{k}"))).collect();
        assert_eq!(
            n.see("/a", &doc(six))[3].body,
            "E mais de 2 pendências novas."
        );
    }

    #[test]
    fn only_an_orq_pending_v1_document_counts() {
        assert!(is_pending_doc(&doc(vec![])));
        assert!(!is_pending_doc(
            &json!({"schema": "orq-pending", "version": 2, "entries": []})
        ));
        assert!(!is_pending_doc(
            &json!({"schema": "orq-status", "version": 1})
        ));
        // orq item 124: the same document named shipmaster-pending.
        assert!(is_pending_doc(
            &json!({"schema": "shipmaster-pending", "version": 1, "entries": []})
        ));
        for bad in ["shipmaster-pending-x", "shipmaster-status", "pending"] {
            assert!(
                !is_pending_doc(&json!({"schema": bad, "version": 1})),
                "{bad}"
            );
        }
    }

    #[test]
    fn the_page_counts_as_awake_up_to_just_under_idle() {
        let t0 = Instant::now();
        let mut n = on();
        n.asked("/a");
        n.read_at(t0);
        assert_eq!(n.idle_queue(t0 + IDLE - Duration::from_secs(1)), None);
        assert_eq!(n.idle_queue(t0 + IDLE).as_deref(), Some("/a"));
    }
}
