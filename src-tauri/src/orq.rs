//! Executor fechado do `orq`: só `status`, `pending` e `report`, sempre com `--json`,
//! sem shell, com prazo por chamada, e o resultado classificado para o front.
//!
//! Nada aqui escreve arquivo nem roda outro programa além do binário `orq` resolvido.

use serde::Serialize;
use serde_json::Value;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

/// Os únicos subcomandos que o app roda. Não há variante para `run`, `queue` ou `answer`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sub {
    Status,
    Pending,
    Report,
}

impl Sub {
    pub fn parse(s: &str) -> Option<Sub> {
        match s {
            "status" => Some(Sub::Status),
            "pending" => Some(Sub::Pending),
            "report" => Some(Sub::Report),
            _ => None,
        }
    }
    pub fn word(self) -> &'static str {
        match self {
            Sub::Status => "status",
            Sub::Pending => "pending",
            Sub::Report => "report",
        }
    }
    /// O `schema` que o documento JSON tem de trazer.
    pub fn schema(self) -> &'static str {
        match self {
            Sub::Status => "orq-status",
            Sub::Pending => "orq-pending",
            Sub::Report => "orq-report",
        }
    }
    /// Prazo por chamada. O report lê o journal inteiro e o `shipcraft report`: é o mais lento
    /// (3,6 s no journal real de 2026-12-11); status e pending levam ~0,2 s.
    pub fn deadline(self) -> Duration {
        match self {
            Sub::Status | Sub::Pending => Duration::from_secs(20),
            Sub::Report => Duration::from_secs(90),
        }
    }
}

/// A recusa do orq em três linhas no stderr: `orq refused: …`, `Why: …`, `Next: …`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Refusal {
    pub what: String,
    pub why: Option<String>,
    pub next: Option<String>,
}

/// Lê a recusa pelo prefixo de cada linha; `None` se não há linha `orq refused:`.
pub fn parse_refusal(stderr: &str) -> Option<Refusal> {
    let mut what = None;
    let mut why = None;
    let mut next = None;
    for line in stderr.lines() {
        if let Some(rest) = line.strip_prefix("orq refused: ") {
            if what.is_none() {
                what = Some(rest.trim_end().to_string());
            }
        } else if what.is_some() {
            if let Some(rest) = line.strip_prefix("Why: ") {
                why.get_or_insert_with(|| rest.trim_end().to_string());
            } else if let Some(rest) = line.strip_prefix("Next: ") {
                next.get_or_insert_with(|| rest.trim_end().to_string());
            }
        }
    }
    what.map(|what| Refusal { what, why, next })
}

/// O resultado de uma chamada, como o front o recebe (`kind` diz qual).
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Outcome {
    Ok {
        doc: Value,
        ms: u64,
    },
    /// exit 1: a recusa do orq.
    Refused {
        refusal: Option<Refusal>,
        stderr: String,
    },
    /// exit 2: erro de uso (o app montou a chamada errado).
    Usage {
        stderr: String,
    },
    /// Outro exit, ou morte por sinal (`exit` nulo).
    Failed {
        exit: Option<i32>,
        stderr: String,
    },
    Timeout {
        after_ms: u64,
    },
    NotFound {
        detail: String,
    },
    SpawnFailed {
        detail: String,
    },
    BadJson {
        detail: String,
    },
    Busy,
    InvalidRequest {
        detail: String,
    },
}

/// Expande `~/` e confere que o caminho é absoluto e não parece uma flag.
pub fn checked_path(raw: &str, home: Option<&Path>) -> Result<PathBuf, String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return Err("caminho vazio".into());
    }
    let p = if raw == "~" || raw.starts_with("~/") {
        let home = home.ok_or("sem pasta home para expandir ~")?;
        if raw == "~" {
            home.to_path_buf()
        } else {
            home.join(&raw[2..])
        }
    } else {
        PathBuf::from(raw)
    };
    if !p.is_absolute() {
        return Err(format!("o caminho precisa ser absoluto: {raw}"));
    }
    if p.to_string_lossy().contains('\0') {
        return Err("caminho com caractere nulo".into());
    }
    Ok(p)
}

/// Monta o argv: `[sub, caminho, "--json"]`. O caminho é absoluto, então nunca começa com `-`.
pub fn build_argv(sub: Sub, path: &Path) -> Result<Vec<String>, String> {
    let s = path
        .to_str()
        .ok_or_else(|| "caminho que não é UTF-8".to_string())?;
    if !path.is_absolute() || s.starts_with('-') {
        return Err(format!("caminho recusado: {s}"));
    }
    Ok(vec![sub.word().into(), s.into(), "--json".into()])
}

/// Confere o documento: JSON, `schema` esperado e `version` 1. Chaves desconhecidas são ignoradas.
pub fn check_doc(sub: Sub, stdout: &[u8]) -> Result<Value, String> {
    let v: Value = serde_json::from_slice(stdout).map_err(|e| format!("JSON ilegível: {e}"))?;
    let schema = v.get("schema").and_then(Value::as_str);
    if schema != Some(sub.schema()) {
        return Err(format!(
            "schema {:?}, esperado {:?}",
            schema.unwrap_or("(nenhum)"),
            sub.schema()
        ));
    }
    match v.get("version").and_then(Value::as_u64) {
        Some(1) => Ok(v),
        other => Err(format!(
            "versão {other:?} de {}; este app lê só a versão 1",
            sub.schema()
        )),
    }
}

/// Classifica o fim do processo.
pub fn classify(sub: Sub, exit: Option<i32>, stdout: &[u8], stderr: &[u8], ms: u64) -> Outcome {
    let err = String::from_utf8_lossy(stderr).into_owned();
    match exit {
        Some(0) => match check_doc(sub, stdout) {
            Ok(doc) => Outcome::Ok { doc, ms },
            Err(detail) => Outcome::BadJson { detail },
        },
        Some(1) => Outcome::Refused {
            refusal: parse_refusal(&err),
            stderr: err,
        },
        Some(2) => Outcome::Usage { stderr: err },
        other => Outcome::Failed {
            exit: other,
            stderr: err,
        },
    }
}

fn drain<R: Read + Send + 'static>(mut r: R) -> thread::JoinHandle<Vec<u8>> {
    thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = r.read_to_end(&mut buf);
        buf
    })
}

/// Roda o binário com o argv dado, lendo stdout e stderr ao mesmo tempo (o report passa de
/// 300 KB: sem isso o filho trava no pipe cheio), e mata o filho no prazo.
pub fn run(bin: &Path, sub: Sub, argv: &[String], child_path: &str, deadline: Duration) -> Outcome {
    let started = Instant::now();
    let mut cmd = Command::new(bin);
    cmd.args(argv)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("PATH", child_path)
        // Um processo que o app inicia nunca é uma sessão de agente.
        .env_remove("ORQ_SESSION");
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            return Outcome::SpawnFailed {
                detail: format!("{}: {e}", bin.display()),
            }
        }
    };
    let out = drain(child.stdout.take().expect("stdout piped"));
    let err = drain(child.stderr.take().expect("stderr piped"));
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break Some(s),
            Ok(None) if started.elapsed() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
            Ok(None) => thread::sleep(Duration::from_millis(15)),
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Outcome::SpawnFailed {
                    detail: format!("esperar o orq falhou: {e}"),
                };
            }
        }
    };
    let ms = started.elapsed().as_millis() as u64;
    let Some(status) = status else {
        // Um neto que segure o pipe não pode prender o app: não esperamos as threads aqui.
        return Outcome::Timeout { after_ms: ms };
    };
    let stdout = out.join().unwrap_or_default();
    let stderr = err.join().unwrap_or_default();
    classify(sub, status.code(), &stdout, &stderr, ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIX: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures");

    fn fixture(name: &str) -> String {
        std::fs::read_to_string(format!("{FIX}/{name}")).unwrap()
    }

    #[test]
    fn only_three_subcommands_parse() {
        assert_eq!(Sub::parse("status"), Some(Sub::Status));
        assert_eq!(Sub::parse("pending"), Some(Sub::Pending));
        assert_eq!(Sub::parse("report"), Some(Sub::Report));
        for bad in [
            "run",
            "queue",
            "answer",
            "shipcraft",
            "status --json",
            "",
            "STATUS",
        ] {
            assert_eq!(Sub::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn argv_is_sub_path_json() {
        let a = build_argv(Sub::Report, Path::new("/x/y")).unwrap();
        assert_eq!(a, ["report", "/x/y", "--json"]);
        assert!(build_argv(Sub::Status, Path::new("relative/q.toml")).is_err());
    }

    #[test]
    fn checked_path_expands_home_and_refuses_relative_and_flags() {
        let home = Path::new("/Users/v");
        assert_eq!(
            checked_path("~/queues/queue.toml", Some(home)).unwrap(),
            PathBuf::from("/Users/v/queues/queue.toml")
        );
        assert!(checked_path("--json", Some(home)).is_err());
        assert!(checked_path("-x", Some(home)).is_err());
        assert!(checked_path("queues/q.toml", Some(home)).is_err());
        assert!(checked_path("", Some(home)).is_err());
        assert!(checked_path("~/q", None).is_err());
    }

    #[test]
    fn refusal_fixtures_parse_into_three_parts() {
        let r = parse_refusal(&fixture("refusal-status.stderr.txt")).unwrap();
        assert_eq!(r.what, "queue file /nonexistent/q.toml cannot be read");
        assert_eq!(r.why.as_deref(), Some("/nonexistent/q.toml does not exist"));
        assert_eq!(
            r.next.as_deref(),
            Some("give orq the path of a queue file it can read")
        );
        let r = parse_refusal(&fixture("refusal-report.stderr.txt")).unwrap();
        assert_eq!(r.what, "git rev-parse failed");
        assert!(r
            .next
            .unwrap()
            .starts_with("give orq report the top folder"));
    }

    #[test]
    fn refusal_without_the_prefix_is_none() {
        assert_eq!(parse_refusal("something broke\n"), None);
        let r = parse_refusal("noise\norq refused: x\nWhy: y\n").unwrap();
        assert_eq!(r.what, "x");
        assert_eq!(r.why.as_deref(), Some("y"));
        assert_eq!(r.next, None);
    }

    #[test]
    fn real_documents_pass_the_check_and_wrong_schema_or_version_fail() {
        for (sub, f) in [
            (Sub::Status, "status-real.json"),
            (Sub::Status, "loja-status.json"),
            (Sub::Pending, "pending-real-empty.json"),
            (Sub::Pending, "loja-pending.json"),
            (Sub::Report, "report-real.json"),
        ] {
            check_doc(sub, fixture(f).as_bytes()).unwrap_or_else(|e| panic!("{f}: {e}"));
        }
        assert!(check_doc(Sub::Pending, fixture("status-real.json").as_bytes()).is_err());
        let v2 = fixture("loja-pending.json").replace("\"version\": 1", "\"version\": 2");
        assert!(check_doc(Sub::Pending, v2.as_bytes()).is_err());
        assert!(check_doc(Sub::Pending, b"not json").is_err());
    }

    #[test]
    fn classify_maps_exit_codes() {
        let ok = fixture("loja-pending.json");
        assert!(matches!(
            classify(Sub::Pending, Some(0), ok.as_bytes(), b"", 5),
            Outcome::Ok { ms: 5, .. }
        ));
        let err = fixture("refusal-status.stderr.txt");
        match classify(Sub::Status, Some(1), b"", err.as_bytes(), 1) {
            Outcome::Refused { refusal, .. } => assert!(refusal.is_some()),
            o => panic!("{o:?}"),
        }
        assert!(matches!(
            classify(Sub::Status, Some(2), b"", b"orq: usage: ...", 1),
            Outcome::Usage { .. }
        ));
        assert!(matches!(
            classify(Sub::Status, None, b"", b"", 1),
            Outcome::Failed { exit: None, .. }
        ));
        assert!(matches!(
            classify(Sub::Status, Some(0), b"{}", b"", 1),
            Outcome::BadJson { .. }
        ));
    }

    // Um falso `orq` em sh, só nos testes, para conferir prazo, pipes grandes e exit codes.
    fn fake(dir: &Path, body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let p = dir.join("orq");
        std::fs::write(&p, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
        p
    }

    fn tmp(name: &str) -> PathBuf {
        let d =
            std::env::temp_dir().join(format!("orq-desktop-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    const SYS_PATH: &str = "/usr/bin:/bin";

    #[test]
    fn run_kills_the_child_at_the_deadline() {
        let d = tmp("deadline");
        let bin = fake(&d, "sleep 5");
        let t = Instant::now();
        let o = run(&bin, Sub::Status, &[], SYS_PATH, Duration::from_millis(300));
        assert!(matches!(o, Outcome::Timeout { .. }), "{o:?}");
        assert!(t.elapsed() < Duration::from_secs(3));
    }

    #[test]
    fn run_drains_a_large_stdout_and_stderr() {
        let d = tmp("large");
        // ~1 MB de stderr antes do documento: sem leitura concorrente, o filho travaria.
        let bin = fake(
            &d,
            "i=0; while [ $i -lt 20000 ]; do echo 'linha de ruido no stderr .........................' >&2; i=$((i+1)); done\nprintf '{\"schema\":\"orq-pending\",\"version\":1,\"entries\":[],\"count\":0,\"file\":\"/q\",\"novo\":{\"x\":1}}'",
        );
        let o = run(&bin, Sub::Pending, &[], SYS_PATH, Duration::from_secs(20));
        assert!(matches!(o, Outcome::Ok { .. }), "{o:?}");
    }

    #[test]
    fn run_reports_refusal_and_spawn_failure() {
        let d = tmp("refusal");
        let bin = fake(
            &d,
            "printf 'orq refused: a\\nWhy: b\\nNext: c\\n' >&2; exit 1",
        );
        match run(&bin, Sub::Status, &[], SYS_PATH, Duration::from_secs(5)) {
            Outcome::Refused { refusal, .. } => assert_eq!(
                refusal,
                Some(Refusal {
                    what: "a".into(),
                    why: Some("b".into()),
                    next: Some("c".into())
                })
            ),
            o => panic!("{o:?}"),
        }
        let o = run(
            &d.join("nao-existe"),
            Sub::Status,
            &[],
            SYS_PATH,
            Duration::from_secs(5),
        );
        assert!(matches!(o, Outcome::SpawnFailed { .. }), "{o:?}");
    }

    #[test]
    fn run_passes_argv_without_a_shell_and_drops_orq_session() {
        let d = tmp("argv");
        // O falso orq devolve no documento o que recebeu.
        let bin = fake(
            &d,
            "printf '{\"schema\":\"orq-status\",\"version\":1,\"a1\":\"%s\",\"a2\":\"%s\",\"a3\":\"%s\",\"sess\":\"%s\"}' \"$1\" \"$2\" \"$3\" \"${ORQ_SESSION:-none}\"",
        );
        let argv = build_argv(Sub::Status, Path::new("/tmp/a b;$(x)")).unwrap();
        match run(&bin, Sub::Status, &argv, SYS_PATH, Duration::from_secs(5)) {
            Outcome::Ok { doc, .. } => {
                assert_eq!(doc["a1"], "status");
                assert_eq!(doc["a2"], "/tmp/a b;$(x)");
                assert_eq!(doc["a3"], "--json");
                assert_eq!(doc["sess"], "none");
            }
            o => panic!("{o:?}"),
        }
    }
}
