fn main() {
    // Kişisel derlemeye gömülen anahtarlar değişince yeniden derle.
    println!("cargo:rerun-if-env-changed=DALGA_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=DALGA_CLIENT_ID_2");
    println!("cargo:rerun-if-env-changed=DALGA_SOLOIST_KEY");
    tauri_build::build()
}
