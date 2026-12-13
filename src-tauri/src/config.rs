//! Where orq is, which queue to open, and the PATH the child gets.
//!
//! The back end is named shipmaster from its item 123 on (ADR-016), with no `orq` alias, so
//! the app looks for both, shipmaster first (see [`resolve_launcher`]).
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
    /// Path of the shipmaster binary (inside WSL when `wsl` is set). Read before `orq`.
    pub shipmaster: Option<String>,
    /// Path of the orq binary (inside WSL when `wsl` is set): the key before the rename,
    /// still read. A shipmaster path here works too.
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

/// The script the WSL lookup runs inside the distribution, under the same `env PATH=` as the
/// calls: the only shell the app ever starts, and a constant (nothing of the person's is in it).
pub const WSL_LOOKUP: &str = "command -v shipmaster || command -v orq";
/// Seconds the WSL lookup may take; the first `wsl.exe` of a session can boot the distribution.
pub const WSL_LOOKUP_SECS: u64 = 20;

/// `wsl.exe`'s arguments for the lookup: `env`, the Linux `timeout` and `sh -c` [`WSL_LOOKUP`].
pub fn wsl_lookup_args(path: &str) -> Vec<String> {
    let secs = WSL_LOOKUP_SECS
        .saturating_sub(platform::WSL_MARGIN_SECS)
        .max(1);
    [
        "-e",
        "env",
        &format!("PATH={path}"),
        "timeout",
        "-k",
        "2",
        &secs.to_string(),
        "sh",
        "-c",
        WSL_LOOKUP,
    ]
    .iter()
    .map(|s| s.to_string())
    .collect()
}

/// What the WSL lookup printed, checked as a path in config.json is: one line, a Linux path
/// from `/`, no NUL. Anything else (nothing found prints nothing) is an error.
pub fn parse_wsl_lookup(stdout: &[u8], path: &str) -> Result<String, String> {
    let s = String::from_utf8_lossy(stdout);
    let lines: Vec<&str> = s.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    match lines.as_slice() {
        [one] if one.starts_with('/') && !one.contains('\0') => Ok((*one).to_string()),
        [] => Err(format!(
            "neither shipmaster nor orq is on the PATH inside WSL ({path}); set \"shipmaster\" in config.json to its Linux path"
        )),
        _ => Err(format!(
            "the lookup inside WSL printed {:?}, not one Linux path",
            s.chars().take(200).collect::<String>()
        )),
    }
}

/// The WSL lookup as a parameter: `wsl.exe` and the calls' Linux PATH in, the path found out.
pub type WslLookup<'a> = dyn FnMut(&Path, &str) -> Result<String, String> + 'a;

/// `SHIPMASTER_BIN` and `ORQ_BIN`, the environment's overrides, read once per context.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct EnvBins {
    pub shipmaster: Option<String>,
    pub orq: Option<String>,
}

/// Finds how to start the back end. With `wsl`: `wsl.exe` (System32's, else the PATH's) and,
/// inside WSL, config.json's `shipmaster`, then `orq` (a Linux path from `/`, or the bare
/// name), else what `wsl_lookup` finds ([`WSL_LOOKUP`]). Otherwise, in this order: config.json's
/// `shipmaster`, its `orq`, `SHIPMASTER_BIN`, `ORQ_BIN`, then `shipmaster` on the child's PATH,
/// then `orq` on it. The first one set decides: a set one that is not an executable file is an
/// error, never a reason to try the next (a typo must not run another binary).
pub fn resolve_launcher(
    cfg: &FileConfig,
    env: &EnvBins,
    child_path: &std::ffi::OsStr,
    home: Option<&Path>,
    wsl_lookup: &mut WslLookup,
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
        let path = wsl_path(cfg);
        let given = [
            ("shipmaster", cfg.shipmaster.as_deref()),
            ("orq", cfg.orq.as_deref()),
        ]
        .into_iter()
        .find_map(|(key, v)| v.map(|v| (key, v.to_string())));
        let orq = match given {
            Some((key, b)) => {
                if !(platform::BIN_NAMES.contains(&b.as_str())
                    || (b.starts_with('/') && !b.contains('\0')))
                {
                    return Err(format!(
                        "config.json ({key}): under WSL give the Linux path from / (or just shipmaster or orq), not {b}"
                    ));
                }
                b
            }
            None => wsl_lookup(&wsl, &path)?,
        };
        return Ok(Launcher::Wsl { wsl, orq, path });
    }
    for (src, raw) in [
        ("config.json (shipmaster)", cfg.shipmaster.as_deref()),
        ("config.json (orq)", cfg.orq.as_deref()),
        ("SHIPMASTER_BIN", env.shipmaster.as_deref()),
        ("ORQ_BIN", env.orq.as_deref()),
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
    on_path(platform::SHIPMASTER_EXE)
        .or_else(|| on_path(platform::ORQ_EXE))
        .map(Launcher::Native)
        .ok_or_else(not_found_message)
}

/// What to say when orq is not found. On Windows orq does not run natively yet (ADR-011), so
/// the message points at WSL first.
fn not_found_message() -> String {
    // On Windows the front adds, in the person's language, that orq runs through WSL for now
    // (setup.no_orq_wsl_hint, shown when app_info's platform is windows).
    format!(
        "neither {} nor {} is on the PATH; set \"shipmaster\" in config.json or SHIPMASTER_BIN",
        platform::SHIPMASTER_EXE,
        platform::ORQ_EXE
    )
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

    /// A lookup that must not run (no WSL in these cases).
    #[cfg(unix)]
    fn no_lookup(_: &Path, _: &str) -> Result<String, String> {
        panic!("the WSL lookup ran")
    }

    #[cfg(unix)]
    fn exe(d: &Path, name: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        std::fs::create_dir_all(d).unwrap();
        let p = d.join(name);
        std::fs::write(&p, "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
        p
    }

    #[cfg(unix)]
    #[test]
    fn resolve_order_shipmaster_key_orq_key_shipmaster_bin_orq_bin_then_path() {
        let d = std::env::temp_dir().join(format!("orq-desktop-resolve-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let ship = exe(&d.join("a"), "shipmaster");
        let orq = exe(&d.join("b"), "orq");
        let s = |p: &PathBuf| Some(p.to_string_lossy().into_owned());
        let none = FileConfig::default();
        let no_env = EnvBins::default();
        let r = |cfg: &FileConfig, env: &EnvBins, path: &str| {
            resolve_launcher(cfg, env, std::ffi::OsStr::new(path), None, &mut no_lookup)
        };
        // PATH: shipmaster anywhere on it beats orq earlier on it.
        let both = format!(
            "/missing:{}:{}",
            d.join("b").display(),
            d.join("a").display()
        );
        assert_eq!(
            r(&none, &no_env, &both).unwrap(),
            Launcher::Native(ship.clone())
        );
        let only_orq = format!("/missing:{}", d.join("b").display());
        assert_eq!(
            r(&none, &no_env, &only_orq).unwrap(),
            Launcher::Native(orq.clone())
        );
        let e = r(&none, &no_env, "/missing").unwrap_err();
        assert!(e.contains("shipmaster") && e.contains("orq"), "{e}");
        // ORQ_BIN, then SHIPMASTER_BIN over it, both over the PATH.
        let env_orq = EnvBins {
            orq: s(&orq),
            ..Default::default()
        };
        assert_eq!(
            r(&none, &env_orq, &both).unwrap(),
            Launcher::Native(orq.clone())
        );
        let env_both = EnvBins {
            shipmaster: s(&ship),
            orq: s(&orq),
        };
        assert_eq!(
            r(&none, &env_both, "").unwrap(),
            Launcher::Native(ship.clone())
        );
        // config.json's orq over both variables, its shipmaster over its orq.
        let cfg_orq = FileConfig {
            orq: s(&orq),
            ..Default::default()
        };
        assert_eq!(
            r(&cfg_orq, &env_both, "").unwrap(),
            Launcher::Native(orq.clone())
        );
        let cfg_both = FileConfig {
            shipmaster: s(&ship),
            orq: s(&orq),
            ..Default::default()
        };
        assert_eq!(
            r(&cfg_both, &env_both, "").unwrap(),
            Launcher::Native(ship.clone())
        );
        // A set one that is not executable is an error, never a step to the next.
        let typo = EnvBins {
            shipmaster: Some("/missing/shipmaster".into()),
            orq: s(&orq),
        };
        let e = r(&none, &typo, &both).unwrap_err();
        assert!(e.starts_with("SHIPMASTER_BIN"), "{e}");
        let bad_key = FileConfig {
            shipmaster: Some("/missing/x".into()),
            ..Default::default()
        };
        assert!(r(&bad_key, &env_both, &both)
            .unwrap_err()
            .starts_with("config.json (shipmaster)"));
        assert!(r(
            &FileConfig {
                wsl: true,
                ..Default::default()
            },
            &no_env,
            &both
        )
        .unwrap_err()
        .contains("wsl.exe"));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn the_old_config_without_shipmaster_still_reads() {
        let c: FileConfig = serde_json::from_str(r#"{"orq":"/x/orq"}"#).unwrap();
        assert_eq!((c.shipmaster, c.orq.as_deref()), (None, Some("/x/orq")));
    }

    #[test]
    fn the_wsl_lookup_runs_one_constant_script_under_the_calls_path() {
        let a = wsl_lookup_args("/home/me/bin:/usr/bin");
        assert_eq!(
            a,
            [
                "-e",
                "env",
                "PATH=/home/me/bin:/usr/bin",
                "timeout",
                "-k",
                "2",
                "16",
                "sh",
                "-c",
                "command -v shipmaster || command -v orq"
            ]
        );
    }

    #[test]
    fn the_wsl_lookup_output_must_be_one_linux_path() {
        let p = "/usr/bin";
        assert_eq!(
            parse_wsl_lookup(b"/home/me/.cargo/bin/shipmaster\n", p).unwrap(),
            "/home/me/.cargo/bin/shipmaster"
        );
        assert_eq!(
            parse_wsl_lookup(b"/usr/local/bin/orq\r\n", p).unwrap(),
            "/usr/local/bin/orq"
        );
        let none = parse_wsl_lookup(b"", p).unwrap_err();
        assert!(
            none.contains("neither shipmaster nor orq") && none.contains(p),
            "{none}"
        );
        for bad in [
            &b"shipmaster\n"[..],
            b"/a\n/b\n",
            b"/a\0b\n",
            b"alias orq='x'\n",
        ] {
            assert!(parse_wsl_lookup(bad, p).is_err(), "{bad:?}");
        }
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
    fn the_missing_orq_line_leaves_the_wsl_hint_to_the_front() {
        // The WSL hint is the front's, translated: never in this English line.
        assert!(!not_found_message().contains("WSL"));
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
        let l = resolve_launcher(
            &cfg,
            &EnvBins::default(),
            path,
            Some(&windows_home()),
            &mut no_lookup,
        )
        .unwrap();
        assert_eq!(
            l.prefix(std::time::Duration::from_secs(90)),
            [
                "-e".to_string(),
                "env".into(),
                format!("PATH={WSL_PATH}"),
                "timeout".into(),
                "-k".into(),
                "2".into(),
                "86".into(),
                "/home/me/.cargo/bin/orq".into()
            ]
        );
        cfg.orq = Some("~/.cargo/bin/orq".into());
        let r = |cfg: &FileConfig,
                 lookup: &mut dyn FnMut(&Path, &str) -> Result<String, String>| {
            resolve_launcher(
                cfg,
                &EnvBins::default(),
                path,
                Some(&windows_home()),
                lookup,
            )
        };
        assert!(r(&cfg, &mut no_lookup).is_err());
        // A bare shipmaster is taken as given; config's shipmaster beats its orq.
        cfg.shipmaster = Some("shipmaster".into());
        let l = r(&cfg, &mut no_lookup).unwrap();
        assert_eq!(
            l.prefix(std::time::Duration::from_secs(90))[7],
            "shipmaster"
        );
        assert_eq!(l.bin_name(), Some("shipmaster"));
        // Nothing given: the lookup decides, under the calls' PATH, and an error stays an error.
        let mut asked = Vec::new();
        let none = FileConfig {
            wsl: true,
            ..Default::default()
        };
        let l = r(&none, &mut |_, p| {
            asked.push(p.to_string());
            Ok("/home/me/.cargo/bin/orq".into())
        })
        .unwrap();
        assert_eq!(
            l.prefix(std::time::Duration::from_secs(90))[7],
            "/home/me/.cargo/bin/orq"
        );
        assert_eq!(asked, [WSL_PATH]);
        assert_eq!(
            r(&none, &mut |_, _| Err("nope".into())).unwrap_err(),
            "nope"
        );
        std::fs::remove_dir_all(&d).unwrap();
    }
}
