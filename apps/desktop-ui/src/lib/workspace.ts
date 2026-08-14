export const getWorkspaceName = (workspacePath: string) => {
  const trimmed = workspacePath.replace(/[\\/]+$/, "");
  return trimmed.split(/[\\/]/).pop() || workspacePath;
};
