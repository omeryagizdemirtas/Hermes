//! The detachable live preview window. It only reads: the page asks the editor
//! window for the document over events (see `src/utils/previewSync.ts`).
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewUrl,
    WebviewWindowBuilder,
};

pub const MAIN_WINDOW: &str = "main";
pub const PREVIEW_WINDOW: &str = "preview";

#[derive(Debug, Clone, Copy, PartialEq)]
struct Screen {
    position: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
}

/// Centre of the first screen the editor is not on; None with a single screen.
fn position_on_other_screen(
    editor: Screen,
    screens: &[Screen],
    window: PhysicalSize<u32>,
) -> Option<PhysicalPosition<i32>> {
    let screen = screens.iter().find(|s| s.position != editor.position)?;
    let centre = |size: u32, window: u32| (size.saturating_sub(window) / 2) as i32;
    Some(PhysicalPosition::new(
        screen.position.x + centre(screen.size.width, window.width),
        screen.position.y + centre(screen.size.height, window.height),
    ))
}

fn to_screen(monitor: &tauri::Monitor) -> Screen {
    Screen {
        position: *monitor.position(),
        size: *monitor.size(),
    }
}

/// Opens the preview on the second screen if there is one, or brings it forward.
/// Async on purpose: building a window in a sync command deadlocks on Windows.
#[tauri::command]
pub async fn open_preview_window(app: AppHandle) -> Result<(), String> {
    let fail = |e: tauri::Error| format!("Önizleme penceresi açılamadı: {e}");

    if let Some(window) = app.get_webview_window(PREVIEW_WINDOW) {
        window.unminimize().map_err(fail)?;
        window.show().map_err(fail)?;
        return window.set_focus().map_err(fail);
    }

    let window = WebviewWindowBuilder::new(
        &app,
        PREVIEW_WINDOW,
        WebviewUrl::App("index.html?view=preview".into()),
    )
    .title("Hermes · Canlı önizleme")
    .inner_size(820.0, 900.0)
    .min_inner_size(420.0, 360.0)
    .visible(false)
    .build()
    .map_err(fail)?;

    let editor = app
        .get_webview_window(MAIN_WINDOW)
        .and_then(|w| w.current_monitor().ok().flatten());
    if let (Some(editor), Ok(screens), Ok(size)) =
        (editor, window.available_monitors(), window.outer_size())
    {
        let screens: Vec<Screen> = screens.iter().map(to_screen).collect();
        if let Some(position) = position_on_other_screen(to_screen(&editor), &screens, size) {
            window.set_position(position).map_err(fail)?;
        }
    }
    window.show().map_err(fail)
}

#[tauri::command]
pub async fn close_preview_window(app: AppHandle) -> Result<(), String> {
    match app.get_webview_window(PREVIEW_WINDOW) {
        Some(window) => window
            .destroy()
            .map_err(|e| format!("Önizleme penceresi kapatılamadı: {e}")),
        None => Ok(()),
    }
}

/// Neither window outlives its purpose: the preview closes with the editor, and
/// the editor stops sending when the preview is gone, however it was closed.
pub fn on_window_destroyed<R: Runtime>(app: &AppHandle<R>, label: &str) {
    if label == MAIN_WINDOW {
        if let Some(preview) = app.get_webview_window(PREVIEW_WINDOW) {
            let _ = preview.destroy();
        }
    } else if label == PREVIEW_WINDOW {
        let _ = app.emit_to(
            MAIN_WINDOW,
            "hermes://preview/to-editor",
            serde_json::json!({ "type": "closed" }),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(x: i32, y: i32, width: u32, height: u32) -> Screen {
        Screen {
            position: PhysicalPosition::new(x, y),
            size: PhysicalSize::new(width, height),
        }
    }

    #[test]
    fn preview_opens_centred_on_the_screen_without_the_editor() {
        let laptop = screen(0, 0, 1920, 1080);
        let left = screen(-2560, -200, 2560, 1440);
        let window = PhysicalSize::new(820, 940);
        assert_eq!(
            position_on_other_screen(laptop, &[laptop, left], window),
            Some(PhysicalPosition::new(-2560 + 870, -200 + 250))
        );
        assert_eq!(
            position_on_other_screen(left, &[laptop, left], window),
            Some(PhysicalPosition::new(550, 70))
        );
        assert_eq!(position_on_other_screen(laptop, &[laptop], window), None);
    }

    #[test]
    fn a_window_larger_than_the_screen_keeps_its_title_bar_visible() {
        let main = screen(0, 0, 1920, 1080);
        let small = screen(1920, 0, 800, 600);
        assert_eq!(
            position_on_other_screen(main, &[main, small], PhysicalSize::new(1000, 900)),
            Some(PhysicalPosition::new(1920, 0))
        );
    }
}
