//! DeepL pre-translation. Only the sentence and its neighbours leave the computer,
//! never TM entries or terms; NDA projects are refused before the key is even read.

use crate::llm::{LlmHttpClient, redact_secret};
use crate::secrets;
use reqwest::{Client, Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;
use tauri::State;

const PRO_HOST: &str = "https://api.deepl.com";
const FREE_HOST: &str = "https://api-free.deepl.com";
const MAX_RETRIES: u32 = 2;
const RETRY_BASE_MS: u64 = if cfg!(test) { 5 } else { 1500 };

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeeplTranslateRequest {
    pub text: String,
    /// The text holds XML placeholders instead of tags.
    pub is_xml: bool,
    /// Neighbouring sentences; DeepL reads them but neither translates nor bills them.
    pub context: Option<String>,
    pub source_lang: String,
    pub target_lang: String,
    pub formality: Option<String>,
    pub local_only: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeeplUsage {
    pub character_count: u64,
    pub character_limit: u64,
}

/// Keys of the free plan end in `:fx` and only work on their own host.
fn host_for_key(key: &str) -> &'static str {
    if key.ends_with(":fx") { FREE_HOST } else { PRO_HOST }
}

fn refuse_nda(local_only: bool) -> Result<(), String> {
    if local_only {
        return Err(
            "Bu proje NDA / Yalnızca Yerel Modda kilitli; DeepL kullanılamaz.".to_string(),
        );
    }
    Ok(())
}

fn read_key() -> Result<String, String> {
    secrets::read_secret_internal("deepl")?.ok_or_else(|| {
        "DeepL API anahtarı bulunamadı. Ayarlar → AI & API sekmesinden kaydedin.".to_string()
    })
}

fn describe_failure(status: StatusCode, body: &str, key: &str) -> String {
    let parsed: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let detail = parsed["message"]
        .as_str()
        .or_else(|| parsed["error"]["message"].as_str())
        .map(|m| format!(" Ayrıntı: {}", redact_secret(m, key)))
        .unwrap_or_default();
    match status.as_u16() {
        401 | 403 => format!("DeepL API anahtarı geçersiz veya yetkisiz.{detail}"),
        413 => "Metin DeepL için fazla uzun.".to_string(),
        429 | 529 => "DeepL şu an çok fazla istek alıyor. Biraz sonra tekrar deneyin.".to_string(),
        456 => "DeepL karakter kotanız doldu.".to_string(),
        code if code >= 500 => {
            format!("DeepL geçici olarak yanıt veremiyor ({code}). Biraz sonra tekrar deneyin.")
        }
        code => format!("DeepL isteği reddetti ({code}).{detail}"),
    }
}

async fn request(
    client: &Client,
    host: &str,
    key: &str,
    method: Method,
    path: &str,
    body: Option<&Value>,
) -> Result<Value, String> {
    let mut attempt = 0;
    loop {
        let mut req = client
            .request(method.clone(), format!("{host}{path}"))
            .timeout(Duration::from_secs(30))
            .header("Authorization", format!("DeepL-Auth-Key {key}"));
        if let Some(body) = body {
            req = req.json(body);
        }
        let mut wait = RETRY_BASE_MS << attempt;
        let failure = match req.send().await {
            Ok(resp) => {
                let status = resp.status();
                let retry_after = resp
                    .headers()
                    .get("retry-after")
                    .and_then(|v| v.to_str().ok()?.parse::<u64>().ok());
                let text = resp
                    .text()
                    .await
                    .map_err(|_| "DeepL yanıtı okunurken bağlantı kesildi.".to_string())?;
                if status.is_success() {
                    return serde_json::from_str(&text)
                        .map_err(|_| "DeepL beklenmeyen bir yanıt verdi.".to_string());
                }
                let failure = describe_failure(status, &text, key);
                if !matches!(status.as_u16(), 429 | 500 | 502 | 503 | 504 | 529) {
                    return Err(failure);
                }
                if let Some(secs) = retry_after {
                    wait = secs.min(8) * 1000;
                }
                failure
            }
            Err(e) if e.is_timeout() => "DeepL zamanında yanıt vermedi.".to_string(),
            Err(_) => {
                "DeepL sunucusuna ulaşılamadı. İnternet bağlantınızı kontrol edin.".to_string()
            }
        };
        if attempt == MAX_RETRIES {
            return Err(failure);
        }
        attempt += 1;
        tokio::time::sleep(Duration::from_millis(wait)).await;
    }
}

async fn translate_with(
    client: &Client,
    host: &str,
    key: &str,
    req: &DeeplTranslateRequest,
) -> Result<String, String> {
    let mut body = json!({
        "text": [req.text],
        "source_lang": req.source_lang,
        "target_lang": req.target_lang,
        "preserve_formatting": true,
    });
    if req.is_xml {
        body["tag_handling"] = json!("xml");
    }
    for (name, value) in [("context", &req.context), ("formality", &req.formality)] {
        if let Some(value) = value.as_deref().filter(|v| !v.trim().is_empty()) {
            body[name] = json!(value);
        }
    }
    let answer = request(client, host, key, Method::POST, "/v2/translate", Some(&body)).await?;
    answer["translations"][0]["text"]
        .as_str()
        .filter(|t| !t.trim().is_empty())
        .map(str::to_string)
        .ok_or_else(|| "DeepL geçerli bir çeviri metni üretmedi.".to_string())
}

async fn usage_with(client: &Client, host: &str, key: &str) -> Result<DeeplUsage, String> {
    let answer = request(client, host, key, Method::GET, "/v2/usage", None).await?;
    match (
        answer["character_count"].as_u64(),
        answer["character_limit"].as_u64(),
    ) {
        (Some(character_count), Some(character_limit)) => Ok(DeeplUsage {
            character_count,
            character_limit,
        }),
        _ => Err("DeepL kullanım bilgisi okunamadı.".to_string()),
    }
}

#[tauri::command]
pub async fn deepl_translate(
    client: State<'_, LlmHttpClient>,
    req: DeeplTranslateRequest,
) -> Result<String, String> {
    refuse_nda(req.local_only)?;
    let key = read_key()?;
    translate_with(&client.0, host_for_key(&key), &key, &req).await
}

/// Checks the key; costs no characters.
#[tauri::command]
pub async fn deepl_usage(client: State<'_, LlmHttpClient>) -> Result<DeeplUsage, String> {
    let key = read_key()?;
    usage_with(&client.0, host_for_key(&key), &key).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread::JoinHandle;

    /// Answers one request per entry and returns what it was sent.
    fn fake_deepl(answers: Vec<(u16, &'static str)>) -> (String, JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let host = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let mut seen = Vec::new();
            for (status, body) in answers {
                let (mut stream, _) = listener.accept().unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                loop {
                    let n = stream.read(&mut buf).unwrap();
                    raw.extend_from_slice(&buf[..n]);
                    let text = String::from_utf8_lossy(&raw).to_string();
                    if let Some((head, rest)) = text.split_once("\r\n\r\n") {
                        let expected = head
                            .lines()
                            .find_map(|l| {
                                let (name, value) = l.split_once(':')?;
                                name.eq_ignore_ascii_case("content-length")
                                    .then(|| value.trim().parse::<usize>().unwrap())
                            })
                            .unwrap_or(0);
                        if rest.len() >= expected {
                            seen.push(text);
                            break;
                        }
                    }
                    assert!(n > 0, "request ended early");
                }
                write!(
                    stream,
                    "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
            }
            seen
        });
        (host, server)
    }

    fn run<T>(work: impl Future<Output = T>) -> T {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(work)
    }

    fn hello() -> DeeplTranslateRequest {
        DeeplTranslateRequest {
            text: "Press <x id=\"0\"/>.".into(),
            is_xml: true,
            context: Some("The menu opens.".into()),
            source_lang: "EN".into(),
            target_lang: "TR".into(),
            formality: None,
            local_only: false,
        }
    }

    const KEY: &str = "secret-key-123:fx";
    const DONE: &str = r#"{"translations":[{"detected_source_language":"EN","text":"<x id=\"0\"/> basın."}]}"#;

    #[test]
    fn free_keys_go_to_the_free_host() {
        assert_eq!(host_for_key("abc:fx"), FREE_HOST);
        assert_eq!(host_for_key("abc"), PRO_HOST);
    }

    #[test]
    fn nda_projects_are_refused() {
        assert!(refuse_nda(true).unwrap_err().contains("NDA"));
        assert!(refuse_nda(false).is_ok());
    }

    #[test]
    fn sends_the_sentence_with_its_context_and_reads_the_answer() {
        let (host, server) = fake_deepl(vec![(200, DONE)]);
        let client = LlmHttpClient::new().unwrap().0;
        let text = run(translate_with(&client, &host, KEY, &hello())).unwrap();
        assert_eq!(text, "<x id=\"0\"/> basın.");

        let sent = server.join().unwrap().remove(0);
        let (head, body) = sent.split_once("\r\n\r\n").unwrap();
        assert!(head.starts_with("POST /v2/translate "));
        assert!(head.contains("DeepL-Auth-Key secret-key-123:fx"));
        let body: Value = serde_json::from_str(body).unwrap();
        assert_eq!(
            body,
            json!({
                "text": ["Press <x id=\"0\"/>."],
                "source_lang": "EN",
                "target_lang": "TR",
                "preserve_formatting": true,
                "tag_handling": "xml",
                "context": "The menu opens.",
            })
        );
    }

    #[test]
    fn waits_out_a_busy_server_but_not_an_empty_quota() {
        let client = LlmHttpClient::new().unwrap().0;
        let (host, server) = fake_deepl(vec![(429, "{}"), (503, ""), (200, DONE)]);
        assert!(run(translate_with(&client, &host, KEY, &hello())).is_ok());
        assert_eq!(server.join().unwrap().len(), 3);

        // A second request would find no server
        let (host, server) = fake_deepl(vec![(456, r#"{"message":"Quota exceeded"}"#)]);
        let err = run(translate_with(&client, &host, KEY, &hello())).unwrap_err();
        assert!(err.contains("kota"), "{err}");
        assert_eq!(server.join().unwrap().len(), 1);
    }

    #[test]
    fn a_rejected_key_never_appears_in_the_message() {
        let client = LlmHttpClient::new().unwrap().0;
        let (host, _server) =
            fake_deepl(vec![(403, r#"{"message":"Bad key secret-key-123:fx"}"#)]);
        let err = run(usage_with(&client, &host, KEY)).unwrap_err();
        assert!(err.contains("geçersiz") && !err.contains("secret-key"), "{err}");
    }

    #[test]
    fn reads_usage_and_refuses_empty_translations() {
        let client = LlmHttpClient::new().unwrap().0;
        let (host, _server) = fake_deepl(vec![
            (200, r#"{"character_count":1200,"character_limit":500000}"#),
            (200, r#"{"translations":[{"text":" "}]}"#),
        ]);
        let usage = run(usage_with(&client, &host, KEY)).unwrap();
        assert_eq!((usage.character_count, usage.character_limit), (1200, 500_000));
        assert!(run(translate_with(&client, &host, KEY, &hello())).is_err());
    }
}
