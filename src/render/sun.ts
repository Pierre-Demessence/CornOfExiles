import { DirectionalLight, HemisphereLight } from 'three/webgpu';

/** Half the side of the square the sun's shadow map covers around the target, in metres: the crowd (within about 16 m of the target), since only enemies cast shadows. */
const SHADOW_HALF_M = 30;
const SUN_DISTANCE_M = 60;

export interface Sun {
  fill: HemisphereLight;
  light: DirectionalLight;
  /** Moves the sun and its shadow map to the target, so the map covers what the camera sees. */
  follow: (x: number, y: number, z: number) => void;
}

/** A sun whose 2048 x 2048 shadow map follows the target, plus a hemisphere fill. */
export function createSun(): Sun {
  const light = new DirectionalLight('#fff1d6', 3.2);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  const shadowCamera = light.shadow.camera;
  shadowCamera.left = -SHADOW_HALF_M;
  shadowCamera.right = SHADOW_HALF_M;
  shadowCamera.top = SHADOW_HALF_M;
  shadowCamera.bottom = -SHADOW_HALF_M;
  shadowCamera.near = 1;
  shadowCamera.far = SUN_DISTANCE_M * 2;
  light.shadow.bias = -0.0005;
  light.shadow.normalBias = 0.05;

  const fill = new HemisphereLight('#a8c4ff', '#4a3a2a', 0.9);

  // Up and to the side of the target, so shadows fall toward the camera's lower right.
  const offset = { x: -30, y: 45, z: -20 };
  return {
    fill,
    follow: (x, y, z) => {
      light.target.position.set(x, y, z);
      light.target.updateMatrixWorld();
      light.position.set(x + offset.x, y + offset.y, z + offset.z);
    },
    light,
  };
}
