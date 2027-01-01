# Hermes CAT

**Çevirmenler için ücretsiz, hızlı ve tamamen yerel çalışan masaüstü çeviri (CAT) ve kalite kontrol (QA) aracı.**

👉 **[Windows için İndir (v2.3.0)](https://github.com/omeryagizdemirtas/Hermes/releases/latest)**

> *Not: Açık kaynaklı ve imzasız bir uygulama olduğu için Windows kurulumda uyarı gösterebilir — devam etmek için **Ek bilgi → Yine de çalıştır** adımlarını izleyin.*

---

![Hermes Editör — Açık Tema](docs/screenshots/editor-light.png)

<details>
<summary>Koyu Tema görünümünü aç</summary>

![Hermes Editör — Koyu Tema](docs/screenshots/editor-dark.png)

</details>

---

## Ne İşe Yarar?

* **Geniş format yelpazesi, kayıpsız round-trip & SRX 2.0:** `.docx`, `.xlsx`, `.pptx`, `.resx`, `.sdlxliff`, `.mqxliff`, `.xliff`, `.po/.pot`, `.yaml`, `.json`, `.md`, `.srt` ve `.txt` dosyalarını dipnotları, formülleri, yorumları, kod bloklarını ve bağlantıları bozmadan çevirin. Yerleşik Türkçe/İngilizce kısaltma duyarlı **SRX 2.0** segmentasyon motoru (özel `.srx` yükleme destekli) cümleleri doğru böler.
* **Atomik etiket editörü & Trados / memoQ kısayol profilleri:** CodeMirror 6 tabanlı bölünmez satır içi etiket çipleri (`<1>` kısa mod + ICU MessageFormat koruması) etiketlerin bozulmasını önler. Trados Studio, memoQ veya Hermes kısayol düzenini tek tıkla seçip 10.000+ satırlık dosyalarda akıcı sanallaştırma ve görünmez karakter (`¶`) görünümüyle çalışın.
* **Hızlı Çeviri Belleği (TM), Türkçe Kök/Ek Uyumu & CAT Grid:** Yerel SQLite (WAL + FTS5) çeviri belleği on binlerce kayıt arasında anında benzer öneriler sunar; ünsüz yumuşaması (`kitap` ↔ `kitabın`) ve `İ/i/I/ı` ayrımıyla terimleri doğru eşleştirir. 9 bantlı **CAT Grid** (`%103`, `%101–102` bağlam eşleşmesi, bulanık bantlar) ile ağırlıklı kelime ve bütçe özeti çıkarın.
* **Müşteriye göre ayrı bellekler:** Her projenin bir ana belleği vardır; onaylanan çeviriler yalnızca oraya yazılır. Başka bellekler salt okunur referans olarak eklenip sıralanabilir. Öneriler, `F3` araması, öngörülü yazım, analiz ve AI örnekleri yalnızca projeye bağlı bellekleri görür. Eski kayıtlar `Genel` bellekte kalır, projeye göre başka belleğe taşınabilir.
* **Ortak terimceler:** Müşteriye veya alana göre terimce açıp birden çok projeye bağlayın; bir düzeltme hepsinde geçerli olur. Çakışmada önce projenin kendi terimi, sonra listede üstte olan terimce kullanılır.
* **Çok dosyalı projeler:** Farklı biçimlerdeki dosyaları tek projede toplayın. Editör hepsini tek listede ya da dosya dosya gösterir; tekrarlar, arama, QA ve AI ön çeviri bütün projede veya seçili dosyada çalışır. Analiz toplamı ve her dosyayı ayrı verir, dosyalar arası tekrarları bir kez tam sayar. **Tüm dosyaları dışa aktar** her dosyayı kendi biçiminde seçtiğiniz klasöre yazar ve var olan dosyaların üzerine yazmaz.
* **Trados paketleri:** Ajanstan gelen `.sdlppx` paketini pencereye bırakın; dosyalar dil çiftiyle birlikte tek projede açılır. İş bitince **Dönüş paketi oluştur** ile ajansa göndereceğiniz `.sdlrpx` dosyasını alın. Masaüstü uygulamasında paketteki bellek (`.sdltm`) projeye salt okunur ayrı bir bellek olarak bağlanır. Terimce (`.sdltb`) henüz açılmaz.
* **Otomatik yedekleme ve geri yükleme:** Projeler, bellekler, terimceler, ekran görüntüleri, LiveDocs ve ayarlar her gün tarihli bir klasöre kopyalanır (varsayılan `Belgeler\Hermes Yedekleri`). Son 7 gün ve önceki 4 haftanın birer yedeği tutulur. **Ayarlar → Yedekleme** sekmesinden geri yüklersiniz; önce şu anki durumun yedeği alınır. Yedekler şifrelenmez, API anahtarları yedeğe girmez.
* **ISO 17100 çalışma modları:** `Çeviri | Revizyon | Son Okuma`. Revizyon değişiklikleri izler, tek tek ya da toplu kabul/ret sunar ve revizyon onayını çevirmen onayından ayrı tutar. Son Okuma hedef metni kesintisiz bir belge olarak gösterir; düzeltmeler aynı segmentlere ve belleğe yazılır.
* **LiveDocs ve LiveAlign:** Eski çevirilerinizi (`.docx`, `.txt`, `.md`, `.srt`, yapıştırılan metin, `.tmx`, `.xliff`) çevrimdışı hizalayıp ana belleği kirletmeden ayrı bir SQLite deposunda saklayın. Benzer cümleler **Bağlam** panelinde ve `F3` aramasında, komşu cümleleriyle görünür. Her belge bir belleğe bağlanır: yalnızca o belleği kullanan projeler (ve AI bağlamı) görür; istenirse tüm projelere açılır.
* **Canlı önizleme penceresi:** Çeviriyi ikinci monitörde salt okunur bir belge olarak izleyin; yazdıkça güncellenir ve etkin cümleyi takip eder.
* **Öngörülü yazım, web sözlükleri ve ekran görüntüleri:** Sözlükçe terimleri, bellekteki öbekler ve sayılar yazarken satır içinde önerilir (`Tab`). `Ctrl+F3` seçili metni Tureng, TDK, Linguee, IATE ve kendi eklediğiniz sitelerde arar (NDA Modunda kapalıdır). Yazılım dizelerine ekran görüntüsü iliştirip **Bağlam** panelinde görün.
* **Xbench Düzeyinde 17 QA Kuralı & ISO 5060 / MQM 2.0:** Eksik çeviri, çift yönlü tutarsızlık, sayı/URL/kod/etiket uyuşmazlığı, karakter limiti ve kendi Regex kontrol listenizle denetim yapın; yanlış pozitifleri yoksayın. **Yazım denetimi** Türkçe ve İngilizce hedefleri uygulamayla gelen sözlüklerle, tamamen çevrimdışı tarar. **LQA İşaretle (Error Span)** modu, alan profilleri ve 7 boyutlu kök neden grafiğiyle kalibreli HTML/PDF, CSV ve XML raporları alın.
* **TM ve Sözlükçe Beslemeli AGT Yapay Zekâ & NDA Kilidi:** API anahtarları işletim sistemi kasasında (OS Keychain) saklanır. Gemini veya Ollama / LM Studio yerel modelleri TM eşleşmeleri, terimce ve ton profiliyle bağlamlı ön çeviri yapar (`machine_draft` ve hayalet öneri modu); gizli projeler **NDA Modu** ile ağa kapatılır.
* **24 dil:** Türkçe, İngilizce, Almanca, Fransızca, İspanyolca, Arapça, Azerbaycan Türkçesi, Bulgarca, Çekçe, Çince (Basitleştirilmiş), Danca, Felemenkçe, Fince, İsveççe, İtalyanca, Japonca, Korece, Lehçe, Macarca, Portekizce, Rumence, Rusça, Ukraynaca ve Yunanca. XLIFF dosyalarında dil çifti dosyadan alınır. Cümle bölme, terim, sayı ve tarih denetimleri dile göre çalışır; Arapça sağdan sola yazılır ve Word/PowerPoint'e bu yönle aktarılır. Yazım sözlüğü Türkçe ve İngilizce içindir.
* **DeepL ile ön çeviri:** Kendi API anahtarınızla (Ücretsiz veya Pro) DeepL'i ön çeviri motoru olarak seçin. Etiketler korunur; yalnızca cümle ve komşu kaynak cümleleri gönderilir, NDA Modunda hiçbir şey gönderilmez.
* **Sade, erişilebilir çalışma alanı:** Açık ve göz yormayan Koyu tema, segment bölme/birleştirme, segment kilitleme, yorum ekleme ve profilinize göre canlı güncellenen yerleşik kısayol rehberi (`F1`).

---

## Kurulum

1. [Son sürüm sayfasından](https://github.com/omeryagizdemirtas/Hermes/releases/latest) **`Hermes_2.3.0_x64-setup.exe`** dosyasını indirip kurun.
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

[MIT Lisansı](LICENSE) — Copyright (c) 2026 Ömer Yağız Demirtaş. Yazım sözlüklerinin lisansları: [spelling-dictionaries.txt](public/licenses/spelling-dictionaries.txt).
