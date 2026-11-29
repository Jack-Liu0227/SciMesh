//! Process boundary for the pinned LangGraph workflow scheduler bridge.
//!
//! LangGraph validates DAG topology, compiles StateGraph, maintains SQLite
//! checkpoints per run thread, and returns runnable/blocked node decisions.
//! Rust owns native OpenCode sessions, approvals, receipts, and artifacts.

use super::python_bridge::{
    invoke_with_timeout, is_warm, supported_python, validate_decision, Health, ProcessKey,
};
use super::{Decision, Definition, Snapshot};
use crate::env::Env;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const ENGINE: &str = "langgraph";
pub const PACKAGE_NAME: &str = "langgraph";
pub const PACKAGE_VERSION: &str = "1.1.10";
pub const SOURCE_REVISION: &str = PACKAGE_VERSION;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Request<'a> {
    schema_version: u32,
    operation: &'static str,
    capacity: usize,
    snapshot: Option<&'a Snapshot>,
}

#[derive(Clone)]
pub struct LangGraphScheduler {
    python: PathBuf,
    bridge: PathBuf,
    state: PathBuf,
    timeout: Duration,
}

impl LangGraphScheduler {
    pub fn from_env(env: &Env) -> Result<Self, String> {
        let python = if let Some(configured) = std::env::var_os("SCIMESH_LANGGRAPH_PYTHON") {
            PathBuf::from(configured)
        } else {
            super::langgraph_setup::active_python(env)?
        };
        let bridge = Self::bridge_path(env)?;
        let mut driver = Self::with_paths(python, bridge, Duration::from_secs(30))?;
        driver.state = env.data_dir().join("workflows/langgraph-runtime");
        Ok(driver)
    }

    pub fn bridge_path(env: &Env) -> Result<PathBuf, String> {
        env.resource("workflow/langgraph_bridge.py")
            .ok_or_else(|| "LangGraph driver bridge is not installed".into())
    }

    pub fn with_paths(
        python: PathBuf,
        bridge: PathBuf,
        timeout: Duration,
    ) -> Result<Self, String> {
        if !python.canonicalize().is_ok_and(|target| target.is_file()) {
            return Err("LangGraph Python is unavailable".into());
        }
        crate::agent_config::reject_link(&bridge)?;
        if !python.is_file() || !bridge.is_file() {
            return Err("LangGraph Python or bridge script is unavailable".into());
        }
        if timeout.is_zero() || timeout > Duration::from_secs(30) {
            return Err("Invalid LangGraph driver deadline".into());
        }
        let state = bridge
            .parent()
            .ok_or("Invalid LangGraph bridge location")?
            .join("langgraph-state");
        Ok(Self {
            python,
            bridge,
            state,
            timeout,
        })
    }

    pub fn with_state(mut self, state: PathBuf) -> Self {
        self.state = state;
        self
    }

    fn process_key(&self) -> ProcessKey {
        ProcessKey {
            engine: ENGINE.into(),
            python: self.python.clone(),
            bridge: self.bridge.clone(),
            source: None,
            state: self.state.clone(),
        }
    }

    pub(crate) fn is_warm(&self) -> bool {
        is_warm(&self.process_key())
    }

    pub fn health(&self) -> Result<Health, String> {
        self.health_with_timeout(self.timeout)
    }

    pub fn warm_health(&self) -> Result<Health, String> {
        self.health_with_timeout(Duration::from_secs(120))
    }

    fn health_with_timeout(&self, timeout: Duration) -> Result<Health, String> {
        let health: Health = serde_json::from_value(invoke_with_timeout(
            self.process_key(),
            Request {
                schema_version: 1,
                operation: "health",
                capacity: 0,
                snapshot: None,
            },
            timeout,
            validate_health,
        )?)
        .map_err(|_| "LangGraph returned invalid runtime health metadata")?;
        validate_health(&health)?;
        Ok(health)
    }

    pub fn validate_definition(
        &self,
        definition: &Definition,
        workspace: &Path,
    ) -> Result<(), String> {
        #[derive(Deserialize)]
        struct Validation {
            #[serde(flatten)]
            health: Health,
            valid: bool,
            errors: Vec<String>,
            #[serde(rename = "warnings")]
            _warnings: Vec<String>,
        }
        let response = invoke_with_timeout(
            self.process_key(),
            serde_json::json!({
                "schemaVersion": 1,
                "operation": "validateDefinition",
                "input": { "definition": definition, "workspacePath": workspace }
            }),
            self.timeout,
            validate_health,
        )?;
        let validation: Validation = serde_json::from_value(response)
            .map_err(|_| "LangGraph returned invalid definition validation metadata")?;
        validate_health(&validation.health)?;
        if !validation.valid || !validation.errors.is_empty() {
            let reason = validation
                .errors
                .first()
                .map(String::as_str)
                .unwrap_or("LangGraph rejected this workflow definition");
            return Err(reason.to_owned());
        }
        Ok(())
    }

    pub fn decide(&self, snapshot: &Snapshot, capacity: usize) -> Result<Decision, String> {
        if capacity > snapshot.limits.max_parallel_nodes as usize {
            return Err("LangGraph scheduling capacity exceeds the run limit".into());
        }
        let decision: Decision = serde_json::from_value(invoke_with_timeout(
            self.process_key(),
            Request {
                schema_version: 1,
                operation: "ready",
                capacity,
                snapshot: Some(snapshot),
            },
            self.timeout,
            validate_health,
        )?)
        .map_err(|_| "LangGraph returned an invalid decision")?;
        validate_decision(&decision, snapshot, capacity, ENGINE, SOURCE_REVISION)?;
        Ok(decision)
    }
}

pub fn validate_health(health: &Health) -> Result<(), String> {
    if health.schema_version != 1
        || health.engine != ENGINE
        || health.source_revision != SOURCE_REVISION
        || health.package_name != PACKAGE_NAME
        || health.package_version != PACKAGE_VERSION
        || !health.whole_sdk_import
        || !supported_python(&health.python_version)
    {
        return Err("LangGraph requires the pinned runtime packages and Python 3.12 or later".into());
    }
    Ok(())
}
