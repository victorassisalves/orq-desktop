//! Hash of the front (the repository's `src/` folder), used by build.rs and by the test that
//! checks the binary embeds the current front. FNV-1a 64 over each relative path and content,
//! sorted. Hidden files (`.DS_Store` and the like) are left out. scripts/front-hash.cjs is the
//! same algorithm in Node; a test pins both to one value.

use std::path::Path;

fn files(dir: &Path, base: &Path, out: &mut Vec<(String, Vec<u8>)>) -> std::io::Result<()> {
    for e in std::fs::read_dir(dir)? {
        let e = e?;
        if e.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        let p = e.path();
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
