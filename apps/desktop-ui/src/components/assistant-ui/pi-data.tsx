import type { DataMessagePartProps } from "@assistant-ui/react";
import { useTranslation } from "react-i18next";

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};

export function PiData({ data, name }: DataMessagePartProps) {
  const { t } = useTranslation();
  const value = record(data);

  if (name === "pi-bash-execution") {
    return (
      <section className="border-border bg-muted/30 rounded-xl border p-3 text-sm">
        <div className="text-muted-foreground mb-2 text-xs font-medium">
          {t("piData.command")}
        </div>
        <code className="block font-mono">{String(value.command ?? "")}</code>
        {value.output ? (
          <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap font-mono text-xs">
            {String(value.output)}
          </pre>
        ) : null}
        <div className="text-muted-foreground mt-2 text-xs">
          {value.cancelled
            ? t("piData.cancelled")
            : t("piData.exitCode", { code: String(value.exitCode ?? "—") })}
        </div>
      </section>
    );
  }

  if (name === "pi-branch-summary" || name === "pi-compaction-summary") {
    return (
      <section className="border-border bg-muted/30 rounded-xl border p-3 text-sm">
        <div className="text-muted-foreground mb-2 text-xs font-medium">
          {name === "pi-branch-summary"
            ? t("piData.branchSummary")
            : t("piData.compactionSummary")}
        </div>
        <p className="whitespace-pre-wrap">{String(value.summary ?? "")}</p>
      </section>
    );
  }

  if (name === "pi-custom-message") {
    return (
      <div className="text-muted-foreground text-xs">
        {t("piData.custom")}: {String(value.customType ?? "")}
      </div>
    );
  }

  return (
    <details className="border-border bg-muted/30 rounded-xl border p-3 text-sm">
      <summary className="text-muted-foreground cursor-pointer text-xs font-medium">
        {t("piData.unsupported")}
      </summary>
      <pre className="mt-2 overflow-auto whitespace-pre-wrap font-mono text-xs">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}
