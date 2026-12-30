//! Backups of everything Hermes stores, one dated folder each, and restoring them.
//!
//! A backup is written under a temporary name and renamed once it has been checked, so a
//! folder with a backup's name is always complete. Restoring happens before the databases
//! are opened (`apply_pending_restore`); see there for how it survives being interrupted.
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

const TM_DB: &str = "hermes_tm.db";
const LIVEDOCS_DB: &str = "hermes_livedocs.db";
const DATABASES: [&str; 2] = [TM_DB, LIVEDOCS_DB];
const MANIFEST: &str = "yedek.json";
const SETTINGS: &str = "ayarlar.json";
const FORMAT: u32 = 1;
const PREFIX: &str = "hermes-yedek-";
const PARTIAL: &str = ".partial";
const KEEP_DAYS: usize = 7;
const KEEP_WEEKS: usize = 4;

const PENDING: &str = "restore-pending";
const REPLACED: &str = "restore-old";
const FAILED: &str = "restore-failed";
const DONE: &str = "restore-done";
/// In `REPLACED`: every current file is there, so what lies in its place is a copy.
const ALL_MOVED: &str = "moved";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BackupKind {
    Auto,
    Manual,
    BeforeRestore,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Manifest {
    app: String,
    format: u32,
    version: String,
    kind: BackupKind,
    /// Local time, `YYYYMMDD-HHMMSS`.
    stamp: String,
    /// The installation it comes from; only its own automatic backups are ever removed.
    source: String,
    projects: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct BackupInfo {
    path: String,
    stamp: String,
    kind: BackupKind,
    version: String,
    projects: i64,
    size: u64,
}

/// Belongs to this computer, so it is neither backed up nor restored.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Config {
    enabled: bool,
    folder: Option<PathBuf>,
    source: String,
    last_success: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct BackupOverview {
    enabled: bool,
    folder: String,
    /// The folder is copied to a cloud service, as far as its path tells.
    is_synced: bool,
    /// Automatic backups wait until the user has accepted or changed the folder.
    needs_choice: bool,
    last_success: Option<String>,
    backups: Vec<BackupInfo>,
}

#[derive(Debug, Serialize, Default)]
pub struct RestoreOutcome {
    settings: Option<String>,
    error: Option<String>,
}

pub struct BackupState {
    data_dir: PathBuf,
    default_folder: PathBuf,
    restore_error: Mutex<Option<String>>,
    running: Mutex<()>,
}

fn io_err(what: &str) -> impl Fn(std::io::Error) -> String + '_ {
    move |e| format!("{what}: {e}")
}

// --- Names and dates --------------------------------------------------------

fn is_stamp(s: &str) -> bool {
    s.len() == 15
        && s.bytes().enumerate().all(|(i, b)| {
            if i == 8 { b == b'-' } else { b.is_ascii_digit() }
        })
}

fn folder_name(stamp: &str, kind: BackupKind) -> String {
    let suffix = match kind {
        BackupKind::Auto => "",
        BackupKind::Manual => "-elle",
        BackupKind::BeforeRestore => "-geri-yukleme-oncesi",
    };
    format!("{PREFIX}{stamp}{suffix}")
}

/// Days since 1970-01-01 of a stamp's date.
fn day_number(stamp: &str) -> i64 {
    let part = |r: std::ops::Range<usize>| stamp[r].parse::<i64>().unwrap_or(0);
    let (y, m, d) = (part(0..4), part(4..6), part(6..8));
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}

/// Automatic backups that are no longer needed: the last `KEEP_DAYS` days with a backup
/// stay, and one for each of the `KEEP_WEEKS` weeks before those.
fn outdated(mut stamps: Vec<String>) -> Vec<String> {
    stamps.sort_unstable_by(|a, b| b.cmp(a));
    let mut days = HashSet::new();
    let mut weeks_of_days = HashSet::new();
    let mut weeks = HashSet::new();
    stamps
        .into_iter()
        .filter(|stamp| {
            let day = day_number(stamp);
            // 1970-01-01 was a Thursday; weeks start on Monday
            let week = (day + 3).div_euclid(7);
            if days.contains(&day) {
                return true;
            }
            if days.len() < KEEP_DAYS {
                days.insert(day);
                weeks_of_days.insert(week);
                return false;
            }
            weeks_of_days.contains(&week) || weeks.len() >= KEEP_WEEKS || !weeks.insert(week)
        })
        .collect()
}

fn version_tuple(v: &str) -> (u32, u32, u32) {
    let mut parts = v
        .split(['.', '-', '+'])
        .map(|p| p.parse::<u32>().unwrap_or(0));
    let mut next = || parts.next().unwrap_or(0);
    (next(), next(), next())
}

fn looks_synced(path: &Path) -> bool {
    path.components().any(|c| {
        let name = c.as_os_str().to_string_lossy().to_lowercase();
        ["onedrive", "dropbox", "google drive", "icloud", "my drive", "drive'ım"]
            .iter()
            .any(|service| name.starts_with(service))
    }) || ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]
        .iter()
        .filter_map(std::env::var_os)
        .any(|root| !root.is_empty() && path.starts_with(PathBuf::from(root)))
}

// --- Configuration ----------------------------------------------------------

fn write_synced(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut file = fs::File::create(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

fn copy_synced(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::copy(from, to)?;
    fs::OpenOptions::new().write(true).open(to)?.sync_all()
}

impl BackupState {
    pub fn new(data_dir: PathBuf, documents: PathBuf, restore_error: Option<String>) -> Self {
        Self {
            data_dir,
            default_folder: documents.join("Hermes Yedekleri"),
            restore_error: Mutex::new(restore_error),
            running: Mutex::new(()),
        }
    }

    fn config_path(&self) -> PathBuf {
        self.data_dir.join("backup.json")
    }

    fn load_config(&self) -> Result<Config, String> {
        if let Ok(raw) = fs::read_to_string(self.config_path())
            && let Ok(config) = serde_json::from_str(&raw)
        {
            return Ok(config);
        }
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        let config = Config {
            enabled: true,
            folder: None,
            source: format!("{nanos:x}"),
            last_success: None,
        };
        self.save_config(&config)?;
        Ok(config)
    }

    fn save_config(&self, config: &Config) -> Result<(), String> {
        let json = serde_json::to_vec_pretty(config).map_err(|e| e.to_string())?;
        let temporary = self.data_dir.join("backup.json.tmp");
        write_synced(&temporary, &json)
            .and_then(|()| fs::rename(&temporary, self.config_path()))
            .map_err(io_err("Yedekleme ayarı kaydedilemedi"))
    }

    fn folder(&self, config: &Config) -> PathBuf {
        config
            .folder
            .clone()
            .unwrap_or_else(|| self.default_folder.clone())
    }

    fn needs_choice(&self, config: &Config) -> bool {
        config.folder.is_none() && looks_synced(&self.default_folder)
    }

    fn overview(&self) -> Result<BackupOverview, String> {
        let config = self.load_config()?;
        let folder = self.folder(&config);
        Ok(BackupOverview {
            enabled: config.enabled,
            is_synced: looks_synced(&folder),
            needs_choice: self.needs_choice(&config),
            last_success: config.last_success,
            backups: list_backups(&folder),
            folder: folder.to_string_lossy().into_owned(),
        })
    }

    /// Makes today's automatic backup unless there is one. `None` when nothing was due.
    fn run_auto(&self, stamp: &str, settings: &str) -> Result<Option<BackupInfo>, String> {
        let config = self.load_config()?;
        if !config.enabled || self.needs_choice(&config) {
            return Ok(None);
        }
        let is_done = own_auto_backups(&self.folder(&config), &config.source)
            .iter()
            .any(|(s, _)| is_stamp(stamp) && s[..8] == stamp[..8]);
        if is_done {
            return Ok(None);
        }
        self.run(BackupKind::Auto, stamp, settings).map(Some)
    }

    fn run(&self, kind: BackupKind, stamp: &str, settings: &str) -> Result<BackupInfo, String> {
        let _guard = self
            .running
            .try_lock()
            .map_err(|_| "Şu anda başka bir yedek alınıyor.".to_string())?;
        let mut config = self.load_config()?;
        let folder = self.folder(&config);
        let info = create_backup(&self.data_dir, &folder, kind, stamp, &config.source, settings)?;
        // Only after a good one was made
        if kind == BackupKind::Auto {
            prune(&folder, &config.source);
        }
        config.last_success = Some(stamp.to_string());
        self.save_config(&config)?;
        Ok(info)
    }
}

// --- Making a backup --------------------------------------------------------

fn open_read_only(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("Veritabanı açılamadı: {e}"))?;
    let _ = conn.busy_timeout(Duration::from_secs(10));
    Ok(conn)
}

/// Fails unless the file is an intact database with the given table.
fn check_database(path: &Path, table: &str) -> Result<Connection, String> {
    let broken = |e: rusqlite::Error| format!("Yedekteki veritabanı bozuk: {e}");
    let conn = open_read_only(path)?;
    let verdict: String = conn
        .query_row("PRAGMA integrity_check(1)", [], |r| r.get(0))
        .map_err(broken)?;
    if verdict != "ok" {
        return Err(format!("Yedekteki veritabanı bozuk: {verdict}"));
    }
    conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |_| Ok(()))
        .map_err(broken)?;
    Ok(conn)
}

/// Checks both databases of a backup and returns the number of projects.
fn check_databases(dir: &Path) -> Result<i64, String> {
    check_database(&dir.join(LIVEDOCS_DB), "livedocs_documents")?;
    check_database(&dir.join(TM_DB), "projects")?
        .query_row("SELECT COUNT(*) FROM projects", [], |r| r.get(0))
        .map_err(|e| format!("Yedekteki projeler okunamadı: {e}"))
}

/// Removes the files a backup consists of, then the folder if nothing else is in it.
fn remove_backup_files(dir: &Path) {
    for name in [MANIFEST, SETTINGS, TM_DB, LIVEDOCS_DB] {
        for suffix in ["", "-journal", "-wal", "-shm"] {
            let _ = fs::remove_file(dir.join(format!("{name}{suffix}")));
        }
    }
    let _ = fs::remove_dir(dir);
}

fn create_backup(
    data_dir: &Path,
    folder: &Path,
    kind: BackupKind,
    stamp: &str,
    source: &str,
    settings: &str,
) -> Result<BackupInfo, String> {
    if !is_stamp(stamp) {
        return Err("Yedek zamanı geçersiz.".to_string());
    }
    serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(settings)
        .map_err(|e| format!("Ayarlar okunamadı: {e}"))?;
    fs::create_dir_all(folder).map_err(io_err("Yedek klasörüne ulaşılamadı"))?;

    let name = folder_name(stamp, kind);
    let target = folder.join(&name);
    if target.exists() {
        return Err("Aynı saniyede alınmış bir yedek var; yeniden deneyin.".to_string());
    }
    let partial = folder.join(format!("{name}{PARTIAL}"));
    remove_backup_files(&partial);

    let write = || -> Result<(), String> {
        fs::create_dir(&partial).map_err(io_err("Yedek klasörü oluşturulamadı"))?;
        for db in DATABASES {
            let copy = partial.join(db);
            open_read_only(&data_dir.join(db))?
                .execute("VACUUM INTO ?1", [copy.to_string_lossy()])
                .map_err(|e| format!("Yedek yazılamadı: {e}"))?;
            fs::OpenOptions::new()
                .write(true)
                .open(&copy)
                .and_then(|f| f.sync_all())
                .map_err(io_err("Yedek yazılamadı"))?;
        }
        let manifest = Manifest {
            app: "hermes".to_string(),
            format: FORMAT,
            version: env!("CARGO_PKG_VERSION").to_string(),
            kind,
            stamp: stamp.to_string(),
            source: source.to_string(),
            projects: check_databases(&partial)?,
        };
        let manifest = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
        write_synced(&partial.join(SETTINGS), settings.as_bytes())
            .and_then(|()| write_synced(&partial.join(MANIFEST), &manifest))
            .and_then(|()| fs::rename(&partial, &target))
            .map_err(io_err("Yedek yazılamadı"))
    };
    if let Err(e) = write() {
        remove_backup_files(&partial);
        return Err(e);
    }
    read_backup(&target)
}

// --- Finding and removing backups -------------------------------------------

fn read_manifest(dir: &Path) -> Result<Manifest, String> {
    let raw = fs::read_to_string(dir.join(MANIFEST))
        .map_err(|_| "Bu klasörde bir Hermes yedeği yok.".to_string())?;
    let manifest: Manifest =
        serde_json::from_str(&raw).map_err(|_| "Yedek bilgisi okunamadı.".to_string())?;
    if manifest.app != "hermes" || !is_stamp(&manifest.stamp) {
        return Err("Yedek bilgisi okunamadı.".to_string());
    }
    Ok(manifest)
}

fn read_backup(dir: &Path) -> Result<BackupInfo, String> {
    let manifest = read_manifest(dir)?;
    let size = [TM_DB, LIVEDOCS_DB, SETTINGS, MANIFEST]
        .iter()
        .filter_map(|name| fs::metadata(dir.join(name)).ok())
        .map(|m| m.len())
        .sum();
    Ok(BackupInfo {
        path: dir.to_string_lossy().into_owned(),
        stamp: manifest.stamp,
        kind: manifest.kind,
        version: manifest.version,
        projects: manifest.projects,
        size,
    })
}

/// Folders that carry the name their own description calls for.
fn backup_dirs(folder: &Path) -> Vec<(PathBuf, Manifest)> {
    let Ok(entries) = fs::read_dir(folder) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|e| {
            let manifest = read_manifest(&e.path()).ok()?;
            let expected = folder_name(&manifest.stamp, manifest.kind);
            (e.file_name().to_string_lossy() == expected).then(|| (e.path(), manifest))
        })
        .collect()
}

/// Newest first.
fn list_backups(folder: &Path) -> Vec<BackupInfo> {
    let mut found: Vec<BackupInfo> = backup_dirs(folder)
        .iter()
        .filter_map(|(dir, _)| read_backup(dir).ok())
        .collect();
    found.sort_by(|a, b| b.stamp.cmp(&a.stamp));
    found
}

fn own_auto_backups(folder: &Path, source: &str) -> Vec<(String, PathBuf)> {
    backup_dirs(folder)
        .into_iter()
        .filter(|(_, m)| m.kind == BackupKind::Auto && m.source == source)
        .map(|(dir, m)| (m.stamp, dir))
        .collect()
}

fn prune(folder: &Path, source: &str) {
    let own = own_auto_backups(folder, source);
    let gone = outdated(own.iter().map(|(stamp, _)| stamp.clone()).collect());
    for (stamp, dir) in own {
        if gone.contains(&stamp) {
            remove_backup_files(&dir);
        }
    }
}

// --- Restoring --------------------------------------------------------------

/// Everything that can rule a backup out, before anything of the user's is touched.
fn check_backup(dir: &Path) -> Result<BackupInfo, String> {
    let manifest = read_manifest(dir)?;
    if manifest.format > FORMAT
        || version_tuple(&manifest.version) > version_tuple(env!("CARGO_PKG_VERSION"))
    {
        return Err(format!(
            "Bu yedek daha yeni bir Hermes sürümünden ({}). Önce Hermes'i güncelleyin.",
            manifest.version
        ));
    }
    check_databases(dir)?;
    read_backup(dir)
}

fn remove_dir(dir: &Path) -> Result<(), String> {
    match fs::remove_dir_all(dir) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(format!("Geçici klasör silinemedi: {e}"))
        }
        _ => Ok(()),
    }
}

/// Copies a checked backup next to the databases; the next start puts it in place.
fn stage_restore(data_dir: &Path, backup: &Path) -> Result<(), String> {
    let partial = data_dir.join(format!("{PENDING}{PARTIAL}"));
    for leftover in [PENDING, REPLACED, DONE] {
        remove_dir(&data_dir.join(leftover))?;
    }
    remove_dir(&partial)?;
    let copy = || -> Result<(), String> {
        fs::create_dir(&partial).map_err(io_err("Yedek kopyalanamadı"))?;
        for name in [TM_DB, LIVEDOCS_DB, SETTINGS] {
            copy_synced(&backup.join(name), &partial.join(name))
                .map_err(io_err("Yedek kopyalanamadı"))?;
        }
        check_databases(&partial)?;
        fs::rename(&partial, data_dir.join(PENDING)).map_err(io_err("Yedek kopyalanamadı"))
    };
    copy().inspect_err(|_| {
        let _ = remove_dir(&partial);
    })
}

/// The previous process may still be closing its files.
fn rename_when_free(from: &Path, to: &Path, patience: Duration) -> Result<(), String> {
    let start = Instant::now();
    loop {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(e) if start.elapsed() >= patience => {
                return Err(format!(
                    "Veritabanı kullanımda; açık olan diğer Hermes pencerelerini kapatın ({e})."
                ));
            }
            Err(_) => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

fn database_files() -> impl Iterator<Item = String> {
    DATABASES
        .into_iter()
        .flat_map(|db| ["", "-wal", "-shm"].map(|suffix| format!("{db}{suffix}")))
}

/// Puts a staged backup in place of the current data. Must run before the databases are
/// opened. Every step can be repeated, so an interrupted restore is finished by the next
/// start: the current files are moved aside, copies of the staged ones take their place,
/// and renaming the staged folder marks the end. On an error the current files are moved
/// back. `Err((message, is_fatal))`: fatal when the data could not be put back and the
/// databases must not be opened.
pub fn apply_pending_restore(data_dir: &Path, patience: Duration) -> Result<(), (String, bool)> {
    if data_dir.join(FAILED).exists() {
        put_back(data_dir, patience).map_err(|e| (e, true))?;
    }
    let pending = data_dir.join(PENDING);
    if !pending.exists() {
        let _ = remove_dir(&data_dir.join(REPLACED));
        return Ok(());
    }
    if let Err(e) = replace_data(data_dir, patience) {
        fs::rename(&pending, data_dir.join(FAILED)).map_err(|e| (e.to_string(), true))?;
        put_back(data_dir, patience).map_err(|e| (e, true))?;
        return Err((format!("Yedek geri yüklenemedi, verileriniz değişmedi. {e}"), false));
    }
    let _ = remove_dir(&data_dir.join(REPLACED));
    Ok(())
}

fn replace_data(data_dir: &Path, patience: Duration) -> Result<(), String> {
    let pending = data_dir.join(PENDING);
    let replaced = data_dir.join(REPLACED);
    fs::create_dir_all(&replaced).map_err(io_err("Eski veriler taşınamadı"))?;
    if !replaced.join(ALL_MOVED).exists() {
        for name in database_files() {
            let current = data_dir.join(&name);
            if current.exists() {
                rename_when_free(&current, &replaced.join(&name), patience)?;
            }
        }
        write_synced(&replaced.join(ALL_MOVED), b"").map_err(io_err("Eski veriler taşınamadı"))?;
    }
    for name in database_files() {
        let _ = fs::remove_file(data_dir.join(name));
    }
    for db in DATABASES {
        copy_synced(&pending.join(db), &data_dir.join(db))
            .map_err(io_err("Yedek yerine konamadı"))?;
    }
    remove_dir(&data_dir.join(DONE))?;
    rename_when_free(&pending, &data_dir.join(DONE), patience)
}

fn put_back(data_dir: &Path, patience: Duration) -> Result<(), String> {
    let replaced = data_dir.join(REPLACED);
    let marker = replaced.join(ALL_MOVED);
    if marker.exists() {
        for name in database_files() {
            let _ = fs::remove_file(data_dir.join(name));
        }
        // From here on, a file in place is an original
        fs::remove_file(&marker).map_err(io_err("Eski veriler geri konamadı"))?;
    }
    for name in database_files() {
        let original = replaced.join(&name);
        if original.exists() {
            rename_when_free(&original, &data_dir.join(&name), patience)?;
        }
    }
    let _ = remove_dir(&replaced);
    remove_dir(&data_dir.join(FAILED))
}

// --- Commands ---------------------------------------------------------------

async fn blocking<T: Send + 'static>(
    app: AppHandle,
    f: impl FnOnce(&BackupState) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(move || f(&app.state::<BackupState>()))
        .await
        .map_err(|e| format!("Yedekleme görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn backup_overview(app: AppHandle) -> Result<BackupOverview, String> {
    blocking(app, BackupState::overview).await
}

#[tauri::command]
pub async fn backup_set_enabled(app: AppHandle, enabled: bool) -> Result<BackupOverview, String> {
    blocking(app, move |state| {
        let mut config = state.load_config()?;
        config.enabled = enabled;
        state.save_config(&config)?;
        state.overview()
    })
    .await
}

/// Asks for a folder, or accepts the current one. `None` when the user cancelled.
#[tauri::command]
pub async fn backup_choose_folder(
    app: AppHandle,
    keep_current: bool,
) -> Result<Option<BackupOverview>, String> {
    blocking(app, move |state| {
        let mut config = state.load_config()?;
        let current = state.folder(&config);
        let chosen = if keep_current {
            Some(current)
        } else {
            let mut dialog = rfd::FileDialog::new().set_title("Yedek klasörünü seçin");
            if current.exists() {
                dialog = dialog.set_directory(&current);
            }
            dialog.pick_folder()
        };
        let Some(folder) = chosen else {
            return Ok(None);
        };
        config.folder = Some(folder);
        state.save_config(&config)?;
        state.overview().map(Some)
    })
    .await
}

#[tauri::command]
pub async fn backup_now(
    app: AppHandle,
    stamp: String,
    settings: String,
) -> Result<BackupInfo, String> {
    blocking(app, move |state| state.run(BackupKind::Manual, &stamp, &settings)).await
}

#[tauri::command]
pub async fn backup_if_due(
    app: AppHandle,
    stamp: String,
    settings: String,
) -> Result<Option<BackupInfo>, String> {
    blocking(app, move |state| state.run_auto(&stamp, &settings)).await
}

/// Lets the user pick the folder of a backup, for one from another computer.
#[tauri::command]
pub async fn backup_pick(app: AppHandle) -> Result<Option<BackupInfo>, String> {
    blocking(app, |_| {
        let picked = rfd::FileDialog::new()
            .set_title("Yedeğin klasörünü seçin")
            .pick_folder();
        picked.map(|dir| check_backup(&dir)).transpose()
    })
    .await
}

/// Backs up the current data, stages the backup and restarts to put it in place.
#[tauri::command]
pub async fn backup_restore(
    app: AppHandle,
    path: String,
    stamp: String,
    settings: String,
) -> Result<(), String> {
    blocking(app.clone(), move |state| {
        let backup = PathBuf::from(path);
        check_backup(&backup)?;
        state
            .run(BackupKind::BeforeRestore, &stamp, &settings)
            .map_err(|e| format!("Önce şu anki verilerin yedeği alınamadı. {e}"))?;
        stage_restore(&state.data_dir, &backup)
    })
    .await?;
    // `tauri dev` stops its server together with the app, so a restart would find no page
    if tauri::is_dev() {
        app.exit(0);
    } else {
        app.request_restart();
    }
    Ok(())
}

/// How the restore at this start went. The settings are handed out until the page
/// confirms them with `backup_restore_finished`.
#[tauri::command]
pub fn backup_restore_outcome(state: State<'_, BackupState>) -> RestoreOutcome {
    RestoreOutcome {
        settings: fs::read_to_string(state.data_dir.join(DONE).join(SETTINGS)).ok(),
        error: state.restore_error.lock().ok().and_then(|mut e| e.take()),
    }
}

#[tauri::command]
pub fn backup_restore_finished(state: State<'_, BackupState>) -> Result<(), String> {
    remove_dir(&state.data_dir.join(DONE))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::images::init_image_tables;
    use crate::livedocs::init_livedocs_schema;
    use crate::projects::init_project_tables;
    use std::sync::atomic::{AtomicU32, Ordering};

    static SEQ: AtomicU32 = AtomicU32::new(0);
    const NOW: Duration = Duration::from_millis(150);

    struct Temp(PathBuf);
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    impl Temp {
        fn data(&self) -> PathBuf {
            self.0.join("data")
        }
        fn folder(&self) -> PathBuf {
            self.0.join("Yedek Klasörü")
        }
        fn state(&self) -> BackupState {
            let state = BackupState::new(self.data(), self.0.join("Belgeler"), None);
            let mut config = state.load_config().unwrap();
            config.folder = Some(self.folder());
            state.save_config(&config).unwrap();
            state
        }
    }

    fn write_db(path: &Path, init: impl Fn(&mut Connection) -> Result<(), String>, sql: &str) {
        let mut conn = Connection::open(path).unwrap();
        conn.execute_batch("PRAGMA journal_mode = WAL;").unwrap();
        init(&mut conn).unwrap();
        conn.execute_batch(sql).unwrap();
    }

    /// Data directory with the given projects.
    fn setup(projects: &[&str]) -> Temp {
        let id = SEQ.fetch_add(1, Ordering::SeqCst);
        let root = std::env::temp_dir().join(format!("hermes_backup_{}_{id}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let temp = Temp(root);
        fs::create_dir_all(temp.data()).unwrap();
        fill(&temp.data(), projects);
        temp
    }

    fn fill(dir: &Path, projects: &[&str]) {
        let rows: String = projects
            .iter()
            .map(|p| format!("INSERT INTO projects VALUES ('{p}','{p}','{{}}',0,0);"))
            .collect();
        write_db(
            &dir.join(TM_DB),
            |c| init_project_tables(c).and_then(|()| init_image_tables(c)),
            &rows,
        );
        write_db(&dir.join(LIVEDOCS_DB), init_livedocs_schema, "");
    }

    fn projects(dir: &Path) -> Vec<String> {
        let conn = Connection::open(dir.join(TM_DB)).unwrap();
        let mut stmt = conn.prepare("SELECT id FROM projects ORDER BY id").unwrap();
        let rows = stmt.query_map([], |r| r.get(0)).unwrap();
        rows.collect::<Result<_, _>>().unwrap()
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut all: Vec<String> = fs::read_dir(dir)
            .map(|d| d.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect())
            .unwrap_or_default();
        all.sort();
        all
    }

    /// A backup of `old`, staged over current data `new`.
    fn staged() -> Temp {
        let temp = setup(&["old"]);
        let state = temp.state();
        let backup = state.run(BackupKind::Manual, "20261230-090000", r#"{"hermes_theme":"dark"}"#);
        for name in database_files() {
            let _ = fs::remove_file(temp.data().join(name));
        }
        fill(&temp.data(), &["new"]);
        stage_restore(&temp.data(), Path::new(&backup.unwrap().path)).unwrap();
        temp
    }

    fn assert_clean(data: &Path) {
        for name in names(data) {
            assert!(!name.starts_with("restore-") || name == DONE, "left behind: {name}");
        }
    }

    #[test]
    fn keeps_seven_days_and_four_weeks() {
        assert_eq!(day_number("19700101-000000"), 0);
        assert_eq!(day_number("20240301-000000") - day_number("20240228-000000"), 2);
        let date = |n: i64| {
            // 60 days ending 2026-12-30
            let (m, d) = match n {
                0..30 => (12, 30 - n),
                _ => (11, 60 - n),
            };
            format!("2026{m:02}{d:02}-090000")
        };
        // As in real life: one more backup each day, pruned each time
        let mut kept: Vec<String> = Vec::new();
        for n in (0..60).rev() {
            kept.push(date(n));
            let gone = outdated(kept.clone());
            kept.retain(|s| !gone.contains(s));
            assert!(kept.len() <= KEEP_DAYS + KEEP_WEEKS);
        }
        let days: Vec<&str> = kept.iter().map(|s| &s[4..8]).collect();
        assert_eq!(
            days,
            ["1129", "1206", "1213", "1220", "1224", "1225", "1226", "1227", "1228", "1229", "1230"]
        );
        assert_eq!(outdated(vec!["20261230-080000".into(), "20261230-090000".into()]), ["20261230-080000"]);
    }

    #[test]
    fn backs_up_once_a_day_while_the_database_is_in_use() {
        let temp = setup(&["a", "b"]);
        let state = temp.state();
        let writer = Connection::open(temp.data().join(TM_DB)).unwrap();
        writer
            .execute_batch("BEGIN IMMEDIATE; INSERT INTO projects VALUES ('c','c','{}',0,0);")
            .unwrap();
        let info = state.run_auto("20261230-090000", "{}").unwrap().expect("due");
        assert_eq!(info.projects, 2, "an unfinished change is not part of it");
        writer.execute_batch("COMMIT").unwrap();
        assert!(state.run_auto("20261230-180000", "{}").unwrap().is_none());
        assert!(state.run_auto("20261231-080000", "{}").unwrap().is_some());
        assert_eq!(state.overview().unwrap().last_success.unwrap(), "20261231-080000");
        assert_eq!(names(Path::new(&info.path)), ["ayarlar.json", LIVEDOCS_DB, TM_DB, MANIFEST]);
    }

    #[test]
    fn removes_only_its_own_outdated_automatic_backups() {
        let temp = setup(&["a"]);
        let state = temp.state();
        let folder = temp.folder();
        state.run(BackupKind::Manual, "20250101-090000", "{}").unwrap();
        create_backup(&temp.data(), &folder, BackupKind::Auto, "20250102-090000", "other-pc", "{}")
            .unwrap();
        fs::write(folder.join("notlarım.txt"), "x").unwrap();
        fs::create_dir(folder.join("hermes-yedek-20250103-090000")).unwrap();
        for day in 1..=20 {
            state.run(BackupKind::Auto, &format!("202611{day:02}-090000"), "{}").unwrap();
            if day == 3 {
                // Something of the user's in a backup that will expire
                let own = folder.join("hermes-yedek-20261103-090000").join("benim.docx");
                fs::write(own, "x").unwrap();
            }
        }
        let all = names(&folder);
        assert!(all.contains(&"notlarım.txt".to_string()));
        assert!(all.contains(&"hermes-yedek-20250101-090000-elle".to_string()));
        assert!(all.contains(&"hermes-yedek-20250102-090000".to_string()));
        assert!(all.contains(&"hermes-yedek-20250103-090000".to_string()));
        assert_eq!(names(&folder.join("hermes-yedek-20261103-090000")), ["benim.docx"]);

        let source = state.load_config().unwrap().source;
        let mut days: Vec<String> = own_auto_backups(&folder, &source)
            .iter()
            .map(|(stamp, _)| stamp[4..8].to_string())
            .collect();
        days.sort();
        // Seven days reach back to Saturday the 14th; before that two weeks have a backup
        assert_eq!(days, ["1101", "1108", "1114", "1115", "1116", "1117", "1118", "1119", "1120"]);
    }

    #[test]
    fn a_failed_backup_leaves_nothing_and_removes_nothing() {
        let temp = setup(&["a"]);
        let state = temp.state();
        state.run(BackupKind::Auto, "20261201-090000", "{}").unwrap();
        // The second database cannot be read: the first one is already copied by then
        for name in database_files().filter(|n| n.starts_with(LIVEDOCS_DB)) {
            let _ = fs::remove_file(temp.data().join(name));
        }
        fs::write(temp.data().join(LIVEDOCS_DB), vec![7u8; 8192]).unwrap();
        assert!(state.run(BackupKind::Auto, "20261202-090000", "{}").is_err());
        assert_eq!(names(&temp.folder()), ["hermes-yedek-20261201-090000"]);
        assert_eq!(state.overview().unwrap().last_success.unwrap(), "20261201-090000");

        // A folder that cannot be reached
        let mut config = state.load_config().unwrap();
        config.folder = Some(temp.data().join(TM_DB).join("x"));
        state.save_config(&config).unwrap();
        let err = state.run(BackupKind::Auto, "20261203-090000", "{}").unwrap_err();
        assert!(err.contains("ulaşılamadı"), "{err}");
    }

    #[test]
    fn waits_for_a_choice_when_the_default_folder_is_synced() {
        let temp = setup(&["a"]);
        let documents = temp.0.join("OneDrive - Şirket").join("Belgeler");
        let state = BackupState::new(temp.data(), documents.clone(), None);
        assert!(state.overview().unwrap().needs_choice);
        assert!(state.run_auto("20261230-090000", "{}").unwrap().is_none());
        assert!(!documents.exists());
        let mut config = state.load_config().unwrap();
        config.folder = Some(state.folder(&config));
        state.save_config(&config).unwrap();
        let overview = state.overview().unwrap();
        assert!(overview.is_synced && !overview.needs_choice);
        assert!(state.run_auto("20261230-090000", "{}").unwrap().is_some());
    }

    #[test]
    fn rejects_broken_newer_and_foreign_folders() {
        let temp = setup(&["a"]);
        let state = temp.state();
        let info = state.run(BackupKind::Manual, "20261230-090000", "{}").unwrap();
        let dir = Path::new(&info.path);
        check_backup(dir).expect("intact");
        assert!(check_backup(&temp.data()).is_err());

        let manifest = fs::read_to_string(dir.join(MANIFEST)).unwrap();
        let newer = manifest.replace(env!("CARGO_PKG_VERSION"), "99.0.0");
        fs::write(dir.join(MANIFEST), newer).unwrap();
        assert!(check_backup(dir).unwrap_err().contains("daha yeni"));
        fs::write(dir.join(MANIFEST), manifest).unwrap();

        let mut bytes = fs::read(dir.join(TM_DB)).unwrap();
        let len = bytes.len();
        bytes[4096..len.min(4096 * 4)].fill(0xA5);
        fs::write(dir.join(TM_DB), &bytes).unwrap();
        assert!(check_backup(dir).is_err());
        assert!(stage_restore(&temp.data(), dir).is_err());
        assert_eq!(projects(&temp.data()), ["a"]);
        assert_clean(&temp.data());
    }

    #[test]
    fn restores_and_hands_out_the_settings() {
        let temp = staged();
        let data = temp.data();
        assert_eq!(projects(&data), ["new"], "nothing changes before the restart");
        apply_pending_restore(&data, NOW).unwrap();
        assert_eq!(projects(&data), ["old"]);
        assert!(fs::read_to_string(data.join(DONE).join(SETTINGS)).unwrap().contains("dark"));
        assert_clean(&data);
        apply_pending_restore(&data, NOW).unwrap();
        assert_eq!(projects(&data), ["old"], "the next start does nothing");
    }

    #[test]
    fn an_interrupted_restore_is_finished_by_the_next_start() {
        // Cut off after each step of `replace_data`
        for step in 0..5 {
            let temp = staged();
            let data = temp.data();
            let replaced = data.join(REPLACED);
            fs::create_dir(&replaced).unwrap();
            if step >= 1 {
                fs::rename(data.join(TM_DB), replaced.join(TM_DB)).unwrap();
            }
            if step >= 2 {
                for name in database_files().skip(1).filter(|n| data.join(n).exists()) {
                    fs::rename(data.join(&name), replaced.join(&name)).unwrap();
                }
                fs::write(replaced.join(ALL_MOVED), "").unwrap();
            }
            if step >= 3 {
                fs::write(data.join(TM_DB), "half a copy").unwrap();
            }
            if step >= 4 {
                for db in DATABASES {
                    fs::copy(data.join(PENDING).join(db), data.join(db)).unwrap();
                }
                fs::rename(data.join(PENDING), data.join(DONE)).unwrap();
            }
            apply_pending_restore(&data, NOW).unwrap();
            assert_eq!(projects(&data), ["old"], "step {step}");
            assert_clean(&data);
        }
    }

    #[test]
    fn a_failed_restore_puts_the_data_back() {
        // The staged copy turned unreadable after the current files were moved
        let temp = staged();
        let data = temp.data();
        fs::remove_file(data.join(PENDING).join(LIVEDOCS_DB)).unwrap();
        let (message, is_fatal) = apply_pending_restore(&data, NOW).unwrap_err();
        assert!(message.contains("değişmedi") && !is_fatal);
        assert_eq!(projects(&data), ["new"]);
        assert_clean(&data);

        // Cut off while putting back: the originals must not be taken for copies
        let temp = staged();
        let data = temp.data();
        fs::rename(data.join(PENDING), data.join(FAILED)).unwrap();
        fs::create_dir(data.join(REPLACED)).unwrap();
        for name in database_files().filter(|n| n.starts_with(LIVEDOCS_DB)) {
            let _ = fs::rename(data.join(&name), data.join(REPLACED).join(&name));
        }
        apply_pending_restore(&data, NOW).unwrap();
        assert_eq!(projects(&data), ["new"]);
        assert!(data.join(LIVEDOCS_DB).exists());
        assert_clean(&data);
    }

    #[cfg(windows)]
    #[test]
    fn a_second_open_window_blocks_the_restore_without_harm() {
        let temp = staged();
        let data = temp.data();
        let other = Connection::open(data.join(TM_DB)).unwrap();
        other.query_row("SELECT COUNT(*) FROM projects", [], |_| Ok(())).unwrap();
        let (message, is_fatal) = apply_pending_restore(&data, NOW).unwrap_err();
        assert!(message.contains("kullanımda") && !is_fatal, "{message}");
        drop(other);
        assert_eq!(projects(&data), ["new"]);
        assert_clean(&data);
    }
}
