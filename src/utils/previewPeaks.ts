// Only thumbnails use this representation. The editor reads the original peaks directly.
export function previewPeaks(samples: ArrayLike<number>, limit = 192): Uint8Array {
  const count = Math.min(samples.length, limit);
  const peaks = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const end = Math.floor(((i + 1) * samples.length) / count);
    let peak = 0;
    for (let j = Math.floor((i * samples.length) / count); j < end; j++) {
      peak = Math.max(peak, Math.abs(samples[j]));
    }
    peaks[i] = Math.round(Math.min(peak, 1) * 255);
  }
  return peaks;
}
