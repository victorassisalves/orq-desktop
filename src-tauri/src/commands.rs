//! The app's command layer, without Tauri, so it can be tested: one orq call at a time, a
//! report only for a project of the last good `orq status`, an answer only to what the last
//! good `orq pending` offers, and a log line per call.

use std::collections::{BTreeMap, HashSet};
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use crate::config::{self, FileConfig};
use crate::orq::{self, Outcome, Refusal, Sub};
use crate::platform::Launcher;
use serde_json::Value;

/// What the commands share across calls.
#[derive(Default)]
pub struct AppState {
    /// One orq call at a time: each `orq status` runs git in every project.
    busy: AtomicBool,
    /// The projects of the last good `orq status`, normalized: `report` runs only on these.
    known_projects: Mutex<HashSet<PathBuf>>,
    /// The last good `orq pending`: its queue (normalized) and document. An answer must name
    /// that queue, an id of its entries and a choice that entry's `answers` lists. Cleared by a
    /// successful answer, so the next one waits for a fresh read.
    last_pending: Mutex<Option<(PathBuf, Value)>>,
    /// The last context built, with the config file's modification time it was built for.
    ctx: Mutex<Option<(Option<SystemTime>, Arc<Ctx>)>>,
}

impl AppState {
    /// The cached context while `stamp` (the config file's modification time) is unchanged.
    pub fn ctx_cached(&self, stamp: Option<SystemTime>, build: impl FnOnce() -> Ctx) -> Arc<Ctx> {
        let mut slot = match self.ctx.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        if let Some((s, c)) = slot.as_ref() {
            if *s == stamp {
                return Arc::clone(c);
            }
        }
        let c = Arc::new(build());
        *slot = Some((stamp, Arc::clone(&c)));
        c
    }
}

/// What a call reads from the machine. Cached until `config.json` changes, so an edited config
/// counts without a restart.
pub struct Ctx {
    pub cfg: FileConfig,
    pub cfg_error: Option<String>,
    pub home: Option<PathBuf>,
    pub child_path: OsString,
    pub env_bin: Option<String>,
}

impl Ctx {
    pub fn launcher(&self) -> Result<Launcher, String> {
        config::resolve_launcher(
            &self.cfg,
            self.env_bin.as_deref(),
            &self.child_path,
            self.home.as_deref(),
        )
    }
}

/// The single call slot: taken with compare_exchange, given back on drop.
struct Slot<'a>(&'a AtomicBool);

impl<'a> Slot<'a> {
    fn take(flag: &'a AtomicBool) -> Option<Slot<'a>> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Slot(flag))
    }
}

impl Drop for Slot<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// The same project written two ways (a trailing slash, `.` parts, a symlink) is one project.
/// A path the system can resolve is compared resolved. One it cannot (it does not exist here,
/// say) is compared as written, without `.` parts; with a `..` part it is `None`: `..` cannot
/// be undone on text alone (`a/link/..` is not `a` when `link` is a symlink), so such a path
/// is never taken for a known project.
pub fn normalize(p: &Path) -> Option<PathBuf> {
    if let Ok(c) = std::fs::canonicalize(p) {
        return Some(c);
    }
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir => return None,
            other => out.push(other.as_os_str()),
        }
    }
    Some(out)
}

/// How orq is run; the real one is `orq::run`, tests pass a fake.
pub type Runner<'a> = &'a dyn Fn(&Launcher, Sub, &[String], &OsStr, Duration) -> Outcome;

/// One read: checks the request, takes the slot, runs orq, and remembers the projects of a good
/// `orq status`.
pub fn handle(state: &AppState, ctx: &Ctx, sub: &str, path: &str, runner: Runner) -> Outcome {
    let Some(sub) = Sub::parse(sub) else {
        return Outcome::InvalidRequest {
            detail: format!("subcommand not on the list: {sub}"),
        };
    };
    let launcher = match ctx.launcher() {
        Ok(l) => l,
        Err(detail) => return Outcome::NotFound { detail },
    };
    let path = match orq::checked_path(path, ctx.home.as_deref(), launcher.wants_unix_paths()) {
        Ok(p) => p,
        Err(detail) => return Outcome::InvalidRequest { detail },
    };
    if sub == Sub::Report {
        let known = state
            .known_projects
            .lock()
            .map(|k| normalize(&path).is_some_and(|p| k.contains(&p)))
            .unwrap_or(false);
        if !known {
            return Outcome::InvalidRequest {
                detail: format!(
                    "{} is not a project of the last orq status; report runs only on the queue's projects",
                    path.display()
                ),
            };
        }
    }
    let argv = match orq::build_argv(sub, &path) {
        Ok(a) => a,
        Err(detail) => return Outcome::InvalidRequest { detail },
    };
    let Some(_slot) = Slot::take(&state.busy) else {
        return Outcome::Busy;
    };
    let out = runner(&launcher, sub, &argv, &ctx.child_path, sub.deadline());
    if let (Sub::Pending, Outcome::Ok { doc, .. }) = (sub, &out) {
        if let (Some(q), Ok(mut slot)) = (normalize(&path), state.last_pending.lock()) {
            *slot = Some((q, doc.clone()));
        }
    }
    if let (Sub::Status, Outcome::Ok { doc, .. }) = (sub, &out) {
        let paths = doc["projects"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| p["path"].as_str())
            .filter_map(|p| normalize(Path::new(p)));
        if let Ok(mut k) = state.known_projects.lock() {
            k.clear();
            k.extend(paths);
        }
    }
    out
}

/// The app's own refusal of an answer the last good `orq pending` does not offer. orq is not
/// run. Its code is the app's (`answer_not_offered`); `by` names the app.
pub const NOT_OFFERED: &str = "answer_not_offered";
/// `by` of a refusal the app makes itself.
pub const APP: &str = "orq-desktop";

fn not_offered(id: &str, choice: &str, why: &str) -> Outcome {
    let what = format!("{id} does not offer {choice} in the last orq pending");
    let next = "read orq pending again and answer with a choice its entry lists".to_string();
    let text = format!("{APP} refused: {what}\nWhy: {why}\nNext: {next}");
    let args = BTreeMap::from([
        ("id".to_string(), id.to_string()),
        ("choice".to_string(), choice.to_string()),
    ]);
    Outcome::Refused {
        refusal: Some(Refusal {
            what,
            why: Some(why.to_string()),
            next: Some(next),
            code: NOT_OFFERED.into(),
            by: APP.into(),
            args,
        }),
        text,
    }
}

/// Whether the last good `orq pending` of `queue` offers `choice` for `id`: `Err` says why not.
fn offered(state: &AppState, queue: &Path, id: &str, choice: &str) -> Result<(), String> {
    let slot = state
        .last_pending
        .lock()
        .map_err(|_| "the last orq pending cannot be read".to_string())?;
    let Some((q, doc)) = slot.as_ref() else {
        return Err(
            "no orq pending has been read since the app started or since the last answer".into(),
        );
    };
    if normalize(queue).as_ref() != Some(q) {
        return Err(format!(
            "the last orq pending read {}, not this queue",
            q.display()
        ));
    }
    let entry = doc["entries"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|e| e["id"].as_str() == Some(id))
        .ok_or_else(|| "the last orq pending lists no entry with this id".to_string())?;
    let takes = entry["answers"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|c| c.as_str() == Some(choice));
    if !takes {
        return Err(format!("its entry's answers do not list {choice}"));
    }
    Ok(())
}

/// The app's one write: `orq answer <queue> <id> <choice> --json`, with the reads' slot,
/// executor and deadline, and only for what the last good `orq pending` of that queue offers.
pub fn answer(
    state: &AppState,
    ctx: &Ctx,
    queue: &str,
    id: &str,
    choice: &str,
    runner: Runner,
) -> Outcome {
    let launcher = match ctx.launcher() {
        Ok(l) => l,
        Err(detail) => return Outcome::NotFound { detail },
    };
    let queue = match orq::checked_path(queue, ctx.home.as_deref(), launcher.wants_unix_paths()) {
        Ok(p) => p,
        Err(detail) => return Outcome::InvalidRequest { detail },
    };
    let argv = match orq::build_answer_argv(&queue, id, choice) {
        Ok(a) => a,
        Err(detail) => return Outcome::InvalidRequest { detail },
    };
    if let Err(why) = offered(state, &queue, id, choice) {
        return not_offered(id, choice, &why);
    }
    let Some(_slot) = Slot::take(&state.busy) else {
        return Outcome::Busy;
    };
    let out = runner(
        &launcher,
        Sub::Answer,
        &argv,
        &ctx.child_path,
        Sub::Answer.deadline(),
    );
    if matches!(out, Outcome::Ok { .. }) {
        if let Ok(mut slot) = state.last_pending.lock() {
            *slot = None;
        }
    }
    out
}

/// Text for the log: control characters escaped, at most `max` characters, so a path or a
/// message from the front can neither forge a log line nor grow the file without bound.
pub fn clean(s: &str, max: usize) -> String {
    let mut out: String = s.chars().flat_map(char::escape_debug).take(max).collect();
    if s.chars().flat_map(char::escape_debug).nth(max).is_some() {
        out.push('…');
    }
    out
}

/// The outcome in one short line: its kind and why, never the document.
pub fn summary(out: &Outcome) -> String {
    let first = |s: &str| s.lines().next().unwrap_or("").to_string();
    match out {
        Outcome::Ok { .. } => "ok".into(),
        Outcome::Refused { refusal, text } => format!(
            "refused: {}",
            refusal
                .as_ref()
                .map(|r| r.what.clone())
                .unwrap_or_else(|| first(text))
        ),
        Outcome::Usage { text, .. } => format!("usage: {}", first(text)),
        Outcome::Failed { exit, stderr } => match exit {
            Some(c) => format!("failed: exit {c}: {}", first(stderr)),
            None => format!("failed: by a signal: {}", first(stderr)),
        },
        Outcome::Timeout { after_ms } => format!("timeout after {after_ms} ms"),
        Outcome::TooLarge { limit_bytes } => format!("too_large: over {limit_bytes} bytes"),
        Outcome::OutputHeld { exit, stuck, .. } => format!(
            "output_held: exit {}, {} still open",
            exit.map_or("none".into(), |c| c.to_string()),
            stuck.join(" and ")
        ),
        Outcome::NotFound { detail } => format!("not_found: {detail}"),
        Outcome::SpawnFailed { detail } => format!("spawn_failed: {detail}"),
        Outcome::BadJson { detail } => format!("bad_json: {detail}"),
        Outcome::Busy => "busy".into(),
        Outcome::InvalidRequest { detail } => format!("invalid_request: {detail}"),
    }
}

/// One log line per call: what was asked (cleaned, as received), how it ended and why.
pub fn log_call(sub: &str, path: &str, out: &Outcome, ms: u128) {
    crate::applog::line(&format!(
        "orq {} {} -> {} in {ms} ms",
        clean(sub, 40),
        clean(path, 300),
        clean(&summary(out), 400)
    ));
}

/// A line from the front (a screen that failed, an uncaught error). Only two levels exist.
pub fn log_front(level: &str, message: &str) {
    if let Some(note) = FRONT_LIMIT.admit(Instant::now()) {
        if !note.is_empty() {
            crate::applog::line(note);
        }
        let level = if level == "warn" { "warn" } else { "error" };
        crate::applog::line(&format!("front {level}: {}", clean(message, 2000)));
    }
}

/// Most front lines per window; the front already logs each message once, so this only
/// bounds a page gone wrong (or a hostile one) that sends many different ones.
const FRONT_LINES: u32 = 30;
const FRONT_WINDOW: Duration = Duration::from_secs(60);

static FRONT_LIMIT: RateLimit = RateLimit::new(FRONT_LINES, FRONT_WINDOW);

/// A fixed window: `max` lines per `window`, the rest dropped and counted.
pub struct RateLimit {
    max: u32,
    window: Duration,
    state: Mutex<Option<(Instant, u32, u32)>>,
}

impl RateLimit {
    pub const fn new(max: u32, window: Duration) -> RateLimit {
        RateLimit {
            max,
            window,
            state: Mutex::new(None),
        }
    }

    /// `None` drops the line. `Some(note)` lets it through, with a note (non-empty) saying how
    /// many were dropped in the window that just ended.
    pub fn admit(&self, now: Instant) -> Option<&'static str> {
        let mut st = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let (start, used, dropped) = st.get_or_insert((now, 0, 0));
        let mut note = "";
        if now.duration_since(*start) >= self.window {
            if *dropped > 0 {
                note = "front lines were dropped in the last minute (over the limit)";
            }
            *start = now;
            *used = 0;
            *dropped = 0;
        }
        if *used >= self.max {
            *dropped += 1;
            return None;
        }
        *used += 1;
        Some(note)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::cell::RefCell;

    /// An absolute path on this system: `/x` on Unix, `C:\\x` on Windows (the CI runs both).
    fn abs(p: &str) -> String {
        if cfg!(windows) {
            format!("C:{}", p.replace('/', "\\"))
        } else {
            p.to_string()
        }
    }

    fn ctx() -> Ctx {
        // ORQ_BIN must name an executable file; the test binary itself is one.
        Ctx {
            cfg: FileConfig::default(),
            cfg_error: None,
            home: Some(PathBuf::from(abs("/home/v"))),
            child_path: OsString::new(),
            env_bin: Some(std::env::current_exe().unwrap().display().to_string()),
        }
    }

    fn status_with(paths: &[&str]) -> Outcome {
        let projects: Vec<_> = paths
            .iter()
            .map(|p| json!({"name": "p", "path": p}))
            .collect();
        Outcome::Ok {
            doc: json!({"schema": "orq-status", "version": 1, "projects": projects}),
            ms: 1,
        }
    }

    fn pending_fixture() -> Value {
        let p =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixtures/answer/pending-before.json");
        serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap()
    }

    const ID: &str = "p1/901/refused/red-1";

    /// A state whose last good `orq pending` read `queue` and gave `doc`.
    fn read_pending(state: &AppState, c: &Ctx, queue: &str, doc: Value) {
        let out = handle(
            state,
            c,
            "pending",
            queue,
            &|_: &Launcher, _: Sub, _: &[String], _: &OsStr, _: Duration| Outcome::Ok {
                doc: doc.clone(),
                ms: 1,
            },
        );
        assert!(matches!(out, Outcome::Ok { .. }));
    }

    fn not_offered_code(o: &Outcome) -> Option<&str> {
        match o {
            Outcome::Refused {
                refusal: Some(r), ..
            } if r.by == APP => Some(r.code.as_str()),
            _ => None,
        }
    }

    /// End to end with a real orq (item 082 or later): set ORQ_DESKTOP_E2E_ORQ to its path. A
    /// throwaway queue in a temp folder (scripts/make-answer-queue.sh), never ~/queues; only
    /// `orq pending`, `orq answer` and `orq status` run. Skipped without the variable.
    #[cfg(unix)]
    #[test]
    fn end_to_end_with_the_real_orq_hold_then_retry() {
        let Some(bin) = std::env::var_os("ORQ_DESKTOP_E2E_ORQ") else {
            eprintln!(
                "end_to_end_with_the_real_orq_hold_then_retry skipped: ORQ_DESKTOP_E2E_ORQ not set"
            );
            return;
        };
        let root = std::env::temp_dir().join(format!("orq-desktop-e2e-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/make-answer-queue.sh");
        let made = std::process::Command::new("sh")
            .arg(&script)
            .arg(&root)
            .output()
            .unwrap();
        assert!(made.status.success(), "{made:?}");
        let q = String::from_utf8(made.stdout).unwrap().trim().to_string();
        let c = Ctx {
            cfg: FileConfig::default(),
            cfg_error: None,
            home: None,
            child_path: OsString::from("/usr/bin:/bin:/usr/sbin:/sbin"),
            env_bin: Some(bin.to_string_lossy().into_owned()),
        };
        let state = AppState::default();
        let real = |l: &Launcher, s: Sub, a: &[String], p: &OsStr, d: Duration| {
            orq::run(l, s, a, p, d, orq::OUTPUT_CAP)
        };
        let pending = |state: &AppState| match handle(state, &c, "pending", &q, &real) {
            Outcome::Ok { doc, .. } => doc,
            o => panic!("pending: {o:?}"),
        };
        let before = pending(&state);
        assert_eq!(before["entries"][0]["answers"], json!(["retry", "hold"]));
        // hold: written, then pending shows the same answer object, held.
        let held = match answer(&state, &c, &q, ID, "hold", &real) {
            Outcome::Ok { doc, .. } => doc,
            o => panic!("hold: {o:?}"),
        };
        assert_eq!(held["schema"], "orq-answer");
        let after = pending(&state);
        assert_eq!(after["entries"][0]["held"], true);
        assert_eq!(after["entries"][0]["answer"], held["answer"]);
        // An id orq does not list, through the app's check: orq refuses with its code.
        let unknown = answer(&state, &c, &q, "p1/999/refused/red-1", "hold", &real);
        assert_eq!(not_offered_code(&unknown), Some(NOT_OFFERED));
        // retry: the entry leaves pending, and status names the answer.
        assert!(matches!(
            answer(&state, &c, &q, ID, "retry", &real),
            Outcome::Ok { .. }
        ));
        assert_eq!(pending(&state)["count"], 0);
        let status = match handle(&state, &c, "status", &q, &real) {
            Outcome::Ok { doc, .. } => doc,
            o => panic!("status: {o:?}"),
        };
        let e = status["entries"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["item"] == "901")
            .unwrap()
            .clone();
        assert_eq!(e["answer"], "retry", "{e}");
        let answers = std::fs::read_to_string(
            Path::new(&q)
                .with_extension("toml.orq")
                .join("answers.jsonl"),
        )
        .unwrap();
        let rows: Vec<Value> = answers
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(
            rows.iter()
                .map(|r| r["choice"].as_str().unwrap())
                .collect::<Vec<_>>(),
            ["hold", "retry"]
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn an_answer_runs_orq_only_for_what_the_last_pending_of_that_queue_offers() {
        let (state, c) = (AppState::default(), ctx());
        let q = abs("/fixture/queues/q.toml");
        let calls: RefCell<Vec<(Sub, Vec<String>, Duration)>> = RefCell::new(vec![]);
        let runner = |_: &Launcher, sub: Sub, argv: &[String], _: &OsStr, d: Duration| {
            calls.borrow_mut().push((sub, argv.to_vec(), d));
            Outcome::Ok {
                doc: json!({"schema": "orq-answer", "version": 1}),
                ms: 1,
            }
        };
        // Nothing read yet: refused by the app, orq not run.
        let o = answer(&state, &c, &q, ID, "hold", &runner);
        assert_eq!(not_offered_code(&o), Some(NOT_OFFERED), "{o:?}");
        read_pending(&state, &c, &q, pending_fixture());
        // Another queue, an unknown id, a choice the entry does not list: refused, orq not run.
        let other = abs("/fixture/queues/other.toml");
        assert_eq!(
            not_offered_code(&answer(&state, &c, &other, ID, "hold", &runner)),
            Some(NOT_OFFERED)
        );
        assert_eq!(
            not_offered_code(&answer(&state, &c, &q, "p1/999/x", "hold", &runner)),
            Some(NOT_OFFERED)
        );
        let mut only_hold = pending_fixture();
        only_hold["entries"][0]["answers"] = json!(["hold"]);
        read_pending(&state, &c, &q, only_hold);
        let o = answer(&state, &c, &q, ID, "retry", &runner);
        assert_eq!(not_offered_code(&o), Some(NOT_OFFERED));
        if let Outcome::Refused {
            refusal: Some(r), ..
        } = &o
        {
            assert_eq!(r.args.get("id").map(String::as_str), Some(ID));
            assert_eq!(r.args.get("choice").map(String::as_str), Some("retry"));
        }
        assert!(
            calls.borrow().is_empty(),
            "orq ran for an answer not offered"
        );
        // Offered: orq runs once, with the reads' deadline, and the pending is spent.
        let o = answer(&state, &c, &q, ID, "hold", &runner);
        assert!(matches!(o, Outcome::Ok { .. }), "{o:?}");
        assert_eq!(calls.borrow().len(), 1);
        let (sub, argv, d) = calls.borrow()[0].clone();
        assert_eq!(sub, Sub::Answer);
        assert_eq!(argv, ["answer", q.as_str(), ID, "hold", "--json"]);
        assert_eq!(d, Sub::Pending.deadline());
        let again = answer(&state, &c, &q, ID, "hold", &runner);
        assert_eq!(
            not_offered_code(&again),
            Some(NOT_OFFERED),
            "a second answer waits for a fresh pending"
        );
        assert_eq!(calls.borrow().len(), 1);
    }

    #[test]
    fn a_refused_answer_keeps_the_pending_and_bad_arguments_never_reach_orq() {
        let (state, c) = (AppState::default(), ctx());
        let q = abs("/fixture/queues/q.toml");
        read_pending(&state, &c, &q, pending_fixture());
        let ran = RefCell::new(0);
        let refuse = |_: &Launcher, _: Sub, _: &[String], _: &OsStr, _: Duration| {
            *ran.borrow_mut() += 1;
            Outcome::Refused {
                refusal: None,
                text: "orq refused: x".into(),
            }
        };
        assert!(matches!(
            answer(&state, &c, &q, ID, "hold", &refuse),
            Outcome::Refused { .. }
        ));
        // orq refused: the pending is kept, so the person can try again after a fresh read.
        assert!(matches!(
            answer(&state, &c, &q, ID, "hold", &refuse),
            Outcome::Refused { refusal: None, .. }
        ));
        assert_eq!(*ran.borrow(), 2);
        for (id, choice) in [
            ("-x", "hold"),
            ("", "hold"),
            ("a\nb", "hold"),
            (ID, "maybe"),
            (ID, "--json"),
        ] {
            let o = answer(&state, &c, &q, id, choice, &refuse);
            assert!(
                matches!(o, Outcome::InvalidRequest { .. }),
                "{id:?} {choice:?}: {o:?}"
            );
        }
        assert_eq!(*ran.borrow(), 2);
        // The reads' list never answers.
        assert_eq!(Sub::parse("answer"), None);
        assert!(matches!(
            handle(&state, &c, "answer", &q, &refuse),
            Outcome::InvalidRequest { .. }
        ));
    }

    #[test]
    fn report_runs_only_on_projects_of_the_last_good_status() {
        let state = AppState::default();
        let c = ctx();
        let calls = RefCell::new(vec![]);
        let runner = |_: &Launcher, sub: Sub, argv: &[String], _: &OsStr, _: Duration| {
            calls.borrow_mut().push(argv.to_vec());
            if sub == Sub::Status {
                status_with(&[
                    abs("/nonexistent/p1").as_str(),
                    abs("/nonexistent/p2/").as_str(),
                ])
            } else {
                Outcome::Busy
            }
        };
        let r = handle(&state, &c, "report", &abs("/nonexistent/p1"), &runner);
        assert!(matches!(r, Outcome::InvalidRequest { .. }), "{r:?}");
        assert!(calls.borrow().is_empty());
        handle(&state, &c, "status", "~/q.toml", &runner);
        assert_eq!(
            calls.borrow()[0],
            ["status", abs("/home/v/q.toml").as_str(), "--json"]
        );
        // Equivalent spellings of a known project pass; an unknown one does not.
        for p in ["/nonexistent/p1", "/nonexistent/p1/", "/nonexistent/./p2"] {
            handle(&state, &c, "report", &abs(p), &runner);
        }
        assert_eq!(calls.borrow().len(), 4);
        // `..` on a path the system cannot resolve is not undone on text: refused.
        let r = handle(&state, &c, "report", &abs("/nonexistent/x/../p2"), &runner);
        assert!(matches!(r, Outcome::InvalidRequest { .. }), "{r:?}");
        let r = handle(&state, &c, "report", &abs("/nonexistent/p3"), &runner);
        assert!(matches!(r, Outcome::InvalidRequest { .. }));
        // A failed status keeps the last good list.
        let failing = |_: &Launcher, _: Sub, _: &[String], _: &OsStr, _: Duration| {
            Outcome::Timeout { after_ms: 1 }
        };
        handle(&state, &c, "status", &abs("/q.toml"), &failing);
        let r = handle(&state, &c, "report", &abs("/nonexistent/p1"), &runner);
        assert!(!matches!(r, Outcome::InvalidRequest { .. }));
    }

    #[test]
    fn a_second_call_while_one_runs_is_busy_and_the_slot_comes_back() {
        let state = AppState::default();
        let c = ctx();
        let inner = RefCell::new(None);
        let runner = |_: &Launcher, _: Sub, _: &[String], _: &OsStr, _: Duration| {
            // A nested call while the slot is held.
            let nested = handle(
                &state,
                &c,
                "pending",
                &abs("/q.toml"),
                &|_: &Launcher, _: Sub, _: &[String], _: &OsStr, _: Duration| Outcome::Busy,
            );
            *inner.borrow_mut() = Some(matches!(nested, Outcome::Busy));
            status_with(&[])
        };
        handle(&state, &c, "status", &abs("/q.toml"), &runner);
        assert_eq!(*inner.borrow(), Some(true));
        let ran = RefCell::new(false);
        handle(
            &state,
            &c,
            "pending",
            &abs("/q.toml"),
            &|_: &Launcher, _: Sub, _: &[String], _: &OsStr, _: Duration| {
                *ran.borrow_mut() = true;
                Outcome::Busy
            },
        );
        assert!(*ran.borrow(), "the slot was not given back");
    }

    #[test]
    fn bad_requests_never_reach_orq() {
        let state = AppState::default();
        let c = ctx();
        let never = |_: &Launcher, _: Sub, _: &[String], _: &OsStr, _: Duration| -> Outcome {
            panic!("orq ran")
        };
        for (sub, path) in [
            ("run", "/q"),
            ("answer", "/q"),
            ("status", "q.toml"),
            ("status", "--json"),
            ("pending", ""),
        ] {
            assert!(
                matches!(
                    handle(&state, &c, sub, path, &never),
                    Outcome::InvalidRequest { .. }
                ),
                "{sub} {path}"
            );
        }
        let missing = Ctx {
            env_bin: Some(abs("/nonexistent/orq")),
            ..ctx()
        };
        assert!(matches!(
            handle(&state, &missing, "status", &abs("/q"), &never),
            Outcome::NotFound { .. }
        ));
    }

    #[test]
    fn log_text_is_escaped_and_bounded() {
        assert_eq!(clean("a\nb", 10), "a\\nb");
        assert_eq!(clean(&"x".repeat(50), 5), "xxxxx…");
        let s = summary(&Outcome::Failed {
            exit: Some(3),
            stderr: "boom\nmore".into(),
        });
        assert_eq!(s, "failed: exit 3: boom");
    }

    #[test]
    fn front_lines_are_rate_limited_and_the_drop_is_noted() {
        let r = RateLimit::new(2, Duration::from_secs(60));
        let t = Instant::now();
        assert_eq!(r.admit(t), Some(""));
        assert_eq!(r.admit(t), Some(""));
        assert_eq!(r.admit(t), None);
        let later = t + Duration::from_secs(61);
        assert!(r.admit(later).is_some_and(|n| n.contains("dropped")));
        assert_eq!(r.admit(later), Some(""));
    }
}
