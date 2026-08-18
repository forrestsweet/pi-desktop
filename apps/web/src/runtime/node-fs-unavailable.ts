export const readFileSync = (): never => {
  throw new Error("node:fs is unavailable in the Pi browser runtime.");
};
