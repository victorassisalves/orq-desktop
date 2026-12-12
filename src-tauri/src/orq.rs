//! Closed executor for `orq`: only `status`, `pending` and `report`, always with `--json`,
//! no shell, with a deadline per call, and the result classified for the front.
//!
//! Nothing here writes a file or runs any program other than the resolved `orq` binary.

use serde::Serialize;
use serde_json::Value;
use std::ffi::OsStr;
use std::io::Read;
use std::path::{Path, PathBuf};

use crate::platform::{self, Launcher};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

/// The only subcommands the app runs. There is no variant for `run`, `queue` or `answer`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sub {
    Status,
    Pending,
    Report,
}

impl Sub {
    pub fn parse(s: &str) -> Option<Sub> {
        match s {
            "status" => Some(Sub::Status),
            "pending" => Some(Sub::Pending),
            "report" => Some(Sub::Report),
            _ => None,
        }
    }
    pub fn word(self) -> &'static str {
        match self {
            Sub::Status => "status",
            Sub::Pending => "pending",
            Sub::Report => "report",
        }
    }
    /// The `schema` the JSON document must carry.
    pub fn schema(self) -> &'static str {
        match self {
            Sub::Status => "orq-status",
            Sub::Pending => "orq-pending",
            Sub::Report => "orq-report",
        }
    }
    /// Deadline per call. The report reads the whole journal and `shipcraft report`: it is the slowest
    /// (3.6 s on the real journal of 2026-12-11); status and pending take ~0.2 s.
    pub fn deadline(self) -> Duration {
        match self {
            Sub::Status | Sub::Pending => Duration::from_secs(20),
            Sub::Report => Duration::from_secs(90),
        }
    }
}

/// orq's refusal in three lines on stderr: `orq refused: …`, `Why: …`, `Next: …`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Refusal {
    pub what: String,
    pub why: Option<String>,
    pub next: Option<String>,
}

/// Reads the refusal by each line's prefix; `None` if there is no `orq refused:` line.
pub fn parse_refusal(stderr: &str) -> Option<Refusal> {
    let mut what = None;
    let mut why = None;
    let mut next = None;
    for line in stderr.lines() {
        if let Some(rest) = line.strip_prefix("orq refused: ") {
            if what.is_none() {
                what = Some(rest.trim_end().to_string());
            }
        } else if what.is_some() {
            if let Some(rest) = line.strip_prefix("Why: ") {
                why.get_or_insert_with(|| rest.trim_end().to_string());
            } else if let Some(rest) = line.strip_prefix("Next: ") {
                next.get_or_insert_with(|| rest.trim_end().to_string());
            }
        }
    }
    what.map(|what| Refusal { what, why, next })
}

/// The result of a call, as the front receives it (`kind` says which).
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Outcome {
    Ok {
        doc: Value,
        ms: u64,
    },
    /// exit 1: orq's refusal.
    Refused {
        refusal: Option<Refusal>,
        stderr: String,
    },
    /// exit 2: usage error (the app built the call wrong).
    Usage {
        stderr: String,
    },
    /// Any other exit, or death by signal (`exit` is null).
    Failed {
        exit: Option<i32>,
        stderr: String,
    },
    Timeout {
        after_ms: u64,
    },
    NotFound {
        detail: String,
    },
    SpawnFailed {
        detail: String,
    },
    BadJson {
        detail: String,
    },
    /// stdout or stderr passed `OUTPUT_CAP`.
    TooLarge {
        limit_bytes: u64,
    },
    Busy,
    InvalidRequest {
        detail: String,
    },
}

/// Most bytes read from each of stdout and stderr. The real report is ~340 KB; anything near
/// this is a broken orq, and reading on would only grow the app's memory.
pub const OUTPUT_CAP: usize = 32 * 1024 * 1024;

/// Expands `~/` and checks the path is absolute. With `unix_paths` (orq under WSL) the path is
/// a Linux path and must start with `/`, whatever the host system says is absolute.
pub fn checked_path(raw: &str, home: Option<&Path>, unix_paths: bool) -> Result<PathBuf, String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return Err("empty path".into());
    }
    if raw.contains('\0') {
        return Err("path holds a NUL character".into());
    }
    if unix_paths && raw.starts_with('~') {
        // The Windows home is not the Linux one, and no shell runs to expand it.
        return Err(format!(
            "under WSL, ~ is not expanded: give the Linux path from /, for example /home/<you>/{}",
            raw.trim_start_matches('~').trim_start_matches('/')
        ));
    }
    let p = if raw == "~" || raw.starts_with("~/") {
        let home = home.ok_or("no home folder to expand ~")?;
        if raw == "~" {
            home.to_path_buf()
        } else {
            home.join(&raw[2..])
        }
    } else {
        PathBuf::from(raw)
    };
    let absolute = if unix_paths {
        p.to_string_lossy().starts_with('/')
    } else {
        p.is_absolute()
    };
    if !absolute {
        return Err(format!("the path must be absolute: {raw}"));
    }
    Ok(p)
}

/// Builds orq's arguments: `[sub, path, "--json"]`. The path is absolute, so it never starts
/// with `-` and orq never reads it as a flag.
pub fn build_argv(sub: Sub, path: &Path) -> Result<Vec<String>, String> {
    let s = path
        .to_str()
        .ok_or_else(|| "path is not UTF-8".to_string())?;
    if s.starts_with('-') || !(path.is_absolute() || s.starts_with('/')) {
        return Err(format!("path refused: {s}"));
    }
    Ok(vec![sub.word().into(), s.into(), "--json".into()])
}

/// Checks the document: JSON, the expected `schema` and `version` 1. Unknown keys are ignored.
pub fn check_doc(sub: Sub, stdout: &[u8]) -> Result<Value, String> {
    let v: Value = serde_json::from_slice(stdout).map_err(|e| format!("unreadable JSON: {e}"))?;
    let schema = v.get("schema").and_then(Value::as_str);
    if schema != Some(sub.schema()) {
        return Err(format!(
            "schema {:?}, expected {:?}",
            schema.unwrap_or("(none)"),
            sub.schema()
        ));
    }
    match v.get("version").and_then(Value::as_u64) {
        Some(1) => Ok(v),
        other => Err(format!(
            "version {other:?} of {}; this app reads version 1 only",
            sub.schema()
        )),
    }
}

/// Classifies how the process ended.
pub fn classify(sub: Sub, exit: Option<i32>, stdout: &[u8], stderr: &[u8], ms: u64) -> Outcome {
    let err = String::from_utf8_lossy(stderr).into_owned();
    match exit {
        Some(0) => match check_doc(sub, stdout) {
            Ok(doc) => Outcome::Ok { doc, ms },
            Err(detail) => Outcome::BadJson { detail },
        },
        Some(1) => Outcome::Refused {
            refusal: parse_refusal(&err),
            stderr: err,
        },
        Some(2) => Outcome::Usage { stderr: err },
        other => Outcome::Failed {
            exit: other,
            stderr: err,
        },
    }
}

/// What a reader thread hands back: the bytes it kept and whether the stream had more.
type Drained = (Vec<u8>, bool);

/// Reads at most `cap` bytes; `true` when the stream had more. The rest is drained and dropped
/// so the child never blocks on a full pipe. The result comes through a channel, so the caller
/// can stop waiting for it (a process that outlives orq may hold the pipe open forever).
fn drain<R: Read + Send + 'static>(r: R, cap: usize) -> mpsc::Receiver<Drained> {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let mut buf = Vec::new();
        let mut limited = r.take(cap as u64 + 1);
        let _ = limited.read_to_end(&mut buf);
        let over = buf.len() > cap;
        if over {
            buf.truncate(cap);
            let _ = std::io::copy(&mut limited.into_inner(), &mut std::io::sink());
        }
        let _ = tx.send((buf, over));
    });
    rx
}

/// Waits for both readers until `until`; `None` when either is still blocked then.
fn collect(
    out: &mpsc::Receiver<Drained>,
    err: &mpsc::Receiver<Drained>,
    until: Instant,
) -> Option<(Drained, Drained)> {
    let left = || until.saturating_duration_since(Instant::now());
    let o = out.recv_timeout(left()).ok()?;
    let e = err.recv_timeout(left()).ok()?;
    Some((o, e))
}

/// How long the readers get after orq exits before the app stops what orq left running.
const AFTER_EXIT_GRACE: Duration = Duration::from_millis(1000);
/// How long the readers get after that stop.
const AFTER_STOP_GRACE: Duration = Duration::from_millis(1000);

/// The command the app starts, before spawning: the launcher, orq's arguments, the child's
/// PATH, no stdin, piped output, its own process group, and never `ORQ_SESSION`.
pub fn command(launcher: &Launcher, argv: &[String], child_path: &OsStr) -> Command {
    let mut cmd = Command::new(launcher.program());
    cmd.args(launcher.prefix())
        .args(argv)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("PATH", child_path)
        // A process the app starts is never an agent session.
        .env_remove("ORQ_SESSION");
    platform::own_group(&mut cmd);
    cmd
}

/// Runs orq, reading stdout and stderr at once (the report is over 300 KB: without this the
/// child blocks on a full pipe), with a cap on each. At the deadline the whole process group
/// stops, so git, gh and shipcraft started by orq stop too. After orq exits, a process it left
/// behind may still hold a pipe open (an ssh ControlPersist master, say): the readers get a
/// short grace, then the group is stopped, and the call never waits past its deadline plus
/// that stop. A reader still blocked then is left behind; the call slot is freed either way.
pub fn run(
    launcher: &Launcher,
    sub: Sub,
    argv: &[String],
    child_path: &OsStr,
    deadline: Duration,
    cap: usize,
) -> Outcome {
    let started = Instant::now();
    let mut child = match command(launcher, argv, child_path).spawn() {
        Ok(c) => c,
        Err(e) => {
            return Outcome::SpawnFailed {
                detail: format!("{}: {e}", launcher.describe()),
            }
        }
    };
    let pid = child.id();
    let (Some(stdout), Some(stderr)) = (child.stdout.take(), child.stderr.take()) else {
        platform::stop_group(&mut child, Duration::ZERO);
        return Outcome::SpawnFailed {
            detail: "orq started without its output pipes".into(),
        };
    };
    let out = drain(stdout, cap);
    let err = drain(stderr, cap);
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break Some(s),
            Ok(None) if started.elapsed() >= deadline => {
                platform::stop_group(&mut child, Duration::from_millis(500));
                break None;
            }
            Ok(None) => thread::sleep(Duration::from_millis(15)),
            Err(e) => {
                platform::stop_group(&mut child, Duration::ZERO);
                return Outcome::SpawnFailed {
                    detail: format!("waiting for orq failed: {e}"),
                };
            }
        }
    };
    let Some(status) = status else {
        // The group is stopped, so the pipes close and both readers end; they are not awaited
        // past a short grace in case something escaped the group.
        let _ = collect(&out, &err, Instant::now() + AFTER_STOP_GRACE);
        return Outcome::Timeout {
            after_ms: started.elapsed().as_millis() as u64,
        };
    };
    let end = (started + deadline).max(Instant::now());
    let read = match collect(&out, &err, (Instant::now() + AFTER_EXIT_GRACE).min(end)) {
        Some(r) => Some(r),
        None => {
            // orq is gone but something it started holds a pipe: stop its group.
            platform::stop_orphans(pid);
            collect(&out, &err, Instant::now() + AFTER_STOP_GRACE)
        }
    };
    let ms = started.elapsed().as_millis() as u64;
    let Some(((stdout, out_over), (stderr, err_over))) = read else {
        return Outcome::Timeout { after_ms: ms };
    };
    if out_over || err_over {
        return Outcome::TooLarge {
            limit_bytes: cap as u64,
        };
    }
    classify(sub, status.code(), &stdout, &stderr, ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIX: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures");

    fn fixture(name: &str) -> String {
        std::fs::read_to_string(format!("{FIX}/{name}")).unwrap()
    }

    #[test]
    fn only_three_subcommands_parse() {
        assert_eq!(Sub::parse("status"), Some(Sub::Status));
        assert_eq!(Sub::parse("pending"), Some(Sub::Pending));
        assert_eq!(Sub::parse("report"), Some(Sub::Report));
        for bad in [
            "run",
            "queue",
            "answer",
            "shipcraft",
            "status --json",
            "",
            "STATUS",
        ] {
            assert_eq!(Sub::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn argv_is_sub_path_json() {
        let a = build_argv(Sub::Report, Path::new("/x/y")).unwrap();
        assert_eq!(a, ["report", "/x/y", "--json"]);
        assert!(build_argv(Sub::Status, Path::new("relative/q.toml")).is_err());
        assert!(build_argv(Sub::Status, Path::new("-x")).is_err());
    }

    #[test]
    fn checked_path_expands_home_and_refuses_relative_and_flags() {
        let home = Path::new("/Users/v");
        assert_eq!(
            checked_path("~/queues/queue.toml", Some(home), false).unwrap(),
            PathBuf::from("/Users/v/queues/queue.toml")
        );
        for unix in [false, true] {
            assert!(checked_path("--json", Some(home), unix).is_err());
            assert!(checked_path("-x", Some(home), unix).is_err());
            assert!(checked_path("queues/q.toml", Some(home), unix).is_err());
            assert!(checked_path("", Some(home), unix).is_err());
            assert!(checked_path("/a\0b", Some(home), unix).is_err());
        }
        assert!(checked_path("~/q", None, false).is_err());
        // Under WSL a Linux path is absolute even on a host that would not say so.
        assert!(checked_path("/home/v/q.toml", None, true).is_ok());
    }

    #[test]
    fn refusal_fixtures_parse_into_three_parts() {
        let r = parse_refusal(&fixture("refusal-status.stderr.txt")).unwrap();
        assert_eq!(r.what, "queue file /nonexistent/q.toml cannot be read");
        assert_eq!(r.why.as_deref(), Some("/nonexistent/q.toml does not exist"));
        assert_eq!(
            r.next.as_deref(),
            Some("give orq the path of a queue file it can read")
        );
        let r = parse_refusal(&fixture("refusal-report.stderr.txt")).unwrap();
        assert_eq!(r.what, "git rev-parse failed");
        assert!(r
            .next
            .unwrap()
            .starts_with("give orq report the top folder"));
    }

    #[test]
    fn refusal_without_the_prefix_is_none() {
        assert_eq!(parse_refusal("something broke\n"), None);
        let r = parse_refusal("noise\norq refused: x\nWhy: y\n").unwrap();
        assert_eq!(r.what, "x");
        assert_eq!(r.why.as_deref(), Some("y"));
        assert_eq!(r.next, None);
    }

    #[test]
    fn real_documents_pass_the_check_and_wrong_schema_or_version_fail() {
        for (sub, f) in [
            (Sub::Status, "status-real.json"),
            (Sub::Status, "loja-status.json"),
            (Sub::Pending, "pending-real-empty.json"),
            (Sub::Pending, "loja-pending.json"),
            (Sub::Report, "report-real.json"),
        ] {
            check_doc(sub, fixture(f).as_bytes()).unwrap_or_else(|e| panic!("{f}: {e}"));
        }
        assert!(check_doc(Sub::Pending, fixture("status-real.json").as_bytes()).is_err());
        let v2 = fixture("loja-pending.json").replace("\"version\": 1", "\"version\": 2");
        assert!(check_doc(Sub::Pending, v2.as_bytes()).is_err());
        assert!(check_doc(Sub::Pending, b"not json").is_err());
    }

    #[test]
    fn classify_maps_exit_codes() {
        let ok = fixture("loja-pending.json");
        assert!(matches!(
            classify(Sub::Pending, Some(0), ok.as_bytes(), b"", 5),
            Outcome::Ok { ms: 5, .. }
        ));
        let err = fixture("refusal-status.stderr.txt");
        match classify(Sub::Status, Some(1), b"", err.as_bytes(), 1) {
            Outcome::Refused { refusal, .. } => assert!(refusal.is_some()),
            o => panic!("{o:?}"),
        }
        assert!(matches!(
            classify(Sub::Status, Some(2), b"", b"orq: usage: ...", 1),
            Outcome::Usage { .. }
        ));
        assert!(matches!(
            classify(Sub::Status, None, b"", b"", 1),
            Outcome::Failed { exit: None, .. }
        ));
        assert!(matches!(
            classify(Sub::Status, Some(0), b"{}", b"", 1),
            Outcome::BadJson { .. }
        ));
    }

    #[test]
    fn the_command_drops_orq_session_and_sets_path() {
        let l = Launcher::Native(PathBuf::from("/x/orq"));
        let argv = build_argv(Sub::Status, Path::new("/q.toml")).unwrap();
        let cmd = command(&l, &argv, OsStr::new("/a:/b"));
        let envs: Vec<(String, Option<String>)> = cmd
            .get_envs()
            .map(|(k, v)| {
                (
                    k.to_string_lossy().into_owned(),
                    v.map(|v| v.to_string_lossy().into_owned()),
                )
            })
            .collect();
        // `None` means the variable is removed from the child's environment.
        assert!(envs.contains(&("ORQ_SESSION".into(), None)), "{envs:?}");
        assert!(envs.contains(&("PATH".into(), Some("/a:/b".into()))));
        let args: Vec<String> = cmd
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(args, ["status", "/q.toml", "--json"]);
        let wsl = Launcher::Wsl {
            wsl: PathBuf::from("wsl.exe"),
            orq: "orq".into(),
            path: "/usr/bin:/bin".into(),
        };
        let args: Vec<String> = command(&wsl, &argv, OsStr::new(""))
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            args,
            [
                "-e",
                "env",
                "PATH=/usr/bin:/bin",
                "orq",
                "status",
                "/q.toml",
                "--json"
            ]
        );
    }

    // A fake `orq` in sh, tests only, for the deadline, large pipes and exit codes.
    #[cfg(unix)]
    mod fake {
        use super::super::*;
        use std::os::unix::fs::PermissionsExt;

        pub fn orq(dir: &Path, body: &str) -> Launcher {
            let p = dir.join("orq");
            std::fs::write(&p, format!("#!/bin/sh\n{body}\n")).unwrap();
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
            Launcher::Native(p)
        }

        pub fn tmp(name: &str) -> PathBuf {
            let d = std::env::temp_dir()
                .join(format!("orq-desktop-test-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&d);
            std::fs::create_dir_all(&d).unwrap();
            d
        }

        pub const SYS_PATH: &str = "/usr/bin:/bin";

        fn alive(pid: &str) -> bool {
            let Ok(pid) = pid.parse::<libc::pid_t>() else {
                return false;
            };
            // SAFETY: signal 0 only asks whether the process exists.
            unsafe { libc::kill(pid, 0) == 0 }
        }

        #[test]
        fn the_deadline_stops_orq_and_every_process_it_started() {
            let d = tmp("deadline");
            let pidfile = d.join("grandchild.pid");
            // The grandchild holds stdout open and outlives a kill of orq alone.
            let l = orq(
                &d,
                &format!("sleep 30 & echo $! > '{}'\nwait", pidfile.display()),
            );
            let t = Instant::now();
            let o = run(
                &l,
                Sub::Status,
                &[],
                OsStr::new(SYS_PATH),
                Duration::from_millis(400),
                OUTPUT_CAP,
            );
            assert!(matches!(o, Outcome::Timeout { .. }), "{o:?}");
            assert!(t.elapsed() < Duration::from_secs(5), "{:?}", t.elapsed());
            let pid = std::fs::read_to_string(&pidfile).unwrap();
            let pid = pid.trim();
            let gone = (0..50).any(|_| {
                std::thread::sleep(Duration::from_millis(20));
                !alive(pid)
            });
            assert!(gone, "grandchild {pid} still alive after the deadline");
        }

        #[test]
        fn a_process_left_holding_the_pipe_after_orq_exits_does_not_hold_the_call() {
            let d = tmp("orphan");
            let pidfile = d.join("orphan.pid");
            // orq prints its document and exits 0; a background sleep keeps stdout open.
            let l = orq(
                &d,
                &format!(
                    "printf '{{\"schema\":\"orq-status\",\"version\":1}}'\nsleep 30 & echo $! > '{}'\nexit 0",
                    pidfile.display()
                ),
            );
            let t = Instant::now();
            let o = run(
                &l,
                Sub::Status,
                &[],
                OsStr::new(SYS_PATH),
                Duration::from_secs(20),
                OUTPUT_CAP,
            );
            assert!(t.elapsed() < Duration::from_secs(5), "{:?}", t.elapsed());
            assert!(matches!(o, Outcome::Ok { .. }), "{o:?}");
            let pid = std::fs::read_to_string(&pidfile).unwrap();
            let pid = pid.trim();
            let gone = (0..50).any(|_| {
                std::thread::sleep(Duration::from_millis(20));
                !alive(pid)
            });
            assert!(gone, "the orphan {pid} still runs");
        }

        #[test]
        fn run_drains_a_large_stdout_and_stderr() {
            let d = tmp("large");
            // ~1 MB of stderr before the document: without concurrent reads the child blocks.
            let l = orq(
                &d,
                "i=0; while [ $i -lt 20000 ]; do echo 'noise on stderr ..............................' >&2; i=$((i+1)); done\nprintf '{\"schema\":\"orq-pending\",\"version\":1,\"entries\":[],\"count\":0,\"file\":\"/q\",\"new\":{\"x\":1}}'",
            );
            let o = run(
                &l,
                Sub::Pending,
                &[],
                OsStr::new(SYS_PATH),
                Duration::from_secs(20),
                OUTPUT_CAP,
            );
            assert!(matches!(o, Outcome::Ok { .. }), "{o:?}");
        }

        #[test]
        fn output_over_the_cap_is_its_own_outcome() {
            let d = tmp("cap");
            let l = orq(&d, "head -c 5000 /dev/zero");
            let o = run(
                &l,
                Sub::Status,
                &[],
                OsStr::new(SYS_PATH),
                Duration::from_secs(10),
                1000,
            );
            assert!(
                matches!(o, Outcome::TooLarge { limit_bytes: 1000 }),
                "{o:?}"
            );
        }

        #[test]
        fn run_reports_refusal_and_spawn_failure() {
            let d = tmp("refusal");
            let l = orq(
                &d,
                "printf 'orq refused: a\\nWhy: b\\nNext: c\\n' >&2; exit 1",
            );
            match run(
                &l,
                Sub::Status,
                &[],
                OsStr::new(SYS_PATH),
                Duration::from_secs(5),
                OUTPUT_CAP,
            ) {
                Outcome::Refused { refusal, .. } => assert_eq!(
                    refusal,
                    Some(Refusal {
                        what: "a".into(),
                        why: Some("b".into()),
                        next: Some("c".into())
                    })
                ),
                o => panic!("{o:?}"),
            }
            let o = run(
                &Launcher::Native(d.join("missing")),
                Sub::Status,
                &[],
                OsStr::new(SYS_PATH),
                Duration::from_secs(5),
                OUTPUT_CAP,
            );
            assert!(matches!(o, Outcome::SpawnFailed { .. }), "{o:?}");
        }

        #[test]
        fn run_passes_argv_without_a_shell() {
            let d = tmp("argv");
            // The fake orq echoes what it received.
            let l = orq(
                &d,
                "printf '{\"schema\":\"orq-status\",\"version\":1,\"a1\":\"%s\",\"a2\":\"%s\",\"a3\":\"%s\"}' \"$1\" \"$2\" \"$3\"",
            );
            let argv = build_argv(Sub::Status, Path::new("/tmp/a b;$(x)")).unwrap();
            match run(
                &l,
                Sub::Status,
                &argv,
                OsStr::new(SYS_PATH),
                Duration::from_secs(5),
                OUTPUT_CAP,
            ) {
                Outcome::Ok { doc, .. } => {
                    assert_eq!(doc["a1"], "status");
                    assert_eq!(doc["a2"], "/tmp/a b;$(x)");
                    assert_eq!(doc["a3"], "--json");
                }
                o => panic!("{o:?}"),
            }
        }
    }
}
