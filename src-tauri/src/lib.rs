//! Backend do app: dois comandos para o front, `app_info` e `orq_read`.
//! `orq_read` roda só `orq status|pending|report <caminho> --json`, uma chamada por vez.

pub mod config;
pub mod front_hash;
pub mod orq;

use serde::Serialize;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::Manager;

use config::FileConfig;
use orq::{Outcome, Sub};

pub const FRONT_HASH: &str = env!("FRONT_HASH");

#[derive(Default)]
struct AppState {
    /// Uma chamada ao orq por vez: cada `orq status` roda git em cada projeto.
    busy: AtomicBool,
    /// Os projetos do último `orq status` que deu certo: o report só roda sobre eles.
    known_projects: Mutex<HashSet<PathBuf>>,
}

/// Vaga única de chamada: tomada com compare_exchange, devolvida no Drop.
struct Gate<'a>(&'a AtomicBool);

impl<'a> Gate<'a> {
    fn take(flag: &'a AtomicBool) -> Option<Gate<'a>> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Gate(flag))
    }
}

impl Drop for Gate<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

struct Env {
    cfg: FileConfig,
    cfg_error: Option<String>,
    home: Option<PathBuf>,
    child_path: String,
}

fn env(app: &tauri::AppHandle) -> Env {
    let home = app.path().home_dir().ok();
    let (cfg, cfg_error) = match app.path().app_config_dir() {
        Ok(dir) => match FileConfig::read(&dir) {
            Ok(c) => (c, None),
            Err(e) => (FileConfig::default(), Some(e)),
        },
        Err(e) => (FileConfig::default(), Some(e.to_string())),
    };
    let inherited = std::env::var("PATH").ok();
    let child_path = config::child_path(
        &cfg,
        inherited.as_deref(),
        &config::read_etc_paths(),
        home.as_deref(),
    );
    Env {
        cfg,
        cfg_error,
        home,
        child_path,
    }
}

fn resolve(e: &Env) -> Result<PathBuf, String> {
    config::resolve_orq(
        &e.cfg,
        std::env::var("ORQ_BIN").ok().as_deref(),
        &e.child_path,
        e.home.as_deref(),
    )
}

#[derive(Serialize)]
struct AppInfo {
    queue: String,
    orq: Option<String>,
    orq_error: Option<String>,
    config_file: Option<String>,
    config_error: Option<String>,
    /// O hash do front embutido neste binário (build.rs).
    front: &'static str,
}

#[tauri::command]
fn app_info(app: tauri::AppHandle) -> AppInfo {
    let e = env(&app);
    let orq = resolve(&e);
    AppInfo {
        queue: e
            .cfg
            .queue
            .clone()
            .unwrap_or_else(|| config::DEFAULT_QUEUE.into()),
        orq: orq.as_ref().ok().map(|p| p.display().to_string()),
        orq_error: orq.err(),
        config_file: app
            .path()
            .app_config_dir()
            .ok()
            .map(|d| d.join(config::CONFIG_FILE).display().to_string()),
        config_error: e.cfg_error,
        front: FRONT_HASH,
    }
}

#[tauri::command]
async fn orq_read(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    sub: String,
    path: String,
) -> Result<Outcome, ()> {
    let Some(sub) = Sub::parse(&sub) else {
        return Ok(Outcome::InvalidRequest {
            detail: format!("subcomando fora da lista: {sub}"),
        });
    };
    let e = env(&app);
    let path = match orq::checked_path(&path, e.home.as_deref()) {
        Ok(p) => p,
        Err(detail) => return Ok(Outcome::InvalidRequest { detail }),
    };
    if sub == Sub::Report
        && !state
            .known_projects
            .lock()
            .map(|k| k.contains(&path))
            .unwrap_or(false)
    {
        return Ok(Outcome::InvalidRequest {
            detail: format!(
                "{} não está no último orq status; o report só roda sobre os projetos da fila",
                path.display()
            ),
        });
    }
    let bin = match resolve(&e) {
        Ok(b) => b,
        Err(detail) => return Ok(Outcome::NotFound { detail }),
    };
    let argv = match orq::build_argv(sub, &path) {
        Ok(a) => a,
        Err(detail) => return Ok(Outcome::InvalidRequest { detail }),
    };
    // Sem sobreposição: se outra chamada está rodando, devolve Busy na hora.
    let Some(_guard) = Gate::take(&state.busy) else {
        return Ok(Outcome::Busy);
    };
    let child_path = e.child_path.clone();
    let out = tauri::async_runtime::spawn_blocking(move || {
        orq::run(&bin, sub, &argv, &child_path, sub.deadline())
    })
    .await
    .unwrap_or_else(|err| Outcome::SpawnFailed {
        detail: err.to_string(),
    });
    if let (Sub::Status, Outcome::Ok { doc, .. }) = (sub, &out) {
        let paths = doc["projects"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| p["path"].as_str())
            .map(PathBuf::from);
        if let Ok(mut k) = state.known_projects.lock() {
            k.clear();
            k.extend(paths);
        }
    }
    Ok(out)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![app_info, orq_read])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_binary_embeds_the_current_front() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src");
        assert_eq!(
            super::FRONT_HASH,
            super::front_hash::hash_dir(&dir).unwrap(),
            "o binário foi compilado com outro front: o build.rs não recompilou depois de mudar src/"
        );
    }
}
