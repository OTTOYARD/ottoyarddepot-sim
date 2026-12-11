import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PhoneCameraMenu } from './PhoneCameraMenu';
import { CAMERA_PRESET_NAMES, useCameraCommands } from '@/components/canvas/three/cameraPresets';

afterEach(() => { cleanup(); useCameraCommands.setState({ touring: false, caption: null, request: null }); });

describe('PhoneCameraMenu', () => {
  it('offers the tour, then the camera presets, and no quality choice: the twin always draws at High (Chase, 2026-10-12)', () => {
    render(<PhoneCameraMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    const choices = screen.getAllByRole('button').map((b) => b.textContent?.trim()).slice(1); // after the menu button
    expect(choices).toEqual(['Tour', ...CAMERA_PRESET_NAMES]);
    expect(screen.queryByText(/quality/i)).toBeNull();
    for (const mode of ['Auto', 'High', 'Med', 'Medium', 'Low']) {
      expect(screen.queryByRole('button', { name: mode })).toBeNull();
    }
  });

  it('starts and stops the tour, and a preset ends it', () => {
    render(<PhoneCameraMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tour' }));
    expect(useCameraCommands.getState().touring).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    fireEvent.click(screen.getByRole('button', { name: 'Wash' }));
    expect(useCameraCommands.getState().touring).toBe(false);
    expect(useCameraCommands.getState().request?.preset).toBe('Wash');
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tour' }));
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop Tour' }));
    expect(useCameraCommands.getState().touring).toBe(false);
  });
});
