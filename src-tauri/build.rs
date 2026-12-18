fn main() {
    #[cfg(target_os = "macos")]
    apple_helper();
    tauri_build::build()
}

/// Compiles the helper for Apple Intelligence. Without Xcode 26, or for Intel Macs, a stand-in takes its
/// place, and the app says that this feature is missing.
#[cfg(target_os = "macos")]
fn apple_helper() {
    use std::process::Command;
    let source = "apple/apple-intelligence.swift";
    println!("cargo:rerun-if-changed={source}");
    let target = std::env::var("TARGET").unwrap();
    let out = format!("binaries/apple-intelligence-{target}");
    std::fs::create_dir_all("binaries").unwrap();
    let built = target.starts_with("aarch64")
        && Command::new("swiftc")
            .args(["-parse-as-library", "-O", "-target", "arm64-apple-macos12.0", source, "-o", &out])
            .env_remove("SDKROOT")
            .status()
            .is_ok_and(|s| s.success());
    if !built {
        println!("cargo:warning=Apple Intelligence is left out of this build, because its helper could not be compiled");
        let reason = r#"{"available":false,"reason":"This build has no Apple Intelligence support"}"#;
        std::fs::write(&out, format!("#!/bin/sh\necho '{reason}'\n")).unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&out, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
}
