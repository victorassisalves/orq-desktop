//! The app's backend: two commands for the front, `app_info` and `orq_read`. `orq_read` runs
//! only `orq status|pending|report <path> --json`, one call at a time (see `commands`).

pub mod applog;
pub mod commands;
pub mod config;
pub mod front_hash;
pub mod orq;
pub mod platform;

use serde::Serialize;
use std::sync::Arc;
use tauri::Manager;

use commands::{AppState, Ctx};
use config::FileConfig;
use orq::Outcome;

/// The hash of the front embedded in this binary (build.rs).
pub const FRONT_HASH: &str = env!("FRONT_HASH");

fn ctx(app: &tauri::AppHandle) -> Ctx {
    let home = app.path().home_dir().ok();
    let (cfg, cfg_error) = match app.path().app_config_dir() {
        Ok(dir) => match FileConfig::read(&dir) {
            Ok(c) => (c, None),
            Err(e) => (FileConfig::default(), Some(e)),
        },
        Err(e) => (FileConfig::default(), Some(e.to_string())),
    };
    let inherited = std::env::var_os("PATH");
    let child_path = config::child_path(
        &cfg,
        inherited.as_deref(),
        &config::read_etc_paths(),
        home.as_deref(),
    );
    Ctx {
        cfg,
        cfg_error,
        home,
        child_path,
        env_bin: std::env::var("ORQ_BIN").ok(),
    }
}

#[derive(Serialize)]
struct AppInfo {
    queue: String,
    orq: Option<String>,
    orq_error: Option<String>,
    config_file: Option<String>,
    config_error: Option<String>,
    front: &'static str,
    platform: &'static str,
    log_file: Option<String>,
}

#[tauri::command]
fn app_info(app: tauri::AppHandle) -> AppInfo {
    let c = ctx(&app);
    let launcher = c.launcher();
    AppInfo {
        queue: c
            .cfg
            .queue
            .clone()
            .unwrap_or_else(|| config::DEFAULT_QUEUE.into()),
        orq: launcher.as_ref().ok().map(|l| l.describe()),
        orq_error: launcher.err(),
        config_file: app
            .path()
            .app_config_dir()
            .ok()
            .map(|d| d.join(config::CONFIG_FILE).display().to_string()),
        config_error: c.cfg_error,
        front: FRONT_HASH,
        platform: std::env::consts::OS,
        log_file: applog::file().map(|p| p.display().to_string()),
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
    let c = ctx(&app);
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Arc::new(AppState::default()))
        .setup(|app| {
            if let Ok(dir) = app.path().app_log_dir() {
                applog::init(&dir);
            }
            applog::line(&format!("started, front {FRONT_HASH}"));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![app_info, orq_read])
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
