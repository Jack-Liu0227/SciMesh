//! System-wide workflow engine selection, dual-engine status, and routing.

use super::evoflow_setup;
use super::langgraph_setup;
use super::python_bridge::DriverStatus;
use super::{EngineKind, EvoFlowDriver, LangGraphDriver, WorkflowScheduler};
use crate::env::Env;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EngineConfig {
    schema_version: u32,
    default_engine: EngineKind,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineInventory {
    pub langgraph: DriverStatus,
    pub evoflow: DriverStatus,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemEngineStatus {
    pub schema_version: u32,
    pub engine: String,
    pub default_engine: EngineKind,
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
    pub engines: EngineInventory,
}

fn config_path(env: &Env) -> PathBuf {
    env.data_dir().join("workflows/engine-config.json")
}

pub fn default_engine(env: &Env) -> EngineKind {
    let path = config_path(env);
    if crate::agent_config::reject_link(&path).is_err() {
        return EngineKind::default();
    }
    let Ok(bytes) = std::fs::read(&path) else {
        return EngineKind::default();
    };
    if bytes.len() > 8_192 {
        return EngineKind::default();
    }
    serde_json::from_slice::<EngineConfig>(&bytes)
        .ok()
        .filter(|cfg| cfg.schema_version == 1)
        .map(|cfg| cfg.default_engine)
        .unwrap_or_default()
}

pub fn set_default_engine(env: &Env, kind: EngineKind) -> Result<SystemEngineStatus, String> {
    let dir = env.data_dir().join("workflows");
    for ancestor in dir.ancestors() {
        crate::agent_config::reject_link(ancestor)?;
    }
    std::fs::create_dir_all(&dir).map_err(|_| "Could not create workflow configuration directory")?;
    crate::runtime::tighten_private(&dir);
    let path = config_path(env);
    crate::agent_config::reject_link(&path)?;
    let cfg = EngineConfig {
        schema_version: 1,
        default_engine: kind,
    };
    let encoded = serde_json::to_string_pretty(&cfg)
        .map_err(|_| "Could not encode workflow engine configuration")?;
    crate::runtime::write_atomic(&path, &encoded)
        .map_err(|_| "Could not persist workflow engine configuration")?;
    crate::runtime::tighten_private(&path);
    Ok(status(env))
}

pub fn status(env: &Env) -> SystemEngineStatus {
    let selected = default_engine(env);
    let langgraph = langgraph_setup::status(env);
    let evoflow = evoflow_setup::status(env);
    let active = match selected {
        EngineKind::LangGraph => langgraph.clone(),
        EngineKind::EvoFlow => evoflow.clone(),
    };
    SystemEngineStatus {
        schema_version: 1,
        engine: active.engine,
        default_engine: selected,
        source_revision: active.source_revision,
        ready: active.ready,
        error: active.error,
        installation_state: active.installation_state,
        installation_phase: active.installation_phase,
        downloaded_bytes: active.downloaded_bytes,
        total_bytes: active.total_bytes,
        package_name: active.package_name,
        package_version: active.package_version,
        python_version: active.python_version,
        whole_sdk_import: active.whole_sdk_import,
        engines: EngineInventory { langgraph, evoflow },
    }
}

pub fn install(env: &Env, engine: Option<EngineKind>) -> Result<SystemEngineStatus, String> {
    let target = engine.unwrap_or_else(|| default_engine(env));
    match target {
        EngineKind::LangGraph => {
            let _ = langgraph_setup::install(env)?;
        }
        EngineKind::EvoFlow => {
            let _ = evoflow_setup::install(env)?;
        }
    }
    Ok(status(env))
}

pub fn scheduler_for_kind(env: &Env, kind: EngineKind) -> Arc<dyn WorkflowScheduler> {
    match kind {
        EngineKind::LangGraph => Arc::new(LangGraphDriver(env.clone())),
        EngineKind::EvoFlow => Arc::new(EvoFlowDriver(env.clone())),
    }
}

pub fn active_scheduler(env: &Env) -> Arc<dyn WorkflowScheduler> {
    scheduler_for_kind(env, default_engine(env))
}

pub fn scheduler_map(env: &Env) -> HashMap<String, Arc<dyn WorkflowScheduler>> {
    let mut map: HashMap<String, Arc<dyn WorkflowScheduler>> = HashMap::new();
    map.insert(
        EngineKind::LangGraph.as_str().into(),
        Arc::new(LangGraphDriver(env.clone())),
    );
    map.insert(
        EngineKind::EvoFlow.as_str().into(),
        Arc::new(EvoFlowDriver(env.clone())),
    );
    map
}
