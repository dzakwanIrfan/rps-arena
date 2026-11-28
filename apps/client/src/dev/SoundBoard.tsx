import { useEffect, useRef, useState } from 'react';
import { CUE_IDS, CUES } from '../audio/cues';
import { MUSIC_LAYERS } from '../audio/music';
import { outputPeakDb, playCue, setMusicLayer, startMusic, stopMusic, useAudio } from '../audio/useAudio';
import { PixelButton } from '../components/ui/PixelButton';
import { ScoreRow } from '../components/ui/ScoreRow';

// ADR 014, doc 04 section 9.3: every cue and variant, the two music layers, a ducking demo, and the measurements of
// the baked samples, for the user's listening approval before the director (phase 10) uses any of it. Numbers come
// from the samples; anything not measured yet says so (R-36).

const NOT_YET = 'not measured yet';
const db = (v: number | undefined) => (v === undefined ? NOT_YET : `${v.toFixed(1)} dBFS`);
const ms = (v: number | undefined) => (v === undefined ? NOT_YET : `${v.toFixed(1)} ms`);
const size = (bytes: number | undefined) =>
  bytes === undefined ? NOT_YET : bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
const MUSIC_BARS = 32;
const METER_WINDOW_MS = 2_000;

export function SoundBoard() {
  const s = useAudio();
  const [meter, setMeter] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const demo = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The output meter: the loudest sample over the last 2 seconds, read while sound can play.
  useEffect(() => {
    if (s.state !== 'running') return;
    const readings: [number, number][] = [];
    const id = setInterval(() => {
      const now = performance.now();
      readings.push([now, outputPeakDb()]);
      while (readings.length && (readings[0]?.[0] ?? now) < now - METER_WINDOW_MS) readings.shift();
      setMeter(Math.max(...readings.map((r) => r[1])));
    }, 150);
    return () => clearInterval(id);
  }, [s.state]);

  useEffect(() => () => {
    if (demo.current) clearTimeout(demo.current);
  }, []);

  const start = () => setNote(startMusic() ? null : `The music is still baking (${s.musicBars} of ${MUSIC_BARS} bars).`);
  const duckDemo = () => {
    const wasPlaying = s.bgmInstances > 0;
    if (!startMusic()) {
      setNote(`The music is still baking (${s.musicBars} of ${MUSIC_BARS} bars).`);
      return;
    }
    setNote(null);
    // Let the music fade in first, so the dip under the stinger is audible.
    demo.current = setTimeout(() => playCue('win-stinger'), wasPlaying ? 0 : 2_000);
  };

  const locked = s.state !== 'running';
  return (
    <div className="sound-board">
      {locked ? <p className="status-line">Sound starts after your first click.</p> : null}
      {s.muted ? <p className="status-line">Sound is muted. Unmute it in the status bar to listen.</p> : null}

      <h3 className="sound-board__heading">Music</h3>
      <div className="px-actions">
        <PixelButton onClick={start}>Start music</PixelButton>
        {MUSIC_LAYERS.map((layer) => (
          <PixelButton key={layer} pressed={s.layers[layer]} onClick={() => setMusicLayer(layer, !s.layers[layer])}>
            {layer === 'menu' ? 'Menu layer' : 'Duel layer'}
          </PixelButton>
        ))}
        <PixelButton onClick={stopMusic}>Stop music</PixelButton>
        <PixelButton onClick={duckDemo}>Ducking demo</PixelButton>
      </div>
      {note ? <p className="status-line">{note}</p> : null}
      <dl className="score">
        <ScoreRow label="Audio" value={s.state} />
        <ScoreRow label="BGM instances" value={String(s.bgmInstances)} />
        <ScoreRow label="Music baked" value={`${s.musicBars} of ${MUSIC_BARS} bars`} />
        <ScoreRow label="Output peak (last 2 s)" value={meter === null || !Number.isFinite(meter) ? NOT_YET : `${meter.toFixed(1)} dBFS`} />
      </dl>
      <p id="sound-board-music" className="sound-board__caption">
        Music layers, measured from the baked loop (mono, 22.05 kHz)
      </p>
      <div className="sound-board__scroll">
        <table className="sound-board__table" aria-labelledby="sound-board-music">
          <thead>
            <tr>
              <th scope="col">Layer</th>
              <th scope="col">RMS</th>
              <th scope="col">Peak</th>
              <th scope="col">Seam jump / jump before</th>
              <th scope="col">Bake</th>
              <th scope="col">Slowest bar</th>
              <th scope="col">Size</th>
            </tr>
          </thead>
          <tbody>
            {MUSIC_LAYERS.map((layer) => {
              const m = s.stats.music[layer];
              return (
                <tr key={layer} data-music-layer={layer}>
                  <th scope="row">{layer}</th>
                  <td>{db(m?.rmsDb)}</td>
                  <td>{db(m?.peakDb)}</td>
                  <td>{m ? `${m.seamJump.toFixed(4)} / ${m.neighbourJump.toFixed(4)}` : NOT_YET}</td>
                  <td>{ms(m?.bakeMs)}</td>
                  <td>{ms(m?.longestSliceMs)}</td>
                  <td>{size(m?.bytes)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 className="sound-board__heading">Effects</h3>
      <p id="sound-board-effects" className="sound-board__caption">
        Every cue of doc 04 section 4, measured from its baked variants
      </p>
      <div className="sound-board__scroll">
        <table className="sound-board__table" aria-labelledby="sound-board-effects">
          <thead>
            <tr>
              <th scope="col">Cue</th>
              <th scope="col">Event</th>
              <th scope="col">Play</th>
              <th scope="col">Peak</th>
              <th scope="col">RMS</th>
              <th scope="col">Bake</th>
              <th scope="col">Size</th>
            </tr>
          </thead>
          <tbody>
            {CUE_IDS.map((id) => {
              const recipe = CUES[id];
              const st = s.stats.cues[id];
              const named = Object.keys(recipe.named ?? {});
              return (
                <tr key={id} data-cue={id}>
                  <th scope="row">{id}</th>
                  <td className="sound-board__event">{recipe.event}</td>
                  <td>
                    <div className="sound-board__plays">
                      {recipe.seeds.map((_, i) => (
                        <PixelButton key={i} aria-label={`Play ${id}, variant ${i + 1}`} onClick={() => playCue(id, { index: i })}>
                          {String(i + 1)}
                        </PixelButton>
                      ))}
                      {named.map((name) => (
                        <PixelButton key={name} aria-label={`Play ${id}, ${name}`} onClick={() => playCue(id, { variant: name })}>
                          {name}
                        </PixelButton>
                      ))}
                      {id === 'hyoshigi-double' ? (
                        <PixelButton aria-label="Play hyoshigi-double, soft (clash faceoff)" onClick={() => playCue(id, { levelDb: -16 })}>
                          soft
                        </PixelButton>
                      ) : null}
                    </div>
                  </td>
                  <td>{db(st?.peakDb)}</td>
                  <td>{db(st?.rmsDb)}</td>
                  <td>{ms(st?.bakeMs)}</td>
                  <td>{size(st?.bytes)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
