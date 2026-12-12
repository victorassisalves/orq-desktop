//! Hash do front (a pasta `src/` do repositório), usado pelo build.rs e pelo teste que confere
//! que o binário embute o front atual. FNV-1a 64 sobre cada caminho relativo e conteúdo, em ordem.

use std::path::Path;

fn files(dir: &Path, base: &Path, out: &mut Vec<(String, Vec<u8>)>) -> std::io::Result<()> {
    for e in std::fs::read_dir(dir)? {
        let p = e?.path();
        if p.is_dir() {
            files(&p, base, out)?;
        } else {
            let rel = p
                .strip_prefix(base)
                .unwrap_or(&p)
                .to_string_lossy()
                .replace('\\', "/");
            out.push((rel, std::fs::read(&p)?));
        }
    }
    Ok(())
}

pub fn hash_dir(dir: &Path) -> std::io::Result<String> {
    let mut all = Vec::new();
    files(dir, dir, &mut all)?;
    all.sort();
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for (name, body) in &all {
        for b in name
            .bytes()
            .chain([0u8])
            .chain(body.iter().copied())
            .chain([0u8])
        {
            h ^= u64::from(b);
            h = h.wrapping_mul(0x0100_0000_01b3);
        }
    }
    Ok(format!("{h:016x}"))
}
