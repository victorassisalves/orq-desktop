//! Everything that depends on the system lives here, behind `cfg(unix)` and `cfg(windows)`, as
//! ADR-011 of orq asks: the child's process group and how to stop it, the "is executable" test, the
//! binary name and the launcher (native, or `wsl.exe` on Windows while orq does not run natively).

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::Duration;

/// The name of the orq binary on this system.
pub const ORQ_EXE: &str = if cfg!(windows) { "orq.exe" } else { "orq" };

/// Joins folders into a system PATH (`:` on Unix, `;` on Windows). Folders containing the separator are
/// refused by `join_paths`; those are left out.
pub fn join_path(dirs: &[PathBuf]) -> OsString {
    let ok: Vec<&PathBuf> = dirs
        .iter()
        .filter(|d| std::env::join_paths([d.as_os_str()]).is_ok())
        .collect();
    std::env::join_paths(ok).unwrap_or_default()
}

/// Splits a system PATH into folders.
pub fn split_path(path: &std::ffi::OsStr) -> Vec<PathBuf> {
    std::env::split_paths(path).collect()
}

/// A program is executable: on Unix, by its mode bits; on Windows, by existing with an
/// executable extension.
pub fn is_executable(p: &Path) -> bool {
    let Ok(m) = std::fs::metadata(p) else {
        return false;
    };
    if !m.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        m.permissions().mode() & 0o111 != 0
    }
    #[cfg(windows)]
    {
        p.extension()
            .and_then(|e| e.to_str())
            .map(|e| ["exe", "cmd", "bat", "com"].contains(&e.to_ascii_lowercase().as_str()))
            .unwrap_or(false)
    }
}

/// Puts the child in its own process group, so the deadline stops orq and everything it
/// started (git, gh, shipcraft).
pub fn own_group(cmd: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW);
    }
}

/// Sends `sig` to the process group led by `pid` with `killpg`, no external binary. A failure
/// other than "no such group" (the group is already gone) is logged.
#[cfg(unix)]
fn signal_group(pid: u32, sig: libc::c_int) {
    let Ok(pgid) = libc::pid_t::try_from(pid) else {
        return;
    };
    // SAFETY: killpg takes plain integers and touches no memory of ours.
    if unsafe { libc::killpg(pgid, sig) } != 0 {
        let e = std::io::Error::last_os_error();
        if e.raw_os_error() != Some(libc::ESRCH) {
            crate::applog::line(&format!(
                "stopping process group {pid} with signal {sig} failed: {e}"
            ));
        }
    }
}

/// Stops the child and its group: on Unix, SIGTERM to the group, a short grace, then SIGKILL;
/// on Windows, `taskkill /T /F` on the tree. Always reaps the child so no zombie is left.
pub fn stop_group(child: &mut Child, grace: Duration) {
    let pid = child.id();
    #[cfg(unix)]
    {
        signal_group(pid, libc::SIGTERM);
        let deadline = std::time::Instant::now() + grace;
        while std::time::Instant::now() < deadline {
            if matches!(child.try_wait(), Ok(Some(_))) {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        // The whole group, even when the leader already exited and a grandchild holds the pipe.
        signal_group(pid, libc::SIGKILL);
    }
    #[cfg(windows)]
    {
        let _ = grace;
        taskkill(pid);
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// After orq exited (and was reaped), stops what it left in its group. Under WSL this reaches
/// only `wsl.exe`'s tree on the Windows side, not processes inside the distribution (see
/// ARCHITECTURE.md).
pub fn stop_orphans(pid: u32) {
    #[cfg(unix)]
    {
        signal_group(pid, libc::SIGTERM);
        std::thread::sleep(Duration::from_millis(100));
        signal_group(pid, libc::SIGKILL);
    }
    #[cfg(windows)]
    taskkill(pid);
}

#[cfg(windows)]
fn taskkill(pid: u32) {
    match Command::new("taskkill")
        .args(["/T", "/F", "/PID", &pid.to_string()])
        .output()
    {
        Ok(o) if o.status.success() || o.status.code() == Some(128) => {}
        Ok(o) => crate::applog::line(&format!(
            "taskkill {pid} failed: {}",
            String::from_utf8_lossy(&o.stderr).trim()
        )),
        Err(e) => crate::applog::line(&format!("taskkill {pid} could not start: {e}")),
    }
}

/// How to launch orq. `Native` runs the binary. `Wsl` (Windows before the native port, ADR-011)
/// runs `wsl.exe -e <orq> …`, and the paths passed to orq are WSL paths.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Launcher {
    Native(PathBuf),
    /// `path` is the PATH orq gets inside the distribution, set with `env` (no shell runs).
    Wsl {
        wsl: PathBuf,
        orq: String,
        path: String,
    },
}

impl Launcher {
    pub fn program(&self) -> &Path {
        match self {
            Launcher::Native(p) => p,
            Launcher::Wsl { wsl, .. } => wsl,
        }
    }
    /// Arguments before orq's own.
    pub fn prefix(&self) -> Vec<String> {
        match self {
            Launcher::Native(_) => vec![],
            Launcher::Wsl { orq, path, .. } => {
                vec![
                    "-e".into(),
                    "env".into(),
                    format!("PATH={path}"),
                    orq.clone(),
                ]
            }
        }
    }
    /// Under WSL, paths are Linux paths: absolute from `/`.
    pub fn wants_unix_paths(&self) -> bool {
        matches!(self, Launcher::Wsl { .. })
    }
    pub fn describe(&self) -> String {
        match self {
            Launcher::Native(p) => p.display().to_string(),
            Launcher::Wsl { wsl, orq, .. } => format!("{} -e {orq}", wsl.display()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_round_trips_through_the_system_separator() {
        let dirs = vec![PathBuf::from("/a/b"), PathBuf::from("/c")];
        let joined = join_path(&dirs);
        assert_eq!(split_path(&joined), dirs);
    }

    #[test]
    fn wsl_launcher_prefixes_the_orq_inside_wsl() {
        let l = Launcher::Wsl {
            wsl: PathBuf::from("wsl.exe"),
            orq: "orq".into(),
            path: "/usr/bin:/bin".into(),
        };
        assert_eq!(l.prefix(), ["-e", "env", "PATH=/usr/bin:/bin", "orq"]);
        assert!(l.wants_unix_paths());
        assert!(!Launcher::Native(PathBuf::from("/x/orq")).wants_unix_paths());
    }
}
