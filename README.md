# Hermes CAT

**Çevirmenler için ücretsiz, hızlı ve tamamen yerel çalışan masaüstü çeviri (CAT) ve kalite kontrol (QA) aracı.**

👉 **[Windows için İndir (v1.4.0)](https://github.com/omeryagizdemirtas/Hermes/releases/latest)**

> *Not: Açık kaynaklı ve imzasız bir uygulama olduğu için Windows kurulumda uyarı gösterebilir — devam etmek için **Ek bilgi → Yine de çalıştır** adımlarını izleyin.*

---

![Hermes Editör — Açık Tema](docs/screenshots/editor-light.png)

<details>
<summary>Koyu Tema görünümünü aç</summary>

![Hermes Editör — Koyu Tema](docs/screenshots/editor-dark.png)

</details>

---

## Ne İşe Yarar?

* **Kayıpsız belge ve etiket koruma:** `.docx`, `.txt`, `.srt`, `.json` ve `.xliff` dosyalarını dipnotları, tabloları, bağlantıları ve satır içi etiketleri bozmadan çevirin; dışa aktarmada boş segmentleri kontrol ederek güvenle kaydedin.
* **Fare-bağımsız hız & Trados / memoQ kısayol profilleri:** Alıştığınız Trados Studio, memoQ veya Hermes kısayol düzenini tek tıkla seçip özelleştirin; TM önerisi ekleme (`Ctrl+1..9`), sıradaki etiket, hızlı terim ekleme ve segmente atlama (`Ctrl+G`) işlemlerini elinizi klavyeden kaldırmadan yapın.
* **Hızlı Çeviri Belleği (TM) & Türkçe uyumu:** Yerel SQLite (WAL + FTS5) çeviri belleği on binlerce kayıt arasında anında benzer öneriler ve kelime farkları sunar; Türkçe ekler ve `İ/i/I/ı` ayrımıyla terimleri eksiksiz eşleştirir.
* **Otomatik Kalite Kontrol (QA), Karakter Limiti & MQM:** Eksik çeviri, sayı/tarih/etiket uyuşmazlığı, tutarsızlık, altyazı okuma hızı (CPS) ve segment/XLIFF karakter limiti aşımlarını yakalayın; yazdırılabilir HTML/PDF kalite raporu alın.
* **Güvenli yapay zekâ ve NDA kilidi:** API anahtarları işletim sistemi kasasında (OS Keychain) saklanır. Gemini bulutuyla veya Ollama / LM Studio üzerinden %100 çevrimdışı yerel modellerle çalışın; gizli projeleri tek tıkla **NDA Modu** ile ağa kapatın.
* **Büyük dosyalara hazır, erişilebilir arayüz:** 10.000+ satırlık belgelerde akıcı sanallaştırma, görünmez karakter görünümü (`¶`), Açık / göz yormayan Koyu tema, segment bölme/birleştirme ve yerleşik canlı kısayol rehberi (`F1`).

---

## Kurulum

1. [Son sürüm sayfasından](https://github.com/omeryagizdemirtas/Hermes/releases/latest) **`Hermes_1.4.0_x64-setup.exe`** dosyasını indirip kurun.
2. Kurulum yapmadan kullanmak isterseniz taşınabilir **`hermes.exe`** dosyasını indirip doğrudan çalıştırabilirsiniz.

---

<details>
<summary><strong>Geliştiriciler için: Kaynak koddan çalıştırma ve testler</strong></summary>

```bash
git clone https://github.com/omeryagizdemirtas/Hermes.git
cd Hermes
npm install
npm run tauri dev
```

Test ve doğrulama komutları:

```bash
npx tsc --noEmit
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

</details>

---

[MIT Lisansı](LICENSE) — Copyright (c) 2026 Ömer Yağız Demirtaş.
