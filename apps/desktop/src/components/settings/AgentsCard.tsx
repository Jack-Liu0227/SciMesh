import { useTranslation } from "react-i18next";
import { OPENCODE_VERSION } from "@ai4s/sdk";
import { OPENCODE_NAME } from "@/lib/agentChoices";
import { Section } from "./Section";

/** This release has one runtime for conversations, experts, and workflows. */
export function AgentsCard() {
  const { t } = useTranslation("settings");
  return (
    <Section title={t("agents.title")} hint={t("agents.openCodeOnlyHint")} flush>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-[13px]">
        <span className="font-medium text-text">{OPENCODE_NAME}</span>
        <span className="text-xs text-muted">{t("agents.builtIn")}</span>
        <span className="ml-auto font-mono text-xs text-muted">{OPENCODE_VERSION}</span>
      </div>
    </Section>
  );
}
