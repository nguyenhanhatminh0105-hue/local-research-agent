import { scaleDims, evenlySpacedTimes } from '../../extension/src/media/frames.js';

test('scaleDims shrinks the long side to 1280 and keeps the shape', () => {
  expect(scaleDims(2560, 1440)).toEqual({ w: 1280, h: 720 });
  expect(scaleDims(1000, 3000)).toEqual({ w: 427, h: 1280 });
});

test('scaleDims never enlarges', () => {
  expect(scaleDims(800, 600)).toEqual({ w: 800, h: 600 });
});

test('scaleDims never returns a zero side', () => {
  expect(scaleDims(10000, 2)).toEqual({ w: 1280, h: 1 });
});

test('evenlySpacedTimes spreads at most 12 frames across the video', () => {
  const t = evenlySpacedTimes(30);
  expect(t.length).toBe(12);
  expect(t[0]).toBe(1.25);
  expect(t.at(-1)).toBe(28.75);
});

test('short videos get one frame per second', () => {
  expect(evenlySpacedTimes(4)).toEqual([0.5, 1.5, 2.5, 3.5]);
  expect(evenlySpacedTimes(0.4)).toEqual([0.2]);
});

test('a broken duration still gives one frame', () => {
  expect(evenlySpacedTimes(NaN)).toEqual([0]);
  expect(evenlySpacedTimes(Infinity)).toEqual([0]);
});
