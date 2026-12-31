export function buildRoundedOrthoPath(points: Array<{ x: number; y: number }>, maxRadius = 8): string {
  if (points.length < 2) return "";
  const pts: Array<{ x: number; y: number }> = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const prev = pts[pts.length - 1]!;
    const cur = points[i]!;
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) > 0.5) pts.push(cur);
  }
  if (pts.length < 2) return "";

  let d = `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!;
    const cur = pts[i]!;
    const next = pts[i + 1]!;
    const v1x = cur.x - prev.x;
    const v1y = cur.y - prev.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    const r = Math.min(maxRadius, len1 * 0.48, len2 * 0.48);
    if (r < 0.5) {
      d += ` L ${cur.x.toFixed(2)} ${cur.y.toFixed(2)}`;
      continue;
    }
    const p1x = cur.x - (v1x / len1) * r;
    const p1y = cur.y - (v1y / len1) * r;
    const p2x = cur.x + (v2x / len2) * r;
    const p2y = cur.y + (v2y / len2) * r;
    d += ` L ${p1x.toFixed(2)} ${p1y.toFixed(2)} Q ${cur.x.toFixed(2)} ${cur.y.toFixed(2)} ${p2x.toFixed(2)} ${p2y.toFixed(2)}`;
  }
  const last = pts[pts.length - 1]!;
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return d;
}
