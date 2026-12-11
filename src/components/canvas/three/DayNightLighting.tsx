import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { calcLighting, lightShape, nightFromSun, sunPosition, DAY_SKY, NIGHT_SKY } from './dayNight';

/**
 * Consolidated site lighting rig driven by sim time.
 * One shadow-casting sun (full-lot coverage), sky/ground hemisphere,
 * cool fill, and a soft front kick. Pole fixtures live in UtilityEquipment.
 * The keyframes live in dayNight.ts.
 */

const DAY_FOG = new THREE.Color(DAY_SKY.fog), NIGHT_FOG = new THREE.Color(NIGHT_SKY.fog);

export function DayNightLighting({ simTime }: { simTime: number }) {
  const l = useMemo(() => calcLighting(simTime), [simTime]);
  // the daylight under the image's tone curve (dayNight.lightShape); by night, the keyframes as they are
  const shape = lightShape(nightFromSun(l.sunI));
  const sunI = l.sunI * shape.level;

  // the sky and the haze follow the sun (in fiftieths, so a running clock rarely touches them)
  const scene = useThree((s) => s.scene);
  const night = Math.round(nightFromSun(l.sunI) * 50) / 50;
  useEffect(() => {
    scene.backgroundIntensity = DAY_SKY.background + (NIGHT_SKY.background - DAY_SKY.background) * night;
    if (scene.fog) scene.fog.color.copy(DAY_FOG).lerp(NIGHT_FOG, night);
    scene.environmentIntensity = lightShape(night).env;
  }, [scene, night]);

  // sun sweeps east→west across the day; elevation from the curve
  const sunPos = sunPosition(l.hour, l.elev);

  return (
    <>
      <ambientLight intensity={l.ambI * shape.level * shape.ambient} color="#cdd8e6" />
      <hemisphereLight color={l.skyCol} groundColor={l.gndCol} intensity={l.hemiI * shape.level * shape.hemi} />

      {/* Sun — single shadow caster, covers the entire fenced lot */}
      <directionalLight
        position={sunPos}
        intensity={sunI}
        color={l.sunCol}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={50}
        shadow-camera-far={900}
        shadow-camera-left={-185}
        shadow-camera-right={185}
        shadow-camera-top={185}
        shadow-camera-bottom={-185}
        shadow-bias={-0.0002}
        shadow-normalBias={0.03}
      />

      {/* Cool sky fill from the opposite side */}
      <directionalLight position={[-220, 160, -120]} intensity={sunI * 0.16} color="#bcd2ea" />
      {/* Soft front kick so south facades never go dead */}
      <directionalLight position={[40, 120, -260]} intensity={sunI * 0.10} color="#dde8f4" />
    </>
  );
}
