/** Single solid path keeps the silhouette clear on small, high-density displays. */
export function PlaybackGlyph({ playing }: { playing: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      {playing ? (
        <rect x="3.5" y="3.5" width="13" height="13" rx="2" />
      ) : (
        <path d="M4 3.8C4 2.5 5.4 1.7 6.5 2.4L17 8.6C18.1 9.2 18.1 10.8 17 11.4L6.5 17.6C5.4 18.3 4 17.5 4 16.2Z" />
      )}
    </svg>
  );
}
