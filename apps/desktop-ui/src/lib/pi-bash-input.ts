export type PiBashInput = {
  command: string;
  excludeFromContext: boolean;
};

export const parsePiBashInput = (text: string): PiBashInput | null => {
  if (!text.startsWith("!")) return null;
  const excludeFromContext = text.startsWith("!!");
  const command = text.slice(excludeFromContext ? 2 : 1).trim();
  return command ? { command, excludeFromContext } : null;
};
