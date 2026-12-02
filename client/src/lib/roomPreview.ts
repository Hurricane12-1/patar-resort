export const PREVIEW_WIDTH = 272;

const GAP = 10;
const EDGE = 16;
const MIN_SPACE_ABOVE = 220;

export interface PreviewAnchor {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

export interface PreviewPlacement {
  left: number;
  top: number;
  above: boolean;
}

/** Above the card when there is room, below it near the top of the screen, and never past either edge. */
export function previewPlacement(anchor: PreviewAnchor, viewportWidth: number): PreviewPlacement {
  const half = PREVIEW_WIDTH / 2;
  const minCentre = EDGE + half;
  const maxCentre = Math.max(minCentre, viewportWidth - EDGE - half);
  const centre = anchor.left + anchor.width / 2;
  const above = anchor.top >= MIN_SPACE_ABOVE;
  return {
    left: Math.min(Math.max(centre, minCentre), maxCentre),
    top: above ? anchor.top - GAP : anchor.bottom + GAP,
    above,
  };
}
