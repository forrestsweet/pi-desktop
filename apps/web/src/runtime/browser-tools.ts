import {
  createEditTool,
  createReadTool,
  createWriteTool,
  type AgentHarnessTool,
  type AgentTool,
  type ExecutionToolContext,
} from "@earendil-works/pi-agent-core";
import { Type, type TSchema } from "typebox";

import type { BrowserResources } from "./browser-resources";
import type { BrowserWorkspace } from "./browser-workspace";

const bindTool = <TParameters extends TSchema>(
  tool: AgentHarnessTool<ExecutionToolContext, TParameters, unknown>,
  workspace: BrowserWorkspace,
): AgentTool<TParameters> => ({
  ...tool,
  execute: (toolCallId, params, signal, onUpdate) =>
    tool.execute(toolCallId, params, signal, onUpdate, { env: workspace }),
});

const textResult = (text: string, details?: unknown) => ({
  content: [{ text, type: "text" as const }],
  details,
});

const globExpression = (pattern: string): RegExp => {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replaceAll("**", "\u0000")
    .replaceAll("*", "[^/]*")
    .replaceAll("?", "[^/]")
    .replaceAll("\u0000", ".*");
  return new RegExp(`^${escaped}$`);
};

export const createBrowserTools = (
  workspace: BrowserWorkspace,
  resources: BrowserResources,
): AgentTool[] => {
  const lsSchema = Type.Object({
    path: Type.Optional(Type.String({ description: "Directory to list (default: selected folder root)" })),
    limit: Type.Optional(Type.Number({ description: "Maximum number of entries" })),
  });
  const ls: AgentTool<typeof lsSchema> = {
    description: "List directory contents. Entries are sorted alphabetically with directories shown with a trailing slash.",
    execute: async (_id, { path = "/", limit = 500 }, signal) => {
      const listed = await workspace.listDir(String(path), signal);
      if (!listed.ok) throw listed.error;
      const entries = listed.value.slice(0, Number(limit));
      const output = entries.map((entry) => `${entry.name}${entry.kind === "directory" ? "/" : ""}`).join("\n");
      return textResult(
        output || "(empty directory)",
        listed.value.length > entries.length
          ? { entryLimitReached: entries.length }
          : undefined,
      );
    },
    label: "ls",
    name: "ls",
    parameters: lsSchema,
  };

  const findSchema = Type.Object({
    pattern: Type.String({ description: "Glob pattern, for example **/*.ts" }),
    path: Type.Optional(Type.String({ description: "Directory to search" })),
    limit: Type.Optional(Type.Number({ description: "Maximum number of results" })),
  });
  const find: AgentTool<typeof findSchema> = {
    description: "Find files by glob pattern in the selected folder. Skips .git and node_modules directories.",
    execute: async (_id, { pattern, path = "/", limit = 1000 }) => {
      const root = String(path).replace(/^\/+|\/+$/g, "");
      const expression = globExpression(String(pattern));
      const entries = await workspace.walk({ limit: 5_000, path: String(path) });
      const matches = entries
        .map((entry) => entry.path.replace(/^\/+/, ""))
        .map((entry) => root && entry.startsWith(`${root}/`) ? entry.slice(root.length + 1) : entry)
        .filter((entry) => expression.test(entry))
        .slice(0, Number(limit));
      return textResult(
        matches.join("\n") || "No files found",
        matches.length >= Number(limit)
          ? { resultLimitReached: Number(limit) }
          : undefined,
      );
    },
    label: "find",
    name: "find",
    parameters: findSchema,
  };

  const grepSchema = Type.Object({
    pattern: Type.String({ description: "Regular expression or literal text" }),
    path: Type.Optional(Type.String({ description: "File or directory to search" })),
    glob: Type.Optional(Type.String({ description: "Glob filter for searched files" })),
    ignoreCase: Type.Optional(Type.Boolean()),
    literal: Type.Optional(Type.Boolean()),
    context: Type.Optional(Type.Number({ description: "Context lines around each match" })),
    limit: Type.Optional(Type.Number({ description: "Maximum output lines" })),
  });
  const grep: AgentTool<typeof grepSchema> = {
    description: "Search text file contents for a regular expression or literal string in the selected folder.",
    execute: async (_id, args, signal) => {
      const limit = Number(args.limit ?? 100);
      const context = Math.max(0, Number(args.context ?? 0));
      const flags = args.ignoreCase ? "gi" : "g";
      const source = args.literal
        ? String(args.pattern).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        : String(args.pattern);
      const expression = new RegExp(source, flags);
      const glob = args.glob ? globExpression(String(args.glob)) : null;
      const entries = (await workspace.walk({ limit: 5_000, path: String(args.path ?? "/") }))
        .filter((entry) => entry.kind === "file")
        .filter((entry) => !glob || glob.test(entry.path.replace(/^\/+/, "")));
      const output: string[] = [];
      for (const entry of entries) {
        if (output.length >= limit || signal?.aborted) break;
        const result = await workspace.readTextFile(entry.path, signal);
        if (!result.ok) continue;
        const lines = result.value.split("\n");
        for (let index = 0; index < lines.length; index += 1) {
          expression.lastIndex = 0;
          if (!expression.test(lines[index] ?? "")) continue;
          const start = Math.max(0, index - context);
          const end = Math.min(lines.length, index + context + 1);
          for (let line = start; line < end && output.length < limit; line += 1) {
            output.push(`${entry.path.replace(/^\/+/, "")}:${line + 1}:${lines[line]}`);
          }
          if (output.length >= limit) break;
        }
      }
      return textResult(
        output.join("\n") || "No matches found",
        output.length >= limit ? { matchLimitReached: limit } : undefined,
      );
    },
    label: "grep",
    name: "grep",
    parameters: grepSchema,
  };

  const readSkillSchema = Type.Object({ name: Type.String({ description: "Skill name" }) });
  const readSkill: AgentTool<typeof readSkillSchema> = {
    description: "Read the full instructions for an available Pi skill by name.",
    execute: async (_id, { name }) => {
      const skill = resources.readSkill(String(name));
      if (!skill) throw new Error(`Unknown skill: ${String(name)}`);
      return textResult(skill.content, { name: skill.name });
    },
    label: "read_skill",
    name: "read_skill",
    parameters: readSkillSchema,
  };

  return [
    bindTool(createReadTool(), workspace),
    bindTool(createWriteTool(), workspace),
    bindTool(createEditTool(), workspace),
    ls as AgentTool,
    find as AgentTool,
    grep as AgentTool,
    readSkill as AgentTool,
  ];
};

// Browser-safe projection of Pi's official default system prompt builder. The
// identity, tool list shape, and guidelines stay Pi-owned; only unavailable
// Node documentation paths and unavailable tools are omitted.
export const browserToolSystemPrompt = `You are an expert coding assistant operating inside pi, a coding agent harness. You help users by reading files, executing commands, editing code, and writing new files.

Available tools:
- read: Read file contents
- write: Create or overwrite files
- edit: Make precise file edits with exact text replacement, including multiple disjoint edits in one call
- ls: List directory contents
- find: Find files by glob pattern
- grep: Search file contents for patterns

In addition to the tools above, you may have access to other custom tools depending on the selected folder.

Guidelines:
- Use read to examine files instead of cat or sed.
- Use write only for new files or complete rewrites.
- Use edit for precise changes (edits[].oldText must match exactly).
- When changing multiple separate locations in one file, use one edit call with multiple entries in edits[] instead of multiple edit calls.
- Be concise in your responses.
- Show file paths clearly when working with files.

Current working directory: /`;
