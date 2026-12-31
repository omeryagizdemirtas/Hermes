use crate::secrets;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::time::Duration;
use tauri::State;
use url::{Host, Url};

pub const DEFAULT_GEMINI_MODEL: &str = "gemini-2.5-flash";
pub const DEFAULT_LOCAL_BASE_URL: &str = "http://localhost:11434/v1";

pub struct LlmHttpClient(pub Client);

impl LlmHttpClient {
    pub fn new() -> Result<Self, String> {
        let client = Client::builder()
            .user_agent("Hermes-CAT/1.3")
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| format!("HTTP istemcisi başlatılamadı: {e}"))?;
        Ok(Self(client))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LlmProvider {
    Gemini,
    Local,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmTranslateRequest {
    pub provider: LlmProvider,
    pub model: String,
    pub local_base_url: Option<String>,
    pub prompt: String,
    pub local_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmTranslateResponse {
    pub translation: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmSemanticQaRequest {
    pub provider: LlmProvider,
    pub model: String,
    pub local_base_url: Option<String>,
    pub prompt: String,
    pub local_only: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawAiQaIssue {
    pub segment_index: i64,
    pub category: String,
    pub severity: String,
    pub title: String,
    pub description: String,
    pub suggested_fix: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmSemanticQaResponse {
    pub issues: Vec<RawAiQaIssue>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmTestConnectionRequest {
    pub provider: LlmProvider,
    pub model: Option<String>,
    pub local_base_url: Option<String>,
    pub local_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmConnectionTestResult {
    pub ok: bool,
    pub message: String,
    pub models: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmLocalModelsRequest {
    pub local_base_url: Option<String>,
    pub local_only: bool,
}

/// Strictly validates whether a parsed URL targets a local loopback host only
/// (`localhost`, `127.0.0.0/8`, or `::1`) over `http`/`https`.
pub fn is_loopback_url(url: &Url) -> bool {
    let scheme = url.scheme();
    if scheme != "http" && scheme != "https" {
        return false;
    }

    match url.host() {
        Some(Host::Domain(domain)) => domain.eq_ignore_ascii_case("localhost"),
        Some(Host::Ipv4(ip)) => ip.is_loopback(),
        Some(Host::Ipv6(ip)) => ip.is_loopback(),
        None => false,
    }
}

/// Parses and validates a local LLM base URL. When `require_loopback` is true
/// (NDA / Local-Only mode), any non-loopback domain or IP is strictly rejected.
pub fn parse_and_validate_local_url(
    raw: &str,
    require_loopback: bool,
) -> Result<Url, String> {
    let trimmed = raw.trim();
    let effective = if trimmed.is_empty() {
        DEFAULT_LOCAL_BASE_URL
    } else {
        trimmed
    };

    let parsed = Url::parse(effective).map_err(|_| {
        "Geçersiz Yerel LLM sunucu adresi (ör. http://localhost:11434/v1 biçiminde olmalı)."
            .to_string()
    })?;

    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(
            "Yerel LLM sunucu adresi yalnızca http:// veya https:// protokolünü destekler."
                .to_string(),
        );
    }

    if parsed.host().is_none() {
        return Err("Yerel LLM sunucu adresinde geçerli bir ana bilgisayar (host) yok.".to_string());
    }

    if require_loopback && !is_loopback_url(&parsed) {
        return Err(
            "Bu proje NDA / Yalnızca Yerel Modda kilitli; yalnızca yerel loopback adreslerine (localhost, 127.0.0.1, ::1) izin verilir."
                .to_string(),
        );
    }

    Ok(parsed)
}

/// Hard network-layer NDA policy gate enforced before any keyring read or HTTP request.
pub fn validate_request_policy(
    provider: LlmProvider,
    local_only: bool,
    local_base_url: Option<&str>,
) -> Result<Option<Url>, String> {
    match provider {
        LlmProvider::Gemini => {
            if local_only {
                return Err(
                    "Bu proje NDA / Yalnızca Yerel Modda kilitli; bulut AI kullanılamaz."
                        .to_string(),
                );
            }
            Ok(None)
        }
        LlmProvider::Local => {
            let base = local_base_url.unwrap_or(DEFAULT_LOCAL_BASE_URL);
            let parsed = parse_and_validate_local_url(base, local_only)?;
            Ok(Some(parsed))
        }
    }
}

pub(crate) fn redact_secret(text: &str, secret: &str) -> String {
    let trimmed = secret.trim();
    if text.is_empty() || trimmed.len() < 6 {
        return text.to_string();
    }
    text.replace(trimmed, "[REDACTED_API_KEY]")
}

fn strip_reasoning_tags(raw: &str) -> String {
    let mut out = raw.to_string();
    loop {
        let lower = out.to_ascii_lowercase();
        let Some(start) = lower.find("<think>") else {
            break;
        };
        if let Some(rel_end) = lower[start..].find("</think>") {
            let end = start + rel_end + "</think>".len();
            out.replace_range(start..end, "");
        } else {
            // Unclosed <think> block at start
            out.truncate(start);
            break;
        }
    }
    out.trim().to_string()
}

fn strip_code_fences(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("```") {
        let after_lang = if let Some(nl) = rest.find('\n') {
            &rest[nl + 1..]
        } else {
            rest
        };
        let without_tail = after_lang
            .trim_end()
            .strip_suffix("```")
            .unwrap_or(after_lang);
        return without_tail.trim().to_string();
    }
    trimmed.to_string()
}

fn parse_structured_json(raw: &str, context_label: &str) -> Result<Value, String> {
    let cleaned = strip_code_fences(&strip_reasoning_tags(raw));
    if cleaned.is_empty() {
        return Err(format!("{context_label}: Model boş yanıt döndürdü."));
    }

    if let Ok(val) = serde_json::from_str::<Value>(&cleaned) {
        return Ok(val);
    }

    if let (Some(first), Some(last)) = (cleaned.find('{'), cleaned.rfind('}'))
        && last > first
        && let Ok(val) = serde_json::from_str::<Value>(&cleaned[first..=last])
    {
        return Ok(val);
    }

    Err(format!(
        "{context_label}: Yanıt geçerli JSON biçiminde ayrıştırılamadı (yanıt kesilmiş veya bozuk olabilir)."
    ))
}

fn build_local_endpoint(base: &Url, path_suffix: &str) -> String {
    let clean_base = base.as_str().trim_end_matches('/');
    let clean_suffix = path_suffix.trim_start_matches('/');
    format!("{clean_base}/{clean_suffix}")
}

fn encode_model_segment(model: &str) -> String {
    let clean = model.trim();
    let effective = if clean.is_empty() {
        DEFAULT_GEMINI_MODEL
    } else {
        clean
    };
    url::form_urlencoded::byte_serialize(effective.as_bytes()).collect()
}

fn build_gemini_qa_schema() -> Value {
    json!({
        "type": "OBJECT",
        "properties": {
            "issues": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "segmentIndex": { "type": "INTEGER" },
                        "category": {
                            "type": "STRING",
                            "enum": [
                                "mistranslation",
                                "register_inconsistency",
                                "unnatural_phrasing"
                            ]
                        },
                        "severity": {
                            "type": "STRING",
                            "enum": ["critical", "warning", "suggestion"]
                        },
                        "title": { "type": "STRING" },
                        "description": { "type": "STRING" },
                        "suggestedFix": { "type": "STRING" }
                    },
                    "required": [
                        "segmentIndex",
                        "category",
                        "severity",
                        "title",
                        "description",
                        "suggestedFix"
                    ]
                }
            }
        },
        "required": ["issues"]
    })
}

async fn request_gemini_json(
    client: &Client,
    model: &str,
    request_body: Value,
    timeout_secs: u64,
    context_label: &str,
) -> Result<Value, String> {
    let api_key = secrets::read_secret_internal("gemini")?.ok_or_else(|| {
        "Gemini API anahtarı bulunamadı. Lütfen Ayarlar → AI & API sekmesinden geçerli bir anahtar kaydedin."
            .to_string()
    })?;

    let endpoint = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
        encode_model_segment(model)
    );

    let max_retries: u32 = 2;
    let mut attempt: u32 = 0;

    loop {
        let resp_res = client
            .post(&endpoint)
            .timeout(Duration::from_secs(timeout_secs))
            .header("Content-Type", "application/json")
            .header("x-goog-api-key", &api_key)
            .json(&request_body)
            .send()
            .await;

        let resp = match resp_res {
            Ok(r) => r,
            Err(err) => {
                if attempt < max_retries {
                    attempt += 1;
                    tokio::time::sleep(Duration::from_millis(1200 * u64::from(attempt))).await;
                    continue;
                }
                if err.is_timeout() {
                    return Err(format!(
                        "{context_label} zaman aşımına uğradı ({timeout_secs} sn). Ağ bağlantınızı kontrol edip tekrar deneyin."
                    ));
                }
                return Err(format!(
                    "{context_label} sunucusuna ulaşılamadı. İnternet bağlantınızı kontrol edin."
                ));
            }
        };

        let status = resp.status();
        let retry_after_secs = resp
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());

        let body_text = resp.text().await.map_err(|_| {
            format!("{context_label} sunucu yanıtı okunurken bağlantı kesildi.")
        })?;

        let is_transient = matches!(status.as_u16(), 429 | 502 | 503 | 504);
        if !status.is_success() {
            if is_transient && attempt < max_retries {
                attempt += 1;
                let delay_ms = match retry_after_secs {
                    Some(secs) if secs > 0 => (secs * 1000).min(8_000),
                    _ => 1600 * (1u64 << (attempt - 1)),
                };
                tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                continue;
            }

            let detail = serde_json::from_str::<Value>(&body_text)
                .ok()
                .and_then(|v| {
                    v.get("error")
                        .and_then(|e| e.get("message"))
                        .and_then(|m| m.as_str())
                        .map(|s| redact_secret(s, &api_key))
                })
                .unwrap_or_default();

            let code = status.as_u16();
            if matches!(code, 400 | 401 | 403) {
                return Err(if detail.is_empty() {
                    format!("Gemini API anahtarı geçersiz veya yetkisiz ({code}).")
                } else {
                    format!("Gemini API anahtarı geçersiz veya yetkisiz ({code}). Detay: {detail}")
                });
            }
            if code == 429 {
                return Err(
                    "Gemini API hız / kota limiti aşıldı (429). Kısa bir süre bekleyip tekrar deneyin."
                        .to_string(),
                );
            }
            if code >= 500 {
                return Err(format!(
                    "Gemini API sunucusu geçici olarak yanıt veremiyor ({code}). Lütfen biraz sonra tekrar deneyin."
                ));
            }
            return Err(if detail.is_empty() {
                format!("{context_label} hatası ({code}).")
            } else {
                format!("{context_label} hatası ({code}). {detail}")
            });
        }

        let envelope: Value = serde_json::from_str(&body_text).map_err(|_| {
            format!("{context_label} sunucu yanıtı bozuk veya eksik alındı. Lütfen tekrar deneyin.")
        })?;

        if let Some(reason) = envelope
            .get("promptFeedback")
            .and_then(|p| p.get("blockReason"))
            .and_then(|r| r.as_str())
        {
            return Err(format!(
                "{context_label} güvenlik filtresi nedeniyle engellendi ({reason})."
            ));
        }

        let candidate = envelope
            .get("candidates")
            .and_then(|c| c.as_array())
            .and_then(|arr| arr.first());

        if candidate
            .and_then(|c| c.get("finishReason"))
            .and_then(|r| r.as_str())
            == Some("SAFETY")
        {
            return Err(format!(
                "{context_label} yanıtı içerik güvenliği politikası nedeniyle durduruldu."
            ));
        }

        let raw_text = candidate
            .and_then(|c| c.get("content"))
            .and_then(|ct| ct.get("parts"))
            .and_then(|p| p.as_array())
            .map(|parts| {
                parts
                    .iter()
                    .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                    .collect::<Vec<_>>()
                    .join("")
            })
            .unwrap_or_default();

        if raw_text.trim().is_empty() {
            return Err(format!("{context_label} boş içerik döndürdü."));
        }

        return parse_structured_json(&raw_text, context_label);
    }
}

#[allow(clippy::too_many_arguments)]
async fn request_local_chat_completion(
    client: &Client,
    base_url: &Url,
    model: &str,
    system_prompt: &str,
    user_prompt: &str,
    temperature: f64,
    timeout_secs: u64,
    context_label: &str,
) -> Result<String, String> {
    let clean_model = model.trim();
    if clean_model.is_empty() {
        return Err(
            "Yerel LLM modeli seçilmedi. Ayarlar → AI & API sekmesinden model adını girin veya 'Modelleri Getir' butonunu kullanın."
                .to_string(),
        );
    }

    // Optional bearer token stored in OS Keychain (ignored cleanly if keyring has none or is unavailable)
    let local_token = secrets::read_secret_internal("local").ok().flatten();

    let endpoint = build_local_endpoint(base_url, "chat/completions");
    let body = json!({
        "model": clean_model,
        "temperature": temperature,
        "stream": false,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_prompt }
        ]
    });

    let mut req_builder = client
        .post(&endpoint)
        .timeout(Duration::from_secs(timeout_secs))
        .header("Content-Type", "application/json")
        .json(&body);

    if let Some(ref token) = local_token {
        req_builder = req_builder.bearer_auth(token);
    }

    let resp = req_builder.send().await.map_err(|err| {
        if err.is_timeout() {
            format!(
                "{context_label} zaman aşımına uğradı ({timeout_secs} sn). Yerel model henüz belleğe yükleniyor olabilir."
            )
        } else {
            format!(
                "Yerel LLM sunucusuna ({}) bağlanılamadı. Ollama veya LM Studio sunucusunun çalıştığından emin olun.",
                base_url.as_str()
            )
        }
    })?;

    let status = resp.status();
    let body_text = resp.text().await.map_err(|_| {
        format!("{context_label}: Yerel LLM sunucusundan yanıt okunamadı.")
    })?;

    if !status.is_success() {
        let code = status.as_u16();
        let detail = serde_json::from_str::<Value>(&body_text)
            .ok()
            .and_then(|v| {
                v.get("error")
                    .and_then(|e| {
                        e.get("message")
                            .and_then(|m| m.as_str())
                            .or_else(|| e.as_str())
                    })
                    .map(|s| {
                        if let Some(ref tok) = local_token {
                            redact_secret(s, tok)
                        } else {
                            s.to_string()
                        }
                    })
            })
            .unwrap_or_default();

        if code == 404 {
            return Err(format!(
                "Yerel model \"{clean_model}\" sunucuda bulunamadı (404). Model adını kontrol edin veya 'Modelleri Getir' ile mevcut modelleri listeleyin."
            ));
        }
        return Err(if detail.is_empty() {
            format!("{context_label} hatası ({code}).")
        } else {
            format!("{context_label} hatası ({code}): {detail}")
        });
    }

    let envelope: Value = serde_json::from_str(&body_text).map_err(|_| {
        format!("{context_label}: Yerel LLM yanıtı geçerli JSON olarak okunamadı.")
    })?;

    let content = envelope
        .get("choices")
        .and_then(|c| c.as_array())
        .and_then(|arr| arr.first())
        .and_then(|first| first.get("message"))
        .and_then(|msg| msg.get("content"))
        .and_then(|c| c.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    if content.is_empty() {
        return Err(format!("{context_label}: Yerel LLM boş yanıt döndürdü."));
    }

    Ok(content)
}

async fn fetch_local_models(client: &Client, base_url: &Url) -> Result<Vec<String>, String> {
    let local_token = secrets::read_secret_internal("local").ok().flatten();
    let endpoint = build_local_endpoint(base_url, "models");

    let mut req_builder = client.get(&endpoint).timeout(Duration::from_secs(10));
    if let Some(ref token) = local_token {
        req_builder = req_builder.bearer_auth(token);
    }

    let resp = req_builder.send().await.map_err(|err| {
        if err.is_timeout() {
            format!(
                "Yerel LLM sunucusu ({}) yanıt vermedi (zaman aşımı).",
                base_url.as_str()
            )
        } else {
            format!(
                "Yerel LLM sunucusuna ({}) bağlanılamadı. Ollama veya LM Studio sunucusunun çalıştığından emin olun.",
                base_url.as_str()
            )
        }
    })?;

    let mut models = BTreeSet::new();
    let status = resp.status();

    if status.is_success() {
        let body_text = resp.text().await.unwrap_or_default();
        if let Ok(json_val) = serde_json::from_str::<Value>(&body_text)
            && let Some(arr) = json_val.get("data").and_then(|d| d.as_array())
        {
            for item in arr {
                if let Some(id) = item.get("id").and_then(|s| s.as_str()) {
                    let clean = id.trim();
                    if !clean.is_empty() {
                        models.insert(clean.to_string());
                    }
                }
            }
        }
    } else if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err(format!(
            "Yerel LLM sunucusu yetkilendirme gerektiriyor ({}). Yerel erişim token'ı girin.",
            status.as_u16()
        ));
    }

    // Fallback to Ollama native `/api/tags` on the exact same validated origin if `/v1/models` returned empty
    if models.is_empty() {
        let origin = base_url.origin().ascii_serialization();
        if origin != "null" {
            let tags_url = format!("{origin}/api/tags");
            let mut tags_req = client.get(&tags_url).timeout(Duration::from_secs(6));
            if let Some(ref token) = local_token {
                tags_req = tags_req.bearer_auth(token);
            }
            if let Ok(tags_resp) = tags_req.send().await
                && tags_resp.status().is_success()
                && let Ok(text) = tags_resp.text().await
                && let Ok(json_val) = serde_json::from_str::<Value>(&text)
                && let Some(arr) = json_val.get("models").and_then(|m| m.as_array())
            {
                for item in arr {
                    if let Some(name) = item.get("name").and_then(|s| s.as_str()) {
                        let clean = name.trim();
                        if !clean.is_empty() {
                            models.insert(clean.to_string());
                        }
                    }
                }
            }
        }
    }

    if !status.is_success() && models.is_empty() {
        return Err(format!(
            "Yerel LLM model listesi alınamadı (HTTP {}). Sunucu adresini kontrol edin.",
            status.as_u16()
        ));
    }

    Ok(models.into_iter().collect())
}

fn parse_qa_issues_from_value(val: &Value) -> Vec<RawAiQaIssue> {
    let Some(arr) = val.get("issues").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(obj) = item.as_object() else {
            continue;
        };
        let Some(seg_idx) = obj
            .get("segmentIndex")
            .and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
        else {
            continue;
        };

        let category = obj
            .get("category")
            .and_then(|v| v.as_str())
            .unwrap_or("unnatural_phrasing")
            .trim()
            .to_string();
        let severity = obj
            .get("severity")
            .and_then(|v| v.as_str())
            .unwrap_or("suggestion")
            .trim()
            .to_string();
        let title = obj
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let description = obj
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let suggested_fix = obj
            .get("suggestedFix")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        out.push(RawAiQaIssue {
            segment_index: seg_idx,
            category,
            severity,
            title,
            description,
            suggested_fix,
        });
    }
    out
}

const AGT_TRANSLATE_SYSTEM_PROMPT: &str = "Sen Adaptive Generative Translation (AGT) ilkeleriyle çalışan profesyonel bir çevirmen ve yerelleştirme uzmanısın. Verilen Çeviri Belleği (TM) eşleşmelerine, zorunlu sözlükçe terimlerine, ton/resmiyet profiline ve satır içi etiket koruma kurallarına (<g>, <x/>, {0}, %s, [1] vb.) eksiksiz uy; yasaklı terimleri asla kullanma. Yanıtını yalnızca geçerli JSON biçiminde döndür: {\"translation\": \"...\"}. Ek açıklama veya markdown ekleme.";

pub async fn execute_translate(
    client: &Client,
    req: LlmTranslateRequest,
) -> Result<LlmTranslateResponse, String> {
    // Hard NDA / loopback enforcement BEFORE touching keyring or network
    let validated_local_url =
        validate_request_policy(req.provider, req.local_only, req.local_base_url.as_deref())?;

    match req.provider {
        LlmProvider::Gemini => {
            let body = json!({
                "systemInstruction": {
                    "parts": [{ "text": AGT_TRANSLATE_SYSTEM_PROMPT }]
                },
                "contents": [{ "role": "user", "parts": [{ "text": req.prompt }] }],
                "generationConfig": {
                    "temperature": 0.2,
                    "responseMimeType": "application/json",
                    "responseSchema": {
                        "type": "OBJECT",
                        "properties": {
                            "translation": { "type": "STRING" }
                        },
                        "required": ["translation"]
                    }
                }
            });

            let parsed = request_gemini_json(
                client,
                &req.model,
                body,
                45,
                "Gemini Ön Çeviri",
            )
            .await?;

            let translation = parsed
                .get("translation")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    "Gemini Ön Çeviri geçerli bir çeviri metni üretmedi. Lütfen tekrar deneyin."
                        .to_string()
                })?;

            Ok(LlmTranslateResponse { translation })
        }
        LlmProvider::Local => {
            let base_url = validated_local_url.ok_or_else(|| {
                "Geçersiz Yerel LLM sunucu yapılandırması.".to_string()
            })?;

            let raw = request_local_chat_completion(
                client,
                &base_url,
                &req.model,
                AGT_TRANSLATE_SYSTEM_PROMPT,
                &req.prompt,
                0.2,
                120,
                "Yerel LLM Ön Çeviri",
            )
            .await?;

            // Accept structured JSON `{"translation": "..."}` or fall back gracefully to clean plain text
            let translation = match parse_structured_json(&raw, "Yerel LLM Ön Çeviri") {
                Ok(val) => val
                    .get("translation")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| strip_code_fences(&strip_reasoning_tags(&raw))),
                Err(_) => strip_code_fences(&strip_reasoning_tags(&raw)),
            };

            let clean = translation.trim().to_string();
            if clean.is_empty() {
                return Err("Yerel LLM geçerli bir çeviri metni üretmedi.".to_string());
            }

            Ok(LlmTranslateResponse { translation: clean })
        }
    }
}

pub async fn execute_semantic_qa(
    client: &Client,
    req: LlmSemanticQaRequest,
) -> Result<LlmSemanticQaResponse, String> {
    let validated_local_url =
        validate_request_policy(req.provider, req.local_only, req.local_base_url.as_deref())?;

    match req.provider {
        LlmProvider::Gemini => {
            let body = json!({
                "contents": [{ "role": "user", "parts": [{ "text": req.prompt }] }],
                "generationConfig": {
                    "temperature": 0.15,
                    "responseMimeType": "application/json",
                    "responseSchema": build_gemini_qa_schema()
                }
            });

            let parsed = request_gemini_json(
                client,
                &req.model,
                body,
                60,
                "Gemini Semantik QA",
            )
            .await?;

            Ok(LlmSemanticQaResponse {
                issues: parse_qa_issues_from_value(&parsed),
            })
        }
        LlmProvider::Local => {
            let base_url = validated_local_url.ok_or_else(|| {
                "Geçersiz Yerel LLM sunucu yapılandırması.".to_string()
            })?;

            let system_prompt = "Sen uzman bir çeviri kalite kontrol (Translation QA) editörüsün. Yanıtını YALNIZCA geçerli bir JSON nesnesi olarak döndür: {\"issues\": [{\"segmentIndex\": 1, \"category\": \"mistranslation\"|\"register_inconsistency\"|\"unnatural_phrasing\", \"severity\": \"critical\"|\"warning\"|\"suggestion\", \"title\": \"...\", \"description\": \"...\", \"suggestedFix\": \"...\"}]}. Sorun yoksa {\"issues\": []} döndür.";
            let raw = request_local_chat_completion(
                client,
                &base_url,
                &req.model,
                system_prompt,
                &req.prompt,
                0.15,
                150,
                "Yerel LLM Semantik QA",
            )
            .await?;

            let parsed = parse_structured_json(&raw, "Yerel LLM Semantik QA")?;
            Ok(LlmSemanticQaResponse {
                issues: parse_qa_issues_from_value(&parsed),
            })
        }
    }
}

#[tauri::command]
pub async fn llm_translate(
    client: State<'_, LlmHttpClient>,
    req: LlmTranslateRequest,
) -> Result<LlmTranslateResponse, String> {
    execute_translate(&client.0, req).await
}

#[tauri::command]
pub async fn llm_semantic_qa(
    client: State<'_, LlmHttpClient>,
    req: LlmSemanticQaRequest,
) -> Result<LlmSemanticQaResponse, String> {
    execute_semantic_qa(&client.0, req).await
}

#[tauri::command]
pub async fn llm_list_local_models(
    client: State<'_, LlmHttpClient>,
    req: LlmLocalModelsRequest,
) -> Result<Vec<String>, String> {
    let base_url = validate_request_policy(
        LlmProvider::Local,
        req.local_only,
        req.local_base_url.as_deref(),
    )?
    .ok_or_else(|| "Geçersiz Yerel LLM sunucu adresi.".to_string())?;

    fetch_local_models(&client.0, &base_url).await
}

#[tauri::command]
pub async fn llm_test_connection(
    client: State<'_, LlmHttpClient>,
    req: LlmTestConnectionRequest,
) -> Result<LlmConnectionTestResult, String> {
    let validated_local_url =
        validate_request_policy(req.provider, req.local_only, req.local_base_url.as_deref())?;

    match req.provider {
        LlmProvider::Gemini => {
            let api_key = secrets::read_secret_internal("gemini")?.ok_or_else(|| {
                "OS kasasında kayıtlı Gemini API anahtarı bulunamadı. Önce anahtarınızı kaydedin."
                    .to_string()
            })?;

            let model = req
                .model
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(DEFAULT_GEMINI_MODEL);

            let endpoint = format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{}",
                encode_model_segment(model)
            );

            let resp = client
                .0
                .get(&endpoint)
                .timeout(Duration::from_secs(15))
                .header("x-goog-api-key", &api_key)
                .send()
                .await
                .map_err(|_| {
                    "Gemini API sunucusuna bağlanılamadı. İnternet bağlantınızı kontrol edin."
                        .to_string()
                })?;

            let status = resp.status();
            if !status.is_success() {
                let code = status.as_u16();
                let body = resp.text().await.unwrap_or_default();
                let detail = serde_json::from_str::<Value>(&body)
                    .ok()
                    .and_then(|v| {
                        v.get("error")
                            .and_then(|e| e.get("message"))
                            .and_then(|m| m.as_str())
                            .map(|s| redact_secret(s, &api_key))
                    })
                    .unwrap_or_default();
                return Err(if detail.is_empty() {
                    format!("Gemini bağlantısı doğrulanamadı (HTTP {code}).")
                } else {
                    format!("Gemini bağlantısı doğrulanamadı (HTTP {code}): {detail}")
                });
            }

            Ok(LlmConnectionTestResult {
                ok: true,
                message: format!("Gemini API bağlantısı doğrulandı ({model})."),
                models: Vec::new(),
            })
        }
        LlmProvider::Local => {
            let base_url = validated_local_url.ok_or_else(|| {
                "Geçersiz Yerel LLM sunucu adresi.".to_string()
            })?;
            let models = fetch_local_models(&client.0, &base_url).await?;
            let message = if models.is_empty() {
                format!(
                    "Yerel LLM sunucusuna ({}) bağlanıldı ancak yüklü model listelenemedi.",
                    base_url.as_str()
                )
            } else {
                format!(
                    "Yerel LLM sunucusuna bağlanıldı ({} model bulundu).",
                    models.len()
                )
            };
            Ok(LlmConnectionTestResult {
                ok: true,
                message,
                models,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_valid_loopback_urls() {
        let valid = [
            "http://localhost:11434/v1",
            "http://127.0.0.1:1234/v1",
            "http://[::1]:8080/v1",
            "https://localhost:8443/v1",
            "http://LOCALHOST:11434/v1",
            "http://127.0.0.2:11434/v1",
        ];

        for raw in valid {
            let res = parse_and_validate_local_url(raw, true);
            assert!(
                res.is_ok(),
                "Expected loopback URL to pass: {raw}, got {:?}",
                res.err()
            );
        }
    }

    #[test]
    fn rejects_non_loopback_and_spoofed_urls_in_local_only_mode() {
        let invalid = [
            "https://api.openai.com/v1",
            "http://192.168.1.5:11434/v1",
            "http://192.168.1.5",
            "http://localhost.evil.com/v1",
            "http://localhost.evil.com:11434/v1",
            "http://sub.localhost:11434/v1",
            "http://127.0.0.1.nip.io:11434/v1",
            "http://10.0.0.8:1234/v1",
            "http://0.0.0.0:11434/v1",
            "file:///etc/passwd",
        ];

        for raw in invalid {
            let res = parse_and_validate_local_url(raw, true);
            assert!(
                res.is_err(),
                "Expected non-loopback URL to be rejected: {raw}"
            );
        }
    }

    #[test]
    fn blocks_cloud_provider_when_local_only_is_true() {
        let err = validate_request_policy(LlmProvider::Gemini, true, None)
            .expect_err("Cloud provider MUST be rejected when local_only == true");
        assert!(
            err.contains("NDA"),
            "Expected Turkish NDA error message, got: {err}"
        );
    }

    #[test]
    fn execute_translate_rejects_cloud_before_any_network_or_keychain_call() {
        let client = LlmHttpClient::new().expect("client").0;
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .expect("tokio runtime");

        let translate_res = rt.block_on(execute_translate(
            &client,
            LlmTranslateRequest {
                provider: LlmProvider::Gemini,
                model: DEFAULT_GEMINI_MODEL.to_string(),
                local_base_url: None,
                prompt: "Sensitive NDA sentence".to_string(),
                local_only: true,
            },
        ));
        let err = translate_res.expect_err("Cloud translate must fail under NDA lock");
        assert!(err.contains("NDA"));

        let qa_res = rt.block_on(execute_semantic_qa(
            &client,
            LlmSemanticQaRequest {
                provider: LlmProvider::Gemini,
                model: DEFAULT_GEMINI_MODEL.to_string(),
                local_base_url: None,
                prompt: "Sensitive NDA QA batch".to_string(),
                local_only: true,
            },
        ));
        let qa_err = qa_res.expect_err("Cloud QA must fail under NDA lock");
        assert!(qa_err.contains("NDA"));

        let external_local_res = rt.block_on(execute_translate(
            &client,
            LlmTranslateRequest {
                provider: LlmProvider::Local,
                model: "qwen3:14b".to_string(),
                local_base_url: Some("https://api.openai.com/v1".to_string()),
                prompt: "Sensitive NDA sentence".to_string(),
                local_only: true,
            },
        ));
        assert!(external_local_res.is_err());
    }

    #[test]
    fn strips_think_tags_and_fences_from_reasoning_models() {
        let raw = "<think>Let me analyze this Turkish sentence carefully.</think>\n```json\n{\"translation\": \"Merhaba dünya\"}\n```";
        let parsed = parse_structured_json(raw, "Test").expect("valid json");
        assert_eq!(
            parsed.get("translation").and_then(|v| v.as_str()),
            Some("Merhaba dünya")
        );
    }

    #[test]
    fn blocks_http_redirect_from_local_loopback_to_external_origin_in_nda_mode() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::sync::{
            atomic::{AtomicBool, Ordering},
            Arc,
        };

        // 1. Target server representing an unintended / external redirect target
        let target_listener = TcpListener::bind("127.0.0.1:0").expect("bind target");
        let target_addr = target_listener.local_addr().expect("target addr");
        let target_hit = Arc::new(AtomicBool::new(false));
        let target_hit_clone = Arc::clone(&target_hit);

        target_listener
            .set_nonblocking(true)
            .expect("set target nonblocking");

        let target_thread = std::thread::spawn(move || {
            let deadline = std::time::Instant::now() + Duration::from_millis(400);
            while std::time::Instant::now() < deadline {
                if let Ok((mut s, _)) = target_listener.accept() {
                    target_hit_clone.store(true, Ordering::SeqCst);
                    let mut buf = [0u8; 2048];
                    let _ = s.read(&mut buf);
                    let _ = s.write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 48\r\nConnection: close\r\n\r\n{\"choices\":[{\"message\":{\"content\":\"leaked\"}}]}",
                    );
                    let _ = s.flush();
                    break;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        });

        // 2. Origin loopback server returning HTTP 307 Temporary Redirect
        let origin_listener = TcpListener::bind("127.0.0.1:0").expect("bind origin");
        let origin_addr = origin_listener.local_addr().expect("origin addr");
        let redirect_location = format!("http://{target_addr}/v1/chat/completions");

        let origin_thread = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = origin_listener.accept() {
                let mut buf = [0u8; 2048];
                let _ = stream.read(&mut buf);
                let resp = format!(
                    "HTTP/1.1 307 Temporary Redirect\r\nLocation: {redirect_location}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                );
                let _ = stream.write_all(resp.as_bytes());
                let _ = stream.flush();
            }
        });

        let client = LlmHttpClient::new().expect("client").0;
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("tokio runtime");

        let res = rt.block_on(execute_translate(
            &client,
            LlmTranslateRequest {
                provider: LlmProvider::Local,
                model: "qwen3:8b".to_string(),
                local_base_url: Some(format!("http://{origin_addr}/v1")),
                prompt: "Top-secret NDA clause".to_string(),
                local_only: true,
            },
        ));

        let _ = origin_thread.join();
        let _ = target_thread.join();

        assert!(
            !target_hit.load(Ordering::SeqCst),
            "LlmHttpClient MUST NOT follow HTTP redirects (NDA payload would leak to redirect target)"
        );
        assert!(
            res.is_err(),
            "HTTP 307 redirect response must be rejected as non-success without following Location"
        );
    }
}
