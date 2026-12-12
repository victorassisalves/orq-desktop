#[path = "src/front_hash.rs"]
mod front_hash;

fn main() {
    // O front é embutido no binário na compilação. Vigiar `src/` garante que mudar só o front
    // recompila o binário, e o hash deixa `scripts/check-bundle.js` e o teste conferirem isso.
    println!("cargo:rerun-if-changed=../src");
    let hash = front_hash::hash_dir(std::path::Path::new("../src")).expect("ler ../src");
    println!("cargo:rustc-env=FRONT_HASH={hash}");
    tauri_build::build()
}
