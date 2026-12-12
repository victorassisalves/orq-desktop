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
        let wsl = on_path("wsl.exe")
            .ok_or("wsl is set in config.json, but wsl.exe is not on the PATH")?;
        return Ok(Launcher::Wsl {
            wsl,
            orq: cfg.orq.clone().unwrap_or_else(|| "orq".into()),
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
        .ok_or_else(|| {
            format!(
                "{} is not on the PATH; set \"orq\" in config.json or ORQ_BIN",
                platform::ORQ_EXE
            )
        })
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
}
