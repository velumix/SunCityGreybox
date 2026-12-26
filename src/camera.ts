import type {
  CameraState,
  ExistingBuilding,
  IslandDistrict,
  MapEntityRef,
  MapLayers,
  PlannedBuilding,
  Polygon2D,
  TurfNode,
  ViewMode,
} from './types';

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface WorldPoint {
  x: number;
  z: number;
}

export interface IsoHitPoly {
  ref: MapEntityRef;
  poly: ScreenPoint[];
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function worldToScreen2D(
  wx: number,
  wz: number,
  cam: CameraState,
  cw: number,
  ch: number,
): ScreenPoint {
  return {
    x: cw * 0.5 + (wx - cam.x) * cam.zoom,
    y: ch * 0.5 - (wz - cam.z) * cam.zoom,
  };
}

export function screenToWorld2D(
  sx: number,
  sy: number,
  cam: CameraState,
  cw: number,
  ch: number,
): WorldPoint {
  return {
    x: cam.x + (sx - cw * 0.5) / cam.zoom,
    z: cam.z - (sy - ch * 0.5) / cam.zoom,
  };
}

export function isoRotateXZ(dx: number, dz: number, isoQuad: number): [number, number] {
  switch (isoQuad & 3) {
    case 0:
      return [dx, dz];
    case 1:
      return [-dz, dx];
    case 2:
      return [-dx, -dz];
    default:
      return [dz, -dx];
  }
}

export function worldToScreenIso(
  wx: number,
  wy: number,
  wz: number,
  cam: CameraState,
  cw: number,
  ch: number,
): ScreenPoint {
  const [rx, rz] = isoRotateXZ(wx - cam.x, wz - cam.z, cam.isoQuad);
  return {
    x: cw * 0.5 + (rx - rz) * 0.78 * cam.zoom,
    y: ch * 0.5 + ((-rx - rz) * 0.42 - wy * cam.isoHScale * 0.88) * cam.zoom,
  };
}

export function screenToWorldIsoGround(
  sx: number,
  sy: number,
  cam: CameraState,
  cw: number,
  ch: number,
): WorldPoint {
  const ix = (sx - cw * 0.5) / cam.zoom;
  const iy = (sy - ch * 0.5) / cam.zoom;
  const a = ix / 0.78;
  const b = -iy / 0.42;
  const rx = 0.5 * (a + b);
  const rz = 0.5 * (b - a);
  let dx: number;
  let dz: number;
  switch (cam.isoQuad & 3) {
    case 0:
      dx = rx;
      dz = rz;
      break;
    case 1:
      dx = rz;
      dz = -rx;
      break;
    case 2:
      dx = -rx;
      dz = -rz;
      break;
    default:
      dx = -rz;
      dz = rx;
      break;
  }
  return { x: cam.x + dx, z: cam.z + dz };
}

export function screenToWorld(
  sx: number,
  sy: number,
  cam: CameraState,
  viewMode: ViewMode,
  cw: number,
  ch: number,
): WorldPoint {
  return viewMode === 'iso'
    ? screenToWorldIsoGround(sx, sy, cam, cw, ch)
    : screenToWorld2D(sx, sy, cam, cw, ch);
}

export function getDistrictAt(
  x: number,
  z: number,
  districts: readonly IslandDistrict[],
): IslandDistrict | null {
  for (const d of districts) {
    if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
      return d;
    }
  }
  return null;
}

function pointInScreenPoly(px: number, py: number, poly: readonly ScreenPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInWorldPoly(wx: number, wz: number, poly: Polygon2D): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect = zi > wz !== zj > wz && wx < ((xj - xi) * (wz - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function hitTestMap(
  sx: number,
  sy: number,
  cam: CameraState,
  viewMode: ViewMode,
  layers: MapLayers,
  cw: number,
  ch: number,
  planned: readonly PlannedBuilding[],
  existing: readonly ExistingBuilding[],
  turf: readonly TurfNode[],
  isoHitList: readonly IsoHitPoly[],
): MapEntityRef | null {
  if (viewMode === 'iso') {
    for (let i = isoHitList.length - 1; i >= 0; i--) {
      if (pointInScreenPoly(sx, sy, isoHitList[i].poly)) {
        return isoHitList[i].ref;
      }
    }
    return null;
  }

  const w = screenToWorld2D(sx, sy, cam, cw, ch);

  if (layers.planned) {
    for (let i = planned.length - 1; i >= 0; i--) {
      const l = planned[i];
      if (l.polygon && l.polygon.length >= 3) {
        if (
          Math.abs(w.x - l.x) <= l.sx * 0.65 &&
          Math.abs(w.z - l.z) <= l.sz * 0.65 &&
          pointInWorldPoly(w.x, w.z, l.polygon)
        ) {
          return { kind: 'planned', item: l };
        }
      } else if (Math.abs(w.x - l.x) <= l.sx * 0.5 && Math.abs(w.z - l.z) <= l.sz * 0.5) {
        return { kind: 'planned', item: l };
      }
    }
  }

  if (layers.existing) {
    for (let i = existing.length - 1; i >= 0; i--) {
      const b = existing[i];
      if (b.isUtility) continue;
      if (b.poly && b.poly.length >= 3) {
        if (pointInWorldPoly(w.x, w.z, b.poly)) {
          return { kind: 'existing', item: b };
        }
      } else if (Math.abs(w.x - b.x) <= b.sx * 0.5 && Math.abs(w.z - b.z) <= b.sz * 0.5) {
        return { kind: 'existing', item: b };
      }
    }
  }

  if (layers.turf) {
    for (let i = turf.length - 1; i >= 0; i--) {
      const t = turf[i];
      if (Math.hypot(w.x - t.x, w.z - t.z) <= t.radius) {
        return { kind: 'turf', item: t };
      }
    }
  }

  return null;
}

export function computeFitCamera(
  cw: number,
  ch: number,
  existing: readonly ExistingBuilding[],
  planned: readonly PlannedBuilding[],
): { x: number; z: number; zoom: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const b of existing) {
    if (b.isUtility || b.x > 1600) continue;
    minX = Math.min(minX, b.x - b.sx * 0.5);
    maxX = Math.max(maxX, b.x + b.sx * 0.5);
    minZ = Math.min(minZ, b.z - b.sz * 0.5);
    maxZ = Math.max(maxZ, b.z + b.sz * 0.5);
  }
  for (const l of planned) {
    minX = Math.min(minX, l.x - l.sx * 0.5);
    maxX = Math.max(maxX, l.x + l.sx * 0.5);
    minZ = Math.min(minZ, l.z - l.sz * 0.5);
    maxZ = Math.max(maxZ, l.z + l.sz * 0.5);
  }

  if (!Number.isFinite(minX)) {
    return { x: 250, z: 0, zoom: 0.18 };
  }

  const pad = 180;
  const spanX = maxX - minX + pad * 2;
  const spanZ = maxZ - minZ + pad * 2;
  const zoom = clamp(Math.min((cw * 0.92) / spanX, (ch * 0.88) / spanZ), 0.08, 1.5);
  return {
    x: (minX + maxX) * 0.5,
    z: (minZ + maxZ) * 0.5,
    zoom,
  };
}
