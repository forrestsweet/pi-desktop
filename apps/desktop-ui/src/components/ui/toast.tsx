import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Toast } from "@base-ui/react/toast";
import {
  CircleAlertIcon,
  InfoIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

type ToastProviderProps = ComponentProps<typeof Toast.Provider> & {
  children: ReactNode;
  closeLabel: string;
};

export function ToastProvider({
  children,
  closeLabel,
  ...props
}: ToastProviderProps) {
  return (
    <Toast.Provider {...props}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className="fixed top-12 right-4 z-100 mx-auto w-[min(24rem,calc(100vw-2rem))] outline-none">
          <ToastList closeLabel={closeLabel} />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}

function ToastList({ closeLabel }: { closeLabel: string }) {
  const { toasts } = Toast.useToastManager();
  return toasts.map((toast) => {
    const Icon =
      toast.type === "error"
        ? CircleAlertIcon
        : toast.type === "warning"
          ? TriangleAlertIcon
          : InfoIcon;
    return (
      <Toast.Root
        className={cn(
          "bg-popover text-popover-foreground mb-2 flex w-full items-start gap-3 rounded-lg border p-3 shadow-lg transition-[opacity,transform] data-ending-style:translate-x-4 data-ending-style:opacity-0 data-starting-style:translate-x-4 data-starting-style:opacity-0",
          toast.type === "error" && "border-destructive/50",
          toast.type === "warning" && "border-amber-500/50",
        )}
        key={toast.id}
        toast={toast}
      >
        <Icon
          aria-hidden="true"
          className={cn(
            "mt-0.5 size-4 shrink-0 text-blue-600 dark:text-blue-400",
            toast.type === "error" && "text-destructive",
            toast.type === "warning" &&
              "text-amber-600 dark:text-amber-400",
          )}
        />
        <Toast.Content className="min-w-0 flex-1">
          <Toast.Title className="text-sm font-medium" />
          <Toast.Description className="mt-0.5 whitespace-pre-wrap text-sm wrap-break-word" />
        </Toast.Content>
        <Toast.Close
          render={
            <Button
              aria-label={closeLabel}
              className="-mt-1 -mr-1 size-7 shrink-0"
              size="icon"
              type="button"
              variant="ghost"
            />
          }
        >
          <XIcon />
        </Toast.Close>
      </Toast.Root>
    );
  });
}
