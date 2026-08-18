import type { PiDesktopBridge } from "@pi-desktop/contracts";

declare global {
  interface Window {
    piDesktop: PiDesktopBridge;
  }
}

export {};
