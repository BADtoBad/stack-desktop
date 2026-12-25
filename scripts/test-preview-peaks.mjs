// Run with Node 24 using node --test scripts/test-preview-peaks.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { previewPeaks } from '../src/utils/previewPeaks.ts';

test('preview allocation is bounded and the final sample is represented', () => {
  for (const length of [0, 1, 2, 191, 192, 193, 999, 2048, 16000]) {
    const source = new Float32Array(length);
    if (length) source[length - 1] = 1;
    const bins = previewPeaks(source);
    assert.equal(bins.byteLength, Math.min(192, length));
    if (length) assert.equal(bins.at(-1), 255);
  }
});

test('a short transient survives reduction and the input is unchanged', () => {
  const source = Object.freeze([0, -0.75, 0, 0, 1.1, 0]);
  assert.deepEqual([...previewPeaks(source, 2)], [191, 255]);
  assert.deepEqual([...previewPeaks([0, 0.5, 1])], [0, 128, 255]);
});
