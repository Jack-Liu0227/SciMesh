import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Loader2, RotateCcw, Trash2 } from "lucide-react";
import type { McpServer } from "@ai4s/sdk";
import { inputCls } from "@/components/settings/inputCls";
import { SpecialistAvatar } from "@/components/specialists/SpecialistAvatar";
import {
  ColorSwatchPicker,
  ConnectorScope,
  IconPicker,
  ModelAndEffortPicker,
  SkillScope,
  SpecialistField,
} from "@/components/specialists/SpecialistFormControls";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { cn } from "@/lib/cn";
import {
  emitModelSettingsChanged,
  enrichSelectionProviders,
  getModelSettingsClient,
  refreshModelSelectionPolicy,
} from "@/lib/modelSettings";
import { getClient, useRuntimeStore } from "@/lib/runtime";
import {
  connectorCollisions,
  connectorPrefix,
  MAX_DESCRIPTION,
  MAX_INSTRUCTIONS,
  NATIVE_AGENTS,
  specialistId,
  UTILITY_ROLES,
  type AgentRoleConfig,
} from "@/lib/specialists";
import {
  deleteSpecialist,
  getAgentRoleConfig,
  isTauri,
  resetAgentRoleConfig,
  saveAgentRoleConfig,
  saveSpecialist,
} from "@/lib/tauri";
import { toast } from "@/lib/toast";
import { isGatewayWeb } from "@/lib/webMode";

function emptyRoleConfig(): AgentRoleConfig {
  return {
    id: "",
    source: "managed",
    mode: "subagent",
    description: "",
    defaultDescription: "",
    instructions: "",
    defaultInstructions: "",
    color: null,
    icon: null,
    model: "",
    variant: "",
    skills: null,
    blockedConnectors: [],
    hasOverrides: false,
  };
}

function normalizedRole(role: AgentRoleConfig): AgentRoleConfig {
  return {
    ...role,
    description: role.description.trim(),
    instructions: role.instructions.trim(),
    color: role.color ?? null,
    icon: role.icon ?? null,
    model: role.model ?? "",
    variant: role.variant ?? "",
    skills: role.skills ? [...role.skills].sort() : null,
    blockedConnectors: [...role.blockedConnectors].sort(),
  };
}

export function SpecialistDetailPage() {
  const { specialistId: rawParam } = useParams();
  const creating = rawParam === undefined;
  const routeRoleId = rawParam ? decodeURIComponent(rawParam) : "";
  const navigate = useNavigate();
  const { t } = useTranslation(["pages", "common", "settings"]);

  const skills = useRuntimeStore((s) => s.skills);
  const agents = useRuntimeStore((s) => s.agents);
  const providers = useRuntimeStore((s) => s.providers);
  const defaultModel = useRuntimeStore((s) => s.defaultModel);
  const status = useRuntimeStore((s) => s.status);
  const switching = useRuntimeStore((s) => s.switching);
  const loadCatalog = useRuntimeStore((s) => s.loadCatalog);
  const reloadRuntimeConfig = useRuntimeStore((s) => s.reloadRuntimeConfig);

  const connected = status === "ready" || switching;
  const canEditFullRole = isTauri && !isGatewayWeb;
  const modelSettingsClient = useMemo(() => getModelSettingsClient(), []);
  const selectionProviders = useMemo(
    () => enrichSelectionProviders(providers, providers),
    [providers],
  );

  const [loading, setLoading] = useState(!creating);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [initial, setInitial] = useState<AgentRoleConfig | null>(() =>
    creating ? emptyRoleConfig() : null,
  );
  const [connectors, setConnectors] = useState<McpServer[] | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState<string | null>(null);
  const [icon, setIcon] = useState<string | null>(null);
  const [instructions, setInstructions] = useState("");
  const [skillScope, setSkillScope] = useState<string[] | null>(null);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [variant, setVariant] = useState("");

  const [busy, setBusy] = useState<"save" | "delete" | "reset" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"delete" | "discard" | "reset" | null>(null);
  const [touched, setTouched] = useState(false);

  const applyLoaded = useCallback((loaded: AgentRoleConfig) => {
    setInitial(loaded);
    setName(loaded.id);
    setDescription(loaded.description);
    setColor(loaded.color);
    setIcon(loaded.icon);
    setInstructions(loaded.instructions);
    setSkillScope(loaded.skills);
    setBlocked(loaded.blockedConnectors);
    setModel(loaded.model);
    setVariant(loaded.variant);
  }, []);

  useEffect(() => {
    if (connected) void loadCatalog();
  }, [connected, loadCatalog]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const mcp = await getClient()
        ?.listMcpServers()
        .catch(() => null);
      if (active) setConnectors(mcp ?? []);
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadRole = useCallback(async () => {
    if (creating) {
      applyLoaded(emptyRoleConfig());
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      if (canEditFullRole) {
        const cfg = await getAgentRoleConfig(routeRoleId);
        if (!cfg) throw new Error(`Role "${routeRoleId}" could not be loaded`);
        applyLoaded(cfg);
      } else {
        const runtimeAgent = agents.find((a) => a.name === routeRoleId);
        const isUtility = (UTILITY_ROLES as readonly string[]).includes(routeRoleId);
        const snap = modelSettingsClient ? await modelSettingsClient.list().catch(() => null) : null;
        applyLoaded({
          id: routeRoleId,
          source: isUtility ? "utility" : "runtime",
          mode: isUtility ? "utility" : (runtimeAgent?.mode ?? "subagent"),
          description: runtimeAgent?.description ?? "",
          defaultDescription: runtimeAgent?.description ?? "",
          instructions: "",
          defaultInstructions: "",
          color: null,
          icon: null,
          model: snap?.agentModels[routeRoleId] ?? "",
          variant: snap?.agentVariants[routeRoleId] ?? "",
          skills: null,
          blockedConnectors: [],
          hasOverrides: Boolean(snap?.agentModels[routeRoleId] || snap?.agentVariants[routeRoleId]),
        });
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [agents, applyLoaded, canEditFullRole, creating, modelSettingsClient, routeRoleId]);

  useEffect(() => {
    void loadRole();
  }, [loadRole]);

  const takenIds = useMemo(() => agents.map((a) => a.name), [agents]);
  const id = creating ? specialistId(name) : (initial?.id ?? routeRoleId);
  const idProblem = !creating
    ? null
    : !name.trim()
      ? "required"
      : !id
        ? "empty"
        : NATIVE_AGENTS.includes(id) || takenIds.includes(id)
          ? "taken"
          : null;

  const isManaged = creating || initial?.source === "managed";
  const descriptionRequired = isManaged;
  const descriptionMissing = descriptionRequired && !description.trim();

  const connectorPrefixes = useMemo(
    () => (connectors ?? []).map((c) => connectorPrefix(c.name)),
    [connectors],
  );
  const collisions = connectorCollisions(
    blocked,
    connectorPrefixes.filter((p) => !blocked.includes(p)),
  );

  const draft: AgentRoleConfig = {
    ...(initial ?? emptyRoleConfig()),
    id,
    description: description.trim(),
    color,
    icon,
    instructions: instructions.trim(),
    skills: skillScope,
    blockedConnectors: connectors ? blocked.filter((p) => connectorPrefixes.includes(p)) : blocked,
    model,
    variant,
  };

  const dirty = creating
    ? Boolean(
        name.trim() ||
          description.trim() ||
          instructions.trim() ||
          color ||
          icon ||
          skillScope ||
          blocked.length ||
          model ||
          variant,
      )
    : initial !== null &&
      JSON.stringify(normalizedRole(draft)) !== JSON.stringify(normalizedRole(initial));

  const canSave =
    !loading &&
    !idProblem &&
    !descriptionMissing &&
    collisions.length === 0 &&
    (creating || dirty) &&
    (canEditFullRole || Boolean(modelSettingsClient));

  const requestBack = () => {
    if (busy) return;
    if (dirty) setConfirm("discard");
    else navigate("/skills");
  };

  const onSave = async () => {
    setTouched(true);
    if (!canSave) return;
    setBusy("save");
    setError(null);
    try {
      await reloadRuntimeConfig(async () => {
        if (creating) {
          await saveSpecialist(
            {
              id,
              description: draft.description,
              color: draft.color,
              icon: draft.icon,
              instructions: draft.instructions,
              skills: draft.skills,
              blockedConnectors: draft.blockedConnectors,
              model: draft.model,
              variant: draft.variant,
            },
            true,
          );
        } else if (canEditFullRole) {
          await saveAgentRoleConfig(draft);
        } else if (modelSettingsClient) {
          const snap1 = await modelSettingsClient.list();
          const afterModel = await modelSettingsClient.save({
            expectedRevision: snap1.revision,
            change: { kind: "setAgent", agentId: id, model: draft.model || null },
          });
          if (draft.variant || afterModel.agentVariants[id]) {
            await modelSettingsClient.save({
              expectedRevision: afterModel.revision,
              change: { kind: "setAgentVariant", agentId: id, variant: draft.variant || null },
            });
          }
        }
      });
      await refreshModelSelectionPolicy();
      emitModelSettingsChanged();
      if (creating) {
        toast.success(t("skills.specialists.created", { id }));
        navigate(`/skills/specialists/${encodeURIComponent(id)}`, { replace: true });
      } else {
        toast.success(t("skills.specialists.saved", { id }));
        await loadRole();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const onDelete = async () => {
    if (!initial || isManaged === false) return;
    setConfirm(null);
    setBusy("delete");
    setError(null);
    try {
      await reloadRuntimeConfig(() => deleteSpecialist(initial.id));
      await refreshModelSelectionPolicy();
      emitModelSettingsChanged();
      toast.success(t("skills.specialists.deleted", { id: initial.id }));
      navigate("/skills");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  const onReset = async () => {
    if (!initial || isManaged) return;
    setConfirm(null);
    setBusy("reset");
    setError(null);
    try {
      await reloadRuntimeConfig(() => resetAgentRoleConfig(initial.id));
      await refreshModelSelectionPolicy();
      emitModelSettingsChanged();
      toast.success(t("skills.specialists.resetSuccess", { id: initial.id }));
      await loadRole();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const displayName = id || name.trim() || t("skills.specialists.untitled");
  const sourceLabel = (() => {
    if (creating) return t("skills.specialists.kind");
    const src = initial?.source;
    if (src === "managed") return t("skills.specialists.sourceManaged");
    if (src === "bundled") return t("skills.specialists.sourceBundled");
    if (src === "workspace") return t("skills.specialists.sourceWorkspace");
    if (src === "utility") return t("skills.specialists.sourceUtility");
    return t("skills.specialists.sourceBuiltin");
  })();

  const modeLabel = initial?.mode
    ? initial.mode === "primary"
      ? t("skills.agentsSection.agentMode.primary")
      : initial.mode === "subagent"
        ? t("skills.agentsSection.agentMode.subagent")
        : initial.mode === "utility"
          ? t("skills.specialists.modeUtility")
          : initial.mode
    : null;

  const instructionsModified =
    !creating &&
    initial !== null &&
    initial.source !== "managed" &&
    instructions.trim() !== initial.defaultInstructions.trim();

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-10 sm:py-10">
        <div className="mb-5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={requestBack}
            disabled={busy !== null}
            className="inline-flex items-center gap-1.5 rounded-input px-2.5 py-1.5 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-40"
          >
            <ArrowLeft size={14} />
            {t("skills.specialists.backToSkills")}
          </button>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-12 text-[14px] text-muted">
            <Loader2 size={16} className="animate-spin" />
            {t("skills.specialists.loadingRole")}
          </div>
        ) : loadError ? (
          <div className="rounded-card border border-border bg-surface p-6">
            <p role="alert" className="text-[14px] text-error">
              {loadError}
            </p>
          </div>
        ) : (
          <>
            {/* ---- Header ---- */}
            <header className="flex flex-wrap items-start gap-4 border-b border-faint pb-6">
              <SpecialistAvatar id={displayName} color={color} icon={icon} large />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate font-serif text-2xl text-text">
                    {creating ? t("skills.specialists.newTitle") : displayName}
                  </h1>
                  <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">
                    {sourceLabel}
                  </span>
                  {modeLabel && (
                    <span className="rounded-md border border-border px-2 py-0.5 text-[11px] text-muted">
                      {modeLabel}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">
                  {creating
                    ? t("skills.specialists.emptyBody")
                    : initial?.defaultDescription || description || t("skills.specialists.roleConfigSubtitle")}
                </p>
              </div>
            </header>

            {!canEditFullRole && (
              <p className="mt-5 rounded-card border border-border bg-surface-2/40 px-4 py-3 text-[12.5px] text-muted">
                {t("skills.specialists.webReadOnlyHint")}
              </p>
            )}

            {/* ---- Section 1: Model & Reasoning Effort ---- */}
            <section className="mt-6 rounded-card border border-border bg-surface p-5">
              <h2 className="text-[14px] font-semibold text-text">
                {t("skills.specialists.modelAndEffortTitle")}
              </h2>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
                {t("skills.specialists.modelAndEffortHint")}
              </p>
              <ModelAndEffortPicker
                providers={selectionProviders}
                defaultModel={defaultModel}
                model={model}
                variant={variant}
                onModelChange={setModel}
                onVariantChange={setVariant}
                disabled={busy !== null || (!canEditFullRole && !modelSettingsClient)}
              />
            </section>

            {/* ---- Section 2: Role Identity & Function ---- */}
            <section className="mt-6 rounded-card border border-border bg-surface p-5">
              <h2 className="text-[14px] font-semibold text-text">
                {t("skills.specialists.roleFunctionTitle")}
              </h2>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
                {t("skills.specialists.roleFunctionHint")}
              </p>

              {creating && (
                <div className="mt-4">
                  <label htmlFor="specialist-name" className="text-[13px] font-medium text-text">
                    {t("skills.specialists.name")}
                  </label>
                  <input
                    id="specialist-name"
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("skills.specialists.namePlaceholder")}
                    aria-invalid={touched && idProblem !== null}
                    className={inputCls("mt-1.5 w-full")}
                  />
                  <p
                    className={cn(
                      "mt-1.5 text-[12px]",
                      idProblem === "taken" || idProblem === "empty" || (touched && idProblem === "required")
                        ? "text-error"
                        : "text-muted",
                    )}
                  >
                    {idProblem === "taken"
                      ? t("skills.specialists.idTaken", { id })
                      : idProblem === "empty"
                        ? t("skills.specialists.idEmpty")
                        : idProblem === "required"
                          ? t("skills.specialists.idHint")
                          : t("skills.specialists.idPreview", { id })}
                  </p>
                </div>
              )}

              {canEditFullRole && (
                <>
                  <ColorSwatchPicker color={color} onChange={setColor} />
                  {isManaged && (
                    <IconPicker
                      displayName={displayName}
                      icon={icon}
                      color={color}
                      onChange={setIcon}
                    />
                  )}
                </>
              )}

              <SpecialistField
                label={t("skills.specialists.whenToUse")}
                htmlFor="specialist-description"
                hint={t("skills.specialists.whenToUseHint")}
              >
                <textarea
                  id="specialist-description"
                  disabled={!canEditFullRole || busy !== null}
                  value={description}
                  onChange={(e) => setDescription(e.target.value.slice(0, MAX_DESCRIPTION))}
                  placeholder={t("skills.specialists.whenToUsePlaceholder")}
                  aria-invalid={touched && descriptionMissing}
                  rows={3}
                  className={inputCls("h-auto w-full resize-y py-2 leading-relaxed disabled:opacity-60")}
                />
                {touched && descriptionMissing && (
                  <p className="mt-1.5 text-[12px] text-error">{t("skills.specialists.whenToUseRequired")}</p>
                )}
              </SpecialistField>

              <SpecialistField
                label={t("skills.specialists.instructions")}
                htmlFor="specialist-instructions"
                hint={t("skills.specialists.instructionsHint")}
                aside={
                  <span className="flex items-center gap-2">
                    {instructionsModified && (
                      <span className="rounded bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                        {t("skills.specialists.overriddenBadge")}
                      </span>
                    )}
                    <span className="tabular-nums">{instructions.length.toLocaleString()}</span>
                  </span>
                }
              >
                <textarea
                  id="specialist-instructions"
                  disabled={!canEditFullRole || busy !== null}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value.slice(0, MAX_INSTRUCTIONS))}
                  placeholder={t("skills.specialists.instructionsPlaceholder")}
                  rows={10}
                  className={inputCls("h-auto w-full resize-y py-2 font-mono text-[12.5px] leading-relaxed disabled:opacity-60")}
                />
              </SpecialistField>
            </section>

            {/* ---- Section 3: Capabilities ---- */}
            {canEditFullRole && initial?.source !== "utility" && (
              <section className="mt-6 rounded-card border border-border bg-surface p-5">
                <h2 className="text-[14px] font-semibold text-text">
                  {t("skills.specialists.capabilities")}
                </h2>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
                  {t("skills.specialists.capabilitiesHint")}
                </p>

                <SkillScope
                  skills={skills}
                  scope={skillScope}
                  onChange={setSkillScope}
                  disabled={busy !== null}
                />

                <ConnectorScope
                  connectors={connectors}
                  blocked={blocked}
                  onChange={setBlocked}
                  disabled={busy !== null}
                />
              </section>
            )}

            {/* ---- Footer Action Bar ---- */}
            <footer className="mt-6 rounded-card border border-border bg-surface px-5 py-4">
              {error && (
                <p className="mb-3 text-[12.5px] text-error" role="alert">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {!creating && isManaged && canEditFullRole && (
                  <button
                    type="button"
                    onClick={() => setConfirm("delete")}
                    disabled={busy !== null}
                    className="inline-flex items-center gap-1.5 rounded-input px-3 py-1.5 text-[13px] text-error hover:bg-error/10 disabled:opacity-40"
                  >
                    {busy === "delete" ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                    {busy === "delete" ? t("skills.specialists.deleting") : t("skills.specialists.delete")}
                  </button>
                )}
                {!creating && !isManaged && canEditFullRole && (initial?.hasOverrides || dirty) && (
                  <button
                    type="button"
                    onClick={() => setConfirm("reset")}
                    disabled={busy !== null}
                    className="inline-flex items-center gap-1.5 rounded-input border border-border px-3 py-1.5 text-[13px] text-text hover:bg-surface-2 disabled:opacity-40"
                  >
                    {busy === "reset" ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                    {t("skills.specialists.resetDefault")}
                  </button>
                )}
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={requestBack}
                  disabled={busy !== null}
                  className="rounded-input px-3 py-1.5 text-[13px] text-muted hover:bg-surface-2 hover:text-text disabled:opacity-40"
                >
                  {t("common:actions.cancel", "Cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => void onSave()}
                  disabled={
                    busy !== null ||
                    (touched && !canSave) ||
                    (!creating && !dirty) ||
                    idProblem === "taken" ||
                    idProblem === "empty" ||
                    collisions.length > 0 ||
                    (!canEditFullRole && !modelSettingsClient)
                  }
                  className="inline-flex items-center gap-1.5 rounded-input bg-text px-4 py-1.5 text-[13px] font-medium text-bg hover:opacity-90 disabled:opacity-40"
                >
                  {busy === "save" && <Loader2 size={13} className="animate-spin" />}
                  {busy === "save"
                    ? t("skills.specialists.saving")
                    : creating
                      ? t("skills.specialists.create")
                      : t("skills.specialists.save")}
                </button>
              </div>
            </footer>
          </>
        )}
      </div>

      {confirm === "delete" && initial && (
        <ConfirmDialog
          title={t("skills.specialists.deleteTitle", { id: initial.id })}
          body={t("skills.specialists.deleteBody")}
          confirmLabel={t("skills.specialists.delete")}
          onConfirm={() => void onDelete()}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === "reset" && initial && (
        <ConfirmDialog
          title={t("skills.specialists.resetTitle", { id: initial.id })}
          body={t("skills.specialists.resetBody")}
          confirmLabel={t("skills.specialists.resetDefault")}
          onConfirm={() => void onReset()}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === "discard" && (
        <ConfirmDialog
          title={t("skills.specialists.discardTitle")}
          body={t("skills.specialists.discardBody")}
          confirmLabel={t("skills.specialists.discard")}
          onConfirm={() => navigate("/skills")}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
