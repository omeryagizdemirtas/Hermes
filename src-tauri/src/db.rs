use rusqlite::Connection;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

pub const READER_POOL_SIZE: usize = 4;

struct DbPoolInner {
    writer: Mutex<Connection>,
    readers: [Mutex<Connection>; READER_POOL_SIZE],
    next_reader: AtomicUsize,
}

/// Thread-safe SQLite WAL connection pool using a dedicated 1-Writer / 4-Reader
/// architecture so concurrent reads never block each other or stall on writes.
#[derive(Clone)]
pub struct DbPool {
    inner: Arc<DbPoolInner>,
}

fn configure_connection_pragmas(conn: &Connection, read_only: bool) -> Result<(), String> {
    conn.busy_timeout(Duration::from_millis(5000))
        .map_err(|e| format!("SQLite bekleme zaman aşımı yapılandırılamadı: {e}"))?;

    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA busy_timeout = 5000;
        PRAGMA foreign_keys = ON;
        PRAGMA temp_store = MEMORY;
        PRAGMA cache_size = -8000;
        ",
    )
    .map_err(|e| format!("SQLite PRAGMA ayarları uygulanamadı: {e}"))?;

    if read_only {
        conn.execute_batch("PRAGMA query_only = ON;")
            .map_err(|e| format!("SQLite salt-okunur okuyucu yapılandırılamadı: {e}"))?;
    }

    Ok(())
}

fn recover_lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    match mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => {
            log::warn!("SQLite bağlantı kilidi kurtarıldı (poisoned mutex).");
            poisoned.into_inner()
        }
    }
}

impl DbPool {
    /// Opens the database at `db_path` in WAL mode, runs `init_fn` on the
    /// dedicated writer connection (for schema creation & idempotent migrations),
    /// and initializes 4 read-only reader connections.
    pub fn open_with_init<F>(db_path: &Path, init_fn: F) -> Result<Self, String>
    where
        F: FnOnce(&mut Connection) -> Result<(), String>,
    {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Veritabanı klasörü oluşturulamadı: {e}"))?;
        }

        let mut writer = Connection::open(db_path)
            .map_err(|e| format!("SQLite yazıcı bağlantısı açılamadı: {e}"))?;
        configure_connection_pragmas(&writer, false)?;

        // Run schema init & migrations on the writer before opening readers
        init_fn(&mut writer)?;

        let mut reader_vec = Vec::with_capacity(READER_POOL_SIZE);
        for idx in 0..READER_POOL_SIZE {
            let reader = Connection::open(db_path)
                .map_err(|e| format!("SQLite okuyucu bağlantısı #{idx} açılamadı: {e}"))?;
            configure_connection_pragmas(&reader, true)?;
            reader_vec.push(Mutex::new(reader));
        }

        let readers: [Mutex<Connection>; READER_POOL_SIZE] = reader_vec
            .try_into()
            .map_err(|_| "Okuyucu havuzu boyutu eşleşmedi.".to_string())?;

        Ok(Self {
            inner: Arc::new(DbPoolInner {
                writer: Mutex::new(writer),
                readers,
                next_reader: AtomicUsize::new(0),
            }),
        })
    }

    /// Executes a write closure on the dedicated single writer connection.
    pub fn with_writer<T, F>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&mut Connection) -> Result<T, String>,
    {
        let mut guard = recover_lock(&self.inner.writer);
        f(&mut guard)
    }

    /// Executes a read-only closure on one of the 4 WAL reader connections.
    /// Picks an idle reader via atomic round-robin (`try_lock` first) before
    /// blocking, minimizing lock contention under concurrent searches.
    pub fn with_reader<T, F>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&Connection) -> Result<T, String>,
    {
        let start = self.inner.next_reader.fetch_add(1, Ordering::Relaxed) % READER_POOL_SIZE;

        for offset in 0..READER_POOL_SIZE {
            let idx = (start + offset) % READER_POOL_SIZE;
            match self.inner.readers[idx].try_lock() {
                Ok(guard) => return f(&guard),
                Err(std::sync::TryLockError::Poisoned(poisoned)) => {
                    log::warn!("SQLite okuyucu kilidi kurtarıldı (poisoned mutex).");
                    return f(&poisoned.into_inner());
                }
                Err(std::sync::TryLockError::WouldBlock) => continue,
            }
        }

        let guard = recover_lock(&self.inner.readers[start]);
        f(&guard)
    }
}
