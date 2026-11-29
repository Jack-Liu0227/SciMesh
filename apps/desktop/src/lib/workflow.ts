import { WorkflowClient } from "@ai4s/sdk";
import { isTauri } from "./tauri";
import { gatewayOrigin, gatewayToken, isGatewayWeb } from "./webMode";

/** Host calls stay behind the SDK; the UI never speaks to OpenCode directly. */
export function getWorkflowClient(workspace?: string): WorkflowClient | null {
  if (isGatewayWeb) {
    return new WorkflowClient({
      async request(operation, input, selectedWorkspace) {
        const token = gatewayToken();
        const response = await fetch(`${gatewayOrigin()}/v1/workflows/request`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ operation, input, workspace: selectedWorkspace ?? null }),
        });
        const value: unknown = await response.json();
        if (!response.ok) {
          const error = typeof value === "object" && value !== null && "error" in value && typeof value.error === "string" ? value.error : "Workflow request failed";
          throw new Error(error);
        }
        return value;
      },
    }, workspace);
  }
  if (isTauri) {
    return new WorkflowClient({
      async request(operation, input, selectedWorkspace) {
        const { invoke } = await import("@tauri-apps/api/core");
        return invoke<unknown>("workflow_request", { operation, input, workspace: selectedWorkspace ?? null });
      },
    }, workspace);
  }
  return null;
}
