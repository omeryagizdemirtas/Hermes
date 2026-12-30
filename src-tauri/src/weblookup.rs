use url::Url;

const MAX_URLS: usize = 16;

/// Checks every address before any is opened: all of them open, or none does.
fn validate_lookup_urls(urls: &[String], local_only: bool) -> Result<Vec<Url>, String> {
    if local_only {
        return Err(
            "NDA / Yalnızca Yerel Mod açık: metin dış sözlük sitelerine gönderilmedi.".to_string(),
        );
    }
    if urls.len() > MAX_URLS {
        return Err(format!(
            "Tek seferde en fazla {MAX_URLS} sözlük açılabilir."
        ));
    }
    urls.iter()
        .map(|raw| {
            let url = Url::parse(raw).map_err(|_| "Sözlük adresi geçersiz.".to_string())?;
            if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
                return Err("Yalnızca http ve https adresleri açılabilir.".to_string());
            }
            if !url.username().is_empty() || url.password().is_some() {
                return Err("Sözlük adresi kullanıcı adı veya parola içeremez.".to_string());
            }
            Ok(url)
        })
        .collect()
}

/// Opens dictionary pages in the system browser.
#[tauri::command]
pub async fn open_web_lookup(urls: Vec<String>, local_only: bool) -> Result<(), String> {
    let urls = validate_lookup_urls(&urls, local_only)?;
    tokio::task::spawn_blocking(move || {
        for url in urls {
            open::that_detached(url.as_str())
                .map_err(|e| format!("Sistem tarayıcısı açılamadı: {e}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Sözlük açma görevi başarısız oldu: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::validate_lookup_urls;

    fn urls(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn nda_mode_blocks_every_address() {
        let err = validate_lookup_urls(&urls(&["https://tureng.com/tr/turkce-ingilizce/ev"]), true)
            .expect_err("NDA mode must block web lookups");
        assert!(err.contains("NDA"));
    }

    #[test]
    fn only_plain_web_addresses_are_opened() {
        for bad in [
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "ms-settings:",
            "calc.exe",
            "https://user:pass@example.com/",
        ] {
            assert!(
                validate_lookup_urls(&urls(&["https://sozluk.gov.tr/?ara=ev", bad]), false)
                    .is_err(),
                "{bad} must be rejected"
            );
        }
        assert!(validate_lookup_urls(&vec!["https://a.b/".to_string(); 17], false).is_err());
    }

    #[test]
    fn query_text_cannot_break_out_of_the_address() {
        let ok = validate_lookup_urls(&urls(&["https://sozluk.gov.tr/?ara=a\" & calc"]), false)
            .expect("valid");
        assert!(!ok[0].as_str().contains(['"', ' ']));
    }
}
