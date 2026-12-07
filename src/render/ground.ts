import { color, Fn, mix, mx_fractal_noise_float, mx_noise_float, mx_worley_noise_float_2d, mx_worley_noise_vec2, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { Mesh, MeshStandardNodeMaterial, PlaneGeometry } from 'three/webgpu';

/** Edge of the square ground, in metres: past what the camera sees along the path. */
export const GROUND_SIZE_M = 300;

// Metres per flagstone and per noise octave band; stand-ins until M2.3 chooses the real look.
const STONE_M = 2.4;
const PATCH_M = 40;

const surfaceColor = Fn(() => {
  const xz = positionWorld.xz;

  // Packed dirt: two browns mixed by fractal noise, finer grain on top.
  const dirtBlend = mx_fractal_noise_float(vec3(xz.mul(0.8), 0), 5, 2, 0.5).mul(0.5).add(0.5);
  const grain = mx_noise_float(vec3(xz.mul(5), 1)).mul(0.5).add(0.5);
  const dirt = mix(color('#4a3523'), color('#6b4f34'), dirtBlend).mul(grain.mul(0.25).add(0.85));

  // Flagstones: worley cells, a dark seam where the nearest and second nearest cell points are close, one tint per stone.
  const cells = mx_worley_noise_vec2(xz.div(STONE_M), 0.75);
  const seam = smoothstep(0.0, 0.12, cells.y.sub(cells.x));
  const tint = mx_worley_noise_float_2d(xz.div(STONE_M), 0.75, 1).fract();
  const stone = mix(color('#59595a'), color('#85807a'), tint).mul(seam.mul(0.55).add(0.45)).mul(grain.mul(0.2).add(0.9));

  // Paving covers broad patches; dirt shows between them.
  const paved = smoothstep(-0.05, 0.1, mx_noise_float(vec3(xz.div(PATCH_M), 2)));
  return mix(dirt, stone, paved);
});

/** A large plane shaded by TSL MaterialX noise: packed dirt and flagstones. Receives shadows; casts none. */
export function createGround(): Mesh {
  const material = new MeshStandardNodeMaterial({ roughness: 0.95 });
  material.colorNode = surfaceColor();
  const ground = new Mesh(new PlaneGeometry(GROUND_SIZE_M, GROUND_SIZE_M), material);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  return ground;
}
