# Hermes — CAT + Translation QA Studio (`v1.2.0`)

**Hermes**, çevirmenler, yerelleştirme mühendisleri ve dil kalite kontrol (LQA) editörleri için geliştirilmiş; **hibrit (Deterministik Kural Motoru + Google Gemini Semantik AI)** denetim mimarisine, gömülü **Rust/SQLite Çeviri Belleğine (TM)** ve tam **SQLite Proje Kalıcılığına** sahip modern bir masaüstü **Bilgisayar Destekli Çeviri (CAT) & Çeviri Kalite Kontrol (Translation QA)** stüdyosudur. Yapay zeka yardımıyla geliştirilmiştir.

> Projeleriniz, ikili `.docx` arşivleriniz ve çeviri belleğiniz yerel diskinizde (`SQLite WAL`) saklanır. İsteğe bağlı yapay zekâ özellikleri yalnızca kendi tanımladığınız Google Gemini API anahtarı ile doğrudan istemciden çalıştırılır.

![Hermes Editör — Açık Tema (Studio Light)](docs/screenshots/editor-light.png)

![Hermes Editör — Koyu Tema (Classic Dark)](docs/screenshots/editor-dark.png)

---

## Projenin Amacı

Geleneksel CAT araçlarının hantal arayüzlerini ve yalnızca yüzeysel kurallara dayanan QA araçlarının semantik kör noktalarını ortadan kaldırmak:
- **Sayısal ve yapısal kesinlik** gerektiren kontrolleri (eksik çeviri, sayı/tarih, etiket/placeholder bütünlüğü, terimce/yasaklı terim uyumu, altyazı CPS sınırları ve Xbench tarzı çapraz tutarsızlıklar) milisaniyeler içinde **deterministik motorla** yakalar.
- **Bağlam ve dil doğallığı** gerektiren kontrolleri (anlam kayması, resmi/samimi üslup farkı, çeviri kokusu ve bağlamlı ön çeviri) **Google Gemini** modelleriyle tamamlar.
- **MQM (Multidimensional Quality Metrics)** standardında ölçülebilir kalite puanı ve monokrom Hermes başlıklı, yazdırılabilir **HTML / PDF QA Sertifikası** üretir.

---

## `v1.2.0` ile Gelen Başlıca Yenilikler

- **Hermes Marka Kimliği & Çift Tema Sistemi (Studio Light / Classic Dark / Sistem):** Mimari Kobalt (`#1849C6`) vurgulu, mor/eflatun kalıntılarından arındırılmış yeni varsayılan **Ferah Beyaz (Studio Light)** tema, eksiksiz korunan **Klasik Koyu** tema (`#98B6EE` aktif satır vurgusuyla) ve işletim sistemi tercihini izleyen **Sistem** seçeneği (anında geçiş, açılışta flash engelleme).
- **Çevrimdışı Modern Tipografi:** Google Fonts CDN bağımlılığı olmadan yerel olarak paketlenen **Inter** (gövde ve arayüz) ve **Plus Jakarta Sans** (başlıklar) font aileleri (`Latin` + `Latin-Extended` Türkçe karakter setleriyle).
- **Sadeleştirilmiş Tam Genişlik Belge Editörü & Aşamalı Satır Aksiyonları:** Kutu-içinde-kutu gürültüsünden arındırılmış tek parça belge yüzeyi, sekme çubuğuna gömülü tek satırlık ilerleme özeti + `2px` ilerleme çizgisi, tek satırlık birleşik filtre/aksiyon çubuğu, tek tıkla daraltılabilen sağ `Hata Raporu / TM` paneli, otomatik yükseklikli (tutamacsız) hedef metin kutuları ve yalnızca aktif/hover satırlarda açılan çerçevesiz ghost aksiyonlar.
- **Düz Metin (`.txt`) Paragraf & Cümle Bazlı Round-Trip Desteği:** UTF-8 / UTF-8 BOM temizliği, **Paragraf bazlı** *(varsayılan)* veya kısaltma duyarlı **Cümle bazlı** içe aktarma penceresi; orijinal boş satırları, paragraf düzenini ve Split/Merge değişikliklerini kayıpsız koruyan `.txt` dışa aktarımı.
- **Rehber & İpuçları (`F1`) Yan Sekmesi:** Açık editördeki projeyi sıfırlamadan geçiş yapılabilen, canlı aramalı ve tüm kısayolları `<kbd>` tablosunda sunan dahili kullanım kılavuzu.
- **Opsiyonel Tarayıcı Yazım Denetimi (Spellcheck):** Yabancı hedef dillerde yanlış kırmızı alt çizgileri önlemek için varsayılan olarak kapalı (`spellCheck={false}`); Ayarlar'dan tek tıkla hedef dil koduyla (`lang`) açılıp kapatılabilir (`localStorage` kalıcılıklı).

### Önceki Sürüm (`v1.1.0`) Temel Yetenekleri
- **SQLite Proje & İkili Arşiv Depolaması:** Çoklu proje sekmeleri, yapılandırılmış segmentler ve orijinal `.docx` ZIP arşivleri boyut sınırı olmaksızın yerel SQLite (`projects` ve `project_blobs`) üzerinde saklanır.
- **Satır İçi Otomatik Öneri (`AutoSuggest` — `Ctrl+Space`), Segment Bölme/Birleştirme (`Alt+Shift+S` / `Alt+Shift+M` + Geri Al), Otomatik Yayılım (*Auto-Propagation*), Segment Kilitleme (`Ctrl+L`) ve Çevirmen Notları.**

---

## Öne Çıkan Özellikler

### 1. Gömülü Rust / SQLite Çeviri Belleği (TM) & Proje Kalıcılığı
- **Yerel SQLite (`WAL` Modu & İndeksli Arama):** Projeler ve onaylanan (`Ctrl+Enter`) her segment çifti yerel veritabanına (`lingoguard_tm.db` — önceki sürümlerle tam veri uyumluluğu korunur) otomatik kaydedilir.
- **Bulanık Eşleşme (Fuzzy Matching `%60–%100`):** Karakter düzeyinde sınırlı Levenshtein ve kelime düzeyinde Sørensen–Dice hibrit algoritmasıyla en yakın eşleşmeleri kelime farkı (**Word Diff**) görünümüyle sunar.
- **Concordance (Bağlam İçi Arama — `F3`):** Kaynak veya hedef bellekte seçili terim/ifade araması yapar.
- **TMX 1.4 Uyumluluğu:** Endüstri standardı `.tmx` dosyalarını toplu içe ve dışa aktarır.

### 2. Kayıpsız Çoklu Dosya Formatı Desteği (`.docx`, `.txt`, `.srt`, `.json`, `.xliff`)
- **Microsoft Word (`.docx`):** Paragraf yapısını, tabloları, görselleri ve satır içi kalın/italik/renk stillerini `[1]...[/1]` etiketlerine dönüştürerek içe aktarır; bölünmüş veya birleştirilmiş paragrafları XML şema bütünlüğünü bozmadan orijinal Word mizanpajıyla dışa aktarır.
- **Düz Metin (`.txt`):** UTF-8 / UTF-8 BOM temizliği ve `\r\n` normalizasyonuyla Türkçe karakterleri eksiksiz okur; **Paragraf bazlı** veya kısaltma duyarlı **Cümle bazlı** içe aktarır, boş satırları ve Split/Merge sonuçlarını koruyarak `.txt` olarak dışa aktarır.
- **Altyazı Modu (`.srt`):** Zaman kodlarını (`00:00:01,000 --> 00:00:04,000`) ve süreyi korur; ardışık altyazı birleştirmede zaman kodunu (`start1 --> end2`) ve canlı **CPS (Saniye Başına Karakter)** / **satır uzunluğu** ölçümlerini günceller.
- **Yazılım Yerelleştirme (`.json`):** İç içe nesne/dizi yapılarını ve noktalı düz anahtarları (`auth.login.title`) bozmadan yalnızca çevrilebilir metinleri ayıklar, anahtar sınırlarını korur ve aynı şemayla dışa aktarır.
- **CAT Değişim Standardı (`.xliff` / `.xlf`):** XLIFF 1.2 ve 2.0 dosyalarını ad alanı (namespace), birim sınırları ve çoklu `<file>` yapısını koruyarak işler.

### 3. Etiket (Tag) ve Yer Tutucu Koruması
- `[1]`, `[/1]`, `{name}`, `{{user.name}}`, `%s`, `%1$d`, `<b>`, `<i>`, `<br/>`, `\n` gibi satır içi etiketleri otomatik tanır ve kaynak metinde **tıklanabilir rozetlere** dönüştürür.
- **Etiket Korumalı Bul & Değiştir (`Ctrl+F` / `Ctrl+H`):** Toplu değiştirme işlemlerinde kilitli segmentlere ve yer tutucu etiketlere dokunmaz.
- Kaynakta olup hedefte unutulan veya fazladan eklenen etiketleri **Kritik QA Hatası** olarak raporlar.

### 4. Gelişmiş Terimce (MultiTerm) & Yasaklı Terim Koruması
- Alan etiketleri (`Genel`, `Hukuk`, `Teknik`, `Oyun`, `Akademik`, `Tıp`), kullanım notları ve kaynak segment üzerinde zengin ipucu kartları sunar.
- **Türkçe Morfoloji Duyarlılığı:** Hedef metinde Türkçe ek almış veya ünsüz yumuşamasına (`k→ğ`, `p→b`, `ç→c`, `t→d`) uğramış terimleri doğru tanır.
- **Yasaklı Terim (Forbidden Term):** Yasaklı olarak işaretlenen hedef ifadeler kullanıldığında anında **Kritik** bulgu üretir.
- **`.csv` ve `.tbx` (TBX v2 `<martif>` & v3 `<tbx>`)** formatlarında terimce içe/dışa aktarımını destekler.

### 5. Proje Analiz & Fiyat Matrisi
- Aktif projeyi yerel TM ve proje içi tekrarlarla tek geçişte karşılaştırarak 5 endüstri kategorisinde analiz eder:
  - *Tekrarlar (Repetitions)*, *%100 Tam Eşleşme*, *%75–99 Yüksek Bulanık*, *%60–74 Düşük Bulanık* ve *Yeni Kelimeler (<%60)*.
- `TRY (₺)`, `USD ($)` ve `EUR (€)` para birimlerinde özelleştirilebilir birim kelime fiyatı ve ağırlık çarpanlarıyla anlık bütçe hesaplar; `.md` ve `.csv` olarak dışa aktarır.

### 6. Bağlamlı AI Ön Çeviri & Hibrit Semantik QA
- **Bağlamlı Ön Çeviri (`Alt+T` veya Toplu Boş Segment Çevirisi):** Önceki/sonraki komşu segmentleri, segmentin çevirmen notunu (`comment`), zorunlu terimceyi, yasaklı terimleri, en yakın TM eşleşmesini ve etiket koruma kurallarını tek istemde birleştirerek taslak (`AI`) çeviri üretir.
- **Semantik AI Denetimi:** *Anlam Kayması (Mistranslation)*, *Üslup/Register Tutarsızlığı* ve *Çeviri Kokusu (Unnatural Phrasing)* kategorilerinde çevirmen notlarını da dikkate alarak tek tıkla uygulanabilir düzeltme önerileri sunar.

### 7. MQM Kalite Puanı & QA Sertifikası
- Açık bulguları ağırlıklandırarak (`Kritik × 5`, `Uyarı × 2`, `Öneri × 0.5`) 100 üzerinden **MQM Kalite Puanı** ve karar rozeti (`≥95 Geçti`, `85–94.9 Revizyon Gerekli`, `<85 Kaldı`) hesaplar.
- Paylaşılabilir ve tarayıcıdan doğrudan PDF olarak yazdırılabilir monokrom Hermes başlıklı **MQM QA Sertifikası (`.html` / PDF)** ile `.md` ve Excel uyumlu UTF-8 BOM `.csv` raporları üretir.

---

## Klavye Kısayolları

| Kısayol | İşlev |
| :--- | :--- |
| `Ctrl + Enter` | Aktif segmenti onayla, yerel TM'ye kaydet, tekrarlara yay ve sonraki segmente geç |
| `Ctrl + Space` | Hedef kutusunda satır içi Otomatik Öneri (*AutoSuggest*) menüsünü aç |
| `Ctrl + L` | Aktif segmenti kilitle veya kilidini aç (salt-okunur koruma) |
| `Alt + Shift + S` | Aktif segment için **Segment Böl (Split)** penceresini aç (Türkçe Q / AltGr uyumlu) |
| `Alt + Shift + M` | Aktif segmenti sonraki ardışık segment ile **Birleştir (Merge)** |
| `Alt + T` | Odaklanılan segmenti komşu bağlam, çevirmen notu, terimce ve TM ipucuyla AI üzerinden ön çevir |
| `Ctrl + 1` / `2` / `3` | Sağ paneldeki 1., 2. veya 3. en yüksek bulanık TM eşleşmesini aktif segmente uygula |
| `F3` | Seçili metin için Çeviri Belleğinde Bağlam İçi Arama (*Concordance*) başlat |
| `Ctrl + F` | Segment editöründe Bul çubuğunu aç (Kaynak / Hedef / Her İkisi) |
| `Ctrl + H` | Etiket ve kilit korumalı Bul & Değiştir çubuğunu aç |
| `Ctrl + B` | Sol gezinme kenar çubuğunu (Sidebar) genişlet / daralt |
| `F1` | **Rehber & İpuçları** yan sekmesini aç / kapat |
| `Ctrl + Shift + Enter` | Aktif proje için tam Kalite Kontrol (QA) denetimini başlat |

---

## Teknoloji Yığını

| Katman | Teknoloji |
| :--- | :--- |
| **Masaüstü Çekirdeği** | [Tauri v2](https://v2.tauri.app/) (Rust, WebView2, yerel işletim sistemi dosya iletişim kutuları `rfd`) |
| **Veritabanı (TM & Projeler)** | Gömülü SQLite (`rusqlite` `bundled`, `WAL` modu, B-Tree indeksli sorgular, `project_blobs` ikili depolama) |
| **Önyüz (Frontend)** | React 19, TypeScript 7 (Strict Mode), Vite 8 (`React.memo` + `useEventCallback` O(1) satır mimarisi) |
| **Stil & Tipografi** | Tailwind CSS v4, CSS Design Tokens (Studio Light / Classic Dark / Sistem), yerel `@fontsource/inter` & `@fontsource/plus-jakarta-sans`, Lucide Icons |
| **Belge & Arşiv İşleme** | `JSZip`, yerel DOM `XMLSerializer` / `DOMParser` (`.docx`, `.txt`, `.srt`, `.json`, `.xliff`, `.tmx`, `.tbx`) |
| **Test & Sürekli Entegrasyon** | Vitest 5 (`jsdom`), Rust `cargo test`, GitHub Actions CI (`.github/workflows/ci.yml`) |
| **Yapay Zekâ Entegrasyonu** | Google Gemini REST API (`gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-2.0-flash`) |

---

## Kurulum, Geliştirme, Test ve Derleme

### Ön Gereksinimler
- **Node.js** `v20+` (CI üzerinde `v22`) ve `npm`
- **Rust** `1.85+` (`rustup` ve MSVC Build Tools — Windows için)
- **WebView2 Runtime** (Windows 10/11 sistemlerde yerleşik gelir)

### Bağımlılıkları Yükleme
```bash
npm install
```

### Tarayıcı Geliştirme Modu (Vite Hot-Reload)
Tarayıcı modunda projeler ve Çeviri Belleği otomatik olarak `localStorage` yedek katmanıyla çalışır:
```bash
npm run dev
```

### Masaüstü Geliştirme Modu (Tauri v2 + Rust/SQLite)
Gerçek gömülü SQLite veritabanı ve yerel dosya kaydetme akışıyla masaüstü penceresini başlatır:
```bash
npm run tauri:dev
```

### Testler, Tip Denetimi ve Web Derlemesi
```bash
npm test
npx tsc --noEmit
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```

### Üretim (Production) Masaüstü Kurulum Paketlerini Derleme
Windows `.exe` ikili dosyasını, NSIS (`setup.exe`) ve MSI (`.msi`) kurulum paketlerini üretir:
```bash
npm run tauri:build
```
Derlenen çıktılar `src-tauri/target/release/` ve `src-tauri/target/release/bundle/` dizinleri altında oluşturulur.

---

## Güvenlik ve Gizlilik Notları

- **Yerel Veri & API Anahtarı Saklama:** Tüm projeler, `.docx` arşivleri ve Çeviri Belleği yerel makinenizdeki SQLite veritabanında tutulur. İsteğe bağlı tanımlanan Google Gemini API anahtarı herhangi bir aracı sunucuya gönderilmez; kullanıcının yerel makinesinde uygulamanın yerel depolama alanında (`localStorage`) saklanır (işletim sistemi anahtar zinciri / OS keyring kullanılmaz).
- **Doğrudan İstemci → Google API İletişimi:** Yapay zekâ istekleri doğrudan istemciden resmi `https://generativelanguage.googleapis.com` uç noktasına gönderilir. API anahtarı URL sorgu parametresi yerine yalnızca `x-goog-api-key` HTTP başlığı üzerinden iletilir; hata mesajlarından otomatik maskelenir ve dışa aktarılan hiçbir belgeye veya QA raporuna yazılmaz.
- **En Az Yetki (Least Privilege):** Tauri v2 yetki yapılandırması (`src-tauri/capabilities/default.json`) ve sıkılaştırılmış İçerik Güvenlik Politikası (`CSP`) yalnızca uygulamanın ihtiyaç duyduğu yerel IPC kanallarına ve `generativelanguage.googleapis.com` alan adına izin verir.

---

## Lisans

Bu proje [MIT Lisansı](LICENSE) altında lisanslanmıştır — Copyright (c) 2026 Ömer Yağız Demirtaş.
