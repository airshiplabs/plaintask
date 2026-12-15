//! The verification channel: a check drives this app's own windows through files in a folder the app can reach.
//! Compiled only with the cargo feature `verify`, which no release build sets, and started only when
//! `PLAINTASK_VERIFY` names a folder and the build is not under the released identifier. A request is a JSON file in
//! `<folder>/in`; its answer is the file of the same name in `<folder>/out`. The verify-desktop-app skill drives it.
//! A build with the feature is headless (headless.rs).

use std::fs;
use std::path::{Path, PathBuf};
use std::ptr::null_mut;
use std::sync::atomic::{AtomicPtr, Ordering};
use std::time::Duration;

use block2::RcBlock;
use objc2::ffi::class_addMethod;
use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
use objc2::{class, msg_send, sel};
use objc2_foundation::{NSData, NSString};
use serde_json::{json, Value};
use tauri::webview::PlatformWebview;
use tauri::{App, AppHandle, Listener, Manager, WebviewWindow};

const RELEASED: &str = "com.airshiplabs.plaintask";
const VARIABLE: &str = "PLAINTASK_VERIFY";
const REPLY: &str = "verify-reply";
const POLL: Duration = Duration::from_millis(25);
const WINDOW_MENU_ITEMS: [&str; 2] = ["about", "settings"];
const PNG: usize = 4;

static KEY_WINDOW: AtomicPtr<AnyObject> = AtomicPtr::new(null_mut());

#[derive(serde::Deserialize)]
struct Request {
    id: String,
    op: String,
    window: Option<String>,
    script: Option<String>,
    menu: Option<String>,
    #[serde(default)]
    takes_key: bool,
}

pub fn headless(app: App) -> App {
    crate::headless::run_unseen(app, take_key)
}

fn take_key(webview: &PlatformWebview) {
    let window = webview.ns_window().cast::<AnyObject>();
    // SAFETY: `window` is this webview's live NSWindow, and both callers run this on the main thread, where AppKit takes
    // messages. The window it replaces is live too: the channel closes no window. `is_key` has the signature of
    // isKeyWindow, which it overrides.
    unsafe {
        let window_class: *const AnyClass = (*window).class();
        let is_key = std::mem::transmute::<extern "C-unwind" fn(*mut AnyObject, Sel) -> Bool, Imp>(is_key);
        class_addMethod(window_class.cast_mut(), sel!(isKeyWindow), is_key, c"B@:".as_ptr());
        let previous = KEY_WINDOW.swap(window, Ordering::SeqCst);
        if previous == window {
            return;
        }
        if !previous.is_null() {
            post("NSWindowDidResignKeyNotification", previous);
        }
        post("NSWindowDidBecomeKeyNotification", window);
    }
}

unsafe fn post(name: &str, window: *mut AnyObject) {
    let notifications: *mut AnyObject = msg_send![class!(NSNotificationCenter), defaultCenter];
    let _: () = msg_send![notifications, postNotificationName: &*NSString::from_str(name), object: window];
}

extern "C-unwind" fn is_key(window: *mut AnyObject, _selector: Sel) -> Bool {
    Bool::new(window == KEY_WINDOW.load(Ordering::SeqCst))
}

pub fn start(app: &AppHandle) {
    let Some(dir) = std::env::var_os(VARIABLE).map(PathBuf::from) else { return };
    if app.config().identifier == RELEASED {
        eprintln!("plaintask: {VARIABLE} is set, and the verification channel never starts under {RELEASED}");
        return;
    }
    let (requests, answers) = (dir.join("in"), dir.join("out"));
    if let Err(e) = fs::create_dir_all(&requests).and_then(|()| fs::create_dir_all(&answers)) {
        eprintln!("plaintask: could not make the verification channel in {}: {e}", dir.display());
        return;
    }
    let replies = answers.clone();
    app.listen_any(REPLY, move |event| {
        if let Ok(reply) = serde_json::from_str::<Value>(event.payload()) {
            if let Some(id) = reply["id"].as_str().filter(|id| is_id(id)) {
                answer(&replies, id, &reply);
            }
        }
    });
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(POLL);
        for file in waiting(&requests) {
            let text = fs::read_to_string(&file);
            let _ = fs::remove_file(&file);
            if let Some(request) = text.ok().and_then(|text| serde_json::from_str::<Request>(&text).ok()).filter(|request| is_id(&request.id)) {
                handle(&app, &answers, request);
            }
        }
    });
    eprintln!("plaintask: the verification channel is open in {}", dir.display());
}

fn is_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn waiting(requests: &Path) -> Vec<PathBuf> {
    let Ok(listed) = fs::read_dir(requests) else { return Vec::new() };
    let mut files: Vec<PathBuf> = listed.filter_map(|item| item.ok().map(|item| item.path())).filter(|path| path.extension().is_some_and(|ext| ext == "json")).collect();
    files.sort();
    files
}

fn answer(answers: &Path, id: &str, body: &Value) {
    let temp = answers.join(format!(".{id}.tmp"));
    let written = fs::write(&temp, body.to_string()).and_then(|()| fs::rename(&temp, answers.join(format!("{id}.json"))));
    if let Err(e) = written {
        eprintln!("plaintask: could not answer verification request {id}: {e}");
    }
}

fn handle(app: &AppHandle, answers: &Path, request: Request) {
    let result = match request.op.as_str() {
        "eval" => eval(app, &request),
        "windows" => Ok(Some(windows(app))),
        "menu" => menu(app, &request),
        "shot" => shot(app, answers, &request),
        other => Err(format!("{other:?} is not a verification operation")),
    };
    match result {
        Ok(None) => {}
        Ok(Some(value)) => answer(answers, &request.id, &json!({ "id": request.id, "ok": true, "value": value })),
        Err(error) => answer(answers, &request.id, &json!({ "id": request.id, "ok": false, "error": error })),
    }
}

fn window_of(app: &AppHandle, request: &Request) -> Result<WebviewWindow, String> {
    let label = request.window.as_deref().unwrap_or("main");
    app.get_webview_window(label).ok_or_else(|| format!("no window named {label:?} is open"))
}

fn eval(app: &AppHandle, request: &Request) -> Result<Option<Value>, String> {
    let window = window_of(app, request)?;
    let script = request.script.as_deref().ok_or("eval needs a script")?;
    let id = Value::from(request.id.as_str());
    let wrapped = format!(
        "(async () => {{ const reply = payload => window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {{ event: '{REPLY}', payload }}); \
         try {{ const value = await (async () => {{ {script}\n }})(); await reply({{ id: {id}, ok: true, value: value === undefined ? null : value }}); }} \
         catch (error) {{ await reply({{ id: {id}, ok: false, error: [String(error), error && error.stack].filter(Boolean).join(' | ') }}); }} }})();"
    );
    if request.takes_key {
        window.with_webview(|webview| take_key(&webview)).map_err(|e| e.to_string())?;
    }
    window.eval(wrapped).map_err(|e| e.to_string())?;
    Ok(None)
}

fn windows(app: &AppHandle) -> Value {
    let mut open: Vec<(String, WebviewWindow)> = app.webview_windows().into_iter().collect();
    open.sort_by(|a, b| a.0.cmp(&b.0));
    open.into_iter()
        .map(|(label, window)| {
            let size = window.inner_size().unwrap_or_default();
            json!({
                "label": label,
                "title": window.title().unwrap_or_default(),
                "visible": window.is_visible().unwrap_or(false),
                "focused": window.is_focused().unwrap_or(false),
                "width": size.width,
                "height": size.height,
                "scale": window.scale_factor().unwrap_or(1.0),
            })
        })
        .collect()
}

fn menu(app: &AppHandle, request: &Request) -> Result<Option<Value>, String> {
    let id = request.menu.clone().ok_or("menu needs an item id")?;
    if !WINDOW_MENU_ITEMS.contains(&id.as_str()) {
        return Err(format!("{id:?} is not a menu item this channel picks: it picks {WINDOW_MENU_ITEMS:?}"));
    }
    let handle = app.clone();
    app.run_on_main_thread(move || {
        crate::about::on_menu_event(&handle, &tauri::menu::MenuId::new(&id));
        if let Some(window) = handle.get_webview_window(&id) {
            if let Err(e) = window.with_webview(|webview| take_key(&webview)) {
                eprintln!("plaintask: the {id} window could not take the keyboard: {e}");
            }
        }
    })
    .map_err(|e| e.to_string())?;
    Ok(Some(Value::Null))
}

fn shot(app: &AppHandle, answers: &Path, request: &Request) -> Result<Option<Value>, String> {
    let window = window_of(app, request)?;
    let (answers, id) = (answers.to_path_buf(), request.id.clone());
    window
        .with_webview(move |webview| {
            let png = answers.join(format!("{id}.png"));
            let done = RcBlock::new(move |image: *mut AnyObject, _error: *mut AnyObject| {
                // SAFETY: WebKit calls this block on the main thread with an NSImage or nil, which is all write_png takes.
                let body = match unsafe { write_png(image, &png) } {
                    Ok(bytes) => json!({ "id": id, "ok": true, "value": { "png": png.display().to_string(), "bytes": bytes } }),
                    Err(error) => json!({ "id": id, "ok": false, "error": error }),
                };
                answer(&answers, &id, &body);
            });
            let view = webview.inner().cast::<AnyObject>();
            let whole_page: *const AnyObject = std::ptr::null();
            // SAFETY: `inner` is this window's live WKWebView, and this closure runs on the main thread, where
            // WKWebView takes messages. The block is copied by WebKit and outlives this call.
            let _: () = unsafe { msg_send![view, takeSnapshotWithConfiguration: whole_page, completionHandler: &*done] };
        })
        .map_err(|e| e.to_string())?;
    Ok(None)
}

unsafe fn write_png(image: *mut AnyObject, png: &Path) -> Result<usize, String> {
    if image.is_null() {
        return Err("WKWebView gave no picture of the page".to_string());
    }
    let tiff: *mut AnyObject = msg_send![image, TIFFRepresentation];
    let bitmap: *mut AnyObject = msg_send![class!(NSBitmapImageRep), imageRepWithData: tiff];
    let no_properties: *mut AnyObject = msg_send![class!(NSDictionary), dictionary];
    let data: *mut NSData = msg_send![bitmap, representationUsingType: PNG, properties: no_properties];
    let Some(data) = data.as_ref() else { return Err("AppKit could not encode the picture as PNG".to_string()) };
    let bytes = data.to_vec();
    fs::write(png, &bytes).map_err(|e| format!("Could not save {}: {e}", png.display()))?;
    Ok(bytes.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_id_is_a_file_name_and_never_a_path() {
        for id in ["1", "step-12", "a_B-9"] {
            assert!(is_id(id), "{id} names a request");
        }
        for id in ["", "../out", "a/b", "a.json", "a b", &"x".repeat(65)] {
            assert!(!is_id(id), "{id:?} was taken as a request id");
        }
    }

    #[test]
    fn requests_are_taken_in_name_order_and_only_json_files() {
        let dir = std::env::temp_dir().join(format!("plaintask-verify-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        for name in ["0002.json", "0001.json", ".0003.tmp", "notes.txt"] {
            fs::write(dir.join(name), "{}").unwrap();
        }
        let names: Vec<String> = waiting(&dir).iter().map(|path| path.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, ["0001.json", "0002.json"]);
        answer(&dir, "0001", &json!({ "id": "0001", "ok": true, "value": 3 }));
        assert_eq!(fs::read_to_string(dir.join("0001.json")).unwrap(), r#"{"id":"0001","ok":true,"value":3}"#);
        let _ = fs::remove_dir_all(&dir);
    }
}
