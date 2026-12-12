//! The app's own log: one line per orq call and per startup problem, in English (orq's ADR-008).
//! It goes to stderr and, once `init` names a folder, to `orq-desktop.log` there (the app's log
//! folder, e.g. `~/Library/Logs/<identifier>` on macOS). Past 1 MiB the file moves to `.1`.

use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const FILE: &str = "orq-desktop.log";
const MAX_BYTES: u64 = 1024 * 1024;

static TARGET: OnceLock<Mutex<PathBuf>> = OnceLock::new();

/// Starts writing to `dir/orq-desktop.log`. Logging never fails the app: a folder that cannot
/// be made leaves the log on stderr only.
pub fn init(dir: &Path) {
    if std::fs::create_dir_all(dir).is_ok() {
        let _ = TARGET.set(Mutex::new(dir.join(FILE)));
    }
}

/// Where the log file is, once `init` ran.
pub fn file() -> Option<PathBuf> {
    TARGET.get().and_then(|m| m.lock().ok().map(|p| p.clone()))
}

/// Writes one line, prefixed with the Unix time in seconds.
pub fn line(msg: &str) {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let text = format!("{secs} orq-desktop: {msg}");
    // Never eprintln!: it panics when stderr is closed (an app started from a Finder has none).
    let _ = writeln!(std::io::stderr(), "{text}");
    if let Some(m) = TARGET.get() {
        if let Ok(path) = m.lock() {
            append(&path, &text);
        }
    }
}

fn append(path: &Path, text: &str) {
    if std::fs::metadata(path)
        .map(|m| m.len() > MAX_BYTES)
        .unwrap_or(false)
    {
        let _ = std::fs::rename(path, path.with_extension("log.1"));
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{text}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn append_writes_lines_and_rotates_past_the_limit() {
        let dir = std::env::temp_dir().join(format!("orq-desktop-log-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(FILE);
        append(&path, "one");
        append(&path, "two");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "one\ntwo\n");
        std::fs::write(&path, vec![b'x'; (MAX_BYTES + 1) as usize]).unwrap();
        append(&path, "three");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "three\n");
        assert!(path.with_extension("log.1").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
