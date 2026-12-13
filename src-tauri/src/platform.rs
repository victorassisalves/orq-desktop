//! Everything that depends on the system lives here, behind `cfg(unix)` and `cfg(windows)`, as
//! ADR-011 of orq asks: the child's process group and how to stop it, the "is executable" test, the
//! binary name and the launcher (native, or `wsl.exe` on Windows while orq does not run natively).

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::Duration;

/// The name of the orq binary on this system.
pub const ORQ_EXE: &str = if cfg!(windows) { "orq.exe" } else { "orq" };
/// The back end's name from its item 123 on (ADR-016): looked up before `orq`.
pub const SHIPMASTER_EXE: &str = if cfg!(windows) {
    "shipmaster.exe"
} else {
    "shipmaster"
};
/// The two names the back end has had, newest first. `bin_name` reports one of these or nothing.
pub const BIN_NAMES: [&str; 2] = ["shipmaster", "orq"];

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
/// other than "no such group" (the group is already gone) is logged. Only called while the
/// leader is not reaped yet (see [`Group`]), so the pgid cannot belong to anyone else.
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

/// How long the group gets between SIGTERM and SIGKILL.
#[cfg(unix)]
const TERM_GRACE: Duration = Duration::from_millis(300);

/// orq and everything it starts, as one unit the app can stop.
///
/// On Unix that is orq's process group. The leader is not reaped (`waitid` with `WNOWAIT`)
/// until the group has been signalled and [`Group::reap`] runs: while it is a zombie its pid,
/// and so the pgid, cannot be reused, so `killpg` never reaches a stranger's group. A process
/// that left the group (`setsid`) is out of reach; the caller copes with its pipes.
///
/// On Windows it is a Job Object with kill-on-close: stopping terminates every process in the
/// job, wherever it is in the tree. A process orq starts in the instant before it joins the job
/// is not in it: creating orq suspended and resuming it once in the job would close that gap,
/// but `std::process` gives no handle to the main thread to resume, so the app does not.
pub struct Group {
    child: Child,
    #[cfg(windows)]
    job: Option<job::Job>,
}

impl Group {
    /// Starts `cmd` in its own group (see [`own_group`]).
    pub fn spawn(cmd: &mut Command) -> std::io::Result<Group> {
        own_group(cmd);
        let child = cmd.spawn()?;
        #[cfg(windows)]
        {
            let job = job::Job::new().and_then(|j| j.assign(&child).map(|()| j));
            if let Err(e) = &job {
                crate::applog::line(&format!("job object for orq failed: {e}"));
            }
            Ok(Group {
                child,
                job: job.ok(),
            })
        }
        #[cfg(unix)]
        Ok(Group { child })
    }

    pub fn child(&mut self) -> &mut Child {
        &mut self.child
    }

    /// Whether the leader has exited, without reaping it on Unix.
    pub fn exited(&mut self) -> std::io::Result<bool> {
        #[cfg(unix)]
        {
            let pid = libc::id_t::from(self.child.id());
            // SAFETY: an all-zero siginfo_t is valid; waitid only writes into it.
            let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
            // SAFETY: plain integers and a pointer to our own siginfo_t.
            let r = unsafe {
                libc::waitid(
                    libc::P_PID,
                    pid,
                    &mut info,
                    libc::WEXITED | libc::WNOWAIT | libc::WNOHANG,
                )
            };
            if r != 0 {
                return Err(std::io::Error::last_os_error());
            }
            // With WNOHANG and nothing to report, waitid leaves the struct zeroed.
            Ok(info.si_signo != 0)
        }
        #[cfg(windows)]
        {
            self.child.try_wait().map(|s| s.is_some())
        }
    }

    /// Stops the whole group: on Unix SIGTERM, a short grace, then SIGKILL, the leader still
    /// unreaped; on Windows the job is terminated.
    pub fn stop(&mut self) {
        #[cfg(unix)]
        {
            let pid = self.child.id();
            signal_group(pid, libc::SIGTERM);
            std::thread::sleep(TERM_GRACE);
            signal_group(pid, libc::SIGKILL);
        }
        #[cfg(windows)]
        {
            match &self.job {
                Some(job) => job.terminate(),
                None => {
                    let _ = self.child.kill();
                }
            }
        }
    }

    /// Reaps the leader and gives its exit status. Call [`Group::stop`] first when the group
    /// may still be running.
    pub fn reap(mut self) -> Option<std::process::ExitStatus> {
        self.child.wait().ok()
    }
}

#[cfg(windows)]
mod job {
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    /// A Job Object that kills its processes when the app closes its handle.
    pub struct Job(HANDLE);

    impl Job {
        pub fn new() -> std::io::Result<Job> {
            // SAFETY: null attributes and name are allowed; the handle is owned by Job.
            let h = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
            if h.is_null() {
                return Err(std::io::Error::last_os_error());
            }
            let job = Job(h);
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            // SAFETY: the pointer and size describe `info`, which outlives the call.
            let ok = unsafe {
                SetInformationJobObject(
                    job.0,
                    JobObjectExtendedLimitInformation,
                    (&raw const info).cast(),
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                )
            };
            if ok == 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(job)
        }

        pub fn assign(&self, child: &Child) -> std::io::Result<()> {
            // SAFETY: both handles are valid for the duration of the call.
            let ok = unsafe { AssignProcessToJobObject(self.0, child.as_raw_handle() as HANDLE) };
            if ok == 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        }

        /// How many processes are in the job now (tests).
        #[cfg(test)]
        pub fn active(&self) -> u32 {
            use windows_sys::Win32::System::JobObjects::{
                JobObjectBasicAccountingInformation, QueryInformationJobObject,
                JOBOBJECT_BASIC_ACCOUNTING_INFORMATION,
            };
            let mut info = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
            // SAFETY: the pointer and size describe `info`, which outlives the call.
            let ok = unsafe {
                QueryInformationJobObject(
                    self.0,
                    JobObjectBasicAccountingInformation,
                    (&raw mut info).cast(),
                    std::mem::size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,
                    std::ptr::null_mut(),
                )
            };
            if ok == 0 {
                return u32::MAX;
            }
            info.ActiveProcesses
        }

        pub fn terminate(&self) {
            // SAFETY: the handle is ours and open.
            if unsafe { TerminateJobObject(self.0, 1) } == 0 {
                crate::applog::line(&format!(
                    "terminating orq's job failed: {}",
                    std::io::Error::last_os_error()
                ));
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            // SAFETY: the handle is ours; closing it kills what is left in the job.
            unsafe { CloseHandle(self.0) };
        }
    }
}

/// `wsl.exe` in System32, the one Windows ships, not whatever is first on the PATH.
#[cfg(windows)]
pub fn system_wsl() -> Option<PathBuf> {
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    let p = PathBuf::from(root).join("System32").join("wsl.exe");
    p.is_file().then_some(p)
}

/// How to launch orq. `Native` runs the binary. `Wsl` (Windows before the native port, ADR-011)
/// runs `wsl.exe -e env PATH=… timeout -k 2 <secs> <orq> …`, and the paths passed to orq are
/// WSL paths. The Linux `timeout` gives the deadline inside the distribution, where the app's
/// own stop (which reaches `wsl.exe` on the Windows side) does not go; orq comes after
/// `timeout`, so a `=` in its path is never read as an assignment by `env`.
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

/// Seconds the Linux `timeout` under WSL starts before the app's deadline: its own `-k 2`
/// grace, plus 2 s, so orq is gone before the app gives the call slot back.
pub const WSL_MARGIN_SECS: u64 = 4;

impl Launcher {
    pub fn program(&self) -> &Path {
        match self {
            Launcher::Native(p) => p,
            Launcher::Wsl { wsl, .. } => wsl,
        }
    }
    /// Arguments before orq's own; `deadline` is the call's. Under WSL the Linux `timeout`
    /// ends orq, its `-k 2` grace included, before the app's own deadline: TERM at
    /// `deadline - 4` s, KILL 2 s later, so orq is gone 2 s before the app stops `wsl.exe`
    /// (which may not reach the Linux process) and frees the call slot. The write never
    /// outlives the slot.
    pub fn prefix(&self, deadline: Duration) -> Vec<String> {
        match self {
            Launcher::Native(_) => vec![],
            Launcher::Wsl { orq, path, .. } => {
                let secs = deadline.as_secs().saturating_sub(WSL_MARGIN_SECS).max(1);
                vec![
                    "-e".into(),
                    "env".into(),
                    format!("PATH={path}"),
                    "timeout".into(),
                    "-k".into(),
                    "2".into(),
                    secs.to_string(),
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
    /// Which back end this runs, `shipmaster` or `orq`, by the file's own name (without
    /// `.exe`); `None` for a file named otherwise. Never by which setting found it: the old
    /// `"orq"` key or `ORQ_BIN` may name a shipmaster.
    pub fn bin_name(&self) -> Option<&'static str> {
        let stem = match self {
            Launcher::Native(p) => p.file_stem().and_then(|s| s.to_str()),
            Launcher::Wsl { orq, .. } => orq.rsplit('/').next(),
        }?;
        BIN_NAMES.into_iter().find(|n| *n == stem)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Windows: a grandchild started by orq is in orq's job, and stopping the group ends it.
    #[cfg(windows)]
    #[test]
    fn the_job_object_ends_a_grandchild_when_the_group_stops() {
        let system = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        let cmd_exe = PathBuf::from(system).join("System32").join("cmd.exe");
        let mut cmd = Command::new(cmd_exe);
        cmd.args([
            "/C",
            "start /B ping -n 30 127.0.0.1 >NUL & ping -n 30 127.0.0.1 >NUL",
        ]);
        let mut g = Group::spawn(&mut cmd).unwrap();
        let job_active = |g: &Group| g.job.as_ref().map_or(0, |j| j.active());
        let started = (0..50).any(|_| {
            std::thread::sleep(Duration::from_millis(100));
            job_active(&g) >= 3
        });
        assert!(started, "cmd and its two pings are in the job");
        g.stop();
        let gone = (0..50).any(|_| {
            std::thread::sleep(Duration::from_millis(100));
            job_active(&g) == 0
        });
        assert!(gone, "{} processes left in the job", job_active(&g));
        let _ = g.reap();
    }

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
        assert_eq!(
            l.prefix(Duration::from_secs(60)),
            [
                "-e",
                "env",
                "PATH=/usr/bin:/bin",
                "timeout",
                "-k",
                "2",
                "56",
                "orq"
            ]
        );
        assert_eq!(
            l.prefix(Duration::from_millis(500))[6],
            "1",
            "never 0: timeout 0 means none"
        );
        assert!(l.wants_unix_paths());
        assert!(!Launcher::Native(PathBuf::from("/x/orq")).wants_unix_paths());
    }

    #[test]
    fn bin_name_is_the_file_name_when_it_is_one_of_the_two() {
        let n = |p: &str| Launcher::Native(PathBuf::from(p)).bin_name();
        assert_eq!(n("/usr/local/bin/shipmaster"), Some("shipmaster"));
        assert_eq!(n("/Users/v/.cargo/bin/orq"), Some("orq"));
        assert_eq!(n("C:/tools/shipmaster.exe"), Some("shipmaster"));
        assert_eq!(n("/opt/my-orq"), None, "another name: not guessed");
        assert_eq!(n("/x/orq-desktop-tests"), None);
        let w = |b: &str| {
            Launcher::Wsl {
                wsl: PathBuf::from("wsl.exe"),
                orq: b.into(),
                path: "/usr/bin".into(),
            }
            .bin_name()
        };
        assert_eq!(w("/home/me/.cargo/bin/shipmaster"), Some("shipmaster"));
        assert_eq!(w("orq"), Some("orq"));
        assert_eq!(w("/usr/bin/other"), None);
    }
}
