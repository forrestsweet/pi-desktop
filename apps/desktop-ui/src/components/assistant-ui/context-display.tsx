"use client";

import { useAuiState } from "@assistant-ui/react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FC,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ContextTokenUsage = {
  totalTokens?: number;
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
};

const formatTokenCount = (tokens: number): string => {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (tokens >= 1_000) {
    return `${(tokens / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return `${tokens}`;
};

const getUsagePercent = (totalTokens: number, modelContextWindow: number) => {
  if (totalTokens <= 0 || modelContextWindow <= 0) return 0;
  return Math.min((totalTokens / modelContextWindow) * 100, 100);
};

type UsageSeverity = "normal" | "warning" | "critical";

const getUsageSeverity = (percent: number): UsageSeverity => {
  if (percent > 85) return "critical";
  if (percent >= 65) return "warning";
  return "normal";
};

const getStrokeColor = (percent: number) => {
  const severity = getUsageSeverity(percent);
  if (severity === "critical") return "stroke-red-500";
  if (severity === "warning") return "stroke-amber-500";
  return "stroke-emerald-500";
};

type ContextDisplayContextValue = {
  usage: ContextTokenUsage | undefined;
  totalTokens: number;
  percent: number;
  modelContextWindow: number;
};

const ContextDisplayContext = createContext<ContextDisplayContextValue | null>(
  null,
);

function useContextDisplay() {
  const context = useContext(ContextDisplayContext);
  if (!context) {
    throw new Error("ContextDisplay.* must be used within ContextDisplay.Root");
  }
  return context;
}

type ContextDisplayRootProps = {
  modelContextWindow: number;
  children: ReactNode;
  usage?: ContextTokenUsage;
};

function ContextDisplayRoot({
  modelContextWindow,
  children,
  usage,
}: ContextDisplayRootProps) {
  const threadId = useAuiState((state) => state.threadListItem.id);
  const rawTokens = usage?.totalTokens ?? 0;
  const [tokenState, setTokenState] = useState({
    threadId,
    totalTokens: rawTokens,
    usage,
  });

  useEffect(() => {
    setTokenState((previous) => {
      if (previous.threadId !== threadId) {
        return { threadId, totalTokens: rawTokens, usage };
      }
      if (
        previous.totalTokens === rawTokens &&
        previous.usage === usage
      ) {
        return previous;
      }
      return { threadId, totalTokens: rawTokens, usage };
    });
  }, [rawTokens, threadId, usage]);

  const value = useMemo(
    () => ({
      usage: tokenState.usage,
      totalTokens: tokenState.totalTokens,
      percent: getUsagePercent(tokenState.totalTokens, modelContextWindow),
      modelContextWindow,
    }),
    [modelContextWindow, tokenState],
  );

  return (
    <ContextDisplayContext.Provider value={value}>
      <TooltipProvider>
        <Tooltip>{children}</Tooltip>
      </TooltipProvider>
    </ContextDisplayContext.Provider>
  );
}

function ContextDisplayTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <TooltipTrigger
      render={
        <Button
          className={cn(
            "inline-flex items-center rounded-md transition-colors",
            className,
          )}
          data-slot="context-display-trigger"
          size="icon-sm"
          variant="ghost"
          {...props}
        />
      }
    >
      {children}
    </TooltipTrigger>
  );
}

const contextSegments = (usage: ContextTokenUsage | undefined) => {
  if (!usage) return [];
  return [
    { key: "input" as const, tokens: usage.inputTokens ?? 0 },
    { key: "cachedInput" as const, tokens: usage.cachedInputTokens ?? 0 },
    { key: "output" as const, tokens: usage.outputTokens ?? 0 },
    { key: "reasoning" as const, tokens: usage.reasoningTokens ?? 0 },
  ].filter((segment) => segment.tokens > 0);
};

function ContextDisplayContent({
  side = "top",
  className,
}: {
  side?: "top" | "bottom" | "left" | "right";
  className?: string;
}) {
  const { t } = useTranslation();
  const { usage, totalTokens, percent, modelContextWindow } =
    useContextDisplay();
  const segments = contextSegments(usage);

  return (
    <TooltipContent
      className={cn(
        "bg-popover text-popover-foreground block w-44 rounded-lg border p-3 text-left shadow-md [&_[data-slot=tooltip-arrow]]:hidden",
        className,
      )}
      data-slot="context-display-popover"
      side={side}
      sideOffset={8}
    >
      <div className="text-xs">
        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-6">
            <span className="text-muted-foreground">{t("context.usage")}</span>
            <span className="tabular-nums">{Math.round(percent)}%</span>
          </div>
          {segments.map((segment) => (
            <div
              className="flex items-baseline justify-between gap-6"
              key={segment.key}
            >
              <span className="text-muted-foreground">
                {t(`context.${segment.key}`)}
              </span>
              <span className="tabular-nums">
                {formatTokenCount(segment.tokens)}
              </span>
            </div>
          ))}
        </div>
        <div className="border-border mt-2.5 flex items-baseline justify-between gap-4 border-t pt-2.5">
          <span className="text-muted-foreground">{t("context.total")}</span>
          <span className="whitespace-nowrap tabular-nums">
            {formatTokenCount(totalTokens)} /{" "}
            {formatTokenCount(modelContextWindow)}
          </span>
        </div>
      </div>
    </TooltipContent>
  );
}

const RING_SIZE = 18;
const RING_STROKE = 2.5;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function RingVisual() {
  const { percent } = useContextDisplay();

  return (
    <svg
      aria-hidden="true"
      className="-rotate-90"
      height={RING_SIZE}
      viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      width={RING_SIZE}
    >
      <circle
        className="stroke-muted"
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        fill="none"
        r={RING_RADIUS}
        strokeWidth={RING_STROKE}
      />
      <circle
        className={cn(
          "transition-[stroke-dashoffset,stroke] duration-300",
          getStrokeColor(percent),
        )}
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        fill="none"
        r={RING_RADIUS}
        strokeDasharray={RING_CIRCUMFERENCE}
        strokeDashoffset={
          RING_CIRCUMFERENCE - (percent / 100) * RING_CIRCUMFERENCE
        }
        strokeLinecap="round"
        strokeWidth={RING_STROKE}
      />
    </svg>
  );
}

type ContextDisplayRingProps = {
  modelContextWindow: number;
  className?: string;
  side?: "top" | "bottom" | "left" | "right";
  usage?: ContextTokenUsage;
};

const ContextDisplayRing: FC<ContextDisplayRingProps> = ({
  modelContextWindow,
  className,
  side,
  usage,
}) => {
  const { t } = useTranslation();
  return (
    <ContextDisplayRoot modelContextWindow={modelContextWindow} usage={usage}>
      <ContextDisplayTrigger
        aria-label={t("context.label")}
        className={cn(
          "text-muted-foreground hover:text-foreground p-1",
          className,
        )}
      >
        <RingVisual />
      </ContextDisplayTrigger>
      <ContextDisplayContent side={side} />
    </ContextDisplayRoot>
  );
};

const ContextDisplay = {
  Root: ContextDisplayRoot,
  Trigger: ContextDisplayTrigger,
  Content: ContextDisplayContent,
  Ring: ContextDisplayRing,
};

export { ContextDisplay };
