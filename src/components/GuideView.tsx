import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  BookOpenText,
  Columns2,
  Database,
  FileText,
  Keyboard,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';

interface GuideViewProps {
  onBackToEditor: () => void;
  hasActiveSegments: boolean;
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
  action: string;
  scope: string;
  detail: string;
}

const GUIDE_SECTIONS: GuideSectionConfig[] = [
  {
    id: 'editor',
    title: 'Editör & Hızlı Çeviri Akışı',
    subtitle: 'Onaylama, ilerleme takibi, segment kilitleme ve çevirmen notları',
    icon: Columns2,
    badge: '1. İş Akışı',
    items: [
      {
        title: 'Hızlı Onaylama ve Sonraki Segmente Geçiş',
        body: 'Hedef kutusunda Ctrl+Enter tuşuna bastığınızda segment Onaylandı olarak işaretlenir, yerel SQLite TM veritabanına kaydedilir, tekrar eden segmentlere otomatik yayılır ve odak doğrudan bir sonraki görünür segmente geçer.',
        keys: ['Ctrl', 'Enter'],
      },
      {
        title: 'Taslak vs Onaylı İlerleme Mantığı',
        body: 'Yeni yazılan veya AI ile ön çevrilen segmentler insan incelemesi için Taslak durumunda kalır. Üstteki ilerleme çubuğu yalnızca Onaylandı durumundaki segmentleri yüzdelik tamamlanma olarak sayar.',
      },
      {
        title: 'Segment Kilitleme (Salt-Okunur Koruma)',
        body: 'Ctrl+L veya satırdaki kilit düğmesiyle segmenti kilitleyebilirsiniz. Kilitli segmentler elle düzenlemeye kapanır; toplu AI Ön Çeviri, Otomatik Yayılım, Bul & Değiştir ve Hedefleri Temizle işlemlerinde dokunulmadan korunur.',
        keys: ['Ctrl', 'L'],
      },
      {
        title: 'Çevirmen Yorumları ve AI Bağlamına Aktarım',
        body: 'Her segmente terim teyidi, üslup uyarısı veya müşteri sorusu gibi notlar ekleyebilirsiniz. Boş olmayan yorumlar hem Gemini AI Ön Çeviri hem de AI QA denetim istemlerine otomatik olarak bağlam şeklinde iletilir.',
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
        body: 'Alt+Shift+S veya makas simgesiyle bölme penceresi açılır. İmleç otomatik olarak ilk geçerli cümle sınırına veya metin ortasına yerleştirilir; kaynak ve hedef bölme noktasını iki parça önizlemesiyle hassas biçimde ayarlayabilirsiniz.',
        keys: ['Alt', 'Shift', 'S'],
      },
      {
        title: 'Ardışık Segment Birleştirme',
        body: 'Alt+Shift+M veya birleştir simgesi aktif segmenti hemen ardından gelen ardışık segmentle birleştirir. Filtre veya arama etkinken arada gizli segment varsa veri kaybını önlemek için birleştirme kilitlenir.',
        keys: ['Alt', 'Shift', 'M'],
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
    title: 'AutoSuggest & Terimce',
    subtitle: 'Anlık tamamlama, Türkçe ek/yumuşama uyumu ve yasaklı terimler',
    icon: Wand2,
    badge: '3. Terminoloji',
    items: [
      {
        title: 'Otomatik ve Manuel Öneri Penceresi',
        body: 'Hedef kutusunda yazarken terimce karşılıkları, kaynak metindeki etiketler (<b>, {1}, [1]) ve sayı/URL yer tutucuları imleç altında önerilir. Ctrl+Space ile metin boşken bile manuel açabilir, Tab veya Enter ile ekleyebilirsiniz.',
        keys: ['Ctrl', 'Space'],
      },
      {
        title: 'Türkçe Ek ve Ünsüz Yumuşaması Uyumu',
        body: 'Terimce denetleyici ve vurgulayıcı Türkçe sondan eklemeli yapıyı (örn. kitap → kitabı, ağaç → ağacı, kayıt → kaydı) ve İ/ı büyük-küçük harf dönüşümlerini tanır; çekimlenmiş terimleri hatalı olarak işaretlemez.',
      },
      {
        title: 'Tıklanabilir Kaynak Vurgusu & Yasaklı Terim Kontrolü',
        body: 'Kaynak segmentte vurgulanan terimlere veya etiketlere tıkladığınızda karşılıkları hedef kutusundaki imleç konumuna yerleştirilir. Terimce sekmesinde Yasaklı olarak işaretlenen ifadeler hedefte geçerse QA motoru kritik uyarı üretir.',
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
        title: 'Hızlı FTS5 Hibrit Fuzzy Eşleşmeler ve Kelime Farkı (Diff)',
        body: 'SQLite WAL (1 Yazıcı / 4 Okuyucu) + FTS5 Trigram hibrit motoru, on binlerce TM kaydı içinde aktif segmentin %50 ve üzeri benzer eşleşmelerini milisaniyeler içinde kelime farklarıyla listeler. İlk 3 eşleşmeyi Ctrl+1, Ctrl+2 veya Ctrl+3 ile anında uygulayabilirsiniz.',
        keys: ['Ctrl', '1 / 2 / 3'],
      },
      {
        title: 'Türkçe İ/i/I/ı Duyarlı Concordance (Bağlam İçi) Arama',
        body: 'Kaynak veya hedef metinde herhangi bir ifadeyi seçip F3 tuşuna bastığınızda FTS5 motoru Türkçe İ/i/I/ı normalizasyonuyla ("istanbul" ↔ "İSTANBUL", "ısparta" ↔ "ISPARTA") geçmiş projelerdeki tüm kullanımları anında getirir ve vurgular.',
        keys: ['Seç', 'F3'],
      },
      {
        title: 'Otomatik Yayılım (Auto-Propagation)',
        body: 'Bir segment onaylandığında aynı kaynak metne sahip diğer kilitsiz tekrarların hedefi otomatik doldurulur. Onaylı tekrarların üzerine yazma ve yayılanları doğrudan onaylama seçeneklerini Ayarlar → QA & Editör altından yönetebilirsiniz.',
      },
      {
        title: 'Standart TMX 1.4 İçe ve Dışa Aktarma',
        body: 'Çeviri Belleği sekmesinden diğer CAT araçlarından (Trados, memoQ, OmegaT vb.) gelen .tmx dosyalarını topluca içe aktarabilir veya yerel TM veritabanınızı .tmx olarak dışa aktarabilirsiniz.',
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
        body: 'Üst çubuktaki Denetle butonu veya Ctrl+Shift+Enter ile eksik çeviri, sayı/tarih uyuşmazlığı, uzunluk anomalisi, terimce ve yasaklı terim ihlalleri, etiket uyuşmazlığı, altyazı CPS/satır limiti ve kaynak↔hedef tutarsızlıkları taranır.',
        keys: ['Ctrl', 'Shift', 'Enter'],
      },
      {
        title: 'MQM Ceza Puanı ve Geçme Eşikleri',
        body: 'Açık bulgular MQM standart ağırlıklarıyla puanlanır: Kritik = ×5, Uyarı = ×2, Öneri = ×0.5 ceza puanı (en az 100 kelime tabanı). 95 ve üzeri Geçti, 85–94.9 Revizyon, 85 altı Kaldı olarak derecelendirilir.',
      },
      {
        title: 'Raporlama ve Yazdırılabilir PDF Sertifika',
        body: 'QA sonuçlarını Markdown (.md), Excel uyumlu UTF-8 BOM CSV (.csv) veya monokrom Hermes başlıklı MQM Kalite Kontrol Sertifikası (.html) olarak indirebilir; HTML raporunu tek tıkla PDF olarak yazdırabilirsiniz.',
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
        body: 'Satırdaki AI Çevir düğmesi (Alt+T) veya üst araç çubuğundaki Boşları Ön Çevir düğmesi; komşu segmentleri, terimceyi, TM eşleşmesini ve çevirmen notunu dikkate alarak seçili sağlayıcıyla (Gemini veya Yerel LLM) taslak çeviri üretir.',
        keys: ['Alt', 'T'],
      },
      {
        title: 'Yerel LLM (Ollama / LM Studio) ile %100 Çevrimdışı AI',
        body: 'Ayarlar → AI & API sekmesinden Yerel LLM seçip Ollama (http://localhost:11434/v1) veya LM Studio (http://localhost:1234/v1) sunucunuza bağlanabilir, kurulu modelleri (qwen3:14b, gemma3:12b vb.) tek tıkla listeleyebilirsiniz.',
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
        body: 'Paragraf düzeni, tablolar ve kalın/italik/renk gibi satır içi biçimlendirmeler [1]...[/1] etiketleriyle korunur. Dışa aktarımda orijinal Word şablonu güncellenir.',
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
        body: 'JSON dosyalarında iç içe anahtarlar, diziler, noktalı anahtarlar ve sayı/boolean değerler bozulmadan güncellenir. XLIFF 1.2 ve 2.0 dosyalarında XML ad alanları ve birim kimlikleri kayıpsız korunur.',
      },
      {
        title: 'Çeviri Belleği (.tmx) & Terimce (.tbx / .csv)',
        body: 'TMX 1.4 ile çeviri belleği aktarımı, TBX ve CSV ile alan/not/yasaklı terim bilgilerini koruyan terimce paylaşımı desteklenir.',
      },
    ],
  },
];

const SHORTCUT_ROWS: ShortcutRow[] = [
  {
    keys: ['Ctrl', 'Enter'],
    action: 'Segmenti onayla & sonrakine geç',
    scope: 'Editör (Hedef)',
    detail: 'Onaylar, TM’ye kaydeder, tekrarlara yayar ve sonraki segmente odaklanır.',
  },
  {
    keys: ['Ctrl', 'Shift', 'Enter'],
    action: 'QA Denetimini çalıştır',
    scope: 'Genel',
    detail: 'Deterministik (ve açıksa Gemini AI) kalite kontrolünü başlatır.',
  },
  {
    keys: ['Alt', 'T'],
    action: 'Aktif segmenti AI ile ön çevir',
    scope: 'Editör (Hedef)',
    detail: 'Bağlam, terimce ve yorumla birlikte Gemini AI ön çevirisi üretir.',
  },
  {
    keys: ['Ctrl', 'Space'],
    action: 'AutoSuggest önerilerini aç',
    scope: 'Editör (Hedef)',
    detail: 'Terimce, etiket ve yer tutucu önerilerini manuel olarak listeler.',
  },
  {
    keys: ['Tab', '/', 'Enter'],
    action: 'Seçili AutoSuggest önerisini ekle',
    scope: 'AutoSuggest',
    detail: 'Öneri penceresi açıkken vurgulu terimi/etiketi imleç konumuna yerleştirir.',
  },
  {
    keys: ['Ctrl', 'L'],
    action: 'Segmenti kilitle / kilidi aç',
    scope: 'Editör (Hedef)',
    detail: 'Salt-okunur koruma sağlar; toplu işlemlerden ve yayılmadan hariç tutar.',
  },
  {
    keys: ['Alt', 'Shift', 'S'],
    action: 'Aktif segmenti böl (Split)',
    scope: 'Editör',
    detail: 'Akıllı imleç konumu ve canlı önizlemeyle bölme penceresini açar.',
  },
  {
    keys: ['Alt', 'Shift', 'M'],
    action: 'Sonraki segmentle birleştir (Merge)',
    scope: 'Editör',
    detail: 'Aktif segmenti ardışık sonraki segmentle birleştirir (Geri Al destekli).',
  },
  {
    keys: ['Ctrl', '1 / 2 / 3'],
    action: 'İlk 3 Fuzzy TM eşleşmesini uygula',
    scope: 'Genel',
    detail: 'Aktif segment için bulunan 1., 2. veya 3. TM önerisini hedefe yazar.',
  },
  {
    keys: ['Seç', 'F3'],
    action: 'TM Concordance (bağlam) araması',
    scope: 'Genel',
    detail: 'Seçili metni yerel Çeviri Belleğinde arar ve sağ panelde gösterir.',
  },
  {
    keys: ['Ctrl', 'F'],
    action: 'Segmentlerde Bul',
    scope: 'Editör',
    detail: 'Kaynak, hedef veya her ikisinde metin arama çubuğunu açar.',
  },
  {
    keys: ['Ctrl', 'H'],
    action: 'Bul & Değiştir (etiket korumalı)',
    scope: 'Editör',
    detail: 'Hedef metinde etiketlere ve kilitli segmentlere dokunmadan toplu değiştirme yapar.',
  },
  {
    keys: ['Ctrl', 'B'],
    action: 'Sol kenar çubuğunu daralt / genişlet',
    scope: 'Genel',
    detail: 'Gezinme menüsünü simge veya tam metin görünümüne geçirir.',
  },
  {
    keys: ['F1'],
    action: 'Rehber & İpuçları sekmesini aç / kapat',
    scope: 'Genel',
    detail: 'Açık projeyi sıfırlamadan kullanım kılavuzuna geçiş yapar.',
  },
  {
    keys: ['Esc'],
    action: 'Açık menü, pencere veya öneriyi kapat',
    scope: 'Genel',
    detail: 'AutoSuggest, yorum düzenleyici, Bul/Değiştir veya modal pencereleri kapatır.',
  },
];

const CATEGORY_PILLS: Array<{ id: GuideCategoryId; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'editor', label: 'Editör Akışı' },
  { id: 'split-merge', label: 'Böl / Birleştir' },
  { id: 'autosuggest', label: 'AutoSuggest & Terimce' },
  { id: 'tm', label: 'TM & Yayılım' },
  { id: 'qa', label: 'MQM & QA' },
  { id: 'ai', label: 'AI & Yerel LLM' },
  { id: 'formats', label: 'Formatlar' },
  { id: 'shortcuts', label: 'Klavye Kısayolları' },
];

function normalizeSearch(text: string): string {
  return text.toLocaleLowerCase('tr-TR').trim();
}

function KeyCapList({ keys }: { keys: string[] }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {keys.map((k, idx) =>
        k === '/' ? (
          <span key={idx} className="text-xs text-fg-subtle">
            /
          </span>
        ) : (
          <span key={idx} className="inline-flex items-center gap-1">
            {idx > 0 && keys[idx - 1] !== '/' && (
              <span className="text-[11px] text-fg-subtle">+</span>
            )}
            <kbd className="rounded-xs border border-line bg-subtle px-1.5 py-0.5 font-mono text-xs font-medium text-fg-secondary shadow-xs">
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
}: GuideViewProps) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<GuideCategoryId>('all');

  const normalizedQuery = normalizeSearch(query);

  const filteredSections = useMemo(() => {
    if (activeCategory === 'shortcuts') return [];

    return GUIDE_SECTIONS.filter(
      (sec) => activeCategory === 'all' || sec.id === activeCategory
    )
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
              normalizeSearch(item.keys.join(' ')).includes(normalizedQuery))
        );
        return { ...sec, items: matchingItems };
      })
      .filter((sec) => sec.items.length > 0);
  }, [activeCategory, normalizedQuery]);

  const filteredShortcuts = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'shortcuts') return [];
    if (!normalizedQuery) return SHORTCUT_ROWS;
    return SHORTCUT_ROWS.filter(
      (row) =>
        normalizeSearch(row.action).includes(normalizedQuery) ||
        normalizeSearch(row.scope).includes(normalizedQuery) ||
        normalizeSearch(row.detail).includes(normalizedQuery) ||
        normalizeSearch(row.keys.join(' ')).includes(normalizedQuery)
    );
  }, [activeCategory, normalizedQuery]);

  const totalMatches =
    filteredSections.reduce((sum, s) => sum + s.items.length, 0) +
    filteredShortcuts.length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-card border border-accent-border bg-accent-soft text-accent-icon">
            <BookOpenText className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-heading text-lg font-bold text-fg">
                Rehber &amp; İpuçları
              </h2>
              <kbd className="rounded-xs border border-line bg-surface px-1.5 py-0.5 font-mono text-xs text-fg-muted">
                F1
              </kbd>
            </div>
            <p className="text-[13px] text-fg-muted">
              Hermes — CAT &amp; QA Studio iş akışı rehberi, desteklenen dosya
              biçimleri ve tam klavye kısayolları referansı
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onBackToEditor}
          className="inline-flex items-center gap-1.5 rounded-control border border-accent-border bg-accent-soft px-3.5 py-2 text-[13px] font-semibold text-accent-fg transition hover:bg-accent-soft-hover"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{hasActiveSegments ? 'Açık Editöre Dön' : 'Editöre Git'}</span>
        </button>
      </div>

      {/* Live Search & Category Filter Bar */}
      <div className="space-y-3 rounded-card border border-line-subtle bg-surface p-4 shadow-card">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rehberde ve kısayollarda ara... (örn. Ctrl+Enter, .txt, MQM, yumuşama, kilit, TMX)"
            aria-label="Rehberde ara"
            className="w-full rounded-control border border-line bg-input py-2.5 pl-9 pr-10 text-[13.5px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Aramayı temizle"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-xs p-1 text-fg-muted transition hover:bg-subtle hover:text-fg"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap items-center gap-1.5"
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
                  className={`rounded-control px-2.5 py-1 text-xs font-medium transition ${
                    isSelected
                      ? 'bg-accent-soft text-accent-fg ring-1 ring-inset ring-accent-border'
                      : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {normalizedQuery && (
            <span className="text-xs font-medium tabular-nums text-fg-muted">
              {totalMatches} eşleşme bulundu
            </span>
          )}
        </div>
      </div>

      {/* Empty Search Result */}
      {totalMatches === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-card border border-line-subtle bg-surface px-6 py-12 text-center shadow-card">
          <BookOpen className="h-6 w-6 text-fg-subtle" />
          <p className="text-sm font-semibold text-fg">
            &ldquo;{query}&rdquo; ile eşleşen rehber maddesi bulunamadı.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setActiveCategory('all');
            }}
            className="mt-1 text-[13px] font-semibold text-accent-fg underline underline-offset-2 hover:text-accent"
          >
            Tüm rehberi göster
          </button>
        </div>
      ) : (
        <>
          {/* 7 Feature & Workflow Guide Cards */}
          {filteredSections.length > 0 && (
            <div className="grid gap-4 xl:grid-cols-2">
              {filteredSections.map((sec) => {
                const Icon = sec.icon;
                return (
                  <section
                    key={sec.id}
                    className="flex flex-col overflow-hidden rounded-card border border-line-subtle bg-surface shadow-card"
                  >
                    <div className="flex items-start justify-between gap-3 border-b border-line-subtle bg-subtle px-4 py-3.5">
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-accent-border bg-accent-soft text-accent-icon">
                          <Icon className="h-4 w-4" />
                        </span>
                        <div>
                          <h3 className="font-heading text-[15px] font-semibold text-fg">
                            {sec.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-fg-muted">
                            {sec.subtitle}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-badge border border-line-subtle bg-surface px-2 py-0.5 text-xs font-medium text-fg-muted">
                        {sec.badge}
                      </span>
                    </div>

                    <div className="divide-y divide-line-subtle px-4 py-1">
                      {sec.items.map((item, idx) => (
                        <div key={idx} className="py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="font-sans text-[13.5px] font-semibold text-fg">
                              {item.title}
                            </h4>
                            {item.keys && <KeyCapList keys={item.keys} />}
                          </div>
                          <p className="mt-1 text-[13px] leading-relaxed text-fg-secondary">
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

          {/* 8. Full Keyboard Shortcuts Reference Table */}
          {filteredShortcuts.length > 0 && (
            <section className="overflow-hidden rounded-card border border-line-subtle bg-surface shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle bg-subtle px-4 py-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-accent-border bg-accent-soft text-accent-icon">
                    <Keyboard className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="font-heading text-[15px] font-semibold text-fg">
                      Tam Klavye Kısayolları Tablosu
                    </h3>
                    <p className="text-xs text-fg-muted">
                      Türkçe Q klavye (AltGr) ile çakışmayan, tek elde hızlı
                      çalışma için optimize edilmiş kısayollar
                    </p>
                  </div>
                </div>
                <span className="rounded-badge border border-line-subtle bg-surface px-2 py-0.5 text-xs font-medium tabular-nums text-fg-muted">
                  8. Kısayollar ({filteredShortcuts.length})
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-line-subtle bg-subtle/60 text-xs font-semibold uppercase tracking-wide text-fg-muted">
                      <th className="px-4 py-2.5">Kısayol</th>
                      <th className="px-4 py-2.5">İşlem</th>
                      <th className="px-4 py-2.5">Kapsam</th>
                      <th className="px-4 py-2.5">Açıklama</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {filteredShortcuts.map((row, idx) => (
                      <tr
                        key={idx}
                        className="transition hover:bg-subtle/70"
                      >
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <KeyCapList keys={row.keys} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-fg">
                          {row.action}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <span className="rounded-badge border border-line-subtle bg-subtle px-2 py-0.5 text-xs font-medium text-fg-secondary">
                            {row.scope}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 leading-relaxed text-fg-secondary">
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
