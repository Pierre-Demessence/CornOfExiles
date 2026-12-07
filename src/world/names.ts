import type { RandomFn } from '@pierre/ecs/modules/rng';

const QUALITIES = 'Rusted Gilded Cracked Ancient Cursed Blessed Ember Frost Hollow Sunken Wicked Hallowed Bone Iron Obsidian Crimson Ashen Veiled Jagged Twisted Silent Gloom Storm Venom'.split(' ');

const THINGS = 'Amulet Ring Helm Gauntlets Greaves Cuirass Buckler Dagger Sword Axe Mace Staff Bow Talisman Sigil Charm Belt Boots Cloak Tome Phial Idol Crown Wand'.split(' ');

/** A seeded item name of one to four words: some qualities, then the thing. */
export function itemName(rand: RandomFn): string {
  const words = 1 + Math.floor(rand() * 4);
  const parts: string[] = [];
  for (let i = 0; i < words - 1; i++)
    parts.push(QUALITIES[Math.floor(rand() * QUALITIES.length)]!);
  parts.push(THINGS[Math.floor(rand() * THINGS.length)]!);
  return parts.join(' ');
}
