use rhai::{Dynamic, Engine, Scope, AST};
use serde::{Deserialize, Serialize};
use tauri::Emitter;

// ── Greet (default scaffold, kept) ──────────────────────────────────────────
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

// ── Rhai simulation ──────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct SimCall {
    fn_name: String,
    state: serde_json::Value,
    ports: serde_json::Value,
    t: f64,
    dt: f64,
}

#[derive(Serialize)]
struct SimCallResult {
    fn_name: String,
    value: Option<serde_json::Value>,
    error: Option<String>,
}

/// Try calling a Rhai function with decreasing arity until one succeeds.
/// Supported signatures (in order):
///   fn Name(state, ports, t, dt)   — full step
///   fn Name(state, dt)             — step without ports/time
///   fn Name(state)                 — requirement check / init override
///   fn Name()                      — no-arg init
fn call_fn_try(
    engine: &Engine,
    ast: &AST,
    fn_name: &str,
    state: Dynamic,
    ports: Dynamic,
    t: f64,
    dt: f64,
) -> Result<Dynamic, Box<rhai::EvalAltResult>> {
    engine
        .call_fn::<Dynamic>(&mut Scope::new(), ast, fn_name, (state.clone(), ports.clone(), t, dt))
        .or_else(|_| engine.call_fn::<Dynamic>(&mut Scope::new(), ast, fn_name, (state.clone(), dt)))
        .or_else(|_| engine.call_fn::<Dynamic>(&mut Scope::new(), ast, fn_name, (state.clone(),)))
        .or_else(|_| engine.call_fn::<Dynamic>(&mut Scope::new(), ast, fn_name, ()))
}

// ── File I/O (bypasses frontend scope restrictions) ─────────────────────────

/// Write arbitrary text to a path. Used for files whose paths were not
/// obtained via a dialog (e.g. sim files derived from the .smd path).
#[tauri::command]
fn write_file(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content.as_bytes())
        .map_err(|e| format!("Write error: {e}"))
}

/// Read a file by path (bypasses frontend scope restrictions).
#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path)
        .map_err(|e| format!("Read error: {e}"))
}

// ── Project creation ────────────────────────────────────────────────────────

/// Create a project folder and write the `.smd` plus model-specific Rhai (`.sim.rs`) inside it.
/// Returns the final path of the `.smd` file.
#[tauri::command]
fn create_project(
    folder_path: String,
    smd_filename: String,
    smd_content: String,
    sim_filename: String,
    sim_content: String,
) -> Result<String, String> {
    use std::path::Path;
    let folder = Path::new(&folder_path);
    std::fs::create_dir_all(folder)
        .map_err(|e| format!("Could not create folder: {e}"))?;
    let smd_path = folder.join(&smd_filename);
    std::fs::write(&smd_path, smd_content.as_bytes())
        .map_err(|e| format!("Could not write SMD file: {e}"))?;
    let sim_path = folder.join(&sim_filename);
    std::fs::write(&sim_path, sim_content.as_bytes())
        .map_err(|e| format!("Could not write simulation file: {e}"))?;
    smd_path.to_str()
        .map(|s| s.to_owned())
        .ok_or_else(|| "Path contains non-UTF-8 characters".to_string())
}

/// Compile a Rhai script and report any syntax / parse errors.
/// Returns Ok(summary) on success or Err(error_message) on failure.
#[tauri::command]
fn check_rhai_script(script: String) -> Result<String, String> {
    let engine = Engine::new();
    match engine.compile(&script) {
        Ok(ast) => {
            let fn_count = ast.iter_functions().count();
            Ok(format!("Build OK — {fn_count} function(s) compiled"))
        }
        Err(e) => Err(e.to_string()),
    }
}

/// Compile a Rhai script and execute a batch of simulation function calls.
/// Returns one result per call in the same order.
#[tauri::command]
fn run_rhai_sim(script: String, calls: Vec<SimCall>) -> Vec<SimCallResult> {
    let engine = Engine::new();

    let ast: AST = match engine.compile(&script) {
        Ok(a) => a,
        Err(e) => {
            let msg = format!("Compile error: {e}");
            return calls
                .iter()
                .map(|c| SimCallResult {
                    fn_name: c.fn_name.clone(),
                    value: None,
                    error: Some(msg.clone()),
                })
                .collect();
        }
    };

    calls
        .iter()
        .map(|call| {
            let state = match rhai::serde::to_dynamic(call.state.clone()) {
                Ok(d) => d,
                Err(e) => {
                    return SimCallResult {
                        fn_name: call.fn_name.clone(),
                        value: None,
                        error: Some(format!("state serialize error: {e}")),
                    }
                }
            };
            let ports = match rhai::serde::to_dynamic(call.ports.clone()) {
                Ok(d) => d,
                Err(e) => {
                    return SimCallResult {
                        fn_name: call.fn_name.clone(),
                        value: None,
                        error: Some(format!("ports serialize error: {e}")),
                    }
                }
            };

            match call_fn_try(&engine, &ast, &call.fn_name, state, ports, call.t, call.dt) {
                Ok(result) => match rhai::serde::from_dynamic::<serde_json::Value>(&result) {
                    Ok(val) => SimCallResult {
                        fn_name: call.fn_name.clone(),
                        value: Some(val),
                        error: None,
                    },
                    Err(e) => SimCallResult {
                        fn_name: call.fn_name.clone(),
                        value: None,
                        error: Some(format!("result deserialize error: {e}")),
                    },
                },
                Err(e) => SimCallResult {
                    fn_name: call.fn_name.clone(),
                    value: None,
                    error: Some(e.to_string()),
                },
            }
        })
        .collect()
}

// ── Native menu ─────────────────────────────────────────────────────────────

fn build_menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, Submenu, PredefinedMenuItem};

    let new_item  = MenuItem::with_id(app, "new",  "New Project…", true, Some("CmdOrCtrl+N"))?;
    let open_item = MenuItem::with_id(app, "open", "Open…",        true, Some("CmdOrCtrl+O"))?;
    let sep       = PredefinedMenuItem::separator(app)?;
    let quit      = PredefinedMenuItem::quit(app, None)?;

    #[cfg(target_os = "macos")]
    {
        let about        = PredefinedMenuItem::about(app, None, None)?;
        let sep1         = PredefinedMenuItem::separator(app)?;
        let hide         = PredefinedMenuItem::hide(app, None)?;
        let hide_others  = PredefinedMenuItem::hide_others(app, None)?;
        let show_all     = PredefinedMenuItem::show_all(app, None)?;
        let sep2         = PredefinedMenuItem::separator(app)?;
        let app_menu     = Submenu::with_items(app, "Athena", true, &[
            &about, &sep1, &hide, &hide_others, &show_all, &sep2, &quit,
        ])?;
        let file_menu = Submenu::with_items(app, "File", true, &[
            &new_item, &open_item,
        ])?;
        let edit_sep  = PredefinedMenuItem::separator(app)?;
        let undo      = PredefinedMenuItem::undo(app, None)?;
        let redo      = PredefinedMenuItem::redo(app, None)?;
        let cut       = PredefinedMenuItem::cut(app, None)?;
        let copy      = PredefinedMenuItem::copy(app, None)?;
        let paste     = PredefinedMenuItem::paste(app, None)?;
        let sel_all   = PredefinedMenuItem::select_all(app, None)?;
        let edit_menu = Submenu::with_items(app, "Edit", true, &[
            &undo, &redo, &edit_sep, &cut, &copy, &paste, &sel_all,
        ])?;
        return Menu::with_items(app, &[&app_menu, &file_menu, &edit_menu]);
    }

    #[cfg(not(target_os = "macos"))]
    {
        let file_menu = Submenu::with_items(app, "File", true, &[
            &new_item, &open_item, &sep, &quit,
        ])?;
        return Menu::with_items(app, &[&file_menu]);
    }
}

// ── App entry point ──────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let menu = build_menu(&app.handle())?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            match event.id().as_ref() {
                "new"  => { let _ = app.emit("menu:new",  ()); }
                "open" => { let _ = app.emit("menu:open", ()); }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![greet, run_rhai_sim, check_rhai_script, create_project, write_file, read_file])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
