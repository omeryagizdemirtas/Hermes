# Hermes

**Çevirmenler için ücretsiz, hızlı ve tamamen yerel çalışan masaüstü çeviri (CAT) ve kalite kontrol (QA) aracı.**

Abonelik yok, buluta dosya yükleme zorunluluğu yok. Projelerin ve çeviri belleğin kendi bilgisayarında saklanır.

👉 **[Windows için İndir (v1.2.0)](https://github.com/omeryagizdemirtas/Hermes/releases/latest)**

> *Not: Uygulama açık kaynaklı ve imzasız olduğu için Windows kurulumda uyarı verebilir. Kurmak için **Ek bilgi → Yine de çalıştır** adımlarını izlemeniz yeterlidir.*

---

![Hermes Editör — Açık Tema](docs/screenshots/editor-light.png)

<details>
<summary>Koyu Tema görünümünü aç</summary>

![Hermes Editör — Koyu Tema](docs/screenshots/editor-dark.png)

</details>

---

## Ne İşe Yarar?

* **Yaygın formatları bozmadan çevir:** `.docx`, `.txt`, `.srt`, `.json` ve `.xliff` dosyalarını içe aktar, çevir ve orijinal düzeniyle dışa aktar.
* **Çeviri Belleği (TM) & Terimce:** Geçmiş çevirilerin yerel SQLite veritabanında tutulur; benzer cümleleri, terimleri ve Türkçe ek uyumlarını yazarken önerir.
* **Otomatik Kalite Kontrol (QA):** Eksik çeviri, sayı/etiket uyuşmazlığı, tutarsızlık ve altyazı okuma hızı (CPS) hatalarını tek tıkla yakalar; yazdırılabilir HTML/PDF rapor üretir.
* **İsteğe bağlı yapay zekâ:** Kendi Gemini API anahtarını girersen tek tuşla ön çeviri ve anlamsal denetim yapabilirsin. Anahtar girmezsen uygulama tamamen çevrimdışı ve sıfır maliyetle çalışır.
* **Sade çalışma alanı:** Açık/Koyu tema, segment bölme/birleştirme, segment kilitleme ve yerleşik kısayol rehberi (`F1`).

---

## Kurulum

1. [Son sürüm sayfasından](https://github.com/omeryagizdemirtas/Hermes/releases/latest) **`Hermes_1.2.0_x64-setup.exe`** dosyasını indirip çalıştırın.
2. Kurulum istemiyorsanız tek dosya çalışan **`hermes.exe`** sürümünü indirip doğrudan açabilirsiniz.

---

<details>
<summary><strong>Geliştiriciler için: Kaynak koddan çalıştırma</strong></summary>

**Teknolojiler:** Tauri v2, Rust, SQLite, React, TypeScript, Vite

```bash
git clone https://github.com/omeryagizdemirtas/Hermes.git
cd Hermes
npm install
npm run tauri dev
```

</details>

---

[MIT Lisansı](LICENSE) — Copyright (c) 2026 Ömer Yağız Demirtaş.
