import { abs, clamp, cos, float, Fn, length, mix, mx_fractal_noise_float, mx_noise_float, mx_worley_noise_vec2, pow, sin, smoothstep, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { AdditiveBlending, Color, MeshBasicNodeMaterial } from 'three/webgpu';

import type { FieldLook } from './looks';

/**
 * The spell fields' material: one TSL graph, given one look's parameter set as uniforms, so the five fields share one
 * shader. Seen from above, a disc of churning MaterialX noise turned in a polar swirl, with the look's cells, veins
 * and rings over it, a soft bright rim and a dimmer core. Additive, depth-tested (enemies in front hide it), no depth
 * write, unlit.
 */
export function createFieldMaterial(look: FieldLook): MeshBasicNodeMaterial {
  const u = {
    bright: uniform(new Color(look.bright)),
    cellEdge: uniform(look.cellEdge),
    cellScale: uniform(look.cellScale),
    cellWeight: uniform(look.cellWeight),
    core: uniform(look.core),
    deep: uniform(new Color(look.deep)),
    flicker: uniform(look.flicker),
    flickerOn: uniform(look.flicker > 0 ? 1 : 0),
    flow: uniform(look.flow),
    noiseScale: uniform(look.noiseScale),
    ridgeScale: uniform(look.ridgeScale),
    ridgeWeight: uniform(look.ridgeWeight),
    rim: uniform(look.rim),
    ringCount: uniform(look.ringCount),
    ringWeight: uniform(look.ringWeight),
    spin: uniform(look.spin),
    strength: uniform(look.strength),
    twist: uniform(look.twist),
  };

  const fieldColor = Fn(() => {
    // The disc's UVs run 0 to 1 across it: p is -1 to 1, r the distance from the centre in radii.
    const p = uv().mul(2).sub(1);
    const r = length(p);
    // The swirl: the pattern turns with time and twists more toward the centre. Turning p (not sampling an angle)
    // leaves no seam.
    const turn = u.twist.mul(float(1).sub(r)).add(time.mul(u.spin).mul(Math.PI * 2));
    const c = cos(turn);
    const s = sin(turn);
    const q = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));

    const churn = mx_fractal_noise_float(vec3(q.mul(u.noiseScale), time.mul(u.flow)), 3, 2, 0.5).mul(0.5).add(0.5);

    const cells = mx_worley_noise_vec2(q.mul(u.cellScale).add(vec2(time.mul(u.flow).mul(0.15), 0)), 0.9);
    const bubbles = float(1).sub(smoothstep(0, 0.5, cells.x));
    const edges = float(1).sub(smoothstep(0, 0.12, cells.y.sub(cells.x)));
    const cellGlow = mix(bubbles, edges, u.cellEdge).mul(u.cellWeight);

    // Veins: where a noise crosses zero, sharpened; the flicker pulses them (lightning, flames' tongues).
    const ridge = pow(float(1).sub(abs(mx_noise_float(vec3(q.mul(u.ridgeScale), time.mul(u.flow).mul(0.7))))), 10);
    const pulse = mx_noise_float(vec3(time.mul(u.flicker), 0.37, 0.71)).mul(0.5).add(0.5);
    const veins = ridge.mul(mix(float(1), pulse.mul(pulse).mul(2.4), u.flickerOn)).mul(u.ridgeWeight);

    // Rings running outward, broken into runes by a coarse noise.
    const runes = smoothstep(-0.1, 0.3, mx_noise_float(vec3(q.mul(5), 3.1)));
    const rings = pow(sin(r.mul(u.ringCount).mul(Math.PI * 2).sub(time.mul(1.6))).mul(0.5).add(0.5), 8).mul(runes).mul(u.ringWeight);

    const edgeFade = float(1).sub(smoothstep(0.9, 1, r));
    const rimGlow = smoothstep(0.6, 0.96, r).mul(u.rim);
    const body = churn.mul(churn).mul(0.85).add(0.08).mul(mix(u.core, float(1), smoothstep(0, 1, r)));
    const glow = body.add(cellGlow).add(veins).add(rings).add(rimGlow).mul(edgeFade).mul(u.strength);

    const heat = clamp(churn.mul(0.35).add(veins).add(cellGlow.mul(0.4)).add(rimGlow.mul(0.3)), 0, 1);
    const tint = mix(u.deep, u.bright, heat);
    // Additive: what lands is the colour times the alpha, so the deep colour stays dim and only the hot parts burn.
    return vec4(tint.mul(heat.mul(0.7).add(0.5)), clamp(glow, 0, 1));
  });

  const material = new MeshBasicNodeMaterial();
  material.colorNode = fieldColor();
  material.transparent = true;
  material.blending = AdditiveBlending;
  material.depthTest = true;
  material.depthWrite = false;
  return material;
}
