export type RuntimeThreadRow = {
  catalogId?: string;
  index: number;
  runtimeId: string;
};

export const projectRuntimeThreadRows = (
  threadIds: readonly string[],
  threadItems: readonly {
    externalId?: string;
    id: string;
    remoteId?: string;
  }[],
): readonly RuntimeThreadRow[] => {
  const itemsById = new Map(threadItems.map((item) => [item.id, item]));
  return threadIds.map((runtimeId, index) => {
    const item = itemsById.get(runtimeId);
    const catalogId = item?.externalId ?? item?.remoteId;
    return {
      ...(catalogId ? { catalogId } : {}),
      index,
      runtimeId,
    };
  });
};
