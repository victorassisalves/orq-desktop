//! The app's backend: four commands for the front, `app_info`, `orq_read`, `orq_answer` and
//! `log_front`. `orq_read` runs only `orq status|pending|report <path> --json`; `orq_answer`,
//! the one write, runs `orq answer <queue> <id> retry|hold --json` for what the last good
//! `orq pending` offers. One call at a time (see `commands`).

pub mod applog;
pub mod commands;
pub mod config;
pub mod front_hash;
pub mod orq;
pub mod platform;

use serde::Serialize;
use std::sync::{Arc, OnceLock};
use tauri::Manager;
use tauri_plugin_notification::NotificationExt;

use commands::{AppState, Ctx};
use config::FileConfig;
use orq::Outcome;

/// The hash of the front embedded in this binary (build.rs).
pub const FRONT_HASH: &str = env!("FRONT_HASH");

/// `/etc/paths` and `/etc/paths.d`, read once: they change with an installer, not while the app runs.
static ETC_PATHS: OnceLock<Vec<String>> = OnceLock::new();

/// The context of a call, cached until `config.json` changes (its modification time), so the
/// polling neither rereads the config nor `/etc/paths.d` every few seconds.
fn ctx(app: &tauri::AppHandle, state: &AppState) -> Arc<Ctx> {
    let dir = app.path().app_config_dir();
    let stamp = dir
        .as_ref()
        .ok()
        .and_then(|d| std::fs::metadata(d.join(config::CONFIG_FILE)).ok())
        .and_then(|m| m.modified().ok());
    state.ctx_cached(stamp, || {
        let home = app.path().home_dir().ok();
        let (cfg, cfg_error) = match &dir {
            Ok(dir) => match FileConfig::read(dir) {
                Ok(c) => (c, None),
                Err(e) => (FileConfig::default(), Some(e)),
            },
            Err(e) => (FileConfig::default(), Some(e.to_string())),
        };
        let inherited = std::env::var_os("PATH");
        let child_path = config::child_path(
            &cfg,
            inherited.as_deref(),
            ETC_PATHS.get_or_init(config::read_etc_paths),
            home.as_deref(),
        );
        Ctx {
            cfg,
            cfg_error,
            home,
            child_path,
            env_bin: std::env::var("ORQ_BIN").ok(),
            session: std::env::var_os("ORQ_SESSION"),
        }
    })
}

#[derive(Serialize)]
struct AppInfo {
    queue: Option<String>,
    wsl: bool,
    orq: Option<String>,
    orq_error: Option<String>,
    config_file: Option<String>,
    config_error: Option<String>,
    front: &'static str,
    platform: &'static str,
    log_file: Option<String>,
    /// A notice of a new pending entry was clicked since the last app_info: the front opens
    /// "Needs you". Read once (taken).
    notice_clicked: bool,
}

/// Set when a notice is clicked (the plugin's on_action), taken by the next app_info.
static NOTICE_CLICKED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
fn app_info(app: tauri::AppHandle, state: tauri::State<'_, Arc<AppState>>) -> AppInfo {
    let c = ctx(&app, &state);
    let launcher = c.launcher();
    AppInfo {
        queue: config::default_queue(&c.cfg),
        wsl: c.cfg.wsl,
        orq: launcher.as_ref().ok().map(|l| l.describe()),
        orq_error: launcher.err(),
        config_file: app
            .path()
            .app_config_dir()
            .ok()
            .map(|d| d.join(config::CONFIG_FILE).display().to_string()),
        config_error: c.cfg_error.clone(),
        front: FRONT_HASH,
        platform: std::env::consts::OS,
        log_file: applog::file().map(|p| p.display().to_string()),
        notice_clicked: NOTICE_CLICKED.swap(false, std::sync::atomic::Ordering::SeqCst),
    }
}

#[tauri::command]
async fn orq_read(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<AppState>>,
    sub: String,
    path: String,
) -> Result<Outcome, ()> {
    let state = Arc::clone(&state);
    let c = ctx(&app, &state);
    let started = std::time::Instant::now();
    let (sub2, path2) = (sub.clone(), path.clone());
    let out = tauri::async_runtime::spawn_blocking(move || {
        commands::handle(&state, &c, &sub2, &path2, &|l, s, a, p, d| {
            orq::run(l, s, a, p, d, orq::OUTPUT_CAP)
        })
    })
    .await
    .unwrap_or_else(|err| Outcome::SpawnFailed {
        detail: err.to_string(),
    });
    commands::log_call(&sub, &path, &out, started.elapsed().as_millis());
    Ok(out)
}

/// The app's one write: answers a pending entry with `retry` or `hold` (`orq answer --json`),
/// only as the last good `orq pending` of that queue offers it (commands::answer).
#[tauri::command]
async fn orq_answer(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<AppState>>,
    queue: String,
    id: String,
    choice: String,
) -> Result<Outcome, ()> {
    let state = Arc::clone(&state);
    let c = ctx(&app, &state);
    let started = std::time::Instant::now();
    let (q2, id2, ch2) = (queue.clone(), id.clone(), choice.clone());
    let out = tauri::async_runtime::spawn_blocking(move || {
        commands::answer(&state, &c, &q2, &id2, &ch2, &|l, s, a, p, d| {
            orq::run(l, s, a, p, d, orq::OUTPUT_CAP)
        })
    })
    .await
    .unwrap_or_else(|err| Outcome::Uncertain {
        // The blocking task failed or was cancelled: orq may have run.
        reason: "join_failed".into(),
        detail: err.to_string(),
    });
    commands::log_call(
        "answer",
        &format!("{queue} {id} {choice}"),
        &out,
        started.elapsed().as_millis(),
    );
    Ok(out)
}

/// A screen that failed or an uncaught error in the front, into the app's log.
#[tauri::command]
fn log_front(level: String, message: String) {
    commands::log_front(&level, &message);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(Arc::new(AppState::default()))
        .setup(|app| {
            // A click on a notice brings the window to the front; the front reads app_info
            // when the window gets the focus and opens "Needs you".
            let handle = app.handle().clone();
            let _ = app.notification().on_action(move |_| {
                NOTICE_CLICKED.store(true, std::sync::atomic::Ordering::SeqCst);
                if let Some(w) = handle.get_webview_window("main") {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            });
            if let Ok(dir) = app.path().app_log_dir() {
                applog::init(&dir);
            }
            applog::line(&format!("started, front {FRONT_HASH}"));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info, orq_read, orq_answer, log_front
        ])
        .run(tauri::generate_context!())
        .unwrap_or_else(|e| {
            applog::line(&format!("the app could not start: {e}"));
            std::process::exit(1);
        });
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_binary_embeds_the_current_front() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src");
        assert_eq!(
            super::FRONT_HASH,
            super::front_hash::hash_dir(&dir).unwrap(),
            "the binary was built from another front: build.rs did not rerun after src/ changed"
        );
    }

    /// The same fixed folder hashes to the same value here and in scripts/front-hash.cjs.
    #[test]
    fn the_front_hash_matches_the_node_implementation() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/hash-fixture");
        assert_eq!(
            super::front_hash::hash_dir(&dir).unwrap(),
            include_str!("../../tests/hash-fixture.expected").trim()
        );
    }
}
