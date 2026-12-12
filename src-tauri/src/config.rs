//! Onde está o `orq`, qual fila abrir e o PATH que o filho recebe.
//!
//! Um `.app` aberto pelo Finder herda só `/usr/bin:/bin:/usr/sbin:/sbin`, e o `orq` roda git,
//! gh e shipcraft. Por isso o PATH do filho é montado aqui: `path_extra` do arquivo de
//! configuração, o PATH herdado, `/etc/paths` e `/etc/paths.d`, e as pastas comuns.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

use crate::orq::checked_path;

pub const DEFAULT_QUEUE: &str = "~/queues/queue.toml";
pub const CONFIG_FILE: &str = "config.json";

/// O arquivo `config.json` na pasta de configuração do app. Toda chave é opcional;
/// chaves desconhecidas são ignoradas.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct FileConfig {
    /// Caminho do binário `orq`.
    pub orq: Option<String>,
    /// Arquivo da fila padrão.
    pub queue: Option<String>,
    /// Pastas a pôr no começo do PATH do `orq` (por exemplo a do shipcraft).
    #[serde(default)]
    pub path_extra: Vec<String>,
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

fn expand(raw: &str, home: Option<&Path>) -> Option<PathBuf> {
    checked_path(raw, home).ok()
}

/// O PATH do filho, sem repetição, na ordem: path_extra, herdado, /etc/paths(.d), comuns.
pub fn child_path(
    cfg: &FileConfig,
    inherited: Option<&str>,
    etc_paths: &[String],
    home: Option<&Path>,
) -> String {
    let mut out: Vec<String> = Vec::new();
    let mut push = |s: String| {
        if !s.is_empty() && !out.contains(&s) {
            out.push(s);
        }
    };
    for p in &cfg.path_extra {
        if let Some(p) = expand(p, home) {
            push(p.to_string_lossy().into_owned());
        }
    }
    for p in inherited.unwrap_or("").split(':') {
        push(p.to_string());
    }
    for p in etc_paths {
        push(p.clone());
    }
    if let Some(h) = home {
        for sub in [".cargo/bin", ".local/bin"] {
            push(h.join(sub).to_string_lossy().into_owned());
        }
    }
    for p in [
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
        "/usr/sbin",
        "/sbin",
    ] {
        push(p.to_string());
    }
    out.join(":")
}

/// As linhas de `/etc/paths` e de cada arquivo de `/etc/paths.d`, como o `path_helper` do macOS.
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

fn is_executable(p: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(p)
        .map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

/// Acha o `orq`: `config.json` → `ORQ_BIN` → a primeira pasta do PATH do filho que o tem.
pub fn resolve_orq(
    cfg: &FileConfig,
    env_bin: Option<&str>,
    child_path: &str,
    home: Option<&Path>,
) -> Result<PathBuf, String> {
    for (src, raw) in [
        ("config.json (orq)", cfg.orq.as_deref()),
        ("ORQ_BIN", env_bin),
    ] {
        if let Some(raw) = raw {
            let p = checked_path(raw, home).map_err(|e| format!("{src}: {e}"))?;
            return if is_executable(&p) {
                Ok(p)
            } else {
                Err(format!(
                    "{src} aponta para {}, que não é executável",
                    p.display()
                ))
            };
        }
    }
    child_path
        .split(':')
        .filter(|d| d.starts_with('/'))
        .map(|d| Path::new(d).join("orq"))
        .find(|p| is_executable(p))
        .ok_or_else(|| {
            "o binário orq não foi encontrado no PATH; ponha \"orq\" em config.json ou ORQ_BIN"
                .to_string()
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn child_path_orders_and_dedupes() {
        let cfg = FileConfig {
            path_extra: vec!["~/.local/shipcraft-2/bin".into(), "relativo".into()],
            ..Default::default()
        };
        let p = child_path(
            &cfg,
            Some("/usr/bin:/bin:/usr/bin"),
            &["/usr/local/bin".into()],
            Some(Path::new("/Users/v")),
        );
        let parts: Vec<&str> = p.split(':').collect();
        assert_eq!(parts[0], "/Users/v/.local/shipcraft-2/bin");
        assert_eq!(parts[1], "/usr/bin");
        assert_eq!(parts[2], "/bin");
        assert_eq!(parts[3], "/usr/local/bin");
        assert!(parts.contains(&"/Users/v/.cargo/bin"));
        assert!(parts.contains(&"/opt/homebrew/bin"));
        assert!(!parts.contains(&"relativo"));
        let n = parts.len();
        let mut d = parts.clone();
        d.dedup();
        d.sort();
        d.dedup();
        assert_eq!(d.len(), n, "sem repetição: {p}");
    }

    #[test]
    fn config_ignores_unknown_keys_and_defaults_missing_ones() {
        let c: FileConfig =
            serde_json::from_str(r#"{"queue":"~/q.toml","chave_nova":{"a":1}}"#).unwrap();
        assert_eq!(c.queue.as_deref(), Some("~/q.toml"));
        assert_eq!(c.orq, None);
        assert!(c.path_extra.is_empty());
    }

    #[test]
    fn resolve_prefers_config_then_env_then_path() {
        let d = std::env::temp_dir().join(format!("orq-desktop-resolve-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let bin = d.join("orq");
        std::fs::write(&bin, "#!/bin/sh\n").unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = format!("/nao/existe:{}", d.display());
        let none = FileConfig::default();
        assert_eq!(resolve_orq(&none, None, &path, None).unwrap(), bin);
        assert!(resolve_orq(&none, None, "/nao/existe", None).is_err());
        assert!(resolve_orq(&none, Some("/nao/existe/orq"), &path, None).is_err());
        let cfg = FileConfig {
            orq: Some(bin.to_string_lossy().into()),
            ..Default::default()
        };
        assert_eq!(resolve_orq(&cfg, Some("/x"), "", None).unwrap(), bin);
    }
}
