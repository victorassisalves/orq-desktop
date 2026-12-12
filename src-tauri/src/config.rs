//! Where orq is, which queue to open, and the PATH the child gets.
//!
//! A macOS `.app` opened from Finder inherits only `/usr/bin:/bin:/usr/sbin:/sbin`, and orq runs
//! git, gh and shipcraft. So the child's PATH is built here: the config's `path_extra`, the
//! inherited PATH, `/etc/paths` and `/etc/paths.d` on Unix, and the usual folders.

use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::path::{Path, PathBuf};

use crate::orq::checked_path;
use crate::platform::{self, Launcher};

pub const DEFAULT_QUEUE: &str = "~/queues/queue.toml";
pub const CONFIG_FILE: &str = "config.json";
/// The PATH orq gets inside WSL after `path_extra`: a Linux login's usual folders. Folders under
/// the Linux home cannot be guessed from Windows; list them in `path_extra`.
pub const WSL_PATH: &str = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

/// The queue the app opens first: `queue` from config.json, else `~/queues/queue.toml`, except
/// under WSL, where `~` cannot be expanded and the queue must be given.
pub fn default_queue(cfg: &FileConfig) -> Option<String> {
    match &cfg.queue {
        Some(q) => Some(q.clone()),
        None if cfg.wsl => None,
        None => Some(DEFAULT_QUEUE.into()),
    }
}

/// orq's PATH inside WSL: the absolute `path_extra` folders, then `WSL_PATH`.
pub fn wsl_path(cfg: &FileConfig) -> String {
    let mut parts: Vec<&str> = cfg
        .path_extra
        .iter()
        .map(|p| p.trim())
        .filter(|p| p.starts_with('/') && !p.contains(':'))
        .collect();
    parts.push(WSL_PATH);
    parts.join(":")
}

/// `config.json` in the app's config folder. Every key is optional; unknown keys are ignored.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct FileConfig {
    /// Path of the orq binary (inside WSL when `wsl` is set).
    pub orq: Option<String>,
    /// The default queue file.
    pub queue: Option<String>,
    /// Folders put first on orq's PATH (for example shipcraft's).
    #[serde(default)]
    pub path_extra: Vec<String>,
    /// Windows before orq's native port (orq's ADR-011): run orq inside WSL with `wsl.exe -e`.
    #[serde(default)]
    pub wsl: bool,
}

impl FileConfig {
    pub fn read(dir: &Path) -> Result<FileConfig, String> {
        let p = dir.join(CONFIG_FILE);
        match std::fs::read_to_string(&p) {
            Ok(s) => serde_json::from_str(&s).map_err(|e| format!("{}: {e}", p.display())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(FileConfig::default()),
            Err(e) => Err(format!("{}: {e}", p.display())),
        }
    }
}

/// The child's PATH, without repeats, in order: path_extra, inherited, /etc/paths(.d), usual.
pub fn child_path(
    cfg: &FileConfig,
    inherited: Option<&std::ffi::OsStr>,
    etc_paths: &[String],
    home: Option<&Path>,
) -> OsString {
    let mut out: Vec<PathBuf> = Vec::new();
    let mut push = |p: PathBuf| {
        if !p.as_os_str().is_empty() && !out.contains(&p) {
            out.push(p);
        }
    };
    for p in &cfg.path_extra {
        if let Ok(p) = checked_path(p, home, false) {
            push(p);
        }
    }
    if let Some(inherited) = inherited {
        for p in platform::split_path(inherited) {
            push(p);
        }
    }
    for p in etc_paths {
        push(PathBuf::from(p));
    }
    if let Some(h) = home {
        for sub in [".cargo/bin", ".local/bin"] {
            push(h.join(sub));
        }
    }
    if cfg!(unix) {
        for p in [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/usr/bin",
            "/bin",
            "/usr/sbin",
            "/sbin",
        ] {
            push(PathBuf::from(p));
        }
    }
    platform::join_path(&out)
}

/// The lines of `/etc/paths` and of each file in `/etc/paths.d`, as macOS's `path_helper` reads
/// them. Empty where those files do not exist (Linux, Windows).
pub fn read_etc_paths() -> Vec<String> {
    let mut files = vec![PathBuf::from("/etc/paths")];
    if let Ok(rd) = std::fs::read_dir("/etc/paths.d") {
        let mut more: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
        more.sort();
        files.extend(more);
    }
    files
        .iter()
        .filter_map(|f| std::fs::read_to_string(f).ok())
        .flat_map(|s| {
            s.lines()
                .map(str::trim)
                .filter(|l| !l.is_empty() && !l.starts_with('#'))
                .map(String::from)
                .collect::<Vec<_>>()
        })
        .collect()
}

/// Finds how to start orq: with `wsl`, `wsl.exe` on the PATH and orq inside WSL; otherwise
/// `config.json`'s `orq`, then `ORQ_BIN`, then the first folder of the child's PATH holding it.
pub fn resolve_launcher(
    cfg: &FileConfig,
    env_bin: Option<&str>,
    child_path: &std::ffi::OsStr,
    home: Option<&Path>,
) -> Result<Launcher, String> {
    let on_path = |name: &str| {
        platform::split_path(child_path)
            .into_iter()
            .filter(|d| d.is_absolute())
            .map(|d| d.join(name))
            .find(|p| platform::is_executable(p))
    };
    if cfg.wsl {
        // The wsl.exe Windows ships (System32), else the PATH's.
        #[cfg(windows)]
        let shipped = platform::system_wsl();
        #[cfg(not(windows))]
        let shipped: Option<PathBuf> = None;
        let wsl = shipped
            .or_else(|| on_path("wsl.exe"))
            .ok_or("wsl is set in config.json, but wsl.exe is not in System32 nor on the PATH")?;
        let orq = cfg.orq.clone().unwrap_or_else(|| "orq".into());
        if !(orq == "orq" || (orq.starts_with('/') && !orq.contains('\0'))) {
            return Err(format!(
                "config.json (orq): under WSL give orq's Linux path from / (or just orq), not {orq}"
            ));
        }
        return Ok(Launcher::Wsl {
            wsl,
            orq,
            path: wsl_path(cfg),
        });
    }
    for (src, raw) in [
        ("config.json (orq)", cfg.orq.as_deref()),
        ("ORQ_BIN", env_bin),
    ] {
        if let Some(raw) = raw {
            let p = checked_path(raw, home, false).map_err(|e| format!("{src}: {e}"))?;
            return if platform::is_executable(&p) {
                Ok(Launcher::Native(p))
            } else {
                Err(format!(
                    "{src} names {}, which is not executable",
                    p.display()
                ))
            };
        }
    }
    on_path(platform::ORQ_EXE)
        .map(Launcher::Native)
        .ok_or_else(|| not_found_message(cfg!(windows)))
}

/// What to say when orq is not found. On Windows orq does not run natively yet (ADR-011), so
/// the message points at WSL first.
fn not_found_message(windows: bool) -> String {
    let base = format!(
        "{} is not on the PATH; set \"orq\" in config.json or ORQ_BIN",
        platform::ORQ_EXE
    );
    if windows {
        format!("{base}. orq runs on Windows through WSL for now: install it inside your WSL distribution and set \"wsl\": true in config.json")
    } else {
        base
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn child_path_orders_and_dedupes() {
        let cfg = FileConfig {
            path_extra: vec!["~/.local/shipcraft-2/bin".into(), "relative".into()],
            ..Default::default()
        };
        let p = child_path(
            &cfg,
            Some(std::ffi::OsStr::new("/usr/bin:/bin:/usr/bin")),
            &["/usr/local/bin".into()],
            Some(Path::new("/Users/v")),
        );
        let parts: Vec<PathBuf> = platform::split_path(&p);
        let s = |x: &str| PathBuf::from(x);
        assert_eq!(parts[0], s("/Users/v/.local/shipcraft-2/bin"));
        assert_eq!(parts[1], s("/usr/bin"));
        assert_eq!(parts[2], s("/bin"));
        assert_eq!(parts[3], s("/usr/local/bin"));
        assert!(parts.contains(&s("/Users/v/.cargo/bin")));
        assert!(parts.contains(&s("/opt/homebrew/bin")));
        assert!(!parts.contains(&s("relative")));
        let mut d = parts.clone();
        d.sort();
        d.dedup();
        assert_eq!(d.len(), parts.len(), "no repeats: {p:?}");
    }

    #[test]
    fn config_ignores_unknown_keys_and_defaults_missing_ones() {
        let c: FileConfig =
            serde_json::from_str(r#"{"queue":"~/q.toml","new_key":{"a":1}}"#).unwrap();
        assert_eq!(c.queue.as_deref(), Some("~/q.toml"));
        assert_eq!(c.orq, None);
        assert!(c.path_extra.is_empty());
        assert!(!c.wsl);
    }

    #[cfg(unix)]
    #[test]
    fn resolve_prefers_config_then_env_then_path() {
        use std::os::unix::fs::PermissionsExt;
        let d = std::env::temp_dir().join(format!("orq-desktop-resolve-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let bin = d.join("orq");
        std::fs::write(&bin, "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = OsString::from(format!("/missing:{}", d.display()));
        let none = FileConfig::default();
        assert_eq!(
            resolve_launcher(&none, None, &path, None).unwrap(),
            Launcher::Native(bin.clone())
        );
        assert!(resolve_launcher(&none, None, std::ffi::OsStr::new("/missing"), None).is_err());
        assert!(resolve_launcher(&none, Some("/missing/orq"), &path, None).is_err());
        let cfg = FileConfig {
            orq: Some(bin.to_string_lossy().into()),
            ..Default::default()
        };
        assert_eq!(
            resolve_launcher(&cfg, Some("/x"), std::ffi::OsStr::new(""), None).unwrap(),
            Launcher::Native(bin)
        );
        let wsl = FileConfig {
            wsl: true,
            ..Default::default()
        };
        assert!(resolve_launcher(&wsl, None, &path, None)
            .unwrap_err()
            .contains("wsl.exe"));
    }

    /// A Windows home, on every OS: nothing here may lean on a Unix home.
    fn windows_home() -> PathBuf {
        PathBuf::from("C:\\Users\\me")
    }

    #[test]
    fn under_wsl_tilde_is_refused_with_the_linux_path_to_give() {
        let e = checked_path("~/queues/queue.toml", Some(&windows_home()), true).unwrap_err();
        assert!(e.contains("/home/<you>/queues/queue.toml"), "{e}");
        assert!(checked_path("/home/me/q.toml", Some(&windows_home()), true).is_ok());
        assert!(checked_path("C:\\q.toml", Some(&windows_home()), true).is_err());
    }

    #[test]
    fn under_wsl_there_is_no_default_queue_and_the_path_goes_to_linux() {
        let cfg = FileConfig {
            wsl: true,
            path_extra: vec![
                "/home/me/.cargo/bin".into(),
                "~/x".into(),
                "C:\\tools".into(),
            ],
            ..Default::default()
        };
        assert_eq!(default_queue(&cfg), None);
        assert_eq!(wsl_path(&cfg), format!("/home/me/.cargo/bin:{WSL_PATH}"));
        assert_eq!(
            default_queue(&FileConfig::default()).as_deref(),
            Some(DEFAULT_QUEUE)
        );
    }

    #[test]
    fn a_missing_orq_on_windows_points_at_wsl() {
        assert!(not_found_message(true).contains("\"wsl\": true"));
        assert!(!not_found_message(false).contains("WSL"));
    }

    #[cfg(unix)]
    #[test]
    fn under_wsl_the_launcher_runs_env_with_the_linux_path_and_refuses_a_windows_orq() {
        use std::os::unix::fs::PermissionsExt;
        let d = std::env::temp_dir().join(format!("orq-desktop-wsl-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let wsl = d.join("wsl.exe");
        std::fs::write(&wsl, "").unwrap();
        std::fs::set_permissions(&wsl, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut cfg = FileConfig {
            wsl: true,
            orq: Some("/home/me/.cargo/bin/orq".into()),
            ..Default::default()
        };
        let path = d.as_os_str();
        let l = resolve_launcher(&cfg, None, path, Some(&windows_home())).unwrap();
        assert_eq!(
            l.prefix(std::time::Duration::from_secs(90)),
            [
                "-e".to_string(),
                "env".into(),
                format!("PATH={WSL_PATH}"),
                "timeout".into(),
                "-k".into(),
                "2".into(),
                "89".into(),
                "/home/me/.cargo/bin/orq".into()
            ]
        );
        cfg.orq = Some("~/.cargo/bin/orq".into());
        assert!(resolve_launcher(&cfg, None, path, Some(&windows_home())).is_err());
        std::fs::remove_dir_all(&d).unwrap();
    }
}
