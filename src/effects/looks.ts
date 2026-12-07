// The five spell fields' looks: one parameter set each for the one field material (`material.ts`). Art made by code
// keeps its colours here (sRGB hex). The order is the fields' kinds, as `FIELD_SPOTS` in `src/world/fields.ts` lists them.

export interface FieldLook {
  name: string;
  /** The hot colour, where the field burns brightest. */
  bright: string;
  /** Rings running outward from the centre: how many across the radius, and their weight. */
  ringCount: number;
  ringWeight: number;
  /** Cells across the field's radius, and their weight. */
  cellScale: number;
  cellWeight: number;
  /** 0 draws the cells as bubbles (bright centres), 1 as crystals (bright edges between them). */
  cellEdge: number;
  /** The deep colour, where the field is faint. */
  deep: string;
  /** How bright the inside is next to the rim (0 to 1): a low core keeps what stands in the field visible. */
  core: number;
  /** How often the field flickers, per second (0: steady). */
  flicker: number;
  /** How fast the churning noise changes, per second. */
  flow: number;
  /** The size of the churning noise's blobs, in field radii, inverted: more is finer. */
  noiseScale: number;
  /** Thin bright veins (frost cracks, arcane threads, lightning): their fineness and weight. */
  ridgeScale: number;
  ridgeWeight: number;
  /** The soft bright rim's weight. */
  rim: number;
  /** Turns per second of the whole pattern; negative turns the other way. */
  spin: number;
  /** Overall brightness. */
  strength: number;
  /** How much the pattern twists from the rim to the centre, in radians. */
  twist: number;
}

export const FIELD_LOOKS: readonly FieldLook[] = [
  {
    name: 'fire',
    cellEdge: 0,
    bright: '#ffc24a',
    cellScale: 3,
    cellWeight: 0,
    core: 0.85,
    deep: '#c22a06',
    flicker: 6,
    flow: 1.6,
    noiseScale: 4,
    rim: 0.6,
    ridgeScale: 4,
    ridgeWeight: 0.5,
    ringCount: 0,
    ringWeight: 0,
    spin: 0.05,
    strength: 0.95,
    twist: 1.2,
  },
  {
    name: 'frost',
    cellEdge: 1,
    bright: '#e6f8ff',
    cellScale: 5,
    cellWeight: 0.9,
    core: 0.35,
    deep: '#1f6bff',
    flicker: 0,
    flow: 0.15,
    noiseScale: 2.4,
    rim: 0.8,
    ridgeScale: 6,
    ridgeWeight: 0.5,
    ringCount: 0,
    ringWeight: 0,
    spin: -0.02,
    strength: 0.5,
    twist: 0.4,
  },
  {
    name: 'arcane',
    cellEdge: 0,
    bright: '#ff8cff',
    cellScale: 3,
    cellWeight: 0,
    core: 0.4,
    deep: '#5a16d6',
    flicker: 0,
    flow: 0.5,
    noiseScale: 2.6,
    rim: 0.9,
    ridgeScale: 3.5,
    ridgeWeight: 0.6,
    ringCount: 5,
    ringWeight: 0.7,
    spin: 0.12,
    strength: 0.55,
    twist: 4,
  },
  {
    name: 'poison',
    cellEdge: 0,
    bright: '#c4ff4a',
    cellScale: 4,
    cellWeight: 1,
    core: 0.5,
    deep: '#2e8a12',
    flicker: 0,
    flow: 0.4,
    noiseScale: 2.2,
    rim: 0.6,
    ridgeScale: 3,
    ridgeWeight: 0,
    ringCount: 0,
    ringWeight: 0,
    spin: 0.03,
    strength: 0.5,
    twist: 0.8,
  },
  {
    name: 'storm',
    cellEdge: 0,
    bright: '#eef4ff',
    cellScale: 3,
    cellWeight: 0,
    core: 0.2,
    deep: '#2846c8',
    flicker: 11,
    flow: 1.1,
    noiseScale: 2,
    rim: 0.7,
    ridgeScale: 2.6,
    ridgeWeight: 0.9,
    ringCount: 0,
    ringWeight: 0,
    spin: -0.08,
    strength: 0.5,
    twist: 2,
  },
];
