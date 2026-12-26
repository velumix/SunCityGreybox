import { clamp, isoRotateXZ, worldToScreen2D, worldToScreenIso } from './camera';
import type { IsoHitPoly, ScreenPoint } from './camera';
import type {
  CameraState,
  ExistingBuilding,
  Intersection,
  IslandDistrict,
  MapEntityRef,
  MapLayers,
  PlannedBuilding,
  Polygon2D,
  RoadCurve,
  RoadGroup,
  TurfNode,
  ViewMode,
} from './types';

import type { MiamiRefLandmark } from './data/miamiOverlay';

export interface RenderContextData {
  districts: readonly IslandDistrict[];
  roads: readonly RoadCurve[];
  intersections: readonly Intersection[];
  landPolys: readonly Polygon2D[];
  beachPolys: readonly Polygon2D[];
  roadPolys: readonly Polygon2D[];
  blockPolys: readonly Polygon2D[];
  miamiRefBuildings: readonly Polygon2D[];
  miamiRefLandmarks: readonly MiamiRefLandmark[];
  existing: readonly ExistingBuilding[];
  planned: readonly PlannedBuilding[];
  turf: readonly TurfNode[];
  layers: MapLayers;
  cam: CameraState;
  viewMode: ViewMode;
  cw: number;
  ch: number;
  selected: MapEntityRef | null;
  hovered: MapEntityRef | null;
}

const ROAD_COLORS: Record<RoadGroup, string> = {
  OceanDrive: '#38e8ff',
  CollinsAve: '#b57bff',
  WashingtonAve: '#ffb84d',
  WideRoads: '#64748b',
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#38e8ff').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function isSameRef(a: MapEntityRef | null, kind: MapEntityRef['kind'], id: string): boolean {
  return a !== null && a.kind === kind && a.item.id === id;
}

function traceWorldPoly2D(
  ctx: CanvasRenderingContext2D,
  poly: Polygon2D,
  cam: CameraState,
  cw: number,
  ch: number,
): void {
  if (poly.length < 3) return;
  const p0 = worldToScreen2D(poly[0][0], poly[0][1], cam, cw, ch);
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  for (let i = 1; i < poly.length; i++) {
    const p = worldToScreen2D(poly[i][0], poly[i][1], cam, cw, ch);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

export function renderMap(ctx: CanvasRenderingContext2D, data: RenderContextData): IsoHitPoly[] {
  ctx.clearRect(0, 0, data.cw, data.ch);
  if (data.viewMode === 'iso') {
    return renderIso(ctx, data);
  }
  render2D(ctx, data);
  return [];
}

function drawPeninsulaAndWater2D(ctx: CanvasRenderingContext2D, data: RenderContextData): void {
  const { cam, cw, ch } = data;

  // Deep ocean backdrop glow
  const oceanStart = worldToScreen2D(920, 0, cam, cw, ch).x;
  if (oceanStart < cw) {
    const grad = ctx.createLinearGradient(
      oceanStart,
      0,
      Math.min(cw, oceanStart + 380 * cam.zoom + 160),
      0,
    );
    grad.addColorStop(0, 'rgba(56, 232, 255, 0)');
    grad.addColorStop(0.35, 'rgba(56, 232, 255, 0.09)');
    grad.addColorStop(1, 'rgba(14, 165, 233, 0.2)');
    ctx.fillStyle = grad;
    ctx.fillRect(Math.max(0, oceanStart), 0, cw - Math.max(0, oceanStart), ch);
  }

  // Real Studio surveyed peninsula landmass
  ctx.save();
  for (const poly of data.landPolys) {
    traceWorldPoly2D(ctx, poly, cam, cw, ch);
    ctx.fillStyle = '#0e1422';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.36)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Real Studio beach / sand coastline
  for (const poly of data.beachPolys) {
    traceWorldPoly2D(ctx, poly, cam, cw, ch);
    ctx.fillStyle = 'rgba(255, 184, 77, 0.11)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 184, 77, 0.32)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

function drawGrid2D(ctx: CanvasRenderingContext2D, data: RenderContextData): void {
  const { cam, cw, ch } = data;
  if (!data.layers.grid) return;

  const step = cam.zoom < 0.18 ? 400 : cam.zoom < 0.4 ? 200 : 100;
  const tl = { x: cam.x - (cw * 0.5) / cam.zoom, z: cam.z + (ch * 0.5) / cam.zoom };
  const br = { x: cam.x + (cw * 0.5) / cam.zoom, z: cam.z - (ch * 0.5) / cam.zoom };

  const startX = Math.floor(tl.x / step) * step;
  const endX = Math.ceil(br.x / step) * step;
  const startZ = Math.floor(br.z / step) * step;
  const endZ = Math.ceil(tl.z / step) * step;

  ctx.save();
  ctx.lineWidth = 1;
  for (let wx = startX; wx <= endX; wx += step) {
    const sx = worldToScreen2D(wx, 0, cam, cw, ch).x;
    ctx.strokeStyle = wx % (step * 4) === 0 ? 'rgba(148,163,184,0.08)' : 'rgba(148,163,184,0.03)';
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, ch);
    ctx.stroke();
  }
  for (let wz = startZ; wz <= endZ; wz += step) {
    const sy = worldToScreen2D(0, wz, cam, cw, ch).y;
    ctx.strokeStyle = wz % (step * 4) === 0 ? 'rgba(148,163,184,0.08)' : 'rgba(148,163,184,0.03)';
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(cw, sy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawDistricts2D(ctx: CanvasRenderingContext2D, data: RenderContextData): void {
  if (!data.layers.districts) return;
  const { cam, cw, ch } = data;

  for (const d of data.districts) {
    const tl = worldToScreen2D(d.minX, d.maxZ, cam, cw, ch);
    const w = (d.maxX - d.minX) * cam.zoom;
    const h = (d.maxZ - d.minZ) * cam.zoom;
    if (tl.x + w < -60 || tl.x > cw + 60 || tl.y + h < -60 || tl.y > ch + 60) continue;

    ctx.save();
    ctx.fillStyle = hexToRgba(d.color, d.protected ? 0.038 : 0.024);
    ctx.fillRect(tl.x, tl.y, w, h);

    ctx.strokeStyle = hexToRgba(d.color, d.protected ? 0.44 : 0.28);
    ctx.lineWidth = d.protected ? 1.4 : 1;
    ctx.setLineDash(d.protected ? [9, 5] : [5, 5]);
    ctx.strokeRect(tl.x, tl.y, w, h);
    ctx.setLineDash([]);

    if (w > 92 && h > 44) {
      const title = d.displayName.toUpperCase();
      const tag = d.protected ? 'SAFE ZONE' : 'DISTRICT';
      ctx.font = '700 10px Inter, sans-serif';
      const tw = Math.max(ctx.measureText(title).width, ctx.measureText(tag).width) + 16;
      const bx = clamp(tl.x + 8, 12, cw - tw - 12);
      const by = clamp(tl.y + 8, 62, ch - 46);
      if (bx >= tl.x && bx + tw <= tl.x + w && by >= tl.y && by + 28 <= tl.y + h) {
        ctx.fillStyle = 'rgba(7, 11, 22, 0.84)';
        ctx.strokeStyle = hexToRgba(d.color, 0.55);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 28, 6);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(title, bx + 8, by + 4);
        ctx.font = '700 8px monospace';
        ctx.fillStyle = d.protected ? '#34f5c5' : d.color;
        ctx.fillText(tag, bx + 8, by + 16);
      }
    }
    ctx.restore();
  }
}

function drawBlocksAndRoads2D(ctx: CanvasRenderingContext2D, data: RenderContextData): void {
  const { cam, cw, ch } = data;

  // 1) Razor-smooth vector asphalt road corridors underneath
  if (data.layers.roads) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of data.roads) {
      const a = worldToScreen2D(r.ax, r.az, cam, cw, ch);
      const c = worldToScreen2D(r.cx, r.cz, cam, cw, ch);
      const b = worldToScreen2D(r.bx, r.bz, cam, cw, ch);
      ctx.strokeStyle = '#151d30';
      ctx.lineWidth = Math.max(3, r.width * cam.zoom);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
      ctx.stroke();
    }
    for (const it of data.intersections) {
      const p = worldToScreen2D(it.x, it.z, cam, cw, ch);
      ctx.fillStyle = '#192238';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(2, it.r * 0.6 * cam.zoom), 0, Math.PI * 2);
      ctx.fill();
    }
    for (const r of data.roads) {
      const a = worldToScreen2D(r.ax, r.az, cam, cw, ch);
      const c = worldToScreen2D(r.cx, r.cz, cam, cw, ch);
      const b = worldToScreen2D(r.bx, r.bz, cam, cw, ch);
      ctx.strokeStyle = hexToRgba(ROAD_COLORS[r.group], 0.52);
      ctx.lineWidth = Math.max(1, 2.8 * cam.zoom);
      ctx.setLineDash([Math.max(4, 14 * cam.zoom), Math.max(3, 10 * cam.zoom)]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 2) Smooth SDF-surveyed curved sidewalk blocks cleanly raised between avenues
  if (data.layers.pads) {
    ctx.save();
    for (const poly of data.blockPolys) {
      traceWorldPoly2D(ctx, poly, cam, cw, ch);
      ctx.fillStyle = 'rgba(22, 31, 50, 0.84)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.42)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawExistingBuildings2D(ctx: CanvasRenderingContext2D, data: RenderContextData): void {
  if (!data.layers.existing) return;
  const { cam, cw, ch, selected, hovered } = data;

  ctx.save();
  for (const b of data.existing) {
    if (b.isUtility) continue;
    const isSel = isSameRef(selected, 'existing', b.id);
    const isHov = isSameRef(hovered, 'existing', b.id);

    if (b.poly && b.poly.length >= 3) {
      traceWorldPoly2D(ctx, b.poly, cam, cw, ch);
    } else {
      const tl = worldToScreen2D(b.x - b.sx * 0.5, b.z + b.sz * 0.5, cam, cw, ch);
      ctx.beginPath();
      ctx.rect(tl.x, tl.y, b.sx * cam.zoom, b.sz * cam.zoom);
    }

    ctx.fillStyle = isSel
      ? 'rgba(56, 232, 255, 0.34)'
      : isHov
        ? 'rgba(148, 163, 184, 0.42)'
        : 'rgba(100, 116, 139, 0.34)';
    ctx.fill();

    ctx.strokeStyle = isSel ? '#38e8ff' : isHov ? '#f8fafc' : 'rgba(148, 163, 184, 0.72)';
    ctx.lineWidth = isSel ? 2.2 : isHov ? 1.6 : 1.05;
    ctx.stroke();
  }
  ctx.restore();
}

function drawParcelDimensions(
  ctx: CanvasRenderingContext2D,
  poly: Polygon2D,
  edgeLengths: readonly number[] | undefined,
  cam: CameraState,
  cw: number,
  ch: number,
  highlight: boolean,
): void {
  if (poly.length < 3) return;
  ctx.save();
  ctx.font = highlight ? '700 9.5px monospace' : '600 8.2px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const sa = worldToScreen2D(a[0], a[1], cam, cw, ch);
    const sb = worldToScreen2D(b[0], b[1], cam, cw, ch);
    const segPx = Math.hypot(sb.x - sa.x, sb.y - sa.y);
    if (segPx < (highlight ? 26 : 44)) continue;

    const len = edgeLengths?.[i] ?? Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 10) / 10;
    const mx = (sa.x + sb.x) * 0.5;
    const my = (sa.y + sb.y) * 0.5;
    const label = `${len}s`;
    const tw = ctx.measureText(label).width;

    ctx.fillStyle = 'rgba(7, 10, 18, 0.86)';
    ctx.fillRect(mx - tw * 0.5 - 3, my - 6, tw + 6, 12);
    ctx.fillStyle = highlight ? '#38e8ff' : 'rgba(203, 213, 225, 0.82)';
    ctx.fillText(label, mx, my);
  }
  ctx.restore();
}

function drawPlannedParcels2D(ctx: CanvasRenderingContext2D, data: RenderContextData): void {
  if (!data.layers.planned) return;
  const { cam, cw, ch, selected, hovered } = data;

  ctx.save();
  for (const l of data.planned) {
    const pCenter = worldToScreen2D(l.x, l.z, cam, cw, ch);
    const radPx = Math.max(l.sx, l.sz) * cam.zoom;
    if (
      pCenter.x + radPx < -40 ||
      pCenter.x - radPx > cw + 40 ||
      pCenter.y + radPx < -40 ||
      pCenter.y - radPx > ch + 40
    ) {
      continue;
    }

    const isSel = isSameRef(selected, 'planned', l.id);
    const isHov = isSameRef(hovered, 'planned', l.id);
    const col =
      l.status === 'approved' ? '#22c55e' : l.status === 'needs-change' ? '#ff7a59' : l.color;

    const poly: Polygon2D =
      l.polygon && l.polygon.length >= 3
        ? l.polygon
        : [
            [l.x - l.sx * 0.5, l.z - l.sz * 0.5],
            [l.x + l.sx * 0.5, l.z - l.sz * 0.5],
            [l.x + l.sx * 0.5, l.z + l.sz * 0.5],
            [l.x - l.sx * 0.5, l.z + l.sz * 0.5],
          ];

    // 1) Outer cadastral parcel boundary (property line)
    traceWorldPoly2D(ctx, poly, cam, cw, ch);
    ctx.fillStyle = hexToRgba(col, isSel ? 0.34 : isHov ? 0.25 : 0.14);
    ctx.fill();

    ctx.strokeStyle = isSel ? '#ffffff' : col;
    ctx.lineWidth = isSel ? 2.4 : isHov ? 1.8 : 1.2;
    ctx.setLineDash([]);
    ctx.stroke();

    // 2) Inner buildable envelope (setback line) when zoomed in or selected
    if (l.buildablePoly && l.buildablePoly.length >= 3 && (cam.zoom >= 0.32 || isSel || isHov)) {
      traceWorldPoly2D(ctx, l.buildablePoly, cam, cw, ch);
      ctx.strokeStyle = hexToRgba(col, isSel ? 0.85 : 0.45);
      ctx.lineWidth = 0.9;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 3) Survey corner monuments (tiny crisp dots on vertices when zoomed in)
    if (cam.zoom >= 0.55 || isSel) {
      ctx.fillStyle = isSel ? '#ffffff' : col;
      for (const [vx, vz] of poly) {
        const sp = worldToScreen2D(vx, vz, cam, cw, ch);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, isSel ? 2.6 : 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4) Edge dimension callouts on selected/hovered OR close zoom
    if (isSel || isHov || cam.zoom >= 0.72) {
      drawParcelDimensions(ctx, poly, l.edgeLengths, cam, cw, ch, isSel || isHov);
    }
  }
  ctx.restore();
}

function drawTurf2D(ctx: CanvasRenderingContext2D, data: RenderContextData): void {
  if (!data.layers.turf) return;
  const { cam, cw, ch, selected, hovered } = data;

  ctx.save();
  for (const t of data.turf) {
    const p = worldToScreen2D(t.x, t.z, cam, cw, ch);
    const r = t.radius * cam.zoom;
    if (p.x + r < -20 || p.x - r > cw + 20 || p.y + r < -20 || p.y - r > ch + 20) continue;

    const isSel = isSameRef(selected, 'turf', t.id);
    const isHov = isSameRef(hovered, 'turf', t.id);

    ctx.fillStyle = hexToRgba(t.color, isSel ? 0.22 : isHov ? 0.16 : 0.08);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = isSel ? '#fff' : hexToRgba(t.color, 0.72);
    ctx.lineWidth = isSel ? 2.2 : 1.25;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawLabels2D(ctx: CanvasRenderingContext2D, data: RenderContextData): void {
  if (!data.layers.labels) return;
  const { cam, cw, ch } = data;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (data.layers.existing) {
    for (const b of data.existing) {
      if (b.isUtility) continue;
      const p = worldToScreen2D(b.x, b.z, cam, cw, ch);
      const w = b.sx * cam.zoom;
      const h = b.sz * cam.zoom;
      if (w < 26 || h < 14) continue;
      if (p.x < -80 || p.x > cw + 80 || p.y < -30 || p.y > ch + 30) continue;

      const fontSize = clamp(Math.round(9.5 * Math.sqrt(cam.zoom * 2.2)), 8.5, 12);
      ctx.font = `600 ${fontSize}px Inter, sans-serif`;
      const label = b.name.length > 22 && w < 85 ? b.name.slice(0, 19) + '…' : b.name;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(7, 10, 18, 0.8)';
      ctx.fillRect(p.x - tw * 0.5 - 3, p.y - fontSize * 0.65, tw + 6, fontSize * 1.3);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(label, p.x, p.y);
    }
  }

  if (data.layers.planned) {
    for (const l of data.planned) {
      const p = worldToScreen2D(l.x, l.z, cam, cw, ch);
      const w = (l.frontageStuds ?? l.sx) * cam.zoom;
      const h = (l.depthStuds ?? l.sz) * cam.zoom;
      if (Math.min(w, h) < 16) continue;
      if (p.x < -80 || p.x > cw + 80 || p.y < -30 || p.y > ch + 30) continue;

      const detailed = cam.zoom >= 0.46 && w > 48;
      const line1 = detailed ? `${l.id} · ${l.zoningCode ?? ''}` : l.id;
      ctx.font = `700 ${detailed ? 9.5 : 8.5}px monospace`;
      const tw = ctx.measureText(line1).width;
      ctx.fillStyle = 'rgba(7, 10, 18, 0.82)';
      ctx.fillRect(p.x - tw * 0.5 - 3, p.y - 6, tw + 6, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(line1, p.x, p.y);

      if (detailed && l.areaM2) {
        const sub = `${Math.round(l.areaM2)}m²`;
        ctx.font = '600 8px monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(sub, p.x, p.y + 11);
      }
    }
  }

  ctx.restore();
}

function drawMiamiRefOverlay2D(ctx: CanvasRenderingContext2D, data: RenderContextData): void {
  if (!data.layers.miamiRef) return;
  const { cam, cw, ch } = data;

  ctx.save();
  ctx.fillStyle = 'rgba(255, 184, 77, 0.08)';
  ctx.strokeStyle = 'rgba(255, 184, 77, 0.28)';
  ctx.lineWidth = 0.8;
  for (const poly of data.miamiRefBuildings) {
    traceWorldPoly2D(ctx, poly, cam, cw, ch);
    ctx.fill();
    ctx.stroke();
  }

  if (cam.zoom >= 0.22) {
    ctx.font = '700 8.5px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lm of data.miamiRefLandmarks) {
      const p = worldToScreen2D(lm.x, lm.z, cam, cw, ch);
      if (p.x < -80 || p.x > cw + 80 || p.y < -30 || p.y > ch + 30) continue;
      const tag = lm.kind === 'park' ? `★ ${lm.name}` : lm.name;
      const tw = ctx.measureText(tag).width;
      ctx.fillStyle = 'rgba(18, 12, 6, 0.85)';
      ctx.fillRect(p.x - tw * 0.5 - 3, p.y - 6, tw + 6, 12);
      ctx.fillStyle = lm.kind === 'park' ? '#34f5c5' : '#ffb84d';
      ctx.fillText(tag, p.x, p.y);
    }
  }
  ctx.restore();
}

function render2D(ctx: CanvasRenderingContext2D, data: RenderContextData): void {
  drawPeninsulaAndWater2D(ctx, data);
  drawGrid2D(ctx, data);
  drawDistricts2D(ctx, data);
  drawBlocksAndRoads2D(ctx, data);
  drawMiamiRefOverlay2D(ctx, data);
  drawExistingBuildings2D(ctx, data);
  drawPlannedParcels2D(ctx, data);
  drawTurf2D(ctx, data);
  drawLabels2D(ctx, data);
}

// ---------- 2.5D ISOMETRIC RENDERER (True Extruded Polygons) ----------

function drawIsoPoly(
  ctx: CanvasRenderingContext2D,
  pts: readonly ScreenPoint[],
  fill: string,
  stroke: string,
  lw = 1,
): void {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function renderIso(ctx: CanvasRenderingContext2D, data: RenderContextData): IsoHitPoly[] {
  const { cam, cw, ch, selected, hovered } = data;
  const hitList: IsoHitPoly[] = [];

  for (const poly of data.landPolys) {
    const pts = poly.map(([x, z]) => worldToScreenIso(x, 0, z, cam, cw, ch));
    drawIsoPoly(ctx, pts, '#0e1422', 'rgba(56, 232, 255, 0.3)', 1.2);
  }

  if (data.layers.pads) {
    for (const poly of data.blockPolys) {
      const pts = poly.map(([x, z]) => worldToScreenIso(x, 0.3, z, cam, cw, ch));
      drawIsoPoly(ctx, pts, 'rgba(24, 34, 54, 0.7)', 'rgba(100, 116, 139, 0.32)', 1);
    }
  }

  if (data.layers.roads) {
    for (const poly of data.roadPolys) {
      const pts = poly.map(([x, z]) => worldToScreenIso(x, 0.5, z, cam, cw, ch));
      drawIsoPoly(ctx, pts, '#131a2a', 'rgba(56, 232, 255, 0.14)', 1);
    }
  }

  interface ExtrudedItem {
    depth: number;
    poly: Polygon2D;
    h: number;
    cx: number;
    cz: number;
    color: string;
    label: string;
    ref: MapEntityRef;
  }

  const items: ExtrudedItem[] = [];

  if (data.layers.existing) {
    for (const b of data.existing) {
      if (b.isUtility) continue;
      const poly: Polygon2D =
        b.poly && b.poly.length >= 3
          ? b.poly
          : [
              [b.x - b.sx * 0.5, b.z - b.sz * 0.5],
              [b.x + b.sx * 0.5, b.z - b.sz * 0.5],
              [b.x + b.sx * 0.5, b.z + b.sz * 0.5],
              [b.x - b.sx * 0.5, b.z + b.sz * 0.5],
            ];
      const [rx, rz] = isoRotateXZ(b.x - cam.x, b.z - cam.z, cam.isoQuad);
      items.push({
        depth: rx + rz,
        poly,
        h: Math.max(12, b.sy),
        cx: b.x,
        cz: b.z,
        color: '#64748b',
        label: b.name,
        ref: { kind: 'existing', item: b },
      });
    }
  }

  if (data.layers.planned) {
    for (const l of data.planned) {
      const poly: Polygon2D =
        l.buildablePoly && l.buildablePoly.length >= 3
          ? l.buildablePoly
          : l.polygon && l.polygon.length >= 3
            ? l.polygon
            : [
                [l.x - l.sx * 0.5, l.z - l.sz * 0.5],
                [l.x + l.sx * 0.5, l.z - l.sz * 0.5],
                [l.x + l.sx * 0.5, l.z + l.sz * 0.5],
                [l.x - l.sx * 0.5, l.z + l.sz * 0.5],
              ];
      const [rx, rz] = isoRotateXZ(l.x - cam.x, l.z - cam.z, cam.isoQuad);
      const col =
        l.status === 'approved' ? '#22c55e' : l.status === 'needs-change' ? '#ff7a59' : l.color;
      items.push({
        depth: rx + rz,
        poly,
        h: Math.max(12, l.sy),
        cx: l.x,
        cz: l.z,
        color: col,
        label: l.id,
        ref: { kind: 'planned', item: l },
      });
    }
  }

  items.sort((a, b) => b.depth - a.depth);

  for (const item of items) {
    const bot = item.poly.map(([x, z]) => worldToScreenIso(x, 0, z, cam, cw, ch));
    const top = item.poly.map(([x, z]) => worldToScreenIso(x, item.h, z, cam, cw, ch));

    const isSel = isSameRef(selected, item.ref.kind, item.ref.item.id);
    const isHov = isSameRef(hovered, item.ref.kind, item.ref.item.id);
    const stroke = isSel ? '#ffffff' : isHov ? '#e2e8f0' : hexToRgba(item.color, 0.85);
    const lw = isSel ? 2 : 1;

    // Draw side walls facing camera (screen-space front faces)
    const n = item.poly.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const quad = [bot[i], bot[j], top[j], top[i]];
      const wallShade = i % 2 === 0 ? (isSel ? 0.48 : 0.3) : isSel ? 0.38 : 0.22;
      drawIsoPoly(ctx, quad, hexToRgba(item.color, wallShade), stroke, lw * 0.75);
      hitList.push({ ref: item.ref, poly: quad });
    }

    drawIsoPoly(ctx, top, hexToRgba(item.color, isSel ? 0.7 : 0.46), stroke, lw);
    hitList.push({ ref: item.ref, poly: top });

    if (data.layers.labels && cam.zoom >= 0.28) {
      const tc = worldToScreenIso(item.cx, item.h, item.cz, cam, cw, ch);
      ctx.font = '700 9px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(item.label.slice(0, 16), tc.x, tc.y);
    }
  }

  return hitList;
}
