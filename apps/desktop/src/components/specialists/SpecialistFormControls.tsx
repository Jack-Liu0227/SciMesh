import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, Search } from "lucide-react";
import type { McpServer, ProviderInfo, SkillInfo } from "@ai4s/sdk";
import { Switch } from "@/components/settings/Section";
import { flattenModelOptions, selectableModelOptions } from "@/components/settings/modelCatalog";
import { inputCls } from "@/components/settings/inputCls";
import { cn } from "@/lib/cn";
import {
  connectorCollisions,
  connectorPrefix,
  labelVariant,
  SPECIALIST_COLORS,
  specialistInitial,
} from "@/lib/specialists";
import { SPECIALIST_ICONS } from "./SpecialistAvatar";

export function SpecialistField({
  label,
  htmlFor,
  hint,
  aside,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mt-5">
      <div className="mb-1.5 flex items-baseline gap-2">
        <label htmlFor={htmlFor} className="min-w-0 flex-1 text-[13px] font-medium text-text">
          {label}
        </label>
        {aside && <span className="shrink-0 text-[12px] text-muted">{aside}</span>}
      </div>
      {hint && <p className="-mt-0.5 mb-2 text-[12px] leading-relaxed text-muted">{hint}</p>}
      {children}
    </div>
  );
}

export function ColorSwatchPicker({
  color,
  onChange,
}: {
  color: string | null;
  onChange: (next: string | null) => void;
}) {
  const { t } = useTranslation("pages");
  return (
    <SpecialistField label={t("skills.specialists.color")}>
      <div
        role="radiogroup"
        aria-label={t("skills.specialists.color")}
        className="flex flex-wrap gap-2"
      >
        <Swatch
          label={t("skills.specialists.colors.ink")}
          selected={color === null}
          onSelect={() => onChange(null)}
          className="bg-text"
        />
        {SPECIALIST_COLORS.map((c) => (
          <Swatch
            key={c.key}
            label={t(`skills.specialists.colors.${c.key}`)}
            selected={color?.toUpperCase() === c.hex}
            onSelect={() => onChange(c.hex)}
            style={{ backgroundColor: c.hex }}
          />
        ))}
      </div>
    </SpecialistField>
  );
}

function Swatch({
  label,
  selected,
  onSelect,
  className,
  style,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={label}
      onClick={onSelect}
      className={cn(
        "flex h-7 w-7 items-center justify-center rounded-full ring-offset-2 ring-offset-[var(--surface)] transition-shadow",
        selected ? "ring-2 ring-[var(--text)]" : "hover:ring-2 hover:ring-[var(--border)]",
      )}
    >
      <span className={cn("block h-5 w-5 rounded-full", className)} style={style} />
    </button>
  );
}

export function IconPicker({
  displayName,
  icon,
  color,
  onChange,
}: {
  displayName: string;
  icon: string | null;
  color: string | null;
  onChange: (next: string | null) => void;
}) {
  const { t } = useTranslation("pages");
  return (
    <SpecialistField label={t("skills.specialists.icon")}>
      <div
        role="radiogroup"
        aria-label={t("skills.specialists.icon")}
        className="flex flex-wrap gap-1.5"
      >
        <IconChoice
          label={t("skills.specialists.iconLetter")}
          selected={icon === null}
          color={color}
          onSelect={() => onChange(null)}
        >
          <span className="text-[14px] font-medium">{specialistInitial(displayName)}</span>
        </IconChoice>
        {SPECIALIST_ICONS.map(([key, Icon]) => (
          <IconChoice
            key={key}
            label={key}
            selected={icon === key}
            color={color}
            onSelect={() => onChange(key)}
          >
            <Icon size={16} strokeWidth={1.75} />
          </IconChoice>
        ))}
      </div>
    </SpecialistField>
  );
}

function IconChoice({
  label,
  selected,
  color,
  onSelect,
  children,
}: {
  label: string;
  selected: boolean;
  color: string | null;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={label}
      onClick={onSelect}
      className={cn(
        "flex h-9 w-9 items-center justify-center rounded-[10px] transition-colors",
        !selected && "text-muted hover:bg-surface-2 hover:text-text",
        selected && !color && "bg-surface-2 text-text ring-1 ring-[var(--text)]",
      )}
      style={
        selected && color
          ? { color, backgroundColor: `${color}1F`, boxShadow: `inset 0 0 0 1.5px ${color}` }
          : undefined
      }
    >
      {children}
    </button>
  );
}

export function SkillScope({
  skills,
  scope,
  onChange,
  disabled,
}: {
  skills: SkillInfo[];
  scope: string[] | null;
  onChange: (scope: string[] | null) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation("pages");
  const [query, setQuery] = useState("");
  const names = useMemo(() => new Set(skills.map((s) => s.name)), [skills]);
  const missing = (scope ?? []).filter((n) => !names.has(n));
  const needle = query.trim().toLowerCase();
  const rows = [
    ...missing.map((name) => ({
      name,
      description: t("skills.specialists.skillMissing"),
    })),
    ...[...skills].sort((a, b) => a.name.localeCompare(b.name)),
  ].filter(
    (s) => !needle || s.name.toLowerCase().includes(needle) || s.description.toLowerCase().includes(needle),
  );

  const toggle = (name: string) => {
    if (disabled) return;
    const current = scope ?? [];
    onChange(current.includes(name) ? current.filter((n) => n !== name) : [...current, name]);
  };

  return (
    <SpecialistField label={t("skills.specialists.skills")}>
      <div
        role="radiogroup"
        aria-label={t("skills.specialists.skills")}
        className="inline-flex rounded-input bg-surface-2 p-0.5"
      >
        {[
          { value: false, label: t("skills.specialists.skillsAll") },
          { value: true, label: t("skills.specialists.skillsSome") },
        ].map((opt) => (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            disabled={disabled}
            aria-checked={(scope !== null) === opt.value}
            onClick={() => onChange(opt.value ? (scope ?? []) : null)}
            className={cn(
              "rounded-[6px] px-3 py-1 text-[13px] transition-colors disabled:opacity-50",
              (scope !== null) === opt.value
                ? "bg-surface text-text shadow-sm"
                : "text-muted hover:text-text",
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {scope !== null && (
        <div className="mt-2.5 rounded-input border border-border">
          <div className="flex items-center gap-2 border-b border-faint px-3">
            <Search size={13} className="shrink-0 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("skills.specialists.skillsFilter")}
              aria-label={t("skills.specialists.skillsFilter")}
              className="h-9 min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-muted"
            />
            <span className="shrink-0 text-[12px] tabular-nums text-muted">
              {t("skills.specialists.skillsSelected", { count: scope.length })}
            </span>
          </div>
          <ul className="max-h-56 overflow-y-auto py-1">
            {rows.length === 0 && (
              <li className="px-3 py-2 text-[13px] text-muted">{t("skills.specialists.skillsNoMatch")}</li>
            )}
            {rows.map((s) => {
              const checked = scope.includes(s.name);
              return (
                <li key={s.name}>
                  <button
                    type="button"
                    role="checkbox"
                    disabled={disabled}
                    aria-checked={checked}
                    onClick={() => toggle(s.name)}
                    title={s.description || undefined}
                    className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-surface-2 disabled:opacity-50"
                  >
                    <span
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border",
                        checked ? "border-text bg-text text-bg" : "border-border",
                      )}
                    >
                      {checked && <Check size={11} strokeWidth={2.5} />}
                    </span>
                    <span className="shrink-0 text-[13px] text-text">{s.name}</span>
                    <span className="min-w-0 flex-1 truncate text-[12px] text-muted">{s.description}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {scope.length === 0 && (
            <p className="border-t border-faint px-3 py-2 text-[12px] text-muted">
              {t("skills.specialists.skillsNone")}
            </p>
          )}
        </div>
      )}
    </SpecialistField>
  );
}

export function ConnectorScope({
  connectors,
  blocked,
  onChange,
  disabled,
}: {
  connectors: McpServer[] | null;
  blocked: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation("pages");
  const connectorPrefixes = useMemo(
    () => (connectors ?? []).map((c) => connectorPrefix(c.name)),
    [connectors],
  );
  const collisions = connectorCollisions(
    blocked,
    connectorPrefixes.filter((p) => !blocked.includes(p)),
  );

  return (
    <SpecialistField label={t("skills.specialists.connectors")} hint={t("skills.specialists.connectorsHint")}>
      {connectors === null ? (
        <p className="text-[13px] text-muted">{t("skills.specialists.connectorsLoading")}</p>
      ) : connectors.length === 0 ? (
        <p className="text-[13px] text-muted">{t("skills.specialists.noConnectors")}</p>
      ) : (
        <ul className="divide-y divide-[var(--border-faint)] rounded-input border border-border">
          {connectors.map((c) => {
            const prefix = connectorPrefix(c.name);
            const on = !blocked.includes(prefix);
            return (
              <li key={c.name} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[13px] text-text">{c.name}</span>
                {c.status !== "connected" && (
                  <span className="shrink-0 text-[12px] text-muted">{c.status}</span>
                )}
                <Switch
                  checked={on}
                  disabled={disabled}
                  label={c.name}
                  onChange={(next) =>
                    onChange(next ? blocked.filter((p) => p !== prefix) : [...blocked, prefix])
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
      {collisions.map(([b, a]) => (
        <p key={`${b}:${a}`} className="mt-1.5 text-[12px] text-error">
          {t("skills.specialists.connectorCollision", {
            blocked: b,
            other: a,
          })}
        </p>
      ))}
    </SpecialistField>
  );
}

export function ModelAndEffortPicker({
  providers,
  defaultModel,
  model,
  variant,
  onModelChange,
  onVariantChange,
  showEffort = true,
  disabled,
}: {
  providers: ProviderInfo[];
  defaultModel: string | null;
  model: string;
  variant: string;
  onModelChange: (nextModel: string) => void;
  onVariantChange: (nextVariant: string) => void;
  showEffort?: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation(["pages", "settings"]);
  const [providerFilter, setProviderFilter] = useState(() =>
    model.includes("/") ? model.split("/")[0] : "",
  );

  const modelOptions = useMemo(() => flattenModelOptions(providers), [providers]);
  const modelGroups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; models: { key: string; name: string }[] }>();
    for (const o of selectableModelOptions(modelOptions)) {
      const group = map.get(o.providerID) ?? { id: o.providerID, name: o.providerName, models: [] };
      group.models.push({ key: o.key, name: o.modelName });
      map.set(o.providerID, group);
    }
    return [...map.values()];
  }, [modelOptions]);

  const variantsByKey = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const p of providers) {
      for (const m of p.models) map.set(`${p.id}/${m.id}`, m.variants ?? []);
    }
    return map;
  }, [providers]);

  const filteredGroups = providerFilter
    ? modelGroups.filter((group) => group.id === providerFilter)
    : modelGroups;
  const defaultModelName = modelOptions.find((o) => o.key === defaultModel)?.modelName;
  const unlisted = model && !modelGroups.some((g) => g.models.some((m) => m.key === model)) ? model : null;
  const policyDisabled = modelOptions.find((option) => option.key === model)?.userEnabled === false;

  const effectiveModelKey = model || defaultModel || "";
  const availableVariants = variantsByKey.get(effectiveModelKey) ?? [];

  const handleModelSelect = (nextModel: string) => {
    onModelChange(nextModel);
    if (!nextModel) setProviderFilter("");
    else if (nextModel.includes("/")) setProviderFilter(nextModel.split("/")[0]);

    if (variant) {
      const nextVariants = variantsByKey.get(nextModel || defaultModel || "");
      if (nextVariants && !nextVariants.includes(variant)) {
        onVariantChange("");
      }
    }
  };

  return (
    <>
      <SpecialistField label={t("skills.specialists.model")} htmlFor="specialist-model">
        <div className={cn("flex flex-col gap-2", modelGroups.length > 1 && "sm:flex-row")}>
          {modelGroups.length > 1 && (
            <select
              aria-label={t("skills.specialists.providerLabel")}
              value={providerFilter}
              disabled={disabled}
              onChange={(e) => {
                const nextProviderId = e.target.value;
                setProviderFilter(nextProviderId);
                if (nextProviderId) {
                  const group = modelGroups.find((item) => item.id === nextProviderId);
                  if (group && group.models.length > 0 && (!model || !model.startsWith(`${nextProviderId}/`))) {
                    handleModelSelect(group.models[0].key);
                  }
                }
              }}
              className={inputCls("sm:w-48 shrink-0 disabled:opacity-50")}
            >
              <option value="">{t("skills.specialists.providerAll")}</option>
              {modelGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )}
          <select
            id="specialist-model"
            value={model}
            disabled={disabled}
            onChange={(e) => handleModelSelect(e.target.value)}
            className={inputCls("min-w-0 flex-1 disabled:opacity-50")}
          >
            <option value="">
              {defaultModelName
                ? t("skills.specialists.modelDefaultNamed", { model: defaultModelName })
                : t("skills.specialists.modelDefault")}
            </option>
            {unlisted && (
              <option value={unlisted}>
                {policyDisabled
                  ? t("settings:modelConfig.disabledOption", { model: unlisted })
                  : t("skills.specialists.modelUnlisted", { model: unlisted })}
              </option>
            )}
            {filteredGroups.map((g) => (
              <optgroup key={g.name} label={g.name}>
                {g.models.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </SpecialistField>

      {showEffort && (
        <SpecialistField
          label={t("skills.specialists.effort")}
          htmlFor="specialist-effort"
          hint={t("skills.specialists.effortHint")}
        >
          {availableVariants.length > 0 || Boolean(variant) ? (
            <select
              id="specialist-effort"
              value={variant}
              disabled={disabled}
              onChange={(e) => onVariantChange(e.target.value)}
              className={inputCls("w-full sm:w-64 disabled:opacity-50")}
            >
              <option value="">{t("settings:agentModels.defaultEffort")}</option>
              {variant && !availableVariants.includes(variant) && (
                <option value={variant}>
                  {t("settings:modelConfig.unavailableVariant", { variant })}
                </option>
              )}
              {availableVariants.map((v) => (
                <option key={v} value={v}>
                  {labelVariant(v)}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-[12.5px] text-muted">{t("skills.specialists.effortUnavailable")}</p>
          )}
        </SpecialistField>
      )}
    </>
  );
}
