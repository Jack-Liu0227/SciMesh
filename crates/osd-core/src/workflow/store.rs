use super::types::*;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use std::fs::{File, OpenOptions};
use std::path::{Path, PathBuf};

pub struct Store {
    pub connection: Connection,
    _writer_lock: File,
}

pub fn timestamp() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub fn id(prefix: &str) -> Result<String, String> {
    let mut random = [0_u8; 16];
    getrandom::fill(&mut random).map_err(|e| e.to_string())?;
    Ok(format!(
        "{prefix}-{}",
        random
            .iter()
            .map(|v| format!("{v:02x}"))
            .collect::<String>()
    ))
}

pub fn canonical_workspace(workspace: &Path) -> Result<PathBuf, String> {
    let root = workspace.canonicalize().map_err(|e| e.to_string())?;
    if !root.is_dir() {
        return Err("Workflow workspace is not a directory".into());
    }
    Ok(root)
}

pub fn reject_state_link(path: &Path) -> Result<(), String> {
    crate::agent_config::reject_link(path)
        .map_err(|_| "Workflow state cannot follow symbolic links or reparse points".into())
}

pub fn state_directory(root: &Path) -> Result<PathBuf, String> {
    let dir = root.join(".openscience");
    reject_state_link(&dir)?;
    match std::fs::create_dir(&dir) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(error.to_string()),
    }
    reject_state_link(&dir)?;
    if !dir.is_dir()
        || !dir
            .canonicalize()
            .map_err(|e| e.to_string())?
            .starts_with(root)
    {
        return Err("Workflow state directory escapes the workspace".into());
    }
    Ok(dir)
}

fn state_options() -> OpenOptions {
    let mut options = OpenOptions::new();
    options.read(true).write(true);
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(0x20000); // O_NOFOLLOW
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(0x100); // O_NOFOLLOW
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
    }
    options
}

fn verify_open_file(file: File) -> Result<File, String> {
    let metadata = file.metadata().map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return Err("Workflow state file cannot be a reparse point".into());
        }
    }
    if !metadata.is_file() {
        return Err("Workflow state target must be a regular file".into());
    }
    Ok(file)
}

pub fn create_state_file(path: &Path) -> Result<File, String> {
    reject_state_link(path)?;
    verify_open_file(
        state_options()
            .create_new(true)
            .open(path)
            .map_err(|e| e.to_string())?,
    )
}

pub fn open_database(path: &Path) -> Result<Connection, String> {
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let mut sidecar = path.as_os_str().to_os_string();
        sidecar.push(suffix);
        reject_state_link(Path::new(&sidecar))?;
    }
    Connection::open_with_flags(path, OpenFlags::default() | OpenFlags::SQLITE_OPEN_NOFOLLOW)
        .map_err(|e| e.to_string())
}

impl Store {
    pub fn open(root: &Path) -> Result<Self, String> {
        let dir = state_directory(root)?;
        let lock_path = dir.join("workflows.lock");
        reject_state_link(&lock_path)?;
        let writer_lock = verify_open_file(
            state_options()
                .create(true)
                .truncate(false)
                .open(lock_path)
                .map_err(|e| e.to_string())?,
        )?;
        writer_lock
            .try_lock()
            .map_err(|e| format!("Another workflow host owns this workspace: {e}"))?;
        let connection = open_database(&dir.join("workflows.db"))?;
        connection
            .busy_timeout(std::time::Duration::from_secs(5))
            .map_err(|e| e.to_string())?;
        connection
            .pragma_update(None, "journal_mode", "WAL")
            .map_err(|e| e.to_string())?;
        connection
            .pragma_update(None, "synchronous", "FULL")
            .map_err(|e| e.to_string())?;
        connection.execute_batch(
            "CREATE TABLE IF NOT EXISTS workflow_meta(key TEXT PRIMARY KEY,value INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS workflow_drafts(id TEXT PRIMARY KEY,json TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS workflow_revisions(id TEXT PRIMARY KEY,json TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS workflow_runs(id TEXT PRIMARY KEY,request_id TEXT UNIQUE NOT NULL,json TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS workflow_events(run_id TEXT NOT NULL,sequence INTEGER NOT NULL,json TEXT NOT NULL,PRIMARY KEY(run_id,sequence));"
        ).map_err(|e| e.to_string())?;
        let version: Option<u32> = connection
            .query_row(
                "SELECT value FROM workflow_meta WHERE key='schema_version'",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        match version {
            None => {
                connection
                    .execute(
                        "INSERT INTO workflow_meta(key,value) VALUES('schema_version',?1)",
                        [SCHEMA_VERSION],
                    )
                    .map_err(|e| e.to_string())?;
            }
            Some(SCHEMA_VERSION) => {}
            Some(_) => {
                return Err(
                    "Unsupported durable workflow store version; do not downgrade or discard it"
                        .into(),
                )
            }
        }
        Ok(Self {
            connection,
            _writer_lock: writer_lock,
        })
    }

    pub fn draft(&self, id: &str) -> Result<Draft, String> {
        self.read("workflow_drafts", id)
    }
    pub fn revision(&self, id: &str) -> Result<Revision, String> {
        self.read("workflow_revisions", id)
    }
    pub fn run(&self, id: &str) -> Result<Snapshot, String> {
        self.read("workflow_runs", id)
    }

    fn read<T: serde::de::DeserializeOwned>(&self, table: &str, id: &str) -> Result<T, String> {
        let json: Option<String> = self
            .connection
            .query_row(
                &format!("SELECT json FROM {table} WHERE id=?1"),
                [id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        serde_json::from_str(&json.ok_or_else(|| "Workflow record was not found".to_string())?)
            .map_err(|e| format!("Invalid durable workflow record: {e}"))
    }

    pub fn runs(&self) -> Result<Vec<Snapshot>, String> {
        self.all("workflow_runs")
    }
    pub fn drafts(&self) -> Result<Vec<Draft>, String> {
        self.all("workflow_drafts")
    }

    fn all<T: serde::de::DeserializeOwned>(&self, table: &str) -> Result<Vec<T>, String> {
        let mut statement = self
            .connection
            .prepare(&format!("SELECT json FROM {table} ORDER BY rowid DESC"))
            .map_err(|e| e.to_string())?;
        let rows = statement
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        rows.map(|row| {
            serde_json::from_str(&row.map_err(|e| e.to_string())?).map_err(|e| e.to_string())
        })
        .collect()
    }

    pub fn existing_start(&self, request_id: &str) -> Result<Option<Snapshot>, String> {
        let row: Option<String> = self
            .connection
            .query_row(
                "SELECT json FROM workflow_runs WHERE request_id=?1",
                [request_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        row.map(|json| serde_json::from_str(&json).map_err(|e| e.to_string()))
            .transpose()
    }

    pub fn save_run(
        &mut self,
        run: &mut Snapshot,
        kind: &str,
        node_id: Option<&str>,
        attempt_id: Option<&str>,
        message: &str,
    ) -> Result<(), String> {
        run.sequence += 1;
        run.updated_at = timestamp();
        let event = Event {
            schema_version: 1,
            run_id: run.run_id.clone(),
            sequence: run.sequence,
            timestamp: run.updated_at,
            kind: kind.into(),
            node_id: node_id.map(str::to_owned),
            attempt_id: attempt_id.map(str::to_owned),
            message: message.into(),
        };
        let transaction = self.connection.transaction().map_err(|e| e.to_string())?;
        transaction
            .execute(
                "UPDATE workflow_runs SET json=?1 WHERE id=?2",
                params![
                    serde_json::to_string(run).map_err(|e| e.to_string())?,
                    run.run_id
                ],
            )
            .map_err(|e| e.to_string())?;
        transaction
            .execute(
                "INSERT INTO workflow_events(run_id,sequence,json) VALUES(?1,?2,?3)",
                params![
                    run.run_id,
                    event.sequence,
                    serde_json::to_string(&event).map_err(|e| e.to_string())?
                ],
            )
            .map_err(|e| e.to_string())?;
        transaction.commit().map_err(|e| e.to_string())
    }

    pub fn insert_run(&mut self, run: &mut Snapshot, request_id: &str) -> Result<(), String> {
        run.sequence = 1;
        run.updated_at = timestamp();
        let event = Event {
            schema_version: 1,
            run_id: run.run_id.clone(),
            sequence: 1,
            timestamp: run.updated_at,
            kind: "run.started".into(),
            node_id: None,
            attempt_id: None,
            message: "Workflow bindings and execution ownership were saved before dispatch".into(),
        };
        let transaction = self.connection.transaction().map_err(|e| e.to_string())?;
        transaction
            .execute(
                "INSERT INTO workflow_runs(id,request_id,json) VALUES(?1,?2,?3)",
                params![
                    run.run_id,
                    request_id,
                    serde_json::to_string(run).map_err(|e| e.to_string())?
                ],
            )
            .map_err(|e| e.to_string())?;
        transaction
            .execute(
                "INSERT INTO workflow_events(run_id,sequence,json) VALUES(?1,?2,?3)",
                params![
                    run.run_id,
                    1,
                    serde_json::to_string(&event).map_err(|e| e.to_string())?
                ],
            )
            .map_err(|e| e.to_string())?;
        transaction.commit().map_err(|e| e.to_string())
    }

    pub fn events(&self, run_id: &str, after: u64) -> Result<Vec<Event>, String> {
        let mut statement = self.connection.prepare("SELECT json FROM workflow_events WHERE run_id=?1 AND sequence>?2 ORDER BY sequence LIMIT 1000").map_err(|e| e.to_string())?;
        let rows = statement
            .query_map(params![run_id, after], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        rows.map(|row| {
            serde_json::from_str(&row.map_err(|e| e.to_string())?).map_err(|e| e.to_string())
        })
        .collect()
    }
}
