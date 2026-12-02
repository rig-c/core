interface Artifacts {
  skeletonText: string;
  atlasText: string;
}

const editJson = (text: string, f: (j: Record<string, unknown>) => void): string => {
  const j = JSON.parse(text) as Record<string, unknown>;
  f(j);
  return `${JSON.stringify(j, null, 2)}\n`;
};

export { editJson };
export type { Artifacts };
