import type { Camera, Scene, WebGPURenderer } from 'three/webgpu';

import { RenderTarget } from 'three/webgpu';

export interface Frame {
  height: number;
  /** RGBA bytes, 4 per pixel. */
  pixels: Uint8Array;
  width: number;
}

/** Renders a scene through a camera into an off-screen target and reads the pixels back. */
export async function readFrame(renderer: WebGPURenderer, scene: Scene, camera: Camera, size: number): Promise<Frame> {
  const target = new RenderTarget(size, size);
  try {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    const data = await renderer.readRenderTargetPixelsAsync(target, 0, 0, size, size);
    const frame = { height: size, pixels: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: size };
    preview(frame);
    return frame;
  }
  finally {
    renderer.setRenderTarget(null);
    target.dispose();
  }
}

/** Draws the last frame into the page so the failure screenshot of a test shows what was rendered. */
function preview(frame: Frame): void {
  let canvas = document.querySelector<HTMLCanvasElement>('#read-back-preview');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'read-back-preview';
    canvas.style.cssText = 'position:fixed;top:0;left:0;width:256px;height:256px;image-rendering:pixelated;';
    document.body.append(canvas);
  }
  canvas.width = frame.width;
  canvas.height = frame.height;
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(frame.pixels), frame.width, frame.height), 0, 0);
}
