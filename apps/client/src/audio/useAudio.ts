import { useSyncExternalStore } from 'react';
import { audio, type AudioSnapshot, type PlayOptions } from './audioManager';
import type { CueId } from './cues';
import type { MusicLayer } from './music';

// The HUD, the Account card, and the Debug Drawer read the sound state here and change it through these actions; no
// component holds an AudioContext or a node (doc 04 section 3.1).
export const useAudio = (): AudioSnapshot => useSyncExternalStore(audio.subscribe, audio.snapshot, audio.snapshot);

export const setMuted = (muted: boolean): void => audio.setMuted(muted);
export const setMusic = (level: number): void => audio.setMusic(level);
export const setEffects = (level: number): void => audio.setEffects(level);
// "Test sound" plays the opening clack of a round, the most recognisable cue.
export const testSound = (): boolean => audio.play('hyoshigi-double');

// The Sound board (#__ui) and, from phase 10, the director: play a cue and drive the music.
export const playCue = (id: CueId, options?: PlayOptions): boolean => audio.play(id, options);
export const startMusic = (): boolean => audio.startMusic();
export const setMusicLayer = (layer: MusicLayer, on: boolean): void => audio.setLayer(layer, on);
export const stopMusic = (): void => audio.stopMusic();
export const outputPeakDb = (): number => audio.peakDb();

export const percent = (level: number): string => `${Math.round(level * 100)}%`;
