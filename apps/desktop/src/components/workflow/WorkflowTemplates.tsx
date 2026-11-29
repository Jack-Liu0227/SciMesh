import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, Check, CircleAlert, Library } from "lucide-react";
import type { SavedWorkflow, WorkflowExpert } from "@ai4s/sdk";
import { cn } from "@/lib/cn";
import { missingWorkflowExperts, WORKFLOW_TEMPLATES, type WorkflowTemplate } from "@/lib/workflowTemplates";
import { DagPreview, DagThumbnail } from "./DagPreview";

export function WorkflowTemplates({ experts, busy, overrides = [], onUse }: { experts: readonly WorkflowExpert[]; busy: boolean; overrides?: readonly SavedWorkflow[]; onUse?: (template: WorkflowTemplate) => void }) {
  const { t } = useTranslation("pages");
  const [selectedId, setSelectedId] = useState(WORKFLOW_TEMPLATES[0].id);
  const templates = WORKFLOW_TEMPLATES.map((template) => {
    const override = overrides.find((saved) => saved.id === template.id);
    return override ? { ...template, definition: override.definition } : template;
  });
  const selected = templates.find((template) => template.id === selectedId) ?? templates[0];
  const name = (template: WorkflowTemplate) => overrides.some((saved) => saved.id === template.id) ? template.definition.title : t(`workflows.templates.${template.id}.title`);
  const missing = missingWorkflowExperts(selected.definition, experts);
  const required = [...new Set(selected.definition.nodes.flatMap((node) => node.kind === "agent" ? [node.expertId] : []))];
  return (
    <section className="min-w-0 space-y-4" aria-labelledby="workflow-template-title">
      <div className="flex items-start gap-2.5"><Library size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden={true} /><div><h2 id="workflow-template-title" className="text-sm font-medium text-text">{t("workflows.templates.title")}</h2><p className="mt-1 text-xs text-muted">{t("workflows.templates.hint")}</p></div></div>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {templates.map((template) => <button key={template.id} type="button" aria-pressed={selected.id === template.id} aria-label={t("workflows.templates.previewNamed", { name: name(template) })} disabled={busy} onClick={() => { setSelectedId(template.id); onUse?.(template); }} className={cn("min-w-0 overflow-hidden rounded-card border px-3 py-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent", selected.id === template.id ? "border-accent/55 bg-accent/5" : "border-border bg-surface hover:border-muted/50 hover:bg-surface-2/50")}>
          <DagThumbnail nodes={template.definition.nodes} />
          <div className="mt-2 flex items-start gap-2"><span className="min-w-0 flex-1 text-xs font-medium leading-4 text-text">{name(template)}</span>{selected.id === template.id && <Check size={13} className="shrink-0 text-accent" aria-hidden={true} />}</div>
          <p className="mt-1 text-[10px] text-muted">{t("workflows.dag.nodeCount", { count: template.definition.nodes.length })}</p>
        </button>)}
      </div>
      <div className="grid min-w-0 gap-4 rounded-card border border-border bg-surface/50 p-4 sm:p-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="min-w-0 space-y-3">
          <span className="text-[10px] uppercase tracking-[0.12em] text-muted">{t("workflows.templates.startingPoint")}</span>
          <h3 className="font-serif text-xl leading-tight text-text">{name(selected)}</h3>
          <p className="text-sm leading-relaxed text-muted">{t(`workflows.templates.${selected.id}.description`)}</p>
          <p className="text-xs leading-relaxed text-muted">{t(`workflows.templates.${selected.id}.outcome`)}</p>
          <div className="border-t border-border pt-3"><p className="mb-2 text-[10px] font-medium text-muted">{t("workflows.templates.experts")}</p><div className="flex flex-wrap gap-1.5">{required.map((id) => <span key={id} className={cn("max-w-full break-all rounded-input border px-2 py-1 font-mono text-[10px]", missing.includes(id) ? "border-warn/30 bg-warn/5 text-warn" : "border-border text-muted")}>{id}</span>)}</div></div>
          {onUse && missing.length > 0 && <p className="flex items-start gap-2 text-xs leading-relaxed text-warn"><CircleAlert size={14} className="mt-0.5 shrink-0" aria-hidden={true} /><span>{t("workflows.templates.missing", { experts: missing.join(", ") })}</span></p>}
          <button type="button" disabled={busy || !onUse} onClick={() => onUse?.(selected)} className="inline-flex items-center gap-2 rounded-input bg-accent px-3.5 py-2 text-xs font-medium text-accent-fg transition-colors hover:bg-accent/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40">{t("workflows.templates.use")}<ArrowRight size={14} aria-hidden={true} /></button>
          {!onUse && <p className="text-xs text-muted">{t("workflows.templates.chooseProject")}</p>}
          <p className="text-[10px] leading-relaxed text-muted">{t("workflows.templates.noExecution")}</p>
        </div>
        <DagPreview title={t("workflows.templates.preview")} nodes={selected.definition.nodes} />
      </div>
    </section>
  );
}
