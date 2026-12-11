import { useState } from 'react';
import { Video } from 'lucide-react';
import {
  OVERVIEW_PRESET_NAMES, stationPresetsFor, useCameraCommands, type CameraPreset,
} from '@/components/canvas/three/cameraPresets';
import { useDepotStore } from '@/store/depotStore';

/**
 * The phone's camera menu: the 3D view's presets, which the desktop draws as a
 * row of buttons along the bottom of the view. On a phone that row would sit
 * where the panel sheet is, so they fold into one button: the tour first, then
 * the 3 overviews, then the stations. There is no quality choice: the twin
 * always draws at High (Chase, 2026-10-12).
 * Framing is a VIEW choice (useCameraCommands); nothing in the world reads it.
 */
export function PhoneCameraMenu() {
  const [open, setOpen] = useState(false);
  const frame = useCameraCommands((s) => s.frame);
  const touring = useCameraCommands((s) => s.touring);
  const setTouring = useCameraCommands((s) => s.setTouring);
  // no 'L2 Charger' in a build with no standard charger
  const hasL2 = useDepotStore((s) => s.stalls.some((st) => st.type === 'l2'));
  const pick = (name: CameraPreset) => { frame(name); setOpen(false); };

  const group = (title: string, names: readonly CameraPreset[]) => (
    <>
      <div className="px-2 pt-1.5 pb-0.5 font-display text-[9px] uppercase tracking-[0.1em] text-ink-faint">{title}</div>
      <div className="grid grid-cols-2 gap-1 px-1 pb-1">
        {names.map((name) => (
          <button key={name} onClick={() => pick(name)}
            className="min-h-10 px-2 rounded-md border border-white/[0.06] text-left text-[12px] text-ink active:bg-white/10">
            {name}
          </button>
        ))}
      </div>
    </>
  );

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Camera"
        className={`relative h-11 w-11 inline-flex items-center justify-center rounded-full border bg-black/60 text-white backdrop-blur active:bg-white/15 ${
          touring ? 'border-otto-red' : 'border-white/10'}`}
      >
        <Video size={18} />
        {/* the tour plays: a record light on the button */}
        {touring && <span aria-hidden className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-otto-red animate-pulse" />}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          {/* two columns, scrolled: a 390 px-tall landscape screen shows the tour and the overviews, and scrolls to the stations */}
          <div className="absolute right-0 top-12 z-50 w-64 max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-lg border border-white/10 bg-canvas-panel/95 backdrop-blur p-1.5 shadow-xl">
            <div className="p-1">
              <button
                onClick={() => { setTouring(!touring); setOpen(false); }}
                aria-pressed={touring}
                className={`w-full min-h-10 px-2 rounded-md border text-left text-[12px] inline-flex items-center gap-2 ${
                  touring ? 'border-otto-red bg-otto-red/90 text-white' : 'border-otto-red/60 text-ink active:bg-otto-red/20'}`}
              >
                <span aria-hidden className={`w-1.5 h-1.5 rounded-full ${touring ? 'bg-white animate-pulse' : 'bg-otto-red'}`} />
                {touring ? 'Stop Tour' : 'Tour'}
              </button>
            </div>
            {group('Overview', OVERVIEW_PRESET_NAMES)}
            {group('Stations', stationPresetsFor(hasL2))}
          </div>
        </>
      )}
    </div>
  );
}
