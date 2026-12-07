import type { ComponentDef, EcsWorld } from '@pierre/ecs';

import { ColumnStore } from '@pierre/ecs';

/**
 * The columnar store of an all-numeric component, for the hot loops that read `column(field)` by `slotOf(id)` instead
 * of going through a view per entity. The columns are replaced when the store grows, so fetch them per system run.
 */
export function columnStoreOf<T>(world: EcsWorld, def: ComponentDef<T>): ColumnStore<T> {
  const store = world.getStore(def);
  if (!(store instanceof ColumnStore))
    throw new TypeError(`The ${def.name} store is not columnar.`);
  return store as ColumnStore<T>;
}

/** The slot of `id` in `store`; every enemy holds every component the systems read, so a miss is a bug. */
export function slotIn<T>(store: ColumnStore<T>, id: number): number {
  const slot = store.slotOf(id as never);
  if (slot === undefined)
    throw new Error(`Entity ${id} is missing a component the systems need.`);
  return slot;
}
