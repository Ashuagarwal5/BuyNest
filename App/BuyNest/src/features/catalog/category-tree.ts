import type { Category } from '@/types/catalog';

/** Direct subcategories of a category, in the order the server sent them. */
export function childrenOf(categories: Category[], id: string): Category[] {
  return categories.filter((category) => category.parentId === id);
}

/** Names from the top level down to this category (Stationery › Colors › Wax Color). */
export function categoryPath(categories: Category[], category: Category): Category[] {
  const byId = new Map(categories.map((item) => [item.id, item]));
  const path: Category[] = [category];
  let parent = category.parentId ? byId.get(category.parentId) : undefined;
  while (parent && path.length < 20) {
    path.unshift(parent);
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }
  return path;
}

/** Every category, parents before their children, each with its full path as a label. */
export function categoryTreeList(categories: Category[]): { category: Category; label: string }[] {
  const ids = new Set(categories.map((category) => category.id));
  const out: { category: Category; label: string }[] = [];
  const visit = (category: Category, parentLabel: string, depth: number) => {
    if (depth > 20) return;
    const label = parentLabel ? `${parentLabel} › ${category.name}` : category.name;
    out.push({ category, label });
    childrenOf(categories, category.id).forEach((child) => visit(child, label, depth + 1));
  };
  categories
    .filter((category) => category.parentId === null || !ids.has(category.parentId))
    .forEach((root) => visit(root, '', 0));
  return out;
}

/**
 * The category chips for the Products tab: the top level, plus the subcategories along the path
 * to the selected category, so a customer can drill down one level at a time.
 */
export function visibleCategoryChips(categories: Category[], selectedSlug: string | null): Category[] {
  const selected = categories.find((category) => category.slug === selectedSlug);
  const open = new Set(selected ? categoryPath(categories, selected).map((category) => category.id) : []);
  return categoryTreeList(categories)
    .map((entry) => entry.category)
    .filter((category) => category.parentId === null || !categories.some((item) => item.id === category.parentId) || open.has(category.parentId));
}
