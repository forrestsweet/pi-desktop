import {
  formatSkillInvocation,
  formatSkillsForSystemPrompt,
  formatPromptTemplateInvocation,
  parseCommandArgs,
  type PromptTemplate,
  type Skill,
} from "@earendil-works/pi-agent-core";
import type { PiSlashCommand } from "@pi-desktop/contracts";
import { i18n } from "@pi-desktop/desktop-ui/i18n";

const SKILLS_KEY = "pi-web-skills";
const TEMPLATES_KEY = "pi-web-prompt-templates";

const readJson = <T>(key: string): T[] => {
  const value = localStorage.getItem(key);
  return value ? JSON.parse(value) as T[] : [];
};

const chooseMarkdownFiles = (): Promise<File[]> =>
  new Promise((resolve) => {
    const input = document.createElement("input");
    input.accept = ".md,text/markdown,text/plain";
    input.multiple = true;
    input.type = "file";
    input.addEventListener("change", () => resolve([...(input.files ?? [])]), { once: true });
    input.addEventListener("cancel", () => resolve([]), { once: true });
    input.click();
  });

const parseSkill = (file: File, content: string): Skill => {
  const frontmatter = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  const metadata = frontmatter?.[1] ?? "";
  const field = (name: string) => metadata.match(new RegExp(`^${name}:\\s*["']?(.+?)["']?\\s*$`, "m"))?.[1]?.trim();
  const fallbackName = file.name.replace(/\.md$/i, "").replace(/[^a-zA-Z0-9_-]+/g, "-").toLowerCase();
  const name = field("name") ?? fallbackName;
  const description = field("description");
  if (!name || !description) {
    throw new Error(i18n.t("web.errors.invalidSkill", { file: file.name }));
  }
  return {
    content,
    description,
    filePath: `/skills/${name}/SKILL.md`,
    name,
  };
};

export class BrowserResources {
  private skillsValue = readJson<Skill>(SKILLS_KEY);
  private templatesValue = readJson<PromptTemplate>(TEMPLATES_KEY);
  private readonly listeners = new Set<() => void>();

  get skills(): readonly Skill[] {
    return this.skillsValue;
  }

  get promptTemplates(): readonly PromptTemplate[] {
    return this.templatesValue;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  systemPrompt(): string {
    const skills = this.skillsValue.filter((skill) => !skill.disableModelInvocation);
    return skills.length ? formatSkillsForSystemPrompt(skills) : "";
  }

  commands(): PiSlashCommand[] {
    return [
      ...this.skillsValue.map((skill) => ({
        argumentHint: "[instructions]",
        description: skill.description,
        name: `skill:${skill.name}`,
        path: skill.filePath,
        source: "skill" as const,
      })),
      ...this.templatesValue.map((template) => ({
        argumentHint: "[arguments]",
        ...(template.description ? { description: template.description } : {}),
        name: template.name,
        source: "prompt" as const,
      })),
    ];
  }

  expandPrompt(content: string): string {
    if (!content.startsWith("/")) return content;
    const match = content.match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/);
    if (!match) return content;
    const [, command, rawArgs = ""] = match;
    if (!command) return content;
    if (command.startsWith("skill:")) {
      const skill = this.skillsValue.find((candidate) => candidate.name === command.slice(6));
      return skill ? formatSkillInvocation(skill, rawArgs.trim() || undefined) : content;
    }
    const template = this.templatesValue.find((candidate) => candidate.name === command);
    return template
      ? formatPromptTemplateInvocation(template, parseCommandArgs(rawArgs))
      : content;
  }

  readSkill(name: string): Skill | undefined {
    return this.skillsValue.find((skill) => skill.name === name);
  }

  async importSkills(): Promise<number> {
    const files = await chooseMarkdownFiles();
    if (!files.length) return 0;
    const imported = await Promise.all(files.map(async (file) => parseSkill(file, await file.text())));
    const byName = new Map(this.skillsValue.map((skill) => [skill.name, skill]));
    for (const skill of imported) byName.set(skill.name, skill);
    this.skillsValue = [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
    localStorage.setItem(SKILLS_KEY, JSON.stringify(this.skillsValue));
    this.notify();
    return imported.length;
  }

  async importPromptTemplates(): Promise<number> {
    const files = await chooseMarkdownFiles();
    if (!files.length) return 0;
    const imported = await Promise.all(files.map(async (file): Promise<PromptTemplate> => ({
      content: await file.text(),
      name: file.name.replace(/\.md$/i, ""),
    })));
    const byName = new Map(this.templatesValue.map((template) => [template.name, template]));
    for (const template of imported) byName.set(template.name, template);
    this.templatesValue = [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(this.templatesValue));
    this.notify();
    return imported.length;
  }
}
