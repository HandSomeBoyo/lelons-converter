#![windows_subsystem = "windows"]

fn main() {
    #[cfg(windows)]
    va::win::app::main();
}
