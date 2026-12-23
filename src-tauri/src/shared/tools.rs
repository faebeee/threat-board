//! Runs command line tools the user has installed.
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::LazyLock;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, watch};

/// Apps started from the Dock get a minimal PATH, so ask the login shell for the real one.
static PATH: LazyLock<String> = LazyLock::new(|| {
    let own = std::env::var("PATH").unwrap_or_default();
    if cfg!(windows) {
        return own;
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let out = std::process::Command::new(shell).args(["-ilc", "printf '<<%s>>' \"$PATH\""]).stdin(Stdio::null()).stderr(Stdio::null()).output();
        let _ = tx.send(out);
    });
    let from_shell = rx.recv_timeout(Duration::from_secs(6)).ok().and_then(Result::ok).and_then(|o| {
        let text = String::from_utf8_lossy(&o.stdout).into_owned();
        Some(text.split_once("<<")?.1.split_once(">>")?.0.to_string()).filter(|p| !p.is_empty())
    });
    from_shell.unwrap_or_else(|| format!("{own}:/opt/homebrew/bin:/usr/local/bin"))
});

/// Full path of a tool, or None if it isn't installed.
pub fn find(tool: &str) -> Option<PathBuf> {
    std::env::split_paths(&*PATH)
        .flat_map(|d| if cfg!(windows) { vec![d.join(format!("{tool}.exe")), d.join(format!("{tool}.cmd"))] } else { vec![d.join(tool)] })
        .find(|p| p.is_file())
}

/// A command for a tool found on the login shell's PATH, run in `dir` without a terminal or prompts.
pub fn command(tool: &str, args: &[impl AsRef<str>], dir: &Path) -> Result<Command, String> {
    let program = find(tool).ok_or_else(|| format!("{tool} is not installed, or not on your PATH"))?;
    let mut c = Command::new(program);
    c.args(args.iter().map(AsRef::as_ref))
        .current_dir(dir)
        .env("PATH", &*PATH)
        .env("CI", "true")
        .env("GIT_TERMINAL_PROMPT", "0")
        // Keeps Trivy from reporting back. As variables, because older versions reject unknown options.
        .env("TRIVY_DISABLE_TELEMETRY", "true")
        .env("TRIVY_SKIP_VERSION_CHECK", "true")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(unix)]
    c.process_group(0); // so that stopping also reaches the processes it starts
    Ok(c)
}

/// Runs a quick local tool, such as git, to the end on the current thread, feeding `input` to it.
pub fn run_blocking(tool: &str, args: &[&str], dir: &Path, input: Option<Vec<u8>>) -> Result<Vec<u8>, String> {
    run_blocking_env(tool, args, dir, input, &[])
}

/// Like `run_blocking`, with extra environment variables.
pub fn run_blocking_env(tool: &str, args: &[&str], dir: &Path, input: Option<Vec<u8>>, env: &[(String, String)]) -> Result<Vec<u8>, String> {
    use std::io::Write;
    let program = find(tool).ok_or_else(|| format!("{tool} is not installed, or not on your PATH"))?;
    let mut child = std::process::Command::new(program)
        .args(args)
        .current_dir(dir)
        .env("PATH", &*PATH)
        .env("GIT_TERMINAL_PROMPT", "0")
        .envs(env.iter().map(|(k, v)| (k, v)))
        .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("{tool} could not be started: {e}"))?;
    // Written from another thread, so a full stdout pipe cannot block both sides.
    let writer = input.zip(child.stdin.take()).map(|(bytes, mut stdin)| std::thread::spawn(move || stdin.write_all(&bytes)));
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if let Some(w) = writer {
        let _ = w.join();
    }
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(err.lines().find(|l| !l.trim().is_empty()).unwrap_or("no message").trim().chars().take(300).collect());
    }
    Ok(out.stdout)
}

/// Runs a local tool on the current thread and hands over its output line by line, so that a large one is never held
/// in memory. Stops it, with an error, when it takes longer than `limit`.
pub fn lines_blocking(tool: &str, args: &[impl AsRef<str>], dir: &Path, limit: Duration, mut line: impl FnMut(&[u8])) -> Result<(), String> {
    use std::io::BufRead;
    let program = find(tool).ok_or_else(|| format!("{tool} is not installed, or not on your PATH"))?;
    let mut child = std::process::Command::new(program)
        .args(args.iter().map(AsRef::as_ref))
        .current_dir(dir)
        .env("PATH", &*PATH)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("{tool} could not be started: {e}"))?;
    let end = std::time::Instant::now() + limit;
    let mut out = std::io::BufReader::new(child.stdout.take().ok_or("no output")?);
    let mut buf = vec![];
    while out.read_until(b'\n', &mut buf).map_err(|e| e.to_string())? > 0 {
        line(&buf);
        buf.clear();
        if std::time::Instant::now() > end {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("{tool} took too long and was stopped"));
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    if status.success() { Ok(()) } else { Err(format!("{tool} ended with an error")) }
}

/// Runs to the end and returns what it printed to stdout.
pub async fn output(tool: &str, args: &[impl AsRef<str>], dir: &Path, limit: Duration) -> Result<String, String> {
    let child = command(tool, args, dir)?.spawn().map_err(|e| format!("{tool} could not be started: {e}"))?;
    let pid = child.id();
    let out = match tokio::time::timeout(limit, child.wait_with_output()).await {
        Ok(r) => r.map_err(|e| e.to_string())?,
        Err(_) => {
            stop(pid);
            return Err(format!("{tool} took too long and was stopped"));
        }
    };
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        let line = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("no message").trim();
        return Err(line.chars().take(300).collect());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

fn lines(r: impl AsyncRead + Unpin + Send + 'static, tx: mpsc::UnboundedSender<String>) {
    tauri::async_runtime::spawn(async move {
        let mut reader = BufReader::new(r);
        let mut buf = vec![];
        while reader.read_until(b'\n', &mut buf).await.is_ok_and(|n| n > 0) {
            let _ = tx.send(String::from_utf8_lossy(&buf).trim_end().to_string());
            buf.clear();
        }
    });
}

/// Runs a tool and passes on its output line by line. Ok(false) means it ended with an error code.
pub async fn stream(mut c: Command, limit: Duration, cancel: &mut watch::Receiver<bool>, mut line: impl FnMut(String)) -> Result<bool, String> {
    let mut child = c.spawn().map_err(|e| format!("could not be started: {e}"))?;
    let pid = child.id();
    let (tx, mut rx) = mpsc::unbounded_channel();
    lines(child.stdout.take().unwrap(), tx.clone());
    lines(child.stderr.take().unwrap(), tx);
    let deadline = tokio::time::sleep(limit);
    tokio::pin!(deadline);
    let status = loop {
        tokio::select! {
            Some(l) = rx.recv() => line(l),
            s = child.wait() => break s.map_err(|e| e.to_string())?,
            _ = &mut deadline => { stop(pid); return Err("took too long and was stopped".into()) }
            _ = cancel.wait_for(|c| *c) => { stop(pid); return Err("was stopped".into()) }
        }
    };
    // What was still in the pipes. A background process may keep them open, so don't wait for the end.
    while let Ok(Some(l)) = tokio::time::timeout(Duration::from_millis(300), rx.recv()).await {
        line(l);
    }
    Ok(status.success())
}

fn stop(pid: Option<u32>) {
    #[cfg(unix)]
    if let Some(pid) = pid {
        // Safety: kill has no memory effects; the negative id addresses the group created in `command`.
        unsafe { libc::kill(-(pid as i32), libc::SIGKILL) };
    }
    #[cfg(not(unix))]
    let _ = pid; // kill_on_drop ends the tool itself
}

/// Removes colour codes.
pub fn plain(s: &str) -> String {
    static RE: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07").unwrap());
    RE.replace_all(s, "").into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_tools_and_reports_their_errors() {
        let dir = std::env::temp_dir();
        assert!(find("sh").is_some() && find("no-such-tool-here").is_none());
        assert_eq!(run_blocking("sh", &["-c", "cat"], &dir, Some(b"hi".to_vec())).unwrap(), b"hi");
        assert_eq!(run_blocking("sh", &["-c", "echo bad >&2; exit 1"], &dir, None).unwrap_err(), "bad");
        assert_eq!(run_blocking("no-such-tool-here", &[], &dir, None).unwrap_err(), "no-such-tool-here is not installed, or not on your PATH");
        let out = tauri::async_runtime::block_on(output("sh", &["-c", "echo out"], &dir, Duration::from_secs(10)));
        assert_eq!(out.unwrap(), "out\n");
        let slow = tauri::async_runtime::block_on(output("sh", &["-c", "sleep 5"], &dir, Duration::from_millis(100)));
        assert_eq!(slow.unwrap_err(), "sh took too long and was stopped");
    }

    #[test]
    fn hands_over_lines_and_stops_in_time() {
        let dir = std::env::temp_dir();
        let mut got = vec![];
        lines_blocking("sh", &["-c", "echo a; echo b"], &dir, Duration::from_secs(10), |l| got.push(l.to_vec())).unwrap();
        assert_eq!(got, [b"a\n", b"b\n"]);
        assert_eq!(lines_blocking("sh", &["-c", "exit 1"], &dir, Duration::from_secs(10), |_| {}).unwrap_err(), "sh ended with an error");
        assert_eq!(
            lines_blocking("sh", &["-c", "while :; do echo x; done"], &dir, Duration::from_millis(50), |_| {}).unwrap_err(),
            "sh took too long and was stopped"
        );
    }

    #[test]
    fn streams_lines_until_stopped() {
        let dir = std::env::temp_dir();
        let (_stop, mut cancel) = watch::channel(false);
        let mut got = vec![];
        let c = command("sh", &["-c", "echo one; echo two >&2; exit 3"], &dir).unwrap();
        let ok = tauri::async_runtime::block_on(stream(c, Duration::from_secs(10), &mut cancel, |l| got.push(l))).unwrap();
        got.sort();
        assert_eq!((ok, got), (false, vec!["one".to_string(), "two".to_string()]));
        assert_eq!(plain("\x1b[31mred\x1b[0m"), "red");
    }
}
