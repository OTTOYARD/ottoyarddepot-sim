import {
  EffectComposer, Bloom, N8AO, Vignette, SMAA, ToneMapping,
} from '@react-three/postprocessing';
import { BlendFunction, KernelSize, ToneMappingMode } from 'postprocessing';

/**
 * THE IMAGE'S TONE CURVE (2026-12-11). Chase: *"Looks a little too blob-y and cheap/basic video game."* Until then the
 * effects stack drew the scene with NO tone curve: the composer switches the renderer's own tone mapping off (it renders
 * into an offscreen buffer), so the canvas's ACES setting and its exposure of 2.2 never applied, and every lit surface
 * over 1.0 clipped to one flat colour. A white car or robot in the sun was a white silhouette with no shape. The
 * ToneMapping pass below is the one tone curve now: ACES filmic, which rolls highlights off instead of clipping them,
 * so a sunlit body keeps its shading. It reads the renderer's `toneMappingExposure`, which DepotScene3D sets to this.
 * At 0.9 a mid grey would land where it did before; 1.0 lifts the shade a little, because the curve's toe deepens dark
 * tones and the asphalt under a canopy lost its texture. The site's daylight is trimmed to suit (dayNight.lightShape).
 */
export const TONE_EXPOSURE = 1.0;

type PPMode = 'interactive' | 'hero' | 'night';

const CONFIGS: Record<PPMode, {
  ao: { intensity: number; aoRadius: number; distanceFalloff: number; halfRes: boolean; quality: 'low' | 'medium' | 'ultra' };
  bloom: { intensity: number; luminanceThreshold: number; luminanceSmoothing: number; kernelSize: KernelSize };
  vignette: { offset: number; darkness: number };
}> = {
  interactive: {
    // Contact shadow you can see: 3u (1.4 m) reaches under a car and into a canopy's corners. It was 0.4u (19 cm),
    // which at the depot's scale drew nothing.
    ao: { intensity: 2.5, aoRadius: 3, distanceFalloff: 1.5, halfRes: true, quality: 'low' },
    // Over 1.6 only: lamps, status strips and beacons glow; a sunlit white panel no longer wears a halo.
    bloom: { intensity: 0.25, luminanceThreshold: 1.6, luminanceSmoothing: 0.2, kernelSize: KernelSize.MEDIUM },
    vignette: { offset: 0.3, darkness: 0.15 },
  },
  hero: {
    ao: { intensity: 2.0, aoRadius: 0.6, distanceFalloff: 0.6, halfRes: true, quality: 'medium' },
    bloom: { intensity: 0.35, luminanceThreshold: 0.88, luminanceSmoothing: 0.15, kernelSize: KernelSize.LARGE },
    vignette: { offset: 0.25, darkness: 0.2 },
  },
  night: {
    ao: { intensity: 1.0, aoRadius: 0.4, distanceFalloff: 0.4, halfRes: true, quality: 'low' },
    bloom: { intensity: 0.5, luminanceThreshold: 0.7, luminanceSmoothing: 0.25, kernelSize: KernelSize.MEDIUM },
    vignette: { offset: 0.2, darkness: 0.25 },
  },
};

interface Props {
  mode?: PPMode;
  enabled?: boolean;
}

export function DepotPostProcessing({ mode = 'interactive', enabled = true }: Props) {
  if (!enabled) return null;
  const c = CONFIGS[mode];

  return (
    <EffectComposer multisampling={0}>
      <N8AO intensity={c.ao.intensity} aoRadius={c.ao.aoRadius}
        distanceFalloff={c.ao.distanceFalloff} halfRes={c.ao.halfRes}
        quality={c.ao.quality} color="#000011" />
      <Bloom intensity={c.bloom.intensity} luminanceThreshold={c.bloom.luminanceThreshold}
        luminanceSmoothing={c.bloom.luminanceSmoothing} mipmapBlur
        kernelSize={c.bloom.kernelSize} blendFunction={BlendFunction.ADD} />
      {/* after the bloom (it works on the scene's real brightness), before the vignette and the edge smoothing */}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={c.vignette.offset} darkness={c.vignette.darkness}
        blendFunction={BlendFunction.NORMAL} />
      <SMAA />
    </EffectComposer>
  );
}
