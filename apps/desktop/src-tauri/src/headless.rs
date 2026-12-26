//! Runs the app with nothing for the person to see: it never comes to the front, and its windows are transparent and
//! take no clicks. Each window reports itself in view, so WebKit draws its frames. A launch being timed (`PLAINTASK_MEASURE_LAUNCH`) and a verification build (verify.rs) run this way.

use objc2::ffi::class_addMethod;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{msg_send, sel};
use tauri::plugin::{Builder, TauriPlugin};
use tauri::webview::PlatformWebview;
use tauri::{ActivationPolicy, App, Wry};

const OCCLUSION_STATE_VISIBLE: usize = 1 << 1;

pub fn run_unseen(mut app: App, on_hidden: fn(&PlatformWebview)) -> App {
    app.set_activation_policy(ActivationPolicy::Prohibited);
    app.handle().plugin(unseen_windows(on_hidden)).expect("the app could not hide its windows");
    app
}

fn unseen_windows(on_hidden: fn(&PlatformWebview)) -> TauriPlugin<Wry> {
    Builder::new("unseen-windows")
        .on_webview_ready(move |webview| {
            webview
                .with_webview(move |webview| {
                    hide_window(&webview);
                    on_hidden(&webview);
                })
                .expect("a window could not be hidden");
        })
        .build()
}

fn hide_window(webview: &PlatformWebview) {
    let window = webview.ns_window().cast::<AnyObject>();
    // SAFETY: `window` is this webview's live NSWindow, and with_webview runs this on the main thread, where AppKit
    // takes messages. `always_in_view` has the signature of occlusionState, which it overrides.
    unsafe {
        let _: () = msg_send![window, setAlphaValue: 0.0_f64];
        let _: () = msg_send![window, setIgnoresMouseEvents: true];
        let window_class: *const AnyClass = (*window).class();
        let always_in_view = std::mem::transmute::<extern "C-unwind" fn(*mut AnyObject, Sel) -> usize, Imp>(always_in_view);
        class_addMethod(window_class.cast_mut(), sel!(occlusionState), always_in_view, c"Q@:".as_ptr());
    }
}

extern "C-unwind" fn always_in_view(_window: *mut AnyObject, _selector: Sel) -> usize {
    OCCLUSION_STATE_VISIBLE
}
