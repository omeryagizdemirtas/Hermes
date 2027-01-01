use base64::Engine;
use std::fs::OpenOptions;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

/// The folder the user picked for exporting several files; the page cannot name another.
#[derive(Default)]
pub struct ExportFolder(Mutex<Option<PathBuf>>);

fn sanitize_default_filename(raw: &str) -> String {
    let file_only = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(raw)
        .trim();

    let cleaned: String = file_only
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            c if c.is_control() => '-',
            other => other,
        })
        .collect();

    let trimmed = cleaned.trim_matches(|c: char| c == '.' || c.is_whitespace());
    if trimmed.is_empty() {
        "hermes-cikti.txt".to_string()
    } else {
        trimmed.to_string()
    }
}

fn filter_for_extension(ext: &str) -> (&'static str, Vec<&'static str>) {
    match ext {
        "docx" => ("Word Belgesi (*.docx)", vec!["docx"]),
        "xlsx" => ("Excel Çalışma Kitabı (*.xlsx)", vec!["xlsx"]),
        "pptx" => ("PowerPoint Sunumu (*.pptx)", vec!["pptx"]),
        "resx" => (".NET Kaynak Dosyası (*.resx)", vec!["resx"]),
        "srt" => ("SubRip Altyazı Dosyası (*.srt)", vec!["srt"]),
        "json" => ("JSON Yerelleştirme Dosyası (*.json)", vec!["json"]),
        "yaml" => ("YAML Yerelleştirme Dosyası (*.yaml)", vec!["yaml", "yml"]),
        "yml" => ("YAML Yerelleştirme Dosyası (*.yml)", vec!["yml", "yaml"]),
        "po" => ("Gettext Çeviri Dosyası (*.po)", vec!["po", "pot"]),
        "pot" => ("Gettext Şablon Dosyası (*.pot)", vec!["pot", "po"]),
        "xliff" => ("XLIFF Çeviri Dosyası (*.xliff)", vec!["xliff", "xlf"]),
        "xlf" => ("XLIFF Çeviri Dosyası (*.xlf)", vec!["xlf", "xliff"]),
        "sdlxliff" => ("Trados SDLXLIFF Dosyası (*.sdlxliff)", vec!["sdlxliff"]),
        "sdlrpx" => ("Trados Dönüş Paketi (*.sdlrpx)", vec!["sdlrpx"]),
        "mqxliff" => ("memoQ MQXLIFF Dosyası (*.mqxliff)", vec!["mqxliff"]),
        "tmx" => ("TMX Çeviri Belleği (*.tmx)", vec!["tmx"]),
        "tbx" => ("TBX Terimce Dosyası (*.tbx)", vec!["tbx"]),
        "xml" => ("XML Rapor Dosyası (*.xml)", vec!["xml"]),
        "csv" => ("CSV Tablo Dosyası (*.csv)", vec!["csv"]),
        "md" => ("Markdown Dosyası (*.md)", vec!["md"]),
        "html" => ("HTML QA Sertifikası (*.html)", vec!["html"]),
        "txt" => ("Düz Metin Dosyası (*.txt)", vec!["txt"]),
        _ => ("Tüm Dosyalar (*.*)", vec!["*"]),
    }
}

#[tauri::command]
pub async fn save_export_file(
    app: AppHandle,
    default_name: String,
    content_base64: String,
) -> Result<Option<String>, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(content_base64.trim())
        .map_err(|e| format!("Dışa aktarma verisi çözümlenemedi: {e}"))?;

    let safe_name = sanitize_default_filename(&default_name);
    let ext = PathBuf::from(&safe_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let default_dir = app.path().download_dir().ok();

    let chosen_path = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new().set_file_name(&safe_name);
        if let Some(dir) = default_dir
            && dir.exists()
        {
            dialog = dialog.set_directory(dir);
        }
        if !ext.is_empty() {
            let (label, exts) = filter_for_extension(&ext);
            dialog = dialog.add_filter(label, &exts);
        }
        dialog.save_file()
    })
    .await
    .map_err(|e| format!("Kaydetme penceresi açılamadı: {e}"))?;

    let Some(target_path) = chosen_path else {
        return Ok(None);
    };

    if let Some(parent) = target_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Hedef klasör oluşturulamadı: {e}"))?;
    }

    std::fs::write(&target_path, &bytes)
        .map_err(|e| format!("Dosya diske kaydedilemedi: {e}"))?;

    Ok(Some(target_path.to_string_lossy().into_owned()))
}

/// Writes a file that must not replace another one: `ad.docx`, then `ad (2).docx`.
fn write_new_file(folder: &Path, name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or(name);
    let ext = path.extension().and_then(|e| e.to_str());
    for n in 1..1000 {
        let numbered = match (n, ext) {
            (1, _) => name.to_string(),
            (_, Some(ext)) => format!("{stem} ({n}).{ext}"),
            (_, None) => format!("{stem} ({n})"),
        };
        let target = folder.join(numbered);
        match OpenOptions::new().write(true).create_new(true).open(&target) {
            Ok(mut file) => {
                if let Err(e) = file.write_all(bytes).and_then(|()| file.sync_all()) {
                    drop(file);
                    // Half a document must not look like a finished one
                    let _ = std::fs::remove_file(&target);
                    return Err(format!("Dosya diske kaydedilemedi: {e}"));
                }
                return Ok(target);
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {}
            Err(e) => return Err(format!("Dosya diske kaydedilemedi: {e}")),
        }
    }
    Err("Klasörde aynı adlı çok fazla dosya var.".to_string())
}

#[tauri::command]
pub async fn choose_export_folder(
    app: AppHandle,
    state: State<'_, ExportFolder>,
) -> Result<Option<String>, String> {
    let default_dir = app.path().download_dir().ok();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new().set_title("Dosyaların kaydedileceği klasörü seçin");
        if let Some(dir) = default_dir
            && dir.exists()
        {
            dialog = dialog.set_directory(dir);
        }
        dialog.pick_folder()
    })
    .await
    .map_err(|e| format!("Klasör seçme penceresi açılamadı: {e}"))?;
    let shown = chosen.as_ref().map(|p| p.to_string_lossy().into_owned());
    *state.0.lock().map_err(|e| e.to_string())? = chosen;
    Ok(shown)
}

/// Saves one file into the chosen folder and returns the name it got.
#[tauri::command]
pub async fn save_to_export_folder(
    state: State<'_, ExportFolder>,
    file_name: String,
    content_base64: String,
) -> Result<String, String> {
    let folder = state
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Önce bir klasör seçin.")?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(content_base64.trim())
            .map_err(|e| format!("Dışa aktarma verisi çözümlenemedi: {e}"))?;
        let path = write_new_file(&folder, &sanitize_default_filename(&file_name), &bytes)?;
        Ok(path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or(file_name))
    })
    .await
    .map_err(|e| format!("Dışa aktarma görevi başarısız oldu: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_replaces_a_file_that_is_already_there() {
        let dir = std::env::temp_dir().join(format!("hermes_export_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("rapor-ceviri.docx"), b"mine").unwrap();
        let second = write_new_file(&dir, "rapor-ceviri.docx", b"new").unwrap();
        let third = write_new_file(&dir, "rapor-ceviri.docx", b"newer").unwrap();
        assert!(second.ends_with("rapor-ceviri (2).docx"));
        assert!(third.ends_with("rapor-ceviri (3).docx"));
        assert_eq!(std::fs::read(dir.join("rapor-ceviri.docx")).unwrap(), b"mine");
        assert_eq!(std::fs::read(second).unwrap(), b"new");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn provides_specific_save_dialog_filters_for_all_supported_formats() {
        for ext in [
            "xlsx", "pptx", "resx", "sdlxliff", "sdlrpx", "mqxliff", "po", "pot", "yaml", "yml", "xml",
        ] {
            let (label, exts) = filter_for_extension(ext);
            assert_ne!(
                exts,
                vec!["*"],
                "Extension .{ext} fell back to wildcard *.* filter ({label})"
            );
            assert!(
                exts.contains(&ext),
                "Filter for .{ext} should include '{ext}', got {exts:?}"
            );
        }
    }
}
