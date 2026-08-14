import type {
  Unstable_DirectiveFormatter,
  Unstable_DirectiveSegment,
} from "@assistant-ui/react";

// Matches Pi's official parseSkillBlock() wire format. The renderer keeps the
// canonical expanded skill prompt intact and only changes its UI projection.
const PI_SKILL_BLOCK_RE =
  /^<skill name="([^"]+)" location="([^"]+)">\n([\s\S]*?)\n<\/skill>(?:\n\n([\s\S]+))?$/;
// Pi splits a leading skill command at the first literal space. The global UI
// projection also recognizes later slash-picker insertions so every selected
// skill remains a directive chip while the serialized Pi text stays unchanged.
const PI_SKILL_COMMAND_RE = /(^| )(\/skill:([^ \n]+))(?= |$)/gu;
const PI_FILE_TOKEN_DELIMITERS = new Set([" ", "\t", "\n", '"', "'", "="]);

export const formatPiSkillName = (name: string) =>
  name
    .split(/[-_]+/u)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

export const projectPiThreadTitle = (title: string | undefined) => {
  if (!title) return title;
  const skillBlock = title.match(PI_SKILL_BLOCK_RE);
  const userMessage = skillBlock?.[4]?.trim();
  const segments: readonly Unstable_DirectiveSegment[] = skillBlock
    ? [
        skillSegment(skillBlock[1]!),
        ...(userMessage
          ? [
              { kind: "text" as const, text: " " },
              ...parsePiDirectives(userMessage),
            ]
          : []),
      ]
    : parsePiDirectives(title);
  if (
    !skillBlock &&
    !segments.some(
      (segment) => segment.kind === "mention" && segment.type === "skill",
    )
  ) {
    return title;
  }
  return segments
    .map((segment) =>
      segment.kind === "text" ? segment.text : segment.label,
    )
    .join("")
    .trim();
};

export const projectPiThreadTitleFromParts = (
  parts: readonly { text?: string; type: string }[] | undefined,
) =>
  projectPiThreadTitle(
    parts
      ?.filter(
        (part): part is { text: string; type: string } =>
          part.type === "text" && typeof part.text === "string",
      )
      .map((part) => part.text)
      .join(" "),
  );

const skillSegment = (name: string): Unstable_DirectiveSegment => ({
  id: name,
  kind: "mention",
  label: formatPiSkillName(name),
  type: "skill",
});

const fileSegment = (value: string): Unstable_DirectiveSegment => {
  const quoted = value.startsWith('@"') && value.endsWith('"');
  const path = quoted ? value.slice(2, -1) : value.slice(1);
  return {
    id: value,
    kind: "mention",
    label: path,
    type: "file",
  };
};

const appendText = (
  segments: Unstable_DirectiveSegment[],
  text: string,
) => {
  if (!text) return;
  const previous = segments.at(-1);
  if (previous?.kind === "text") {
    segments[segments.length - 1] = {
      kind: "text",
      text: previous.text + text,
    };
    return;
  }
  segments.push({ kind: "text", text });
};

type DirectiveMatch = {
  end: number;
  segment: Unstable_DirectiveSegment;
  start: number;
};

const fileMatches = (text: string): DirectiveMatch[] => {
  const matches: DirectiveMatch[] = [];
  for (let index = 0; index < text.length; index += 1) {
    if (
      text[index] !== "@" ||
      (index > 0 && !PI_FILE_TOKEN_DELIMITERS.has(text[index - 1]!))
    ) {
      continue;
    }

    if (text[index + 1] === '"') {
      const close = text.indexOf('"', index + 2);
      if (close > index + 2) {
        const value = text.slice(index, close + 1);
        matches.push({ end: close + 1, segment: fileSegment(value), start: index });
        index = close;
      }
      continue;
    }

    let end = index + 1;
    while (end < text.length && !PI_FILE_TOKEN_DELIMITERS.has(text[end]!)) end += 1;
    if (end > index + 1) {
      const value = text.slice(index, end);
      matches.push({ end, segment: fileSegment(value), start: index });
      index = end - 1;
    }
  }
  return matches;
};

const parsePiDirectives = (
  text: string,
): readonly Unstable_DirectiveSegment[] => {
  const segments: Unstable_DirectiveSegment[] = [];
  const matches = fileMatches(text);

  for (const match of text.matchAll(PI_SKILL_COMMAND_RE)) {
    const start = match.index + match[1]!.length;
    matches.push({
      end: start + match[2]!.length,
      segment: skillSegment(match[3]!),
      start,
    });
  }
  matches.sort((left, right) => left.start - right.start);

  let lastIndex = 0;
  for (const match of matches) {
    if (match.start < lastIndex) continue;
    appendText(segments, text.slice(lastIndex, match.start));
    segments.push(match.segment);
    lastIndex = match.end;
  }

  appendText(segments, text.slice(lastIndex));
  return segments.length > 0 ? segments : [{ kind: "text", text }];
};

export const piSlashDirectiveFormatter: Unstable_DirectiveFormatter = {
  serialize: (item) =>
    item.type === "file"
      ? item.id
      : item.type === "skill"
        ? `/skill:${item.id}`
        : `/${item.id}`,
  parse: (text) => {
    const skillBlock = text.match(PI_SKILL_BLOCK_RE);
    if (skillBlock) {
      const userMessage = skillBlock[4]?.trim();
      const segments: Unstable_DirectiveSegment[] = [
        skillSegment(skillBlock[1]!),
      ];
      if (userMessage) {
        appendText(segments, " ");
        for (const segment of parsePiDirectives(userMessage)) {
          if (segment.kind === "text") appendText(segments, segment.text);
          else segments.push(segment);
        }
      }
      return segments;
    }

    return parsePiDirectives(text);
  },
};

export const piDirectiveFormatter = piSlashDirectiveFormatter;
