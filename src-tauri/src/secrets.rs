use keyring::{Entry, Error as KeyringError};
use serde::Serialize;

pub const KEYRING_SERVICE: &str = "com.hermes.cat";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyStatus {
    pub has_key: bool,
    pub masked_hint: Option<String>,
}

fn resolve_key_name(provider: &str) -> Result<&'static str, String> {
    match provider.trim().to_ascii_lowercase().as_str() {
        "gemini" => Ok("gemini_api_key"),
        "local" => Ok("local_llm_token"),
        "deepl" => Ok("deepl_api_key"),
        _ => Err("Geçersiz AI sağlayıcı anahtar kimliği.".to_string()),
    }
}

fn map_keyring_error(err: KeyringError, action: &str) -> String {
    match err {
        KeyringError::NoStorageAccess(_) => format!(
            "İşletim sistemi anahtar kasasına erişilemedi ({action}). Minimal Linux ortamlarında Secret Service / D-Bus servisi etkin olmalıdır."
        ),
        KeyringError::PlatformFailure(_) => format!(
            "İşletim sistemi anahtar kasası yanıt vermedi ({action}). Lütfen kasa kilidinin açık olduğundan emin olun."
        ),
        KeyringError::TooLong(_, _) => {
            "API anahtarı işletim sistemi anahtar kasası için fazla uzun.".to_string()
        }
        KeyringError::Invalid(_, _) => {
            "Geçersiz anahtar kasası girdisi.".to_string()
        }
        KeyringError::Ambiguous(_) => format!(
            "Anahtar kasasında çakışan kayıt bulundu ({action}). Lütfen eski kaydı silip yeniden kaydedin."
        ),
        KeyringError::NoEntry => "Anahtar kasasında kayıtlı anahtar bulunamadı.".to_string(),
        _ => format!("İşletim sistemi anahtar kasası hatası ({action})."),
    }
}

pub fn mask_secret_hint(secret: &str) -> String {
    let chars: Vec<char> = secret.trim().chars().collect();
    if chars.len() >= 8 {
        let tail: String = chars[chars.len() - 4..].iter().collect();
        format!("••••{tail}")
    } else {
        "••••".to_string()
    }
}

fn open_entry(provider: &str) -> Result<Entry, String> {
    let key_name = resolve_key_name(provider)?;
    Entry::new(KEYRING_SERVICE, key_name).map_err(|e| map_keyring_error(e, "kasa başlatma"))
}

/// Internal Rust-only secret reader. NEVER expose this as a Tauri IPC command!
pub fn read_secret_internal(provider: &str) -> Result<Option<String>, String> {
    let entry = open_entry(provider)?;
    match entry.get_password() {
        Ok(secret) => {
            let trimmed = secret.trim().to_string();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed))
            }
        }
        Err(KeyringError::NoEntry) => Ok(None),
        Err(err) => Err(map_keyring_error(err, "okuma")),
    }
}

/// Saves an API key directly into the OS Keychain and returns ONLY boolean + masked last-4 hint.
#[tauri::command]
pub fn save_api_key(provider: String, api_key: String) -> Result<ApiKeyStatus, String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return delete_api_key(provider);
    }

    let entry = open_entry(&provider)?;
    entry
        .set_password(trimmed)
        .map_err(|e| map_keyring_error(e, "kaydetme"))?;

    Ok(ApiKeyStatus {
        has_key: true,
        masked_hint: Some(mask_secret_hint(trimmed)),
    })
}

/// Deletes an API key from the OS Keychain (idempotent if already absent).
#[tauri::command]
pub fn delete_api_key(provider: String) -> Result<ApiKeyStatus, String> {
    let entry = open_entry(&provider)?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(ApiKeyStatus {
            has_key: false,
            masked_hint: None,
        }),
        Err(err) => Err(map_keyring_error(err, "silme")),
    }
}

/// Returns whether a key exists and its masked last-4 hint — NEVER returns the raw secret.
#[tauri::command]
pub fn get_api_key_status(provider: String) -> Result<ApiKeyStatus, String> {
    match read_secret_internal(&provider)? {
        Some(secret) => Ok(ApiKeyStatus {
            has_key: true,
            masked_hint: Some(mask_secret_hint(&secret)),
        }),
        None => Ok(ApiKeyStatus {
            has_key: false,
            masked_hint: None,
        }),
    }
}

/// Returns whether an API key is stored in the OS Keychain for the given provider.
#[tauri::command]
pub fn has_api_key(provider: String) -> Result<bool, String> {
    Ok(read_secret_internal(&provider)?.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_only_last_four_for_long_secrets_and_hides_short_secrets() {
        assert_eq!(mask_secret_hint("AIzaSyD1234567890abcd"), "••••abcd");
        assert_eq!(mask_secret_hint("12345678"), "••••5678");
        assert_eq!(mask_secret_hint("short"), "••••");
        assert_eq!(mask_secret_hint("   "), "••••");
    }

    #[test]
    fn rejects_unknown_provider_names() {
        assert!(resolve_key_name("gemini").is_ok());
        assert!(resolve_key_name("local").is_ok());
        assert!(resolve_key_name("arbitrary_key").is_err());
        assert!(resolve_key_name("../etc/passwd").is_err());
    }
}
