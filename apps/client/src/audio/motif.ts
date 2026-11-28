// The game's sound logo (doc 04 section 1.2): five koto notes in the yo scale, one bar of 4/4 at 92 BPM. The win
// stinger, the loss stinger (in the in scale), the rematch chime, and the music all draw from this one phrase, so the
// game is recognisable by ear.

export const BPM = 92;
export const BEAT_MS = 60_000 / BPM;

export interface MotifNote {
  note: string;
  // Start and length in beats.
  at: number;
  beats: number;
}

// D4, E4, A4, G4, E4 with the rhythm 1/8, 1/8, 1/4, 1/8, dotted 1/4 (in beats: 0.5, 0.5, 1, 0.5, 1.5).
export const MOTIF: readonly MotifNote[] = [
  { note: 'D4', at: 0, beats: 0.5 },
  { note: 'E4', at: 0.5, beats: 0.5 },
  { note: 'A4', at: 1, beats: 1 },
  { note: 'G4', at: 2, beats: 0.5 },
  { note: 'E4', at: 2.5, beats: 1.5 },
];

export const MOTIF_BEATS = 4;

export const YO = ['D', 'E', 'G', 'A', 'B'] as const;
export const IN = ['D', 'Eb', 'G', 'A', 'Bb'] as const;
