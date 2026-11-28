import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseXrandrMonitors, planLayout } from './windowLayout.mjs';

const screen = (patch) => ({ label: 'A', left: 0, top: 0, width: 1920, height: 1048, primary: true, ...patch });
const box = (w) => [w.left, w.top, w.width, w.height];

test('one screen is split into two exact halves', () => {
  const plan = planLayout([screen({ top: 32 })]);
  assert.equal(plan.mode, 'split');
  assert.deepEqual(plan.windows.map(box), [
    [0, 32, 960, 1048],
    [960, 32, 960, 1048],
  ]);
});

test('an odd width gives the extra pixel to the right half', () => {
  const plan = planLayout([screen({ width: 1919 })]);
  assert.deepEqual(plan.windows.map((w) => w.width), [959, 960]);
  assert.equal(plan.windows[1].left, 959);
});

test('two screens put one window on each, primary first, even when the primary is on the right', () => {
  const plan = planLayout([screen({ label: 'HDMI-1', left: 0, width: 2560, height: 1440, primary: false }), screen({ label: 'eDP-1', left: 2560, top: 32 })]);
  assert.equal(plan.mode, 'monitors');
  assert.deepEqual(plan.windows.map(box), [
    [2560, 32, 1920, 1048],
    [0, 0, 2560, 1440],
  ]);
  assert.match(plan.windows[0].where, /eDP-1/);
});

test('a screen stacked above the laptop works too', () => {
  const plan = planLayout([screen({ label: 'eDP-1', top: 1080 }), screen({ label: 'DP-1', top: 0, primary: false })]);
  assert.deepEqual(plan.windows.map((w) => w.top), [1080, 0]);
});

test('split keeps both windows on the primary screen even with two screens', () => {
  const plan = planLayout([screen({ label: 'eDP-1' }), screen({ label: 'HDMI-1', left: 1920, primary: false })], 'split');
  assert.equal(plan.mode, 'split');
  assert.ok(plan.windows.every((w) => w.left < 1920));
});

test('monitors with one screen falls back to a split and says so', () => {
  const plan = planLayout([screen()], 'monitors');
  assert.equal(plan.mode, 'split');
  assert.match(plan.note, /only one screen/);
});

test('parses real xrandr --listmonitors output', () => {
  const out = 'Monitors: 2\n 0: +*eDP-1 1920/360x1080/200+0+0  eDP-1\n 1: +HDMI-1 2560/600x1440/340+1920+0  HDMI-1\n';
  assert.deepEqual(parseXrandrMonitors(out), [
    { label: 'eDP-1', primary: true, width: 1920, height: 1080, left: 0, top: 0 },
    { label: 'HDMI-1', primary: false, width: 2560, height: 1440, left: 1920, top: 0 },
  ]);
});
