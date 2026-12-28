fn main() {
    println!("cargo:rerun-if-changed=ui");
    println!("cargo:rerun-if-changed=app.ico");
    #[cfg(windows)]
    {
        let mut r = winresource::WindowsResource::new();
        r.set_icon("app.ico");
        r.set("ProductName", "VaultAudio").set("FileDescription", "VaultAudio");
        r.set_manifest(include_str!("app.manifest"));
        r.compile().unwrap();
    }
}
