import { normalizeName } from './indicators';

export type HierarchyRow = {
  sectionId: number;
  groupId: number;
  subgroupId: number | null;
  name: string;
  section: string;
  group: string | null;
};
/* Todas as palavras precisam aparecer no nome ou no caminho, em qualquer ordem. Primeiro vêm os
   nomes que começam com a busca, depois os que a contêm e, por fim, os achados pelo caminho. */
export function searchHierarchy(rows: HierarchyRow[], query: string, limit = 8) {
  const words = normalizeName(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const rank = (row: HierarchyRow) => {
    const name = normalizeName(row.name);
    if (name.startsWith(words.join(' '))) return 0;
    return words.every((word) => name.includes(word)) ? 1 : 2;
  };
  return rows
    .filter((row) => {
      const text = normalizeName([row.section, row.group, row.name].filter(Boolean).join(' '));
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, limit);
}
