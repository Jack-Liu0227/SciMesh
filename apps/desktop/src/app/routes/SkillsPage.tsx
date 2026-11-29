import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Bot, Check, ChevronDown, ChevronRight, Plus, Puzzle, Search, X } from "lucide-react";
import { useRuntimeStore } from "@/lib/runtime";
import {
  getModelSettingsClient,
  MODEL_SETTINGS_CHANGED,
  refreshModelSelectionPolicy,
  testConfiguredModel,
} from "@/lib/modelSettings";
import { cn } from "@/lib/cn";
import { isGatewayWeb } from "@/lib/webMode";
import { getAgentModels, getAgentVariants, isTauri, listSpecialists } from "@/lib/tauri";
import { labelVariant, UTILITY_ROLES, type Specialist } from "@/lib/specialists";
import { ModelConfigurationCard } from "@/components/settings/ModelConfigurationCard";
import { SpecialistAvatar } from "@/components/specialists/SpecialistAvatar";
import { EntryDetail, type EntryDetailTarget } from "@/components/skills/EntryDetail";

/** Skill cards shown before "Show all": three rows of the grid. */
const SKILLS_FOLDED = 9;
const SKILL_FILTERS: readonly SkillFilter[] = ["all", "builtin", "project", "user"];

/**
 * What this workbench can do, and what it runs on.
 *
 * A title with one short line under it, then each kind as a grid of compact
 * cards — name, where it came from, two lines of description — that open the
 * whole thing. Specialists come first: they are the one thing here the user
 * makes. Skills fold to three rows, because a few dozen of them as full-width
 * rows pushed everything else off the bottom of the page. The toolchain sits
 * last — a fact to glance at, not the reason anyone comes here.
 */
export function SkillsPage() {
  const { t } = useTranslation(["pages", "common", "settings"]);
  const navigate = useNavigate();
  // Individual selectors, not a bare `useRuntimeStore()`: the latter re-renders
  // this page on every unrelated store mutation, including the SSE fold storm of
  // an active session (#34).
  const skills = useRuntimeStore((s) => s.skills);
  const workspace = useRuntimeStore((s) => s.workspace);
  const agents = useRuntimeStore((s) => s.agents);
  const tools = useRuntimeStore((s) => s.tools);
  const status = useRuntimeStore((s) => s.status);
  const switching = useRuntimeStore((s) => s.switching);
  const providers = useRuntimeStore((s) => s.providers);
  const loadCatalog = useRuntimeStore((s) => s.loadCatalog);
  const detectTools = useRuntimeStore((s) => s.detectTools);
  // A config reload (saving or deleting a specialist) restarts the runtime;
  // the page keeps showing what it had rather than blinking to "disconnected".
  const connected = status === "ready" || switching;

  const [query, setQuery] = useState("");
  const [installing, setInstalling] = useState(false);
  // Editing is desktop-only; the runtime's subagent catalog is shared by all clients.
  const canEditSpecialists = isTauri && !isGatewayWeb;
  const [specialists, setSpecialists] = useState<Specialist[]>([]);
  const [agentModels, setAgentModels] = useState<Record<string, string>>({});
  const [agentVariants, setAgentVariants] = useState<Record<string, string>>({});
  const [viewing, setViewing] = useState<EntryDetailTarget | null>(null);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [providersOpen, setProvidersOpen] = useState(false);
  const [modelRevision, setModelRevision] = useState(0);
  const [skillFilter, setSkillFilter] = useState<SkillFilter>("all");
  const reloadRuntimeConfig = useRuntimeStore((s) => s.reloadRuntimeConfig);
  const modelSettingsClient = useMemo(() => getModelSettingsClient(), []);

  useEffect(() => {
    if (connected) void loadCatalog();
    void detectTools();
  }, [connected, loadCatalog, detectTools]);

  const refreshSpecialists = async () => {
    if (!canEditSpecialists) return;
    setSpecialists(await listSpecialists().catch(() => []));
  };
  const refreshAgentAssignments = async () => {
    try {
      if (modelSettingsClient) {
        const state = await modelSettingsClient.list();
        setAgentModels(state.agentModels);
        setAgentVariants(state.agentVariants);
      } else if (isTauri) {
        const [models, variants] = await Promise.all([
          getAgentModels().catch(() => ({})),
          getAgentVariants().catch(() => ({})),
        ]);
        setAgentModels(models);
        setAgentVariants(variants);
      }
    } catch {
      /* best-effort badge metadata */
    }
  };
  useEffect(() => {
    void refreshSpecialists();
    void refreshAgentAssignments();
    const onExternalChange = () => {
      void refreshSpecialists();
      void refreshAgentAssignments();
    };
    window.addEventListener(MODEL_SETTINGS_CHANGED, onExternalChange);
    return () => window.removeEventListener(MODEL_SETTINGS_CHANGED, onExternalChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openRolePage = (id: string) => {
    navigate(`/skills/specialists/${encodeURIComponent(id)}`);
  };

  const openNewSpecialist = () => {
    navigate("/skills/specialists/new");
  };

  const entries = useMemo<Entry[]>(() => {
    const all: Entry[] = [
      ...skills.map((s) => ({
        kind: "skill" as const,
        name: s.name,
        description: s.description,
        tag: sourceOf(s.location, workspace),
        location: s.location,
      })),
      ...agents.map((a) => ({
        kind: "agent" as const,
        name: a.name,
        description: a.description,
        // The RAW mode: an SDK that grows a new one must still show it rather
        // than show nothing. `agentModeLabel` translates the ones we know.
        tag: a.mode,
      })),
    ];
    const needle = query.trim().toLowerCase();
    return all
      .filter(
        (e) =>
          !needle ||
          e.name.toLowerCase().includes(needle) ||
          (e.description ?? "").toLowerCase().includes(needle),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [skills, agents, query, workspace]);
  const needle = query.trim().toLowerCase();
  const matchingSkills = entries.filter((e) => e.kind === "skill");
  const skillRows = matchingSkills.filter((e) => skillFilter === "all" || e.tag === skillFilter);
  const specialistIds = useMemo(() => new Set(specialists.map((s) => s.id)), [specialists]);
  // Managed, bundled and workspace subagents belong in the same section.
  const runtimeSpecialistRows = entries.filter(
    (e) => e.kind === "agent" && e.tag === "subagent" && !specialistIds.has(e.name),
  );
  const specialistCount = specialists.length + agents.filter(
    (a) => a.mode === "subagent" && !specialistIds.has(a.name),
  ).length;
  const agentRows = useMemo(() => {
    const base = entries.filter(
      (e) => e.kind === "agent" && e.tag !== "subagent" && !specialistIds.has(e.name),
    );
    if (agents.length === 0) return base;
    const known = new Set(agents.map((a) => a.name));
    const utilities: Entry[] = UTILITY_ROLES.filter((name) => !known.has(name) && !specialistIds.has(name))
      .map((name) => ({
        kind: "agent" as const,
        name,
        description: t(`settings:agentModels.about.${name}`),
        tag: "utility",
      }))
      .filter(
        (e) =>
          !needle ||
          e.name.toLowerCase().includes(needle) ||
          e.description.toLowerCase().includes(needle),
      );
    return [...base, ...utilities].sort((a, b) => a.name.localeCompare(b.name));
  }, [agents, entries, needle, specialistIds, t]);
  const specialistRows = specialists.filter(
    (s) => !needle || s.id.includes(needle) || s.description.toLowerCase().includes(needle),
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-10 sm:py-10">
        <header className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
            <h1 className="font-serif text-2xl text-text">{t("skills.title")}</h1>
            <p className="mt-1 text-[14px] text-muted">{t("skills.subtitle")}</p>
          </div>
          {connected && (
            <label className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
              <Search
                size={14}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("skills.search")}
                aria-label={t("skills.search")}
                className="h-9 w-full rounded-input border border-border bg-surface pl-8 pr-2 text-[13px] text-text outline-none placeholder:text-muted focus:border-accent/50"
              />
            </label>
          )}
          <InstallSkill installing={installing} setInstalling={setInstalling} connected={connected} />
        </header>

        {!connected ? (
          <p className="mt-10 text-[14px] text-muted">{t("skills.disconnected")}</p>
        ) : entries.length === 0 && specialistRows.length === 0 && skills.length === 0 && (needle || !canEditSpecialists) ? (
          <p className="mt-10 text-[14px] text-muted">
            {query ? t("skills.noMatch", { query }) : t("skills.skillsListSection.empty")}
          </p>
        ) : (
          <>
            {(runtimeSpecialistRows.length > 0 || (canEditSpecialists && (specialistRows.length > 0 || !needle))) && (
              <Section
                title={t("skills.specialists.heading")}
                count={specialistCount || undefined}
                hint={t("skills.specialists.hint")}
                action={
                  canEditSpecialists && (
                    <button
                      onClick={openNewSpecialist}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-input border border-border px-2.5 text-[13px] text-text hover:bg-surface-2"
                    >
                      <Plus size={13} strokeWidth={1.5} />
                      {t("skills.specialists.new")}
                    </button>
                  )
                }
              >
                {specialistCount === 0 && canEditSpecialists ? (
                  <button
                    onClick={openNewSpecialist}
                    className="w-full rounded-card border border-dashed border-border px-5 py-5 text-left hover:bg-surface-2/60"
                  >
                    <p className="text-[14px] text-text">{t("skills.specialists.emptyTitle")}</p>
                    <p className="mt-1 text-[13px] leading-relaxed text-muted">
                      {t("skills.specialists.emptyBody")}
                    </p>
                  </button>
                ) : (
                  <Grid>
                    {specialistRows.map((s) => (
                      <SpecialistCard
                        key={s.id}
                        specialist={s}
                        model={agentModels[s.id] ?? s.model}
                        variant={agentVariants[s.id] ?? s.variant}
                        onOpen={() => openRolePage(s.id)}
                      />
                    ))}
                    {runtimeSpecialistRows.map((entry) => (
                      <EntryCard
                        key={`agent:${entry.name}`}
                        entry={entry}
                        model={agentModels[entry.name]}
                        variant={agentVariants[entry.name]}
                        onOpen={() => openRolePage(entry.name)}
                      />
                    ))}
                  </Grid>
                )}
              </Section>
            )}
            {modelSettingsClient && (
              <section className="mt-10 border-t border-faint pt-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">
                      {t("skills.specialists.providersManageTitle")}
                    </h2>
                    <p className="mt-1 text-[13px] leading-relaxed text-muted">
                      {t("skills.specialists.providersManageHint")}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={providersOpen}
                    onClick={() => setProvidersOpen((open) => !open)}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-input border border-border px-2.5 text-[13px] text-text hover:bg-surface-2"
                  >
                    {providersOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    {providersOpen ? t("common:actions.collapse", "Collapse") : t("skills.specialists.providersManageAction")}
                  </button>
                </div>
                {providersOpen && modelSettingsClient && (
                  <div className="mt-5">
                    <ModelConfigurationCard
                      client={modelSettingsClient}
                      catalog={providers}
                      revisionKey={modelRevision}
                      onChanged={async () => {
                        await refreshModelSelectionPolicy();
                        setModelRevision((current) => current + 1);
                        await reloadRuntimeConfig(async () => {});
                      }}
                      onTest={testConfiguredModel}
                    />
                  </div>
                )}
              </section>
            )}
            {skills.length > 0 && (
              <Section title={t("skills.skillsListSection.heading")} count={skillRows.length}>
                <div
                  role="group"
                  aria-label={t("skills.skillsListSection.filterLabel")}
                  className="mb-4 flex flex-wrap gap-1.5"
                >
                  {SKILL_FILTERS.map((filter) => (
                    <button
                      key={filter}
                      type="button"
                      aria-pressed={skillFilter === filter}
                      onClick={() => { setSkillFilter(filter); setSkillsOpen(false); }}
                      className={cn(
                        "inline-flex min-h-9 items-center gap-2 rounded-input border px-3 py-1.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                        skillFilter === filter
                          ? "border-border bg-surface-2 text-text"
                          : "border-transparent text-muted hover:bg-surface-2/60 hover:text-text",
                      )}
                    >
                      {filter === "all" ? t("skills.skillsListSection.filterAll") : sourceLabel(filter, t)}
                      <span className="text-[11px] tabular-nums text-muted">
                        {filter === "all" ? matchingSkills.length : matchingSkills.filter((e) => e.tag === filter).length}
                      </span>
                    </button>
                  ))}
                </div>
                {skillRows.length > 0 ? (
                  <Grid>
                    {(skillsOpen || needle ? skillRows : skillRows.slice(0, SKILLS_FOLDED)).map((entry) => (
                      <EntryCard key={`skill:${entry.name}`} entry={entry} onOpen={setViewing} />
                    ))}
                  </Grid>
                ) : (
                  <div role="status" className="rounded-card border border-dashed border-border px-5 py-6 text-center">
                    <p className="text-[14px] text-muted">{t("skills.skillsListSection.noMatch")}</p>
                    <button
                      type="button"
                      onClick={() => { setSkillFilter("all"); setQuery(""); setSkillsOpen(false); }}
                      className="mt-2 rounded-input px-3 py-1.5 text-[13px] text-text hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                    >
                      {t("skills.skillsListSection.clearFilters")}
                    </button>
                  </div>
                )}
                {!needle && skillRows.length > SKILLS_FOLDED && (
                  <button
                    onClick={() => setSkillsOpen((v) => !v)}
                    aria-expanded={skillsOpen}
                    className="mt-2 rounded-input px-2 py-1 text-[13px] text-muted hover:bg-surface-2 hover:text-text"
                  >
                    {skillsOpen ? t("skills.showFewer") : t("skills.showAll", { count: skillRows.length })}
                  </button>
                )}
              </Section>
            )}
            {agentRows.length > 0 && (
              <Section title={t("skills.agentsSection.heading")} count={agentRows.length}>
                <Grid>
                  {agentRows.map((entry) => (
                    <EntryCard
                      key={`agent:${entry.name}`}
                      entry={entry}
                      model={agentModels[entry.name]}
                      variant={agentVariants[entry.name]}
                      onOpen={() => openRolePage(entry.name)}
                    />
                  ))}
                </Grid>
              </Section>
            )}
          </>
        )}

        {/* The toolchain, last: which runtimes the agent's shell will find. */}
        {!isGatewayWeb && (
          <Section title={t("skills.environment.sectionTitle")}>
            {tools.length === 0 ? (
              <p className="text-[14px] text-muted">{t("skills.environment.detectionUnavailable")}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {tools.map((tool) => (
                    <span
                      key={tool.name}
                      title={
                        tool.found
                          ? (tool.version ?? t("skills.environment.found"))
                          : t("skills.environment.notFound")
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px]",
                        tool.found
                          ? "border-border bg-surface text-text"
                          : "border-dashed border-border bg-transparent text-muted",
                      )}
                    >
                      {tool.found ? (
                        <Check size={12} className="shrink-0 text-ok" />
                      ) : (
                        <X size={12} className="shrink-0 text-muted" />
                      )}
                      {tool.name}
                      {tool.found ? (
                        tool.version && (
                          <span className="font-mono text-[12px] text-muted">
                            {shortVersion(tool.version)}
                          </span>
                        )
                      ) : (
                        // Said, not implied: whether the machine has R is not
                        // something to make the reader hover for.
                        <span>{t("skills.environment.notFound")}</span>
                      )}
                      {tool.managed && (
                        <span className="rounded bg-surface-2 px-1 text-[11px] text-muted">
                          {t("skills.environment.appManaged")}
                        </span>
                      )}
                    </span>
                  ))}
                </div>
                <p className="mt-3 text-[13px] leading-relaxed text-muted">{t("skills.environment.note")}</p>
              </>
            )}
          </Section>
        )}
      </div>

      {viewing && <EntryDetail entry={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

/** Cards in as many columns as fit: three at full width, one on a phone. */
function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}

const cardCls =
  "flex min-w-0 items-start gap-3 rounded-card border border-border bg-surface px-3.5 py-3 text-left transition-colors hover:bg-surface-2/50";

function roleSummaryBadge(model?: string, variant?: string): string | null {
  if (!model && !variant) return null;
  const shortModel = model ? (model.includes("/") ? model.slice(model.indexOf("/") + 1) : model) : null;
  const parts = [shortModel, variant ? labelVariant(variant) : null].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** One specialist; the card opens its configuration page. */
function SpecialistCard({
  specialist,
  model,
  variant,
  onOpen,
}: {
  specialist: Specialist;
  model?: string;
  variant?: string;
  onOpen: () => void;
}) {
  const badge = roleSummaryBadge(model, variant);
  return (
    <button onClick={onOpen} className={cardCls}>
      <SpecialistAvatar id={specialist.id} color={specialist.color} icon={specialist.icon} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-[14px] text-text">{specialist.id}</h3>
          {badge && (
            <span className="max-w-[9rem] shrink-0 truncate rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[10.5px] text-muted">
              {badge}
            </span>
          )}
        </div>
        <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-muted">{specialist.description}</p>
      </div>
    </button>
  );
}

interface Entry {
  kind: "skill" | "agent";
  name: string;
  description: string;
  tag?: string;
  location?: string;
}

function Section({
  title,
  count,
  hint,
  action,
  children,
}: {
  title: string;
  count?: number;
  hint?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-10">
      <div className="mb-3 flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-baseline gap-2 text-[15px] font-medium text-text">
            {title}
            {count !== undefined && <span className="font-normal text-muted">{count}</span>}
          </h2>
          {hint && <p className="mt-0.5 text-[13px] text-muted">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** One capability: name, where it came from, two lines of description — the
 *  card opens the rest (for a skill, its SKILL.md). */
function EntryCard({
  entry,
  model,
  variant,
  onOpen,
}: {
  entry: Entry;
  model?: string;
  variant?: string;
  onOpen: (target: EntryDetailTarget) => void;
}) {
  const { t } = useTranslation("pages");
  const label = entry.kind === "agent" ? agentModeLabel(entry.tag, t) : sourceLabel(entry.tag, t);
  const Icon = entry.kind === "agent" ? Bot : Puzzle;
  const roleBadge = entry.kind === "agent" ? roleSummaryBadge(model, variant) : null;
  return (
    <button
      onClick={() =>
        onOpen({
          kind: entry.kind,
          name: entry.name,
          description: entry.description,
          location: entry.location,
          label,
        })
      }
      className={cardCls}
    >
      <Icon size={15} strokeWidth={1.5} className="mt-0.5 shrink-0 text-muted" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-[14px] text-text">{entry.name}</h3>
          {label && (
            <span className="shrink-0 whitespace-nowrap rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] text-muted">
              {label}
            </span>
          )}
        </div>
        {/* Two lines reserved even when shorter, so the grid's rows line up. */}
        <p className="mt-0.5 line-clamp-2 min-h-[2lh] text-[12.5px] leading-snug text-muted">
          {entry.description}
        </p>
        {roleBadge && (
          <p className="mt-1 truncate font-mono text-[10.5px] text-muted">{roleBadge}</p>
        )}
      </div>
    </button>
  );
}

/**
 * Installing a skill, behind a button.
 *
 * It is the rarest thing done on this page and it used to own the top of it —
 * a permanent three-row textarea plus a two-line explanation, above the list
 * that is the reason anyone comes here.
 */
function InstallSkill({
  connected,
  installing,
  setInstalling,
}: {
  connected: boolean;
  installing: boolean;
  setInstalling: (value: boolean) => void;
}) {
  const { t } = useTranslation("pages");
  const navigate = useNavigate();
  const installSkill = useRuntimeStore((s) => s.installSkill);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");

  const onInstall = async () => {
    if (!text.trim()) return;
    setInstalling(true);
    const result = await installSkill(text.trim());
    setInstalling(false);
    if (!result) return; // failed — the store surfaced the reason
    setText("");
    setOpen(false);
    // A pasted SKILL.md is already installed (the store toasts it); anything
    // else runs in an agent session worth watching.
    if (result.kind === "session") navigate(`/live/${result.id}`);
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        disabled={!connected}
        title={connected ? undefined : t("skills.install.hintDisconnected")}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-input bg-text px-3 text-[13px] font-medium text-bg hover:opacity-90 disabled:opacity-40"
      >
        <Plus size={13} strokeWidth={1.5} />
        {t("skills.install.cta")}
      </button>
    );
  }

  return (
    <div className="w-full rounded-card bg-surface-2 p-3">
      <textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("skills.install.placeholder")}
        aria-label={t("skills.install.cta")}
        rows={3}
        className="w-full resize-y rounded-input border border-border bg-surface px-3 py-2 text-sm text-text outline-none placeholder:text-muted focus:border-accent/50"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          onClick={() => void onInstall()}
          disabled={!connected || !text.trim() || installing}
          className="rounded-input bg-accent px-3 py-1.5 text-[13px] font-medium text-accent-fg hover:opacity-90 disabled:opacity-40"
        >
          {installing ? t("skills.install.starting") : t("skills.install.cta")}
        </button>
        <button
          onClick={() => setOpen(false)}
          className="rounded-input px-2.5 py-1.5 text-[13px] text-muted hover:bg-surface-2"
        >
          {t("common:actions.cancel", "Cancel")}
        </button>
        <span className="min-w-0 flex-1 text-[11px] text-muted">{t("skills.install.hintConnected")}</span>
      </div>
    </div>
  );
}

type SkillSource = "builtin" | "project" | "user";
type SkillFilter = "all" | SkillSource;

/** Where a skill came from, read off the path OpenCode reports. Windows paths
 *  arrive with backslashes, so match on a normalized copy. */
function sourceOf(location: string | undefined, workspace: string | null): SkillSource | undefined {
  if (!location) return undefined;
  const path = location.replace(/\\/g, "/");
  // OpenCode's own built-in skill reports "<built-in>" (v1) or /builtin/… (v2).
  if (path === "<built-in>" || path.includes("/builtin/")) return "builtin";
  // The app profile's skills dir: bundled packs, except the `user/` subtree the
  // skill installer writes to. Keep the old runtime path readable through the
  // profile migration.
  for (const root of ["/runtime/agent/skills/", "/xdg-config/opencode/skills/"]) {
    if (path.includes(root)) return path.includes(`${root}user/`) ? "user" : "builtin";
  }
  if (workspace) {
    const normalize = (value: string) => /^[A-Za-z]:\//.test(value) || value.startsWith("//") ? value.toLowerCase() : value;
    const root = normalize(workspace.replace(/\\/g, "/").replace(/\/+$/, ""));
    const candidate = normalize(path);
    if ([`${root}/skills/`, `${root}/.agents/skills/`].some((prefix) => candidate.startsWith(prefix))) return "project";
  }
  // Global skills are user skills, including ~/.agents/skills.
  return "user";
}

type Say = ReturnType<typeof useTranslation<"pages">>["t"];

function sourceLabel(source: string | undefined, t: Say): string | undefined {
  if (source === "builtin") return t("skills.skillsListSection.source.builtin");
  if (source === "project") return t("skills.skillsListSection.source.project");
  if (source === "user") return t("skills.skillsListSection.source.user");
  return undefined;
}

// AgentInfo.mode is typed `string` (external SDK), but OpenCode only ever
// emits "primary" | "subagent" | "all" — see useRuntimeStore's a.mode ===
// "primary" check. Those three are translated; anything a future SDK adds is
// shown as it came, which is more useful than showing nothing.
function agentModeLabel(mode: string | undefined, t: Say): string | undefined {
  if (mode === "primary") return t("skills.agentsSection.agentMode.primary");
  if (mode === "subagent") return t("skills.agentsSection.agentMode.subagent");
  if (mode === "all") return t("skills.agentsSection.agentMode.all");
  if (mode === "utility") return t("skills.specialists.modeUtility");
  return mode;
}

/** `Python 3.11.7` → `3.11.7`: the chip already says which tool it is, and the
 *  full `Rscript (R) version 4.6.1 (2026-06-24)` line is a tooltip's job. */
function shortVersion(version: string): string {
  return /(\d+\.[\d.]*\d)/.exec(version)?.[1] ?? version;
}
