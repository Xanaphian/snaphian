// Windows'ta konsol penceresi açılmasın.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    // Yardımcı süreç: Soloist'in ses düzeyini geri koy (ses oturumlarına Naphian'ın dışında dokunulur).
    if matches!(args.get(1).map(String::as_str), Some("--fx-restore" | "--fx-capture" | "--audio-outputs")) {
        std::process::exit(dalga_lib::fx_helper(&args[1], &args[2..]));
    }
    dalga_lib::run()
}
