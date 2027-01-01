import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Columns2,
  Database,
  Files,
  FileText,
  Keyboard,
  Save,
  Scissors,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  formatComboKeys,
  formatTmShortcutSummary,
  getShortcutProfileMeta,
  SHORTCUT_ACTIONS,
  TM_INSERT_ACTION_IDS,
  type ShortcutBindings,
  type ShortcutProfileId,
} from '../utils/shortcutProfiles';

interface GuideViewProps {
  onBackToEditor: () => void;
  hasActiveSegments: boolean;
  shortcutProfileId: ShortcutProfileId;
  shortcutBindings: ShortcutBindings;
  hasCustomShortcuts: boolean;
  onOpenShortcutSettings: () => void;
}

type GuideCategoryId =
  | 'all'
  | 'editor'
  | 'split-merge'
  | 'autosuggest'
  | 'tm'
  | 'qa'
  | 'ai'
  | 'formats'
  | 'files'
  | 'backup'
  | 'shortcuts';

interface GuideTipItem {
  title: string;
  body: string;
  keys?: string[];
}

interface GuideSectionConfig {
  id: Exclude<GuideCategoryId, 'all' | 'shortcuts'>;
  title: string;
  subtitle: string;
  icon: typeof Columns2;
  badge: string;
  items: GuideTipItem[];
}

interface ShortcutRow {
  keys: string[];
  rawCombo: string;
  action: string;
  scope: string;
  detail: string;
}

function comboDisplay(combo: string, fallback = 'Atanmamış'): string {
  return combo || fallback;
}

function comboToKeys(combo: string, prefix?: string): string[] | undefined {
  const parts = formatComboKeys(combo);
  if (parts.length === 0) return undefined;
  return prefix ? [prefix, ...parts] : parts;
}

function buildGuideSections(bindings: ShortcutBindings): GuideSectionConfig[] {
  const confirmKey = comboDisplay(bindings.confirm_next_unconfirmed);
  const confirmNextKey = comboDisplay(bindings.confirm_next);
  const confirmNoTmKey = comboDisplay(bindings.confirm_without_tm);
  const copySourceKey = comboDisplay(bindings.copy_source_to_target);
  const nextTagKey = comboDisplay(bindings.insert_next_tag);
  const lockKey = comboDisplay(bindings.toggle_lock);
  const splitKey = comboDisplay(bindings.split_segment);
  const mergeKey = comboDisplay(bindings.merge_segment);
  const autoSuggestKey = comboDisplay(bindings.auto_suggest);
  const quickTermKey = comboDisplay(bindings.quick_add_term);
  const webLookupKey = comboDisplay(bindings.web_lookup);
  const concordanceKey = comboDisplay(bindings.concordance);
  const tmSummary = formatTmShortcutSummary(bindings);
  const runQaKey = comboDisplay(bindings.run_qa);
  const aiTranslateKey = comboDisplay(bindings.ai_translate);
  const goToKey = comboDisplay(bindings.go_to_segment);

  return [
    {
      id: 'editor',
      title: 'Editör & Hızlı Çeviri Akışı',
      subtitle:
        'Fare-bağımsız onaylama, revizyon geçişi, kaynak kopyalama, etiket ve kilitleme',
      icon: Columns2,
      badge: '1. İş Akışı',
      items: [
        {
          title: 'Onayla ve Sonraki Onaysıza Geç / Revizyon Akışı',
          body: `${confirmKey} segmenti onaylayıp TM’ye yazar ve kilitli/onaylı satırları atlayarak sıradaki onaysız segmente odaklanır. Revizyon için ${confirmNextKey} hemen sonraki satıra geçer; istisnai çevirilerde ${confirmNoTmKey} TM’ye yazmadan onaylar.`,
          keys: comboToKeys(bindings.confirm_next_unconfirmed),
        },
        {
          title: 'Çalışma Modları: Çeviri, Revizyon, Son Okuma',
          body: `Araç çubuğunun solundan geçin. Revizyon’da değişiklikler eklenen ve silinen metin olarak izlenir; tek tek ya da toplu kabul veya reddedersiniz, ${confirmKey} ise revizyon onayı verir. Bir segmenti bölmek veya birleştirmek o segmentin izlenen değişikliğini kapatır. Son Okuma’da cümleye tıklayıp yerinde düzeltirsiniz; cümleden çıkınca segment onaylanır ve belleğe yazılır, ${comboDisplay(bindings.peek_source)} kaynağını gösterir.`,
          keys: comboToKeys(bindings.peek_source),
        },
        {
          title: 'Canlı Önizleme Penceresi',
          body: 'Araç çubuğundaki pencere simgesi belgenin çevirisini ayrı, salt okunur bir pencerede açar; ikinci monitör varsa orada açılır. Yazdıkça güncellenir, etkin cümleyi izler ve Hermes kapanınca kapanır.',
        },
        {
          title: 'Ekran Görüntüsü İliştirme',
          body: 'Bağlam panelindeki Ekle düğmesiyle seçin, panodan yapıştırın veya bir satırın üzerine sürükleyin (PNG, JPG, WebP). Küçük resme tıklayınca büyür; aynı ekranda görünen diğer dizeleri "3, 5-8" gibi yazarak aynı görsele bağlayabilirsiniz. Görseller yalnızca bu bilgisayarda saklanır.',
        },
        {
          title: 'Kaynağı Hedefe Kopyala, Sıradaki Etiket & Segmente Git',
          body: `${copySourceKey} aktif kaynağın tamamını kilitsiz hedefe kopyalar; ${nextTagKey} kaynakta olup hedefte eksik kalan ilk etiketi (<g>, {0}, %s, [1] vb.) imleç konumuna yerleştirir. ${goToKey} ile herhangi bir segment numarasına anında atlayabilirsiniz.`,
          keys: comboToKeys(bindings.insert_next_tag),
        },
        {
          title: 'Segment Kilitleme (Salt-Okunur Koruma)',
          body: `${lockKey} veya satırdaki kilit düğmesiyle segmenti kilitleyebilirsiniz. Kilitli segmentler elle düzenlemeye kapanır; toplu AI Ön Çeviri, Otomatik Yayılım, Bul & Değiştir ve Hedefleri Temizle işlemlerinde dokunulmadan korunur.`,
          keys: comboToKeys(bindings.toggle_lock),
        },
        {
          title: 'Çevirmen Yorumları ve AI Bağlamına Aktarım',
          body: 'Her segmente terim teyidi, üslup uyarısı veya müşteri sorusu gibi notlar ekleyebilirsiniz. Boş olmayan yorumlar hem AI Ön Çeviri hem de AI QA denetim istemlerine otomatik olarak bağlam şeklinde iletilir.',
        },
      ],
    },
    {
      id: 'split-merge',
      title: 'Segment Bölme & Birleştirme',
      subtitle: 'İmleç konumu, tek tıkla geri alma ve dosya biçimi koruması',
      icon: Scissors,
      badge: '2. Yapısal Düzen',
      items: [
        {
          title: 'Akıllı Bölme ve Canlı Önizleme',
          body: `${splitKey} veya makas simgesiyle bölme penceresi açılır. İmleç otomatik olarak ilk geçerli cümle sınırına veya metin ortasına yerleştirilir; kaynak ve hedef bölme noktasını iki parça önizlemesiyle hassas biçimde ayarlayabilirsiniz.`,
          keys: comboToKeys(bindings.split_segment),
        },
        {
          title: 'Ardışık Segment Birleştirme',
          body: `${mergeKey} veya birleştir simgesi aktif segmenti hemen ardından gelen ardışık segmentle birleştirir. Filtre veya arama etkinken arada gizli segment varsa veri kaybını önlemek için birleştirme kilitlenir.`,
          keys: comboToKeys(bindings.merge_segment),
        },
        {
          title: 'Tek Tıkla Geri Al (Undo)',
          body: 'Her bölme veya birleştirme işlemi sonrası ekranın sağ altındaki bildirimde Geri Al düğmesi belirir. Tek tıkla proje segmentleri ve QA bulguları işlem öncesi anlık görüntüsüne geri döner.',
        },
        {
          title: 'Format Sınır Koruması ve Round-Trip',
          body: 'JSON anahtarları ve XLIFF çeviri birimleri yapı bütünlüğünü korumak için birleştirilmez (ancak aynı birimden bölünmüş parçalar yeniden birleştirilebilir). DOCX, SRT ve TXT projelerinde bölme/birleştirme sonuçları dışa aktarımda eksiksiz korunur.',
        },
      ],
    },
    {
      id: 'autosuggest',
      title: 'AutoSuggest & Sözlükçe',
      subtitle: 'Anlık tamamlama, hızlı terim ekleme, Türkçe ek/yumuşama uyumu',
      icon: Wand2,
      badge: '3. Terminoloji',
      items: [
        {
          title: 'Otomatik ve Manuel Öneri Penceresi',
          body: `Hedef kutusunda yazarken sözlükçe karşılıkları, kaynak metindeki etiketler (<b>, {1}, [1]) ve sayı/URL yer tutucuları imleç altında önerilir. ${autoSuggestKey} ile metin boşken bile manuel açabilir, Tab veya Enter ile ekleyebilirsiniz.`,
          keys: comboToKeys(bindings.auto_suggest),
        },
        {
          title: 'Öngörülü Yazım',
          body: 'Yazarken sözlükçe terimi, bellekteki benzer cümlelerden bir öbek veya kaynaktaki bir sayı imlecin sağında soluk yazıyla belirir. Tab ekler, Esc kapatır; yazmaya devam ederseniz kaybolur. Ayarlar → QA & Editör altından kapatabilirsiniz.',
          keys: ['Tab'],
        },
        {
          title: 'Ortak Terimceler',
          body: 'Sözlükçe sayfasında bir müşteri veya alan için ortak terimce açıp istediğiniz projelere bağlayın; bir düzeltme bağlı projelerin hepsinde geçerli olur. Çakışmada önce projenin kendi terimi, sonra üstteki terimce kullanılır. Terimce yalnızca kendi dil çiftindeki projelerde çalışır. Mevcut terimleri seçip “Şuraya taşı” ile ortak terimceye alabilirsiniz. Yeni açılan bir proje, başka projenin terimlerini almaz.',
        },
        {
          title: 'Hızlı Terim Ekleme (Fare-Bağımsız)',
          body: `Kaynak veya hedef metinde bir terimi seçip ${quickTermKey} tuşuna bastığınızda seçimle ön doldurulmuş mini pencere açılır; Enter ile projeye veya seçtiğiniz bağlı terimceye ekleyip odağı anında aktif segmente geri alırsınız.`,
          keys: comboToKeys(bindings.quick_add_term),
        },
        {
          title: 'Türkçe Ek ve Ünsüz Yumuşaması Uyumu',
          body: 'Sözlükçe denetleyici ve vurgulayıcı Türkçe sondan eklemeli yapıyı (örn. kitap → kitabı, ağaç → ağacı, kayıt → kaydı) ve İ/ı büyük-küçük harf dönüşümlerini tanır; çekimlenmiş terimleri hatalı olarak işaretlemez.',
        },
      ],
    },
    {
      id: 'tm',
      title: 'Çeviri Belleği (TM) & Otomatik Yayılım',
      subtitle:
        'SQLite WAL + FTS5 hibrit arama, Türkçe İ/ı uyumu, Concordance ve TMX',
      icon: Database,
      badge: '4. Bellek (TM)',
      items: [
        {
          title: 'Müşteriye Göre Ayrı Bellekler',
          body: 'Çeviri Belleği sayfasında her müşteri veya alan için ayrı bir bellek açın. Bağlam panelinden projenin ana belleğini seçin: onaylanan çeviriler yalnızca oraya kaydedilir. İsterseniz başka bellekleri salt okunur referans olarak ekleyip sıralayın; eşit skorda ana bellek, sonra üstteki referans önce gelir. Öneriler, bağlam içi arama, öngörülü yazım, analiz ve AI örnekleri yalnızca bağlı belleklere bakar. Mevcut kayıtlarınız Genel bellektedir; Kayıt taşı ile geldikleri projeye göre ayırabilirsiniz.',
        },
        {
          title: 'Hızlı FTS5 Hibrit Fuzzy Eşleşmeler ve Kelime Farkı (Diff)',
          body: `SQLite WAL (1 Yazıcı / 4 Okuyucu) + FTS5 Trigram hibrit motoru, on binlerce TM kaydı içinde aktif segmentin %50 ve üzeri benzer eşleşmelerini milisaniyeler içinde kelime farklarıyla listeler. İlk 9 eşleşmeyi ${tmSummary} kısayollarıyla anında uygulayabilirsiniz.`,
          keys: [tmSummary],
        },
        {
          title: 'Türkçe İ/i/I/ı Duyarlı Concordance (Bağlam İçi) Arama',
          body: `Kaynak veya hedef metinde herhangi bir ifadeyi seçip ${concordanceKey} tuşuna bastığınızda FTS5 motoru Türkçe İ/i/I/ı normalizasyonuyla ("istanbul" ↔ "İSTANBUL", "ısparta" ↔ "ISPARTA") projeye bağlı belleklerdeki tüm kullanımları anında getirir ve vurgular.`,
          keys: comboToKeys(bindings.concordance, 'Seç'),
        },
        {
          title: 'Web Sözlüklerinde Arama',
          body: `Bir ifadeyi seçip (veya imleci bir kelimeye koyup) ${webLookupKey} tuşuna basın: Enter dil çiftine uyan tüm kaynakları, Alt+1–9 tek bir kaynağı tarayıcınızda açar. Kaynakları Ayarlar → QA & Editör altından sıralayabilir, kapatabilir veya {query} içeren kendi adresinizi ekleyebilirsiniz. NDA modunda arama yapılmaz.`,
          keys: comboToKeys(bindings.web_lookup),
        },
        {
          title: 'Otomatik Yayılım (Auto-Propagation)',
          body: 'Bir segment onaylandığında aynı kaynak metne sahip diğer kilitsiz tekrarların hedefi otomatik doldurulur ve "Tekrardan yayıldı" olarak işaretlenir. Yayılmış bir çeviriyi sonradan değiştirip onayladığınızda yalnızca o segmente mi (1) yoksa tüm tekrarlara mı (2) uygulanacağını seçersiniz; kilitli segmentler hiç değişmez. Onaylı tekrarların üzerine yazma ve yayılanları doğrudan onaylama seçeneklerini Ayarlar → QA & Editör altından yönetebilirsiniz.',
        },
        {
          title: 'LiveDocs: Referans Belgeler',
          body: `Sol menüdeki LiveDocs sayfasında eski bir belgeyi çevirisiyle birlikte ekleyin; cümleler otomatik hizalanır ve kaydetmeden önce kayan satırları kaydırıp bölebilir, birleştirebilir veya çıkarabilirsiniz. Benzer cümleler Bağlam panelinde önceki ve sonraki cümlesiyle listelenir, ${concordanceKey} araması da bu belgelere bakar. Her belge bir belleğe bağlanır ve yalnızca o belleği kullanan projelerde görünür; “Tüm projeler” seçilirse her yerde görünür. Kayıtlar çeviri belleğine karışmaz.`,
        },
        {
          title: 'Standart TMX 1.4 İçe ve Dışa Aktarma',
          body: 'Çeviri Belleği sekmesinden diğer CAT araçlarından (Trados, memoQ, OmegaT vb.) gelen .tmx dosyalarını seçili belleğe topluca aktarabilir veya o belleği .tmx olarak dışa aktarabilirsiniz.',
        },
      ],
    },
    {
      id: 'qa',
      title: 'MQM Kalite Kontrol (QA) & Raporlama',
      subtitle: 'Ceza puanı ağırlıkları, deterministik kurallar ve HTML/PDF sertifika',
      icon: ShieldCheck,
      badge: '5. Kalite (QA)',
      items: [
        {
          title: 'Deterministik Kural Denetimi',
          body: `Üst çubuktaki Denetle butonu veya ${runQaKey} ile eksik çeviri, sayı/tarih uyuşmazlığı, uzunluk anomalisi, sözlükçe ve yasaklı terim ihlalleri, etiket uyuşmazlığı, altyazı CPS/satır limiti ve kaynak↔hedef tutarsızlıkları taranır.`,
          keys: comboToKeys(bindings.run_qa),
        },
        {
          title: 'Çevrimdışı Yazım Denetimi (TR / EN)',
          body: 'Hata Raporu panelindeki Yazım Denetimi anahtarı açıkken denetim, hedef metni uygulamayla gelen Türkçe ve İngilizce sözlüklerle karşılaştırır; metin bilgisayarınızdan çıkmaz. Etiketler, bağlantılar, kodlar, sayılar ve sözlükçe terimleri atlanır. Doğru bir kelime işaretlenirse projeye veya kişisel sözlüğünüze ekleyebilirsiniz; ekli biçimleri de kabul edilir.',
        },
        {
          title: 'ISO 5060 / MQM 2.0 Kalibreli Puanlama ve LQA Profilleri',
          body: 'Açık bulgular ve LQA Error Span işaretleri 7 MQM boyutunda Neutral=0, Minor=1, Major=5, Critical=25 çarpanlarıyla hesaplanır (APT, RQS, NPT, CQS). Genel, Hukuk/Tıp, Pazarlama/Kreatif veya Yazılım/UI profili seçebilir; Tek Critical = FAIL ve tekrarlanan hataları Nötr (0) sayma kurallarını açabilirsiniz.',
        },
        {
          title: 'Hızlı Error Span Annotation (LQA İşaretle) Modu',
          body: 'Editör araç çubuğundaki LQA İşaretle anahtarını açıp hedef metinde hatalı kelime veya öbeği seçerek tek tıkla Minor / Major / Critical ve isteğe bağlı kısa not ekleyebilirsiniz. İşaretler proje ile kaydedilir ve MQM 2.0 skoruna otomatik yansır.',
        },
        {
          title: 'Raporlama ve Yazdırılabilir PDF Sertifika',
          body: 'QA sonuçlarını filtrelenebilir ISO 5060 / MQM 2.0 HTML/PDF sertifikası (.html), Excel uyumlu UTF-8 BOM CSV (.csv), yapısal XML (.xml) veya Markdown (.md) olarak dışa aktarabilirsiniz.',
        },
      ],
    },
    {
      id: 'ai',
      title: 'Yapay Zekâ & Yerel LLM (NDA Modu)',
      subtitle: 'OS anahtar kasası, Gemini bulut, Ollama / LM Studio ve NDA kilidi',
      icon: Sparkles,
      badge: '6. Yapay Zekâ',
      items: [
        {
          title: 'Tekil & Toplu Bağlamlı Ön Çeviri',
          body: `Satırdaki AI Çevir düğmesi (${aiTranslateKey}) veya üst araç çubuğundaki Boşları Ön Çevir düğmesi; komşu segmentleri, sözlükçeyi, TM eşleşmesini ve çevirmen notunu dikkate alarak seçili sağlayıcıyla (Gemini veya Yerel LLM) taslak çeviri üretir.`,
          keys: comboToKeys(bindings.ai_translate),
        },
        {
          title: 'Yerel LLM (Ollama / LM Studio) ile %100 Çevrimdışı AI',
          body: 'Ayarlar → AI & API sekmesinden Yerel LLM seçip Ollama (http://localhost:11434/v1) veya LM Studio (http://localhost:1234/v1) sunucunuza bağlanabilir, kurulu modelleri (qwen3:14b, gemma3:12b vb.) tek tıkla listeleyebilirsiniz.',
        },
        {
          title: 'Dil Çifti ve Sağdan Sola Yazım',
          body: 'Dil çiftini üst çubuktan 24 dil arasından seçin; .xliff, .sdlxliff ve .mqxliff dosyalarında dosyanın kendi dilleri seçilir. Cümle bölme, terim eşleme, sayı ve tarih denetimleri seçilen dilin kurallarına uyar. Arapça sağdan sola yazılır; Word ve PowerPoint dışa aktarımında çevrilen paragrafların yönü de değişir, ancak tablo sütunlarının sırası değişmez. Yazım denetimi sözlüğü yalnızca Türkçe ve İngilizce için vardır.',
        },
        {
          title: 'DeepL ile Ön Çeviri',
          body: 'Ayarlar → AI & API altında ön çeviri motoru olarak DeepL’i seçip kendi API anahtarınızı kaydedin. Etiketler korunur, resmi ve samimi üslup destekleyen dillerde uygulanır. DeepL belleğinizi ve terimcenizi kullanmaz; yapay zekâ denetimi yine seçili AI sağlayıcıyla yapılır.',
        },
        {
          title: 'Proje Bazlı NDA / Yalnızca Yerel Mod Kilidi',
          body: 'Gizli (NDA) projeler için sekme çubuğundan NDA Modu açıldığında Rust ağ katmanı tüm bulut AI isteklerini ağa çıkmadan reddeder ve yalnızca yerel loopback adreslerine (localhost, 127.0.0.1, ::1) izin verir.',
        },
        {
          title: 'OS Anahtar Kasası (Keychain) Güvenliği',
          body: 'API anahtarlarınız işletim sistemi kasasında (Windows Credential Manager / macOS Keychain / Linux Secret Service) saklanır; tüm LLM çağrıları Rust arka ucundan yürütülür ve gerçek anahtar önyüz JavaScript belleğine asla dönmez.',
        },
      ],
    },
    {
      id: 'formats',
      title: 'Desteklenen Formatlar',
      subtitle: 'Kayıpsız içe/dışa aktarma (round-trip) ve format ipuçları',
      icon: FileText,
      badge: '7. Dosya Biçimleri',
      items: [
        {
          title: 'Word (.docx)',
          body: 'Paragraf düzeni, tablolar, dipnot/sonnot referansları, yer imleri ve kalın/italik/renk biçimlendirmeleri [1]...[/1] etiketleriyle korunur. Dışa aktarımda orijinal Word şablonu kayıpsız güncellenir.',
        },
        {
          title: 'Düz Metin (.txt)',
          body: 'UTF-8 ve UTF-8 BOM temizliğiyle Türkçe karakterler eksiksiz okunur. İçe aktarırken Paragraf bazlı (edebi metinler ve belgeler için varsayılan) veya kısaltma duyarlı Cümle bazlı mod seçilebilir; boş satırlar ve Split/Merge değişiklikleri dışa aktarımda korunur.',
        },
        {
          title: 'Altyazı (.srt)',
          body: 'Zaman kodları ve çok satırlı diyaloglar korunur. Editörde her satır için canlı saniye başına karakter (CPS) ve satır uzunluğu (krk) göstergeleri yer alır.',
        },
        {
          title: 'Yerelleştirme (.json) & CAT (.xliff / .xlf)',
          body: 'JSON dosyalarında iç içe anahtarlar, diziler, noktalı anahtarlar ve sayı/boolean değerler bozulmadan güncellenir. XLIFF 1.2 ve 2.0 dosyalarında <g>, <x/>, <ph>, <pc> gibi satır içi XML etiketleri kayıpsız korunur.',
        },
        {
          title: 'Çeviri Belleği (.tmx) & Sözlükçe (.tbx / .csv)',
          body: 'TMX 1.4 ile çeviri belleği aktarımı, TBX ve CSV ile alan/not/yasaklı terim bilgilerini koruyan sözlükçe paylaşımı desteklenir.',
        },
      ],
    },
    {
      id: 'files',
      title: 'Çok Dosyalı Projeler',
      subtitle: 'Birden çok dosyayı tek projede çevirme',
      icon: Files,
      badge: '8. Dosyalar',
      items: [
        {
          title: 'Dosyaları Toplama',
          body: 'Birden çok dosyayı birlikte seçin veya pencereye bırakın, sonra “Tek projede topla”yı seçin. Açık projeye sonradan dosya eklemek, dosyaları sıralamak veya çıkarmak için İçe / Dışa Aktar sekmesindeki Proje dosyaları listesini kullanın.',
        },
        {
          title: 'Tek Dosyaya Odaklanma',
          body: 'Editör araç çubuğundaki dosya seçici yalnızca bir dosyayı gösterir. Arama, tekrar yayılımı ve AI ön çeviri o sırada yalnızca bu dosyada çalışır. Farklı dosyalardaki segmentler birleştirilemez.',
        },
        {
          title: 'Hepsini Dışa Aktarma',
          body: 'Dışa Aktar → Tüm dosyaları dışa aktar, her dosyayı kendi biçiminde seçtiğiniz klasöre yazar. Aynı adda bir dosya varsa üzerine yazılmaz, yeni dosyaya numara eklenir.',
        },
        {
          title: 'Trados Paketleri',
          body: 'Ajanstan gelen .sdlppx paketini pencereye bırakın; dosyaları dil çiftiyle birlikte ayrı bir projede açılır. İş bitince Dışa Aktar → Trados dönüş paketi oluştur ile .sdlrpx dosyasını alıp ajansa gönderin. Çevrilmeyen segmentler boş, onaylanmayanlar taslak olarak gider. Paketteki çeviri belleği “(ajans)” adıyla ayrı bir bellek olarak eklenir ve projeye salt okunur bağlanır; onayladıklarınız kendi belleğinize kaydedilir. Terimce henüz açılmaz.',
        },
      ],
    },
    {
      id: 'backup',
      title: 'Yedekleme & Geri Yükleme',
      subtitle: 'Günlük otomatik yedek ve başka bilgisayara taşıma',
      icon: Save,
      badge: '9. Yedekleme',
      items: [
        {
          title: 'Otomatik ve Elle Yedek',
          body: 'Hermes her gün projelerinizin, belleklerinizin, terimcelerinizin, LiveDocs belgelerinizin ve ayarlarınızın yedeğini tarihli bir klasöre alır. Ayarlar → Yedekleme altından klasörü değiştirebilir veya hemen yedek alabilirsiniz. Yedekler şifrelenmez; gizli projeleriniz varsa klasörü buna göre seçin.',
        },
        {
          title: 'Geri Yükleme',
          body: 'Seçtiğiniz yedek şu anki verilerin tamamının yerine geçer; önce şu anki durumunuzun yedeği alınır ve Hermes yeniden başlar. Yeni bir bilgisayarda “Başka bir yedek seç” ile yedeğin klasörünü gösterin ve API anahtarlarınızı yeniden girin.',
        },
      ],
    },
  ];
}

function buildShortcutRows(bindings: ShortcutBindings): ShortcutRow[] {
  const rows: ShortcutRow[] = [];
  const tmAllStandard = TM_INSERT_ACTION_IDS.every(
    (id, idx) => bindings[id] === `Ctrl+${idx + 1}`
  );
  let tmSummaryAdded = false;

  for (const meta of SHORTCUT_ACTIONS) {
    if (TM_INSERT_ACTION_IDS.includes(meta.id)) {
      if (tmAllStandard) {
        if (!tmSummaryAdded) {
          tmSummaryAdded = true;
          rows.push({
            keys: ['Ctrl', '1..9'],
            rawCombo: 'Ctrl+1 Ctrl+2 Ctrl+3 Ctrl+4 Ctrl+5 Ctrl+6 Ctrl+7 Ctrl+8 Ctrl+9 Ctrl+1..9',
            action: '1–9 arası Fuzzy TM eşleşmesini uygula',
            scope: 'Editör',
            detail:
              'Sağ paneldeki 1. ile 9. arasındaki TM önerisini fareye dokunmadan aktif hedefe yerleştirir.',
          });
        }
        continue;
      }
    }

    const combo = bindings[meta.id] ?? '';
    const keys =
      meta.id === 'concordance'
        ? comboToKeys(combo, 'Seç') ?? []
        : formatComboKeys(combo);

    rows.push({
      keys,
      rawCombo: combo || 'Atanmamış',
      action: meta.label,
      scope: meta.scope,
      detail: meta.description,
    });
  }

  rows.push(
    {
      keys: ['Tab', '/', 'Enter'],
      rawCombo: 'Tab Enter',
      action: 'Seçili AutoSuggest önerisini ekle',
      scope: 'AutoSuggest',
      detail:
        'Öneri penceresi açıkken vurgulu terimi/etiketi imleç konumuna yerleştirir.',
    },
    {
      keys: ['Esc'],
      rawCombo: 'Esc',
      action: 'Açık menü, pencere veya öneriyi kapat',
      scope: 'Genel',
      detail:
        'AutoSuggest, hızlı terim, segmente git, Bul/Değiştir veya modal pencereleri kapatır.',
    }
  );

  return rows;
}

const CATEGORY_PILLS: Array<{ id: GuideCategoryId; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'editor', label: 'Editör Akışı' },
  { id: 'split-merge', label: 'Böl / Birleştir' },
  { id: 'autosuggest', label: 'AutoSuggest & Sözlükçe' },
  { id: 'tm', label: 'TM & Yayılım' },
  { id: 'qa', label: 'MQM & QA' },
  { id: 'ai', label: 'AI & Yerel LLM' },
  { id: 'formats', label: 'Formatlar' },
  { id: 'files', label: 'Çok Dosya' },
  { id: 'backup', label: 'Yedekleme' },
  { id: 'shortcuts', label: 'Klavye Kısayolları' },
];

function normalizeSearch(text: string): string {
  return text.toLocaleLowerCase('tr-TR').trim();
}

function KeyCapList({ keys }: { keys: string[] }) {
  if (keys.length === 0) {
    return <span className="text-meta italic text-fg-subtle">Atanmamış</span>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {keys.map((k, idx) =>
        k === '/' ? (
          <span key={idx} className="text-meta text-fg-subtle">
            /
          </span>
        ) : (
          <span key={idx} className="inline-flex items-center gap-1">
            {idx > 0 && keys[idx - 1] !== '/' && (
              <span className="text-micro text-fg-subtle">+</span>
            )}
            <kbd className="hm-kbd">
              {k}
            </kbd>
          </span>
        )
      )}
    </span>
  );
}

export function GuideView({
  onBackToEditor,
  hasActiveSegments,
  shortcutProfileId,
  shortcutBindings,
  hasCustomShortcuts,
  onOpenShortcutSettings,
}: GuideViewProps) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<GuideCategoryId>('all');

  const profileMeta = getShortcutProfileMeta(shortcutProfileId);
  const guideSections = useMemo(
    () => buildGuideSections(shortcutBindings),
    [shortcutBindings]
  );
  const shortcutRows = useMemo(
    () => buildShortcutRows(shortcutBindings),
    [shortcutBindings]
  );

  const normalizedQuery = normalizeSearch(query);

  const filteredSections = useMemo(() => {
    if (activeCategory === 'shortcuts') return [];

    return guideSections
      .filter((sec) => activeCategory === 'all' || sec.id === activeCategory)
      .map((sec) => {
        if (!normalizedQuery) return sec;
        const sectionMatches =
          normalizeSearch(sec.title).includes(normalizedQuery) ||
          normalizeSearch(sec.subtitle).includes(normalizedQuery);
        if (sectionMatches) return sec;

        const matchingItems = sec.items.filter(
          (item) =>
            normalizeSearch(item.title).includes(normalizedQuery) ||
            normalizeSearch(item.body).includes(normalizedQuery) ||
            (item.keys &&
              normalizeSearch(item.keys.join('+')).includes(normalizedQuery))
        );
        return { ...sec, items: matchingItems };
      })
      .filter((sec) => sec.items.length > 0);
  }, [guideSections, activeCategory, normalizedQuery]);

  const filteredShortcuts = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'shortcuts') return [];
    if (!normalizedQuery) return shortcutRows;
    return shortcutRows.filter(
      (row) =>
        normalizeSearch(row.action).includes(normalizedQuery) ||
        normalizeSearch(row.scope).includes(normalizedQuery) ||
        normalizeSearch(row.detail).includes(normalizedQuery) ||
        normalizeSearch(row.rawCombo).includes(normalizedQuery) ||
        normalizeSearch(row.keys.join('+')).includes(normalizedQuery)
    );
  }, [shortcutRows, activeCategory, normalizedQuery]);

  const totalMatches =
    filteredSections.reduce((sum, s) => sum + s.items.length, 0) +
    filteredShortcuts.length;

  return (
    <div className="hm-page space-y-6">
      {/* Header */}
      <div className="hm-page-head">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="hm-page-title">
              Rehber ve İpuçları
            </h2>
            {shortcutBindings.toggle_guide && (
              <kbd className="hm-kbd">
                {shortcutBindings.toggle_guide}
              </kbd>
            )}
            <button
              type="button"
              onClick={onOpenShortcutSettings}
              className="hm-btn hm-btn-sm"
              title="Kısayol profilini değiştir veya özelleştir"
            >
              <Keyboard aria-hidden="true" />
              <span>
                Profil: {profileMeta.shortName}
                {hasCustomShortcuts ? ' (Özel)' : ''}
              </span>
            </button>
          </div>
          <p className="hm-page-desc">
            İş akışı, desteklenen dosya biçimleri ve etkin klavye kısayolları
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToEditor}
          className="hm-btn hm-btn-tonal"
        >
          <ArrowLeft aria-hidden="true" />
          <span>{hasActiveSegments ? 'Açık Editöre Dön' : 'Editöre Git'}</span>
        </button>
      </div>

      {/* Live Search & Connected Category Filter Bar */}
      <div className="space-y-3">
        <div className="relative max-w-xl">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rehberde ve kısayollarda ara... (örn. F8, Ctrl+G, .txt, MQM, etiket, kilit, TMX)"
            aria-label="Rehberde ara"
            className="hm-field w-full pl-9 pr-9"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Aramayı temizle"
              className="hm-btn hm-btn-icon hm-btn-sm absolute right-2.5 top-1/2 -translate-y-1/2"
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="hm-seg flex-wrap"
            role="group"
            aria-label="Rehber kategorileri"
          >
            {CATEGORY_PILLS.map((cat) => {
              const isSelected = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setActiveCategory(cat.id)}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {normalizedQuery && (
            <span className="text-meta font-medium tabular-nums text-fg-muted">
              {totalMatches} eşleşme bulundu
            </span>
          )}
        </div>
      </div>

      {/* Empty Search Result */}
      {totalMatches === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
          <p className="text-body font-semibold text-fg">
            &ldquo;{query}&rdquo; ile eşleşen rehber maddesi bulunamadı.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setActiveCategory('all');
            }}
            className="hm-link mt-1"
          >
            Tüm rehberi göster
          </button>
        </div>
      ) : (
        <>
          {/* Feature & Workflow Sections — Hairline Editorial Columns */}
          {filteredSections.length > 0 && (
            <div className="grid gap-x-12 gap-y-9 lg:grid-cols-2">
              {filteredSections.map((sec) => {
                const Icon = sec.icon;
                return (
                  <section key={sec.id} className="flex flex-col">
                    <div className="flex items-start justify-between gap-3 pb-1">
                      <div className="flex items-start gap-2.5">
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
                        <div>
                          <h3 className="hm-section-title">
                            {sec.title}
                          </h3>
                          <p className="mt-0.5 text-meta text-fg-muted">
                            {sec.subtitle}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-meta text-fg-subtle">
                        {sec.badge}
                      </span>
                    </div>

                    <div className="divide-y divide-line-subtle">
                      {sec.items.map((item, idx) => (
                        <div key={idx} className="py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-ui font-medium text-fg">
                              {item.title}
                            </h4>
                            {item.keys && <KeyCapList keys={item.keys} />}
                          </div>
                          <p className="mt-0.5 max-w-[72ch] text-ui leading-relaxed text-fg-muted">
                            {item.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* Dynamic Keyboard Shortcuts Reference Table */}
          {filteredShortcuts.length > 0 && (
            <section className="pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2.5">
                  <div>
                    <h3 className="hm-section-title">
                      Aktif klavye kısayolları ({profileMeta.shortName}
                      {hasCustomShortcuts ? ' — Özelleştirilmiş' : ''})
                    </h3>
                    <p className="text-meta text-fg-muted">
                      Bu tablo seçili profilinizin ve özel tuş atamalarınızın
                      anlık durumunu gösterir
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-meta tabular-nums text-fg-muted">
                    {filteredShortcuts.length} kısayol
                  </span>
                  <button
                    type="button"
                    onClick={onOpenShortcutSettings}
                    className="hm-btn hm-btn-tonal hm-btn-sm"
                  >
                    <Settings aria-hidden="true" />
                    <span>Özelleştir</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="hm-table">
                  <thead>
                    <tr>
                      <th>Kısayol</th>
                      <th>İşlem</th>
                      <th>Kapsam</th>
                      <th>Açıklama</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredShortcuts.map((row, idx) => (
                      <tr
                        key={idx}
                      >
                        <td className="whitespace-nowrap">
                          <KeyCapList keys={row.keys} />
                        </td>
                        <td className="whitespace-nowrap font-medium text-fg">
                          {row.action}
                        </td>
                        <td className="whitespace-nowrap text-meta text-fg-muted">
                          {row.scope}
                        </td>
                        <td className="text-fg-muted">
                          {row.detail}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
