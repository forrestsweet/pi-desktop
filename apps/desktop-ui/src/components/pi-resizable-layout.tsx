import {
  type FC,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

const STORAGE_KEY = "pi-desktop-sidebar-width";
const DEFAULT_WIDTH = 280;
const MIN_WIDTH = 220;
const MAX_WIDTH = 420;
const KEYBOARD_STEP = 16;

const clampWidth = (width: number) =>
  Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width));

const readWidth = () => {
  const value = Number(window.localStorage.getItem(STORAGE_KEY));
  return Number.isFinite(value) && value > 0
    ? clampWidth(value)
    : DEFAULT_WIDTH;
};

const storeWidth = (width: number) => {
  window.localStorage.setItem(STORAGE_KEY, String(clampWidth(width)));
};

export const PiResizableLayout: FC<{
  children: ReactNode;
  contentClassName?: string;
  sidebar: ReactNode;
}> = ({ children, contentClassName, sidebar }) => {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(readWidth);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) return;
    const move = (event: PointerEvent) => {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      const nextWidth = clampWidth(event.clientX - rect.left);
      setWidth(nextWidth);
      storeWidth(nextWidth);
    };
    const stop = () => setDragging(false);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
  }, [dragging]);

  const resizeTo = (next: number) => {
    const nextWidth = clampWidth(next);
    setWidth(nextWidth);
    storeWidth(nextWidth);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") resizeTo(width - KEYBOARD_STEP);
    else if (event.key === "ArrowRight") resizeTo(width + KEYBOARD_STEP);
    else if (event.key === "Home") resizeTo(MIN_WIDTH);
    else if (event.key === "End") resizeTo(MAX_WIDTH);
    else return;
    event.preventDefault();
  };

  return (
    <div
      className="relative grid h-full min-h-0"
      ref={rootRef}
      style={{ gridTemplateColumns: `${width}px minmax(0,1fr)` }}
    >
      <aside className="bg-sidebar text-sidebar-foreground min-h-0 min-w-0 overflow-hidden border-r [contain:layout_paint]">
        {sidebar}
      </aside>
      <div className={cn("min-h-0", contentClassName)}>{children}</div>
      <div
        aria-label={t("layout.resizeSidebar")}
        aria-orientation="vertical"
        aria-valuemax={MAX_WIDTH}
        aria-valuemin={MIN_WIDTH}
        aria-valuenow={width}
        className="pi-window-no-drag group/splitter absolute inset-y-0 z-20 w-3 -translate-x-1/2 cursor-col-resize outline-none"
        onKeyDown={handleKeyDown}
        onPointerDown={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        role="separator"
        style={{ left: width }}
        tabIndex={0}
      >
        <span
          className={cn(
            "absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors",
            "group-hover/splitter:bg-ring group-focus-visible/splitter:bg-ring",
            dragging && "bg-ring",
          )}
        />
      </div>
    </div>
  );
};
