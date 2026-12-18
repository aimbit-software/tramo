import { useTranslations } from "next-intl";

import { CopyButton } from "@/components/common/copy-button";
import { agentSetups, selfSetups } from "@/features/agents/setup";

function Snippet({ code, wrap = false }: { code: string; wrap?: boolean }) {
  return (
    <div className="flex items-start gap-2">
      <pre
        className={`min-w-0 flex-1 rounded-tile bg-ground px-3 py-2.5 font-mono text-xs text-ink ${
          wrap ? "whitespace-pre-wrap" : "overflow-x-auto"
        }`}
      >
        <code>{code}</code>
      </pre>
      <CopyButton text={code} />
    </div>
  );
}

const label = "font-display text-xs tracking-widest text-ink-dim uppercase";

/**
 * How to connect an AI agent over MCP: the address, a prompt that has any
 * agent set itself up, and each client's setup by hand.
 */
export function AgentSetup({ mcpUrl }: { mcpUrl: string }) {
  const t = useTranslations("agents");
  const clients = selfSetups(mcpUrl)
    .map(({ id, setup, login }) => {
      const name = t(`setups.${id}.name`);
      return login ? t("prompt.lineLogin", { name, setup, login }) : t("prompt.line", { name, setup });
    })
    .join("\n");

  return (
    <section aria-labelledby="agents-title" className="panel grain flex flex-col gap-6 p-4 sm:p-5">
      <header className="flex flex-col gap-2">
        <h2 id="agents-title" className={label}>
          {t("title")}
        </h2>
        <p className="text-sm text-ink-muted">{t("hint")}</p>
      </header>

      <div className="flex flex-col gap-2">
        <h3 className="font-display text-sm">{t("url")}</h3>
        <Snippet code={mcpUrl} />
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="font-display text-sm">{t("prompt.title")}</h3>
        <p className="text-sm text-ink-muted">{t("prompt.hint")}</p>
        <Snippet code={t("prompt.text", { url: mcpUrl, clients })} wrap />
      </div>

      <h3 className={label}>{t("manual")}</h3>

      <ul className="flex flex-col gap-5">
        {agentSetups(mcpUrl).map((setup) => (
          <li key={setup.id} className="flex flex-col gap-2">
            <h4 className="font-display text-sm">{t(`setups.${setup.id}.name`)}</h4>
            <p className="text-sm text-ink-muted">{t(`setups.${setup.id}.how`)}</p>
            <Snippet code={setup.code} />
          </li>
        ))}
      </ul>
      <p className="text-sm text-ink-muted">{t("other")}</p>
    </section>
  );
}
