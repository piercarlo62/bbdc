#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

/// Windows: start the host without a console window.
#[cfg(windows)]
const CREATENoWindow: u32 = 0x0800_0000; // CREATE_NO_WINDOW

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[cfg(unix)]
use std::os::unix::process::CommandExt;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

/// The MCV host process. Dropping it kills the whole process tree, so a Basalt
/// launcher cannot orphan its Python child when the app quits.
struct HostChild(Option<std::process::Child>);

impl HostChild {
    fn is_running(&mut self) -> bool {
        match self.0.as_mut() {
            Some(child) => child.try_wait().ok().flatten().is_none(),
            None => false,
        }
    }

    fn wait_for_exit(&mut self, timeout: Duration) {
        let deadline = Instant::now() + timeout;
        while self.is_running() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(200));
        }
    }
}

impl Drop for HostChild {
    fn drop(&mut self) {
        if let Some(mut child) = self.0.take() {
            kill_tree(child.id());
            let _ = child.wait();
        }
    }
}

/// Ask the host to stop Basalt (unload the model, then stop the server) and exit.
fn request_host_shutdown(port: u16) {
    use std::io::{Read, Write};
    use std::net::TcpStream;
    let Ok(addr) = format!("127.0.0.1:{port}").parse() else {
        return;
    };
    if let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_secs(2)) {
        let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
        let _ = stream.set_read_timeout(Some(Duration::from_secs(90)));
        let request = "POST /api/shutdown HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        let _ = stream.write_all(request.as_bytes());
        let mut buf = [0u8; 512];
        let _ = stream.read(&mut buf);
    }
}

/// Tauri returns extended-length paths (`\\?\C:\...`) on Windows; Node rejects those
/// as a module path, so strip the prefix before handing a path to the host.
fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    match text.strip_prefix("\\\\?\\") {
        Some(rest) => PathBuf::from(rest),
        None => path.to_path_buf(),
    }
}

fn shell_log(data_dir: &Path, message: &str) {
    use std::io::Write;
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(data_dir.join("shell.log"))
    {
        let _ = writeln!(file, "{message}");
    }
}

fn data_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("MCV_DATA_DIR") {
        if !dir.trim().is_empty() {
            return PathBuf::from(dir);
        }
    }
    #[cfg(target_os = "windows")]
    let base = std::env::var("APPDATA").unwrap_or_default();
    #[cfg(not(target_os = "windows"))]
    let base = std::env::var("HOME").unwrap_or_default();
    PathBuf::from(base).join("MCV")
}

fn kill_tree(pid: u32) {
    if cfg!(target_os = "windows") {
        let _ = Command::new("taskkill")
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    } else {
        let _ = Command::new("kill").args(["-9", &format!("-{pid}")]).status();
    }
}

fn spawn(program: &str, args: &[String], cwd: &Path, data_dir: &Path) -> Option<std::process::Child> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .current_dir(cwd)
        .env("MCV_DATA_DIR", data_dir)
        // The host needs the app's own path so an update can put it back afterwards.
        .env(
            "MCV_APP_EXE",
            std::env::current_exe().unwrap_or_else(|_| PathBuf::from("")),
        )
        // The host stops Basalt when this shell dies unexpectedly.
        .env("MCV_HOST_WATCHDOG", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATENoWindow);
    #[cfg(unix)]
    cmd.process_group(0);
    cmd.spawn().ok()
}

fn spawn_host(data_dir: &Path, resource_dir: &Path) -> Option<std::process::Child> {
    let host_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("host");
    if let Ok(command) = std::env::var("MCV_HOST_CMD") {
        let mut parts: Vec<String> = command.split_whitespace().map(str::to_string).collect();
        if parts.is_empty() {
            return None;
        }
        let program = parts.remove(0);
        return spawn(&program, &parts, &host_dir, data_dir);
    }
    if cfg!(debug_assertions) {
        return spawn(
            "node",
            &[
                "--import".to_string(),
                "tsx".to_string(),
                "server/index.ts".to_string(),
            ],
            &host_dir,
            data_dir,
        );
    }
    let script = resource_dir.join("index.cjs");
    if !script.exists() {
        return None;
    }
    spawn("node", &[script.to_string_lossy().to_string()], resource_dir, data_dir)
}

fn wait_for_port(file: &Path, timeout: Duration) -> Option<u16> {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if let Ok(text) = std::fs::read_to_string(file) {
            if let Ok(port) = text.trim().parse::<u16>() {
                if port > 0 {
                    return Some(port);
                }
            }
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    None
}

/// Quit the app. The host schedules the update installer before asking for this.
#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

/// Watch for the host asking the app to quit (the page may be unable to call a command itself).
fn watch_quit_flag(app: tauri::AppHandle, data_dir: PathBuf) {
    let flag = data_dir.join("quit.flag");
    std::thread::spawn(move || loop {
        if flag.exists() {
            let _ = std::fs::remove_file(&flag);
            app.exit(0);
            break;
        }
        std::thread::sleep(Duration::from_millis(400));
    });
}

#[tauri::command]
fn open_external_url(url: String) {
    let trimmed = url.trim();
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        open_external(trimmed);
    }
}

/// Open a web address in the default browser instead of the webview.
fn open_external(url: &str) {
    let _ = Command::new("cmd")
        .args(["/C", "start", "", url])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

#[tauri::command]
async fn pick_files(app: tauri::AppHandle, default_path: Option<String>) -> Result<Vec<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel::<Vec<String>>();
    let mut builder = app.dialog().file();
    if let Some(dir) = default_path.filter(|value| !value.is_empty()) {
        builder = builder.set_directory(dir);
    }
    builder.pick_files(move |files| {
        let paths = files
            .map(|list| {
                list.into_iter()
                    .filter_map(|path| path.as_path().map(|value| value.to_string_lossy().to_string()))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        let _ = tx.send(paths);
    });
    Ok(rx.recv().unwrap_or_default())
}

#[tauri::command]
async fn pick_folder(app: tauri::AppHandle, default_path: Option<String>) -> Result<Option<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel::<Option<String>>();
    let mut builder = app.dialog().file();
    if let Some(dir) = default_path.filter(|value| !value.is_empty()) {
        builder = builder.set_directory(dir);
    }
    builder.pick_folder(move |folder| {
        let _ = tx.send(folder.and_then(|path| path.as_path().map(|value| value.to_string_lossy().to_string())));
    });
    Ok(rx.recv().ok().flatten())
}

#[tauri::command]
async fn export_file(name: String, contents: String) -> Result<String, String> {
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map_err(|_| "cannot find the user folder".to_string())?;
    let dir = std::path::Path::new(&home).join("Downloads");
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join(name);
    std::fs::write(&path, contents).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
async fn save_file(app: tauri::AppHandle, default_path: Option<String>, contents: String) -> Result<(), String> {
    let (tx, rx) = std::sync::mpsc::channel::<Option<String>>();
    let mut builder = app.dialog().file();
    if let Some(name) = default_path.filter(|value| !value.is_empty()) {
        builder = builder.set_file_name(name);
    }
    builder.save_file(move |path| {
        let _ = tx.send(path.and_then(|value| value.as_path().map(|p| p.to_string_lossy().to_string())));
    });
    let path = rx.recv().ok().flatten().ok_or_else(|| "cancelled".to_string())?;
    std::fs::write(&path, contents).map_err(|e| e.to_string())
}

fn main() {
    let data_dir = data_dir();
    let _ = std::fs::create_dir_all(&data_dir);
    let port_file = data_dir.join("host.port");
    let _ = std::fs::remove_file(&port_file);
    let port_file_for_exit = port_file.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            let resource_dir = plain(&app.path().resource_dir().unwrap_or_else(|_| PathBuf::from(".")));
            shell_log(&data_dir, &format!("resource_dir={resource_dir:?}"));
            let child = spawn_host(&data_dir, &resource_dir);
            shell_log(&data_dir, &format!("host spawned={}", child.is_some()));
            let port = wait_for_port(&port_file, Duration::from_secs(90));
            shell_log(&data_dir, &format!("port={port:?}"));
            match port {
                Some(port) => {
                    let url = format!("http://127.0.0.1:{port}/");
                    WebviewWindowBuilder::new(
                        app,
                        "main",
                        WebviewUrl::External(url.parse().expect("a valid http url")),
                    )
                    .title("BBDC")
                    .inner_size(1200.0, 800.0)
                    .min_inner_size(900.0, 600.0)
                    // Hand file drops to the page so the chat can attach them (HTML5 drag events).
                    .disable_drag_drop_handler()
                    // Links leave the app: open them in the default browser rather than the webview.
                    .on_navigation(|url| {
                        let text = url.as_str();
                        if text.starts_with("http://") || text.starts_with("https://") {
                            if !text.starts_with("http://127.0.0.1") && !text.starts_with("http://localhost") {
                                open_external(text);
                                return false;
                            }
                        }
                        true
                    })
                    .build()?;
                }
                None => {
                    eprintln!("MCV: the host did not report a port; is node installed?");
                    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                        .title("BBDC")
                        .inner_size(1200.0, 800.0)
                        .disable_drag_drop_handler()
                        .on_navigation(|url| {
                            let text = url.as_str();
                            if text.starts_with("http://") || text.starts_with("https://") {
                                if !text.starts_with("http://127.0.0.1") && !text.starts_with("http://localhost") {
                                    open_external(text);
                                    return false;
                                }
                            }
                            true
                        })
                        .build()?;
                }
            }
            app.manage(Arc::new(Mutex::new(HostChild(child))));
            watch_quit_flag(app.handle().clone(), data_dir.clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_files,
            pick_folder,
            save_file,
            export_file,
            quit_app,
            open_external_url
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(move |app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                // Ask the host to unload the model and stop Basalt before the host dies.
                let port = std::fs::read_to_string(&port_file_for_exit)
                    .ok()
                    .and_then(|text| text.trim().parse::<u16>().ok());
                if let Some(port) = port {
                    request_host_shutdown(port);
                    if let Some(state) = app_handle.try_state::<Arc<Mutex<HostChild>>>() {
                        if let Ok(mut child) = state.lock() {
                            child.wait_for_exit(Duration::from_secs(60));
                        }
                    }
                }
            }
        });
}
