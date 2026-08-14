import { Badge } from "@/components/assistant-ui/badge";
import type {
  TextMessagePartComponent,
  Unstable_DirectiveFormatter,
} from "@assistant-ui/react";
import type { FC } from "react";

type IconComponent = FC<{ className?: string }>;

export type CreateDirectiveTextOptions = {
  /** Maps a directive `type` to an icon component. */
  iconMap?: Record<string, IconComponent>;
  /** Icon rendered when `iconMap` has no entry for the segment type. */
  fallbackIcon?: IconComponent;
};

/** Creates a `Text` message part component that parses directive syntax and renders inline chips. */
export function createDirectiveText(
  formatter: Unstable_DirectiveFormatter,
  options?: CreateDirectiveTextOptions,
): TextMessagePartComponent {
  const iconMap = options?.iconMap;
  const fallbackIcon = options?.fallbackIcon;

  const Component: TextMessagePartComponent = ({ text }) => {
    const segments = formatter.parse(text);

    if (segments.length === 1 && segments[0]!.kind === "text") {
      return <>{text}</>;
    }

    return (
      <>
        {segments.map((segment, index) => {
          if (segment.kind === "text") {
            return (
              <span key={index} className="whitespace-pre-wrap">
                {segment.text}
              </span>
            );
          }

          const Icon = iconMap?.[segment.type] ?? fallbackIcon;
          return (
            <Badge
              aria-label={segment.label}
              className="aui-directive-chip items-baseline text-[13px] leading-none [&_svg]:self-center"
              data-directive-id={segment.id}
              data-directive-type={segment.type}
              data-slot="directive-text-chip"
              key={index}
              size="sm"
              variant="info"
            >
              {Icon ? <Icon /> : null}
              {segment.label}
            </Badge>
          );
        })}
      </>
    );
  };
  Component.displayName = "DirectiveText";
  return Component;
}
