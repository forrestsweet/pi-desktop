import { existsSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { createFindTool, getAgentDir } from "@earendil-works/pi-coding-agent";
import {
  CombinedAutocompleteProvider,
  type AutocompleteItem,
} from "@earendil-works/pi-tui";
import type { PiFileReference } from "@pi-desktop/contracts";

let fdPathPromise: Promise<string | null> | undefined;

const managedFdPath = () =>
  path.join(getAgentDir(), "bin", process.platform === "win32" ? "fd.exe" : "fd");

const availableSystemFd = () => {
  for (const candidate of ["fd", "fdfind"] as const) {
    const result = spawnSync(candidate, ["--version"], { stdio: "ignore" });
    if (!result.error) return candidate;
  }
  return null;
};

const resolveFdPath = async (workspacePath: string): Promise<string | null> => {
  const managed = managedFdPath();
  if (existsSync(managed)) return managed;
  const system = availableSystemFd();
  if (system) return system;

  // Pi's official find tool owns fd installation. A no-match probe reaches the
  // same ensureTool("fd") path without duplicating Pi's download policy here.
  try {
    const tool = createFindTool(workspacePath);
    await tool.execute(
      "pi-desktop-file-completion",
      { limit: 1, path: ".", pattern: "__pi_desktop_fd_probe_no_match__" },
      new AbortController().signal,
      undefined,
    );
  } catch {
    // The interactive Pi autocomplete also becomes empty when fd is unavailable.
    return null;
  }

  if (existsSync(managed)) return managed;
  return availableSystemFd();
};

const getFdPath = (workspacePath: string) => {
  fdPathPromise ??= resolveFdPath(workspacePath);
  return fdPathPromise;
};

const toFileReference = (item: AutocompleteItem): PiFileReference => ({
  ...(item.description ? { description: item.description } : {}),
  id: item.value,
  isDirectory: item.label.endsWith("/"),
  label: item.label,
});

export const listPiFileReferences = async (
  workspacePath: string,
  query: string,
): Promise<readonly PiFileReference[]> => {
  const provider = new CombinedAutocompleteProvider(
    [],
    workspacePath,
    await getFdPath(workspacePath),
  );
  const input = `@${query}`;
  const suggestions = await provider.getSuggestions(
    [input],
    0,
    input.length,
    { signal: new AbortController().signal },
  );
  return suggestions?.items.map(toFileReference) ?? [];
};
