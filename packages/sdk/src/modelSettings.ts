export type ModelCredentialChange =
  | { kind: "keep" }
  | { kind: "replace"; value: string }
  | { kind: "clear" };

export type ModelEntrySource = "shared" | "overridden" | "custom";

export interface ModelCost {
  input?: number;
  output?: number;
  cache_read?: number;
  cache_write?: number;
}

export interface ModelDefinition {
  id: string;
  name: string;
  context: number | null;
  output: number | null;
  reasoning: boolean | null;
  modalities: { input: string[]; output: string[] } | null;
  variants: Record<string, Record<string, unknown>> | null;
  toolcall?: boolean | null;
  cost?: ModelCost | null;
  options?: Record<string, unknown> | null;
  source?: ModelEntrySource;
}

export interface ModelProviderDefinition {
  id: string;
  name: string;
  npm: string;
  baseURL: string;
  headers?: Record<string, string>;
  timeout?: number;
  setCacheKey?: boolean;
  env?: string[];
  options?: Record<string, unknown>;
}

export interface ConfiguredModelProvider extends ModelProviderDefinition {
  /** App-managed API key presence; this does not claim OAuth or inference access. */
  hasCredential: boolean;
  models: ModelDefinition[];
  kind?: "custom" | "builtin";
  source?: ModelEntrySource;
}

export type ModelTestType = "connectivity" | "tools";

export interface ModelTestObservation {
  modelId: string;
  testType: ModelTestType;
  status: "passed" | "failed" | "stale";
  checkedAt: number;
  configurationFingerprint: string;
  error: string | null;
}

export interface ModelSettingsSnapshot {
  revision: string;
  applyState: "applied" | "saved" | "busy" | "failed";
  providers: ConfiguredModelProvider[];
  disabledModels: string[];
  disabledProviders: string[];
  defaultModel: string | null;
  agentModels: Record<string, string>;
  agentVariants: Record<string, string>;
  references: { kind: "default" | "agent" | "workspace" | "workflow"; id: string; model: string }[];
  modelTests: ModelTestObservation[];
  shareLocalConfig?: boolean;
  sharedSyncAt?: number | null;
  hiddenSharedProviders?: string[];
  hiddenSharedModels?: string[];
}

export type ModelSettingsChange =
  | { kind: "saveProvider"; provider: ModelProviderDefinition; credential: ModelCredentialChange }
  | { kind: "saveNativeProviderJson"; providerId: string; config: Record<string, unknown>; credential: ModelCredentialChange }
  | { kind: "saveModel"; providerId: string; model: ModelDefinition }
  | { kind: "saveModels"; providerId: string; models: ModelDefinition[] }
  | { kind: "deleteModel"; providerId: string; modelId: string }
  | { kind: "deleteProvider"; providerId: string }
  | { kind: "setDisabled"; model: string; disabled: boolean }
  | { kind: "setProviderDisabled"; providerId: string; disabled: boolean }
  | { kind: "setProviderCredential"; providerId: string; credential: ModelCredentialChange }
  | { kind: "setDefault"; model: string }
  | { kind: "setAgent"; agentId: string; model: string | null }
  | { kind: "setAgentVariant"; agentId: string; variant: string | null }
  | { kind: "setShareLocalConfig"; enabled: boolean }
  | { kind: "syncShared" }
  | { kind: "restoreSharedProvider"; providerId: string }
  | { kind: "restoreSharedModel"; providerId: string; modelId: string };

export interface SaveModelSettings {
  expectedRevision: string;
  change: ModelSettingsChange;
}

export interface DiscoverModelSettings {
  baseURL: string;
  kind: "openai" | "anthropic";
  apiKey?: string;
  /** Reuse its stored key only while the requested URL still matches. */
  providerId?: string;
}

export interface DiscoveredModelSettings {
  baseURL: string;
  models: { id: string; context: number | null }[];
}

/** Implemented by the desktop host or its authenticated gateway. */
export interface ModelSettingsTransport {
  list(): Promise<unknown>;
  save(input: SaveModelSettings): Promise<unknown>;
  discover(input: DiscoverModelSettings): Promise<unknown>;
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Invalid model settings response");
  return Object.fromEntries<unknown>(Object.entries(value));
}

function text(value: unknown): string {
  if (typeof value !== "string") throw new Error("Invalid model settings text");
  return value;
}

function nullableNumber(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error("Invalid model limit");
  return value;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Invalid model settings list");
  return value;
}

function strings(value: unknown): string[] { return list(value).map(text); }

function entrySource(value: unknown): ModelEntrySource | undefined {
  if (value === undefined) return undefined;
  if (value !== "shared" && value !== "overridden" && value !== "custom") throw new Error("Invalid model source");
  return value;
}

function nullableBoolean(value: unknown, errorMessage: string): boolean | null {
  if (value === null) return null;
  if (typeof value !== "boolean") throw new Error(errorMessage);
  return value;
}

function optionalStringRecord(value: unknown): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  const entries = object(value);
  return Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, text(v)]));
}

function optionalCost(value: unknown): ModelCost | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const raw = object(value);
  const cost: ModelCost = {};
  for (const key of ["input", "output", "cache_read", "cache_write"] as const) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== "number" || !Number.isFinite(raw[key]) || raw[key] < 0) {
        throw new Error("Invalid model cost");
      }
      cost[key] = raw[key];
    }
  }
  return cost;
}

function modelDefinition(value: unknown): ModelDefinition {
  const model = object(value);
  if (model.reasoning !== null && typeof model.reasoning !== "boolean") throw new Error("Invalid model reasoning capability");
  const modalities = model.modalities === null ? null : object(model.modalities);
  const variants = model.variants === null ? null : Object.fromEntries(Object.entries(object(model.variants)).map(([id, options]) => [id, object(options)]));
  const source = entrySource(model.source);
  const toolcall = model.toolcall === undefined ? undefined : nullableBoolean(model.toolcall, "Invalid model toolcall capability");
  const cost = optionalCost(model.cost);
  const modelOptions = model.options === undefined ? undefined : model.options === null ? null : object(model.options);
  return {
    id: text(model.id), name: text(model.name),
    context: nullableNumber(model.context), output: nullableNumber(model.output),
    reasoning: model.reasoning,
    modalities: modalities ? { input: strings(modalities.input), output: strings(modalities.output) } : null,
    variants,
    ...(toolcall !== undefined ? { toolcall } : {}),
    ...(cost !== undefined ? { cost } : {}),
    ...(modelOptions !== undefined ? { options: modelOptions } : {}),
    ...(source ? { source } : {}),
  };
}

function snapshot(value: unknown): ModelSettingsSnapshot {
  const state = object(value);
  if (state.applyState !== "applied" && state.applyState !== "saved" && state.applyState !== "busy" && state.applyState !== "failed") throw new Error("Invalid model application state");
  const providers = list(state.providers).map((entry): ConfiguredModelProvider => {
    const provider = object(entry);
    if (typeof provider.hasCredential !== "boolean") throw new Error("Invalid model credential status");
    if (provider.kind !== undefined && provider.kind !== "custom" && provider.kind !== "builtin") throw new Error("Invalid provider definition kind");
    const source = entrySource(provider.source);
    const headers = optionalStringRecord(provider.headers);
    const timeout = provider.timeout === undefined
      ? undefined
      : (() => {
          if (typeof provider.timeout !== "number" || !Number.isFinite(provider.timeout) || provider.timeout <= 0) {
            throw new Error("Invalid provider timeout");
          }
          return provider.timeout;
        })();
    if (provider.setCacheKey !== undefined && typeof provider.setCacheKey !== "boolean") {
      throw new Error("Invalid provider cache key flag");
    }
    const env = provider.env === undefined ? undefined : strings(provider.env);
    const options = provider.options === undefined ? undefined : object(provider.options);
    return {
      id: text(provider.id), name: text(provider.name), npm: text(provider.npm), baseURL: text(provider.baseURL),
      hasCredential: provider.hasCredential, models: list(provider.models).map(modelDefinition),
      ...(headers !== undefined ? { headers } : {}),
      ...(timeout !== undefined ? { timeout } : {}),
      ...(provider.setCacheKey !== undefined ? { setCacheKey: provider.setCacheKey } : {}),
      ...(env !== undefined ? { env } : {}),
      ...(options !== undefined ? { options } : {}),
      ...(provider.kind === "custom" || provider.kind === "builtin" ? { kind: provider.kind } : {}),
      ...(source ? { source } : {}),
    };
  });
  const sharedSyncAt = state.sharedSyncAt === undefined
    ? undefined
    : state.sharedSyncAt === null
      ? null
      : (() => {
          if (typeof state.sharedSyncAt !== "number" || !Number.isSafeInteger(state.sharedSyncAt) || state.sharedSyncAt < 0) {
            throw new Error("Invalid shared sync timestamp");
          }
          return state.sharedSyncAt;
        })();
  if (state.shareLocalConfig !== undefined && typeof state.shareLocalConfig !== "boolean") {
    throw new Error("Invalid shared local config flag");
  }
  return {
    revision: text(state.revision), applyState: state.applyState, providers, disabledModels: strings(state.disabledModels),
    disabledProviders: state.disabledProviders === undefined ? [] : strings(state.disabledProviders),
    defaultModel: state.defaultModel === null ? null : text(state.defaultModel),
    agentModels: Object.fromEntries(Object.entries(object(state.agentModels)).map(([id, model]) => [id, text(model)])),
    agentVariants: Object.fromEntries(Object.entries(object(state.agentVariants)).map(([id, variant]) => [id, text(variant)])),
    references: list(state.references).map((entry) => {
      const reference = object(entry);
      if (reference.kind !== "default" && reference.kind !== "agent" && reference.kind !== "workspace" && reference.kind !== "workflow") throw new Error("Invalid model reference");
      return { kind: reference.kind, id: text(reference.id), model: text(reference.model) };
    }),
    modelTests: state.modelTests === undefined ? [] : list(state.modelTests).map((entry): ModelTestObservation => {
      const observation = object(entry);
      if (observation.testType !== "connectivity" && observation.testType !== "tools") throw new Error("Invalid model test type");
      if (observation.status !== "passed" && observation.status !== "failed" && observation.status !== "stale") throw new Error("Invalid model test status");
      if (typeof observation.checkedAt !== "number" || !Number.isSafeInteger(observation.checkedAt) || observation.checkedAt <= 0) throw new Error("Invalid model test timestamp");
      const configurationFingerprint = text(observation.configurationFingerprint);
      if (!/^[a-f0-9]{64}$/i.test(configurationFingerprint)) throw new Error("Invalid model test fingerprint");
      return { modelId: text(observation.modelId), testType: observation.testType, status: observation.status, checkedAt: observation.checkedAt, configurationFingerprint, error: observation.error === null ? null : text(observation.error) };
    }),
    ...(state.shareLocalConfig !== undefined ? { shareLocalConfig: state.shareLocalConfig } : {}),
    ...(sharedSyncAt !== undefined ? { sharedSyncAt } : {}),
    ...(state.hiddenSharedProviders !== undefined ? { hiddenSharedProviders: strings(state.hiddenSharedProviders) } : {}),
    ...(state.hiddenSharedModels !== undefined ? { hiddenSharedModels: strings(state.hiddenSharedModels) } : {}),
  };
}

/** Model discovery proves catalog access, not that inference or tools will work. */
export class ModelSettingsClient {
  constructor(private readonly transport: ModelSettingsTransport) {}

  async list(): Promise<ModelSettingsSnapshot> { return snapshot(await this.transport.list()); }

  async save(input: SaveModelSettings): Promise<ModelSettingsSnapshot> { return snapshot(await this.transport.save(input)); }

  async discover(input: DiscoverModelSettings): Promise<DiscoveredModelSettings> {
    const result = object(await this.transport.discover(input));
    return {
      baseURL: text(result.baseURL),
      models: list(result.models).map((entry) => {
        const model = object(entry);
        return { id: text(model.id), context: nullableNumber(model.context) };
      }),
    };
  }
}
