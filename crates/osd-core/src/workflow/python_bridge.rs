//! Shared stdio JSON-lines bridge pool and `uv` environment helpers
//! for external Python workflow scheduler engines (LangGraph & EvoFlow).

use super::{Decision, NodeStatus, Snapshot};
use crate::env::Env;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{mpsc, Arc, Mutex, OnceLock, TryLockError};
use std::time::{Duration, Instant};

pub const MAX_PROTOCOL_BYTES: u64 = 1_048_576;
const MAX_DRIVER_PROCESSES: usize = 8;
static PROCESSES: OnceLock<Mutex<HashMap<ProcessKey, Arc<Mutex<ProcessSlot>>>>> = OnceLock::new();

#[derive(Clone, PartialEq, Eq, Hash)]
pub struct ProcessKey {
    pub engine: String,
    pub python: PathBuf,
    pub bridge: PathBuf,
    pub source: Option<PathBuf>,
    pub state: PathBuf,
}

struct IoRequest {
    bytes: Vec<u8>,
    response: mpsc::SyncSender<Result<Vec<u8>, String>>,
}

struct DriverProcess {
    child: Child,
    requests: mpsc::Sender<IoRequest>,
    warmed: bool,
}

impl Drop for DriverProcess {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

struct ProcessSlot {
    process: Option<DriverProcess>,
    last_used: Instant,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    pub schema_version: u32,
    pub engine: String,
    pub source_revision: String,
    pub package_name: String,
    pub package_version: String,
    pub python_version: String,
    pub whole_sdk_import: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriverStatus {
    pub schema_version: u32,
    pub engine: String,
    pub source_revision: String,
    pub ready: bool,
    pub error: Option<String>,
    pub installation_state: String,
    pub installation_phase: String,
    pub downloaded_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub package_name: Option<String>,
    pub package_version: Option<String>,
    pub python_version: Option<String>,
    pub whole_sdk_import: bool,
}

pub fn supported_python(version: &str) -> bool {
    let mut parts = version.split('.');
    parts.next() == Some("3")
        && parts
            .next()
            .and_then(|minor| minor.parse::<u32>().ok())
            .is_some_and(|minor| minor >= 12)
}

pub fn validate_decision(
    decision: &Decision,
    snapshot: &Snapshot,
    capacity: usize,
    expected_engine: &str,
    expected_revision: &str,
) -> Result<(), String> {
    if decision.schema_version != 1
        || decision.engine != expected_engine
        || decision.source_revision != expected_revision
    {
        return Err(format!(
            "{expected_engine} driver revision or protocol does not match the installed contract"
        ));
    }
    if decision.ready.len() > capacity
        || decision.blocked.len() > snapshot.nodes.len()
        || decision.skipped.len() > snapshot.nodes.len()
    {
        return Err(format!("{expected_engine} driver exceeded its scheduling capacity"));
    }
    let queued: BTreeSet<&str> = snapshot
        .nodes
        .iter()
        .filter(|node| node.status == NodeStatus::Queued)
        .map(|node| node.node.id())
        .collect();
    let mut seen = BTreeSet::new();
    for id in decision
        .ready
        .iter()
        .chain(&decision.blocked)
        .chain(&decision.skipped)
    {
        if !queued.contains(id.as_str()) || !seen.insert(id.as_str()) {
            return Err(format!(
                "{expected_engine} driver returned an unknown, duplicate, or nonqueued node"
            ));
        }
    }
    Ok(())
}

pub fn bounded_line(reader: &mut impl BufRead) -> Result<Vec<u8>, String> {
    let mut output = Vec::new();
    loop {
        let available = reader
            .fill_buf()
            .map_err(|_| "Could not read the workflow engine response")?;
        if available.is_empty() {
            return Err("Workflow engine closed its response stream".into());
        }
        let count = available
            .iter()
            .position(|byte| *byte == b'\n')
            .map_or(available.len(), |index| index + 1);
        if output.len() + count > MAX_PROTOCOL_BYTES as usize + 2 {
            return Err("Workflow engine response exceeded its size limit".into());
        }
        output.extend_from_slice(&available[..count]);
        reader.consume(count);
        if output.last() == Some(&b'\n') {
            output.pop();
            if output.last() == Some(&b'\r') {
                output.pop();
            }
            if output.len() as u64 > MAX_PROTOCOL_BYTES {
                return Err("Workflow engine response exceeded its size limit".into());
            }
            return Ok(output);
        }
    }
}

fn process_slot(key: ProcessKey) -> Result<Arc<Mutex<ProcessSlot>>, String> {
    let mut pool = PROCESSES
        .get_or_init(Mutex::default)
        .lock()
        .map_err(|_| "Workflow engine process pool is unavailable")?;
    if let Some(slot) = pool.get(&key) {
        return Ok(slot.clone());
    }
    let evicted = if pool.len() >= MAX_DRIVER_PROCESSES {
        let idle = pool
            .iter()
            .filter(|(_, slot)| Arc::strong_count(slot) == 1)
            .filter_map(|(key, slot)| {
                slot.try_lock()
                    .ok()
                    .map(|slot| (key.clone(), slot.last_used))
            })
            .min_by_key(|(_, time)| *time)
            .map(|(key, _)| key)
            .ok_or("Workflow engine processes are busy; retry after current requests finish")?;
        pool.remove(&idle)
    } else {
        None
    };
    let slot = Arc::new(Mutex::new(ProcessSlot {
        process: None,
        last_used: Instant::now(),
    }));
    pool.insert(key, slot.clone());
    drop(pool);
    drop(evicted);
    Ok(slot)
}

fn start_process(key: &ProcessKey) -> Result<DriverProcess, String> {
    let mut command = crate::runtime::quiet_command(&key.python);
    command.arg(&key.bridge);
    if let Some(source) = &key.source {
        command.arg("--source-dir").arg(source);
    }
    let mut child = command
        .arg("--state-dir")
        .arg(&key.state)
        .env("PYTHONNOUSERSITE", "1")
        .env("PYTHONUTF8", "1")
        .env("PYTHONUNBUFFERED", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| format!("Could not start the {} workflow engine service", key.engine))?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or("Workflow engine input is unavailable")?;
    let mut stdout = BufReader::new(
        child
            .stdout
            .take()
            .ok_or("Workflow engine output is unavailable")?,
    );
    let (requests, incoming) = mpsc::channel::<IoRequest>();
    std::thread::spawn(move || {
        while let Ok(request) = incoming.recv() {
            let output = (|| {
                stdin
                    .write_all(&request.bytes)
                    .and_then(|()| stdin.write_all(b"\n"))
                    .and_then(|()| stdin.flush())
                    .map_err(|_| "Could not send the workflow engine request")?;
                bounded_line(&mut stdout)
            })();
            let failed = output.is_err();
            let _ = request.response.send(output);
            if failed {
                break;
            }
        }
    });
    Ok(DriverProcess {
        child,
        requests,
        warmed: false,
    })
}

pub fn is_warm(key: &ProcessKey) -> bool {
    let Some(pool) = PROCESSES.get() else {
        return false;
    };
    let Ok(pool) = pool.lock() else {
        return false;
    };
    let Some(slot) = pool.get(key).cloned() else {
        return false;
    };
    drop(pool);
    let Ok(mut slot) = slot.try_lock() else {
        return false;
    };
    slot.process.as_mut().is_some_and(|process| {
        process.warmed
            && process
                .child
                .try_wait()
                .ok()
                .is_some_and(|status| status.is_none())
    })
}

pub fn invoke_with_timeout(
    key: ProcessKey,
    request: impl Serialize,
    timeout: Duration,
    validate_health_fn: impl Fn(&Health) -> Result<(), String>,
) -> Result<serde_json::Value, String> {
    let bytes = serde_json::to_vec(&request).map_err(|_| "Could not encode workflow request")?;
    if bytes.len() as u64 > MAX_PROTOCOL_BYTES {
        return Err("Workflow driver request is too large".into());
    }
    let deadline = Instant::now() + timeout;
    let slot = process_slot(key.clone())?;
    let mut slot = loop {
        match slot.try_lock() {
            Ok(guard) => break guard,
            Err(TryLockError::Poisoned(_)) => {
                return Err("Workflow engine request lock failed".into())
            }
            Err(TryLockError::WouldBlock) => {
                if Instant::now() >= deadline {
                    return Err("Workflow engine request queue timed out; no nodes were dispatched".into());
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        }
    };
    if Instant::now() >= deadline {
        return Err("Workflow engine request queue timed out; no nodes were dispatched".into());
    }
    slot.last_used = Instant::now();
    if slot
        .process
        .as_mut()
        .is_some_and(|process| process.child.try_wait().ok().flatten().is_some())
    {
        slot.process = None;
    }
    if slot.process.is_none() {
        slot.process = Some(start_process(&key)?);
    }
    if Instant::now() >= deadline {
        slot.process = None;
        return Err("Workflow engine startup timed out; no nodes were dispatched".into());
    }
    let (response, incoming) = mpsc::sync_channel(1);
    let result = (|| {
        slot.process
            .as_ref()
            .ok_or("Workflow engine process is unavailable")?
            .requests
            .send(IoRequest { bytes, response })
            .map_err(|_| "Workflow engine request stream closed")?;
        let output = incoming
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .map_err(|_| "Workflow engine request timed out or closed; no nodes were dispatched")??;
        serde_json::from_slice::<serde_json::Value>(&output)
            .map_err(|_| "Workflow engine returned invalid JSON".to_string())
    })();
    if result.is_err() {
        slot.process = None;
    }
    slot.last_used = Instant::now();
    let value = result?;
    if let Some(error) = value.get("error").and_then(serde_json::Value::as_str) {
        return Err(error.to_owned());
    }
    if value.get("error").is_some() {
        return Err("Workflow engine rejected the request; no native workers were dispatched".into());
    }
    if serde_json::from_value::<Health>(value.clone())
        .is_ok_and(|health| validate_health_fn(&health).is_ok())
    {
        if let Some(process) = slot.process.as_mut() {
            process.warmed = true;
        }
    }
    Ok(value)
}

pub fn reject_path_chain(path: &Path) -> Result<(), String> {
    for parent in path.ancestors() {
        crate::agent_config::reject_link(parent)?;
    }
    Ok(())
}

pub fn reject_python_link(python: &Path, directory: &Path, label: &str) -> Result<(), String> {
    if let Some(parent) = python.parent() {
        reject_path_chain(parent)?;
    }
    let target = python
        .canonicalize()
        .map_err(|_| format!("The {label} Python environment is unavailable"))?;
    let root = directory
        .canonicalize()
        .map_err(|_| format!("The {label} cache is unavailable"))?;
    if !target.starts_with(root) {
        return Err(format!("{label} Python escaped its private installation"));
    }
    Ok(())
}

pub fn venv_python(directory: &Path) -> PathBuf {
    directory.join(if cfg!(windows) {
        "Scripts/python.exe"
    } else {
        "bin/python"
    })
}

pub fn uv_binary(env_override: &str, label: &str) -> Result<PathBuf, String> {
    let path = std::env::var_os(env_override)
        .or_else(|| std::env::var_os("SCIMESH_UV"))
        .map(PathBuf::from)
        .or_else(|| crate::which::find_on_path("uv", Some(&crate::runtime::enriched_path())))
        .ok_or_else(|| format!("Install uv or configure {env_override} to install the {label} runtime"))?;
    if !path.is_file() {
        return Err("The configured uv executable is unavailable".into());
    }
    Ok(path)
}

pub fn uv_command(
    program: &Path,
    directory: &Path,
    env: &Env,
    cache_env_override: &str,
) -> Command {
    let mut command = crate::runtime::quiet_command(program);
    command
        .env("UV_PYTHON_INSTALL_DIR", directory.join("python"))
        .env(
            "UV_CACHE_DIR",
            std::env::var_os(cache_env_override)
                .map(PathBuf::from)
                .unwrap_or_else(|| directory.join("uv-cache")),
        )
        .env("PYTHONNOUSERSITE", "1")
        .env("PYTHONUTF8", "1")
        .arg("--no-config");
    if let Some(proxy) = crate::runtime::sidecar_proxy(env) {
        command.env("HTTP_PROXY", &proxy).env("HTTPS_PROXY", proxy);
    }
    command
}

pub fn run_command(command: &mut Command, timeout: Duration, error: &str) -> Result<(), String> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| format!("{error}: could not start the installation process"))?;
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(status) = child
            .try_wait()
            .map_err(|_| "Could not inspect the workflow runtime installation process")?
        {
            return if status.success() {
                Ok(())
            } else {
                Err(format!("{error}; no installation was activated"))
            };
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!(
                "{error}: installation process timed out; retry installation"
            ));
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}
