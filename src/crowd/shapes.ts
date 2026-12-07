import type { BufferGeometry } from 'three/webgpu';

import { fbm3D } from '@pierre/ecs/modules/noise';
import { BufferAttribute, Color, Euler, BufferGeometry as Geometry, IcosahedronGeometry, LatheGeometry, Matrix3, Matrix4, Quaternion, SphereGeometry, Vector2, Vector3 } from 'three/webgpu';

// The shapes enemies are made of, all built by code: tubes along a path (bones, legs, fangs, ribs), smooth ellipsoids,
// rough rocks (noise-displaced icosahedra, flat-faceted) and diamond blades (four-sided lathes). Colours are baked per
// vertex: the paint's colour, varied by noise and darkened toward the piece's joint.

export type V3 = readonly [number, number, number];

/** How a shape is coloured. */
export interface Paint {
  /** sRGB hex. */
  color: string;
  /** How much darker the surface is at the piece's pivot (0 to 1), fading out over `jointReach` metres. */
  joint?: number;
  jointReach?: number;
  /** Self-lit share, 0 to 1: eyes, cores and runes, in the kind's glow colour. */
  glow?: number;
  /** Brightness swing from noise, as a share (0.15 is ±15%). */
  noise?: number;
  /** Noise cells per metre. */
  noiseScale?: number;
  /** A second colour mixed in where `mix` returns more than 0 (stripes, moss), given the vertex and its normal. */
  second?: { color: string; mix: (p: Vector3, n: Vector3) => number };
}

/** Collects one kind's shapes into a single geometry with a piece index per vertex. */
export class BodyBuilder {
  private readonly colors: number[] = [];
  private readonly glows: number[] = [];
  private readonly indices: number[] = [];
  private readonly normals: number[] = [];
  private readonly pieceIds: number[] = [];
  private readonly pieces: ReadonlyMap<string, { index: number; pivot: V3 }>;
  private readonly positions: number[] = [];
  private readonly seed: number;

  /** `pieces` lists the kind's pieces in order, with each one's joint, for the darkening. */
  constructor(pieces: readonly { name: string; pivot: V3 }[], seed: number) {
    this.pieces = new Map(pieces.map((piece, index) => [piece.name, { index, pivot: piece.pivot }]));
    this.seed = seed;
  }

  get triangles(): number {
    return this.indices.length / 3;
  }

  /** Adds `geometry`, moved by `matrix`, to the piece named `name`, painted. The geometry is disposed. */
  add(name: string, geometry: BufferGeometry, matrix: Matrix4, paint: Paint): void {
    const piece = this.pieces.get(name);
    if (!piece)
      throw new Error(`No piece is named ${name}.`);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const normalMatrix = new Matrix3().getNormalMatrix(matrix);
    const base = this.positions.length / 3;
    const color = new Color(paint.color);
    const second = paint.second ? new Color(paint.second.color) : null;
    const pivot = new Vector3(...piece.pivot);
    const p = new Vector3();
    const n = new Vector3();
    const c = new Color();
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(matrix);
      n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(n.x, n.y, n.z);
      c.copy(color);
      if (second && paint.second)
        c.lerp(second, Math.min(1, Math.max(0, paint.second.mix(p, n))));
      let shade = 1;
      if (paint.noise !== undefined)
        shade += paint.noise * fbm3D(p.x, p.y, p.z, { frequency: paint.noiseScale ?? 8, octaves: 3, seed: this.seed });
      if (paint.joint !== undefined) {
        const u = Math.min(1, p.distanceTo(pivot) / (paint.jointReach ?? 0.12));
        shade *= 1 - paint.joint * (1 - u * u * (3 - 2 * u));
      }
      this.colors.push(c.r * shade, c.g * shade, c.b * shade);
      this.glows.push(paint.glow ?? 0);
      this.pieceIds.push(piece.index);
    }
    const index = geometry.getIndex();
    if (index) {
      for (let i = 0; i < index.count; i++)
        this.indices.push(base + index.getX(i));
    }
    else {
      for (let i = 0; i < position.count; i++)
        this.indices.push(base + i);
    }
    geometry.dispose();
  }

  /** The merged geometry: `position`, `normal`, `color`, `glow` and `piece` (the piece index, as a float). */
  build(): BufferGeometry {
    const geometry = new Geometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    geometry.setAttribute('glow', new BufferAttribute(new Float32Array(this.glows), 1));
    geometry.setAttribute('piece', new BufferAttribute(new Float32Array(this.pieceIds), 1));
    const vertices = this.positions.length / 3;
    geometry.setIndex(new BufferAttribute(vertices > 65535 ? new Uint32Array(this.indices) : new Uint16Array(this.indices), 1));
    return geometry;
  }
}

const UP = new Vector3(0, 1, 0);

/** The matrix that takes +Y to the direction from `from` to `to`, places the origin at `from`, then scales by `scale`. */
function along(from: V3, to: V3, scale: V3 = [1, 1, 1]): Matrix4 {
  const dir = new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
  const rotation = new Quaternion().setFromUnitVectors(UP, dir);
  return new Matrix4().compose(new Vector3(...from), rotation, new Vector3(...scale));
}

/** A point and its radius along a tube. */
export interface Ring {
  at: V3;
  r: number;
}

/**
 * A tube through `rings`, `sides` around, closed at both ends (a zero radius ends in a point). Its frames are carried
 * along the path without twisting. Returns the geometry in place, with the identity as its matrix.
 */
export function tube(rings: readonly Ring[], sides: number, flatten = 1): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const points = rings.map(ring => new Vector3(...ring.at));
  const tangents = points.map((_, i) => {
    const ahead = points[Math.min(i + 1, points.length - 1)]!;
    const behind = points[Math.max(i - 1, 0)]!;
    return ahead.clone().sub(behind).normalize();
  });
  // A first normal across the first tangent, then carried along (parallel transport).
  let normal = Math.abs(tangents[0]!.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  normal = normal.sub(tangents[0]!.clone().multiplyScalar(normal.dot(tangents[0]!))).normalize();
  const radial = new Vector3();
  for (let i = 0; i < points.length; i++) {
    const t = tangents[i]!;
    normal.sub(t.clone().multiplyScalar(normal.dot(t))).normalize();
    const binormal = t.clone().cross(normal);
    for (let s = 0; s < sides; s++) {
      const angle = (s / sides) * Math.PI * 2;
      radial.copy(normal).multiplyScalar(Math.cos(angle)).addScaledVector(binormal, Math.sin(angle) * flatten);
      const r = rings[i]!.r;
      positions.push(points[i]!.x + radial.x * r, points[i]!.y + radial.y * r, points[i]!.z + radial.z * r);
      radial.normalize();
      normals.push(radial.x, radial.y, radial.z);
    }
  }
  for (let i = 0; i < points.length - 1; i++) {
    for (let s = 0; s < sides; s++) {
      const a = i * sides + s;
      const b = i * sides + ((s + 1) % sides);
      const c = a + sides;
      const d = b + sides;
      indices.push(a, b, d, a, d, c);
    }
  }
  // End caps: a fan to a centre point, pushed out a little so the end is rounded.
  const cap = (ring: number, outward: Vector3): void => {
    const centre = points[ring]!.clone().addScaledVector(outward, rings[ring]!.r * 0.5);
    const middle = positions.length / 3;
    positions.push(centre.x, centre.y, centre.z);
    normals.push(outward.x, outward.y, outward.z);
    for (let s = 0; s < sides; s++) {
      const a = ring * sides + s;
      const b = ring * sides + ((s + 1) % sides);
      if (ring === 0)
        indices.push(middle, b, a);
      else
        indices.push(middle, a, b);
    }
  };
  const last = points.length - 1;
  if (rings[0]!.r > 0)
    cap(0, tangents[0]!.clone().negate());
  if (rings[last]!.r > 0)
    cap(last, tangents[last]!.clone());
  const geometry = new Geometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setIndex(indices);
  return geometry;
}

/** A smooth ellipsoid with `segments` around and half as many from pole to pole. */
export function ellipsoid(segments: number): BufferGeometry {
  return new SphereGeometry(1, segments, Math.max(2, Math.round(segments / 2)));
}

/** The matrix that scales a unit shape by `radii`, turns it by Euler angles `turn` (XYZ) and places it at `centre`. */
export function placed(centre: V3, radii: V3, turn: V3 = [0, 0, 0]): Matrix4 {
  const rotation = new Quaternion().setFromEuler(new Euler(turn[0], turn[1], turn[2], 'XYZ'));
  return new Matrix4().compose(new Vector3(...centre), rotation, new Vector3(...radii));
}

/**
 * A rough rock: an icosahedron of subdivision `detail`, its vertices pushed in and out by noise (`roughness` of the
 * radius), flat-faceted. A unit shape: place it with `placed`.
 */
export function rock(detail: number, roughness: number, seed: number): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, detail);
  const position = geometry.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    // The same point gets the same push on every face it belongs to, so the surface stays closed.
    const push = 1 + roughness * fbm3D(v.x * 1.7, v.y * 1.7, v.z * 1.7, { octaves: 3, seed });
    v.multiplyScalar(push);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A blade along +Y from 0 to `length`, `width` wide: a four-sided lathe, a diamond in section. Flatten it with `laid`. */
export function blade(length: number, width: number): BufferGeometry {
  const profile = [
    new Vector2(0.001, 0),
    new Vector2(width * 0.5, length * 0.05),
    new Vector2(width * 0.45, length * 0.8),
    new Vector2(0.001, length),
  ];
  return new LatheGeometry(profile, 4);
}

/** The matrix for a shape built along +Y from the origin, laid from `from` toward `to`, its cross-section scaled by `across`. */
export function laid(from: V3, to: V3, across: readonly [number, number] = [1, 1]): Matrix4 {
  return along(from, to, [across[0], 1, across[1]]);
}

export const IDENTITY: Matrix4 = new Matrix4();
