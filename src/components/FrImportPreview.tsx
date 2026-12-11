import { useMemo } from "react";
import type { FrPoint } from "../dsp/targets";
import type { Translations } from "../i18n";

interface FrImportPreviewProps {
  points: FrPoint[];
  t: Translations;
}

export function FrImportPreview({ points, t }: FrImportPreviewProps) {
  const limits = useMemo(() => {
    let minFreq = Infinity;
    let maxFreq = -Infinity;
    let minDb = Infinity;
    let maxDb = -Infinity;
    for (const { freq, db } of points) {
      minFreq = Math.min(minFreq, freq);
      maxFreq = Math.max(maxFreq, freq);
      minDb = Math.min(minDb, db);
      maxDb = Math.max(maxDb, db);
    }
    return { minFreq, maxFreq, minDb, maxDb };
  }, [points]);

  if (!points.length) return null;

  return (
    <ul className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] leading-snug text-[var(--muted)] tabular-nums">
      <li>{t.frLoadedSummary(points.length)}</li>
      <li>{t.frPreviewRange(limits.minFreq, limits.maxFreq)}</li>
      <li>{t.frPreviewLevels(limits.minDb, limits.maxDb)}</li>
    </ul>
  );
}
