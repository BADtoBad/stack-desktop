import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usePackCover } from '../../hooks/usePackCover';
import { waitForScrollSettled } from '../../hooks/useScrollActivity';
import { packService } from '../../services/packService';
import type { Asset } from '../../types';

interface PackCoverProps {
  asset?: Pick<Asset, 'id' | 'type' | 'updatedAt' | 'packId'>;
  packId?: string | null;
  packRoot: string | null;
  packName: string | null;
  /** Pixel size for fixed dimensions, or "full" to fill the parent container */
  size?: number | 'full';
}

/** Prefer embedded art, then folder artwork, then a sibling cover from the same pack. */
export function PackCover({ asset, packId, packRoot, packName, size = 38 }: PackCoverProps) {
  const id = asset?.type === 'sample' ? asset.id : null;
  const { data: embedded, isPending: loadingAsset } = useQuery({
    queryKey: ['packs', 'embedded-cover', id, asset?.updatedAt],
    enabled: !!id,
    queryFn: async ({ signal }) => {
      await waitForScrollSettled();
      if (!id || signal.aborted) return null;
      return packService.getAssetCover(id);
    },
    staleTime: Infinity,
    gcTime: 90_000,
    retry: false,
  });
  const [failed, setFailed] = useState<string[]>([]);
  const artwork = embedded && !failed.includes(embedded) ? embedded : null;
  const { data: folder, isPending: loadingFolder } = usePackCover(artwork ? null : packRoot);
  const explicit = folder && !failed.includes(folder) ? folder : null;
  const sharedId = asset ? (id ? asset.packId : null) : packId;
  // All visible rows and the player share one lookup, including negative results.
  const { data: shared } = useQuery({
    queryKey: ['packs', 'shared-cover', sharedId],
    enabled: !!sharedId && !artwork && !explicit && !(id && loadingAsset) && !(packRoot && loadingFolder),
    queryFn: async () => {
      await waitForScrollSettled();
      return sharedId ? packService.getSharedPackCover(sharedId) : null;
    },
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    retry: false,
  });
  const coverUrl = artwork ?? explicit ?? shared;

  const label = packName ?? packRoot?.split(/[/\\]/).filter(Boolean).pop() ?? '?';

  const isFull = size === 'full';
  const style = isFull
    ? { width: '100%', height: '100%' }
    : { width: size, height: size, minWidth: size, minHeight: size };

  if (coverUrl && !failed.includes(coverUrl)) {
    return (
      <img
        src={coverUrl}
        alt={label}
        style={style}
        className="object-cover"
        onError={() => setFailed((urls) => [...urls.slice(-2), coverUrl])}
        draggable={false}
      />
    );
  }

  return <Sleeve name={label} style={style} />;
}

// Deterministic artwork keeps folders visually distinct without writing cover files.
const inks = [
  ['#193c44', '#428780', '#c9fff2'],
  ['#422038', '#b45666', '#ffb58b'],
  ['#21204d', '#6d66aa', '#dccaff'],
  ['#433115', '#b07844', '#ffda8d'],
  ['#142d55', '#457cab', '#bdeaff'],
  ['#263827', '#61854a', '#e3ffa0'],
];

function Sleeve({ name, style }: { name: string; style: React.CSSProperties }) {
  const uid = useId().replaceAll(':', '');
  const key = Array.from(name).reduce(
    (h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0,
    2166136261
  );
  const index = Number(name.match(/^(\d+) /)?.[1] ?? key);
  const [dark, mid, light] = inks[index % inks.length];
  const shape = index % 4;
  return (
    <svg viewBox="0 0 64 64" style={style} className="rounded" role="img" aria-label={name}>
      <title>{name}</title>
      <defs>
        <linearGradient id={uid} x1="0" x2="1" y1="0" y2="1">
          <stop stopColor={dark} />
          <stop offset="1" stopColor={mid} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={'url(#' + uid + ')'} />
      <g fill="none" stroke={light} strokeOpacity="0.68" strokeWidth="1.35">
        {Array.from({ length: 11 }, (_, i) => {
          if (shape === 0)
            return (
              <ellipse
                key={i}
                cx="32"
                cy="32"
                rx={8 + i * 2.1}
                ry={6 + i * 1.7}
                transform={'rotate(' + (i * 10 - 25) + ' 32 32)'}
              />
            );
          if (shape === 1)
            return (
              <path
                key={i}
                d={
                  'M-2 ' +
                  (19 + i * 3) +
                  ' Q18 ' +
                  (-2 + i * 4) +
                  ' 32 ' +
                  (26 + i * 2) +
                  ' T68 ' +
                  (9 + i * 4)
                }
              />
            );
          if (shape === 2)
            return (
              <rect
                key={i}
                x={7 + i * 1.95}
                y={7 + i * 1.95}
                width={50 - i * 3.9}
                height={50 - i * 3.9}
                transform={'rotate(' + i * 5 + ' 32 32)'}
              />
            );
          return (
            <path
              key={i}
              d={
                'M' +
                (7 + i * 5) +
                ' ' +
                (32 - 24 * Math.abs(Math.sin(i * 0.42))) +
                'v' +
                48 * Math.abs(Math.sin(i * 0.42))
              }
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          );
        })}
      </g>
    </svg>
  );
}
