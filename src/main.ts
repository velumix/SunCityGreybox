import './styles.css';
import {
  clamp,
  computeFitCamera,
  getDistrictAt,
  hitTestMap,
  screenToWorld,
} from './camera';
import type { IsoHitPoly } from './camera';
import {
  INTERSECTIONS,
  ISLAND_DISTRICTS,
  MAP_META,
  ROAD_CURVES,
  TURF_NODES,
} from './data/baseMap';
import {
  BEACH_POLYGONS,
  BLOCK_POLYGONS,
  LAND_POLYGONS,
  LIVE_STUDIO_BUILDINGS,
  ROAD_POLYGONS,
} from './data/surveyGeometry';
import { MIAMI_REF_BUILDINGS, MIAMI_REF_LANDMARKS } from './data/miamiOverlay';
import { PLANNED_BUILDINGS as INITIAL_PLANNED } from './data/plannedBuildings';
import { renderMap } from './renderer';
import type {
  CameraState,
  MapEntityRef,
  MapLayers,
  PlannedBuilding,
  ViewMode,
} from './types';

let plannedBuildings: readonly PlannedBuilding[] = INITIAL_PLANNED;

const canvas = document.getElementById('mapCanvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;

const hudLayer = document.getElementById('hudLayer') as HTMLDivElement;
const headerCounts = document.getElementById('headerCounts') as HTMLSpanElement;
const hudDistrict = document.getElementById('hudDistrict') as HTMLSpanElement;
const hudCoords = document.getElementById('hudCoords') as HTMLSpanElement;
const hudMeters = document.getElementById('hudMeters') as HTMLSpanElement;
const scaleBar = document.getElementById('scaleBar') as HTMLSpanElement;
const scaleText = document.getElementById('scaleText') as HTMLSpanElement;
const tooltip = document.getElementById('tooltip') as HTMLDivElement;
const inspectCard = document.getElementById('inspectCard') as HTMLDivElement;
const toast = document.getElementById('toast') as HTMLDivElement;
const searchPopover = document.getElementById('searchPopover') as HTMLDivElement;
const searchInput = document.getElementById('searchInput') as HTMLInputElement;
const districtJumps = document.getElementById('districtJumps') as HTMLDivElement;
const searchResults = document.getElementById('searchResults') as HTMLDivElement;
const isoBar = document.getElementById('isoBar') as HTMLDivElement;
const isoLabel = document.getElementById('isoLabel') as HTMLSpanElement;
const compassSvg = document.getElementById('compassSvg') as unknown as SVGSVGElement;
const btn2D = document.getElementById('btn2D') as HTMLButtonElement;
const btnIso = document.getElementById('btnIso') as HTMLButtonElement;
const btnZenRestore = document.getElementById('btnZenRestore') as HTMLButtonElement;

const SPM = MAP_META.studsPerMeter;
const ISO_NAMES = ['NE', 'NW', 'SW', 'SE'] as const;

let cw = window.innerWidth;
let ch = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);
let viewMode: ViewMode = '2d';
let zenMode = false;
let selected: MapEntityRef | null = null;
let hovered: MapEntityRef | null = null;
let isoHitList: IsoHitPoly[] = [];
let toastTimer: number | null = null;

const cam: CameraState = {
  x: 200,
  z: 0,
  zoom: 0.2,
  isoQuad: 0,
  isoHScale: 1.0,
};

const layers: MapLayers = {
  districts: true,
  roads: true,
  pads: true,
  existing: true,
  planned: true,
  turf: false,
  miamiRef: false,
  grid: true,
  labels: true,
};

let isPanning = false;
let panMoved = false;
let panStartScreenX = 0;
let panStartScreenY = 0;
let panStartCamX = 0;
let panStartCamZ = 0;

let flyAnim: {
  startX: number;
  startZ: number;
  startZoom: number;
  targetX: number;
  targetZ: number;
  targetZoom: number;
  startTime: number;
  duration: number;
} | null = null;

function esc(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );
}

function toM(studs: number): string {
  return (studs / SPM).toFixed(1);
}

function showToast(msg: string): void {
  toast.textContent = msg;
  toast.hidden = false;
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 2400);
}

function updateCounts(): void {
  const builtCount = LIVE_STUDIO_BUILDINGS.filter((b) => !b.isUtility).length;
  const approvedCount = plannedBuildings.filter((b) => b.status === 'approved').length;
  headerCounts.textContent =
    approvedCount > 0
      ? `${builtCount} Built · ${plannedBuildings.length} Parcels (${approvedCount} OK)`
      : `${builtCount} Built · ${plannedBuildings.length} Surveyed Parcels`;
}

function updateScaleBar(): void {
  const targetPx = 76;
  const rawStuds = targetPx / cam.zoom;
  const niceSteps = [20, 40, 50, 100, 200, 400, 500, 1000, 2000];
  let chosen = niceSteps[niceSteps.length - 1];
  for (const s of niceSteps) {
    if (s >= rawStuds * 0.7) {
      chosen = s;
      break;
    }
  }
  scaleBar.style.width = `${Math.round(chosen * cam.zoom)}px`;
  scaleText.textContent = `${chosen}s (${Math.round(chosen / SPM)}m)`;
}

function draw(): void {
  isoHitList = renderMap(ctx, {
    districts: ISLAND_DISTRICTS,
    roads: ROAD_CURVES,
    intersections: INTERSECTIONS,
    landPolys: LAND_POLYGONS,
    beachPolys: BEACH_POLYGONS,
    roadPolys: ROAD_POLYGONS,
    blockPolys: BLOCK_POLYGONS,
    miamiRefBuildings: MIAMI_REF_BUILDINGS,
    miamiRefLandmarks: MIAMI_REF_LANDMARKS,
    existing: LIVE_STUDIO_BUILDINGS,
    planned: plannedBuildings,
    turf: TURF_NODES,
    layers,
    cam,
    viewMode,
    cw,
    ch,
    selected,
    hovered,
  });
  updateScaleBar();
}

function resizeCanvas(): void {
  cw = window.innerWidth;
  ch = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

function flyTo(targetX: number, targetZ: number, targetZoom: number, duration = 340): void {
  flyAnim = {
    startX: cam.x,
    startZ: cam.z,
    startZoom: cam.zoom,
    targetX,
    targetZ,
    targetZoom: clamp(targetZoom, 0.08, 3.8),
    startTime: performance.now(),
    duration,
  };
  requestAnimationFrame(stepFlyAnim);
}

function stepFlyAnim(now: number): void {
  if (!flyAnim) return;
  const t = clamp((now - flyAnim.startTime) / flyAnim.duration, 0, 1);
  const ease = 1 - Math.pow(1 - t, 3);
  cam.x = flyAnim.startX + (flyAnim.targetX - flyAnim.startX) * ease;
  cam.z = flyAnim.startZ + (flyAnim.targetZ - flyAnim.startZ) * ease;
  cam.zoom = flyAnim.startZoom + (flyAnim.targetZoom - flyAnim.startZoom) * ease;
  draw();
  if (t < 1) {
    requestAnimationFrame(stepFlyAnim);
  } else {
    flyAnim = null;
  }
}

function fitCity(animate = true): void {
  const fit = computeFitCamera(cw, ch, LIVE_STUDIO_BUILDINGS, plannedBuildings);
  if (animate) {
    flyTo(fit.x, fit.z, fit.zoom);
  } else {
    cam.x = fit.x;
    cam.z = fit.z;
    cam.zoom = fit.zoom;
    draw();
  }
}

function setViewMode(mode: ViewMode): void {
  viewMode = mode;
  btn2D.classList.toggle('active', mode === '2d');
  btnIso.classList.toggle('active', mode === 'iso');
  isoBar.hidden = mode !== 'iso';
  updateCompass();
  draw();
}

function orbitIso(delta: number): void {
  cam.isoQuad = (cam.isoQuad + delta + 4) & 3;
  isoLabel.textContent = ISO_NAMES[cam.isoQuad];
  updateCompass();
  draw();
}

function updateCompass(): void {
  const deg = viewMode === 'iso' ? -45 - cam.isoQuad * 90 : 0;
  compassSvg.style.transform = `rotate(${deg}deg)`;
}

function toggleZen(force?: boolean): void {
  zenMode = force !== undefined ? force : !zenMode;
  hudLayer.classList.toggle('zen-hidden', zenMode);
  btnZenRestore.hidden = !zenMode;
  if (zenMode) {
    searchPopover.hidden = true;
    tooltip.hidden = true;
  }
}

function getDistrictName(id: string): string {
  return ISLAND_DISTRICTS.find((d) => d.id === id)?.displayName ?? id;
}

function renderInspectCard(): void {
  if (!selected) {
    inspectCard.hidden = true;
    return;
  }

  inspectCard.hidden = false;

  if (selected.kind === 'planned') {
    const l = selected.item;
    const statusBadge =
      l.status === 'approved'
        ? '<span class="badge badge-approved">Approved</span>'
        : l.status === 'needs-change'
          ? '<span class="badge badge-change">Needs Change</span>'
          : '<span class="badge badge-planned">Surveyed</span>';

    const front = l.frontageStuds ?? l.sx;
    const depth = l.depthStuds ?? l.sz;
    const areaS = l.areaStuds2 ? Math.round(l.areaStuds2).toLocaleString() : `${Math.round(l.sx * l.sz)}`;
    const areaM = l.areaM2 ? Math.round(l.areaM2).toLocaleString() : `${Math.round((l.sx * l.sz) / 16)}`;
    const verts = l.polygon ? `${l.polygon.length}-pt plat` : 'rect';

    inspectCard.innerHTML = `
      <div class="inspect-head">
        <div>
          <div class="inspect-badges">
            <span class="badge badge-planned">${esc(l.id)}</span>
            ${l.zoningCode ? `<span class="badge badge-built">${esc(l.zoningCode)}</span>` : ''}
            ${statusBadge}
          </div>
          <div class="inspect-title">${esc(l.name)}</div>
          <div class="inspect-sub">${esc(getDistrictName(l.islandDistrict))} · ${verts}${l.bearingDeg !== undefined ? ` · ${l.bearingDeg}°` : ''}</div>
        </div>
        <button class="mini-close" id="inspectClose" title="Close">×</button>
      </div>
      <div class="inspect-grid">
        <div class="metric">
          <div class="metric-k">Frontage × Depth</div>
          <div class="metric-v">${front} × ${depth}s</div>
        </div>
        <div class="metric">
          <div class="metric-k">Parcel Area</div>
          <div class="metric-v">${areaM} m² (${areaS}s²)</div>
        </div>
        <div class="metric">
          <div class="metric-k">Road Setback / Side Sep</div>
          <div class="metric-v">${l.roadSetbackStuds ?? 14}s / ${l.sideSeparationStuds ?? 12}s</div>
        </div>
        <div class="metric">
          <div class="metric-k">Height / Rear Alley</div>
          <div class="metric-v">${l.stories}F (${l.sy}s) · ${l.rearAlleyStuds ? `${l.rearAlleyStuds}s` : 'None'}</div>
        </div>
        <div class="metric">
          <div class="metric-k">Centroid (Studs)</div>
          <div class="metric-v">X:${Math.round(l.x)}, Z:${Math.round(l.z)}</div>
        </div>
        <div class="metric">
          <div class="metric-k">Metric Front × Depth</div>
          <div class="metric-v">${toM(front)} × ${toM(depth)}m</div>
        </div>
      </div>
      ${l.notes ? `<div class="inspect-notes">${esc(l.notes)}</div>` : ''}
      <div class="inspect-foot">
        <button class="copy-btn" id="btnCopyRef">Copy Survey Ref (${esc(l.id)})</button>
      </div>
    `;
  } else if (selected.kind === 'existing') {
    const b = selected.item;
    inspectCard.innerHTML = `
      <div class="inspect-head">
        <div>
          <div class="inspect-badges">
            <span class="badge badge-built">Studio Built</span>
            <span class="badge badge-built">${esc(b.category)}</span>
          </div>
          <div class="inspect-title">${esc(b.name)}</div>
          <div class="inspect-sub">${esc(getDistrictName(b.islandDistrict))}${b.yaw ? ` · Yaw ${b.yaw}°` : ''}</div>
        </div>
        <button class="mini-close" id="inspectClose" title="Close">×</button>
      </div>
      <div class="inspect-grid">
        <div class="metric">
          <div class="metric-k">Footprint (Studs)</div>
          <div class="metric-v">${Math.round(b.sx)} × ${Math.round(b.sz)}s</div>
        </div>
        <div class="metric">
          <div class="metric-k">Height</div>
          <div class="metric-v">${Math.round(b.sy)}s (${toM(b.sy)}m)</div>
        </div>
        <div class="metric">
          <div class="metric-k">Center (Studs)</div>
          <div class="metric-v">X:${Math.round(b.x)}, Z:${Math.round(b.z)}</div>
        </div>
        <div class="metric">
          <div class="metric-k">Meters</div>
          <div class="metric-v">${toM(b.sx)} × ${toM(b.sz)}m</div>
        </div>
      </div>
      <div class="inspect-foot">
        <button class="copy-btn" id="btnCopyRef">Copy Reference</button>
      </div>
    `;
  } else {
    const t = selected.item;
    inspectCard.innerHTML = `
      <div class="inspect-head">
        <div>
          <div class="inspect-badges">
            <span class="badge badge-turf">Turf Node</span>
            <span class="badge badge-built">${esc(t.holderType)}</span>
          </div>
          <div class="inspect-title">${esc(t.displayName)}</div>
          <div class="inspect-sub">${esc(getDistrictName(t.districtId))}</div>
        </div>
        <button class="mini-close" id="inspectClose" title="Close">×</button>
      </div>
      <div class="inspect-grid">
        <div class="metric">
          <div class="metric-k">Center (Studs)</div>
          <div class="metric-v">X:${Math.round(t.x)}, Z:${Math.round(t.z)}</div>
        </div>
        <div class="metric">
          <div class="metric-k">Radius</div>
          <div class="metric-v">${t.radius}s (${toM(t.radius)}m)</div>
        </div>
      </div>
      ${t.notes ? `<div class="inspect-notes">${esc(t.notes)}</div>` : ''}
      <div class="inspect-foot">
        <button class="copy-btn" id="btnCopyRef">Copy Reference</button>
      </div>
    `;
  }

  document.getElementById('inspectClose')?.addEventListener('click', () => {
    selected = null;
    renderInspectCard();
    draw();
  });

  document.getElementById('btnCopyRef')?.addEventListener('click', () => {
    if (!selected) return;
    let text = '';
    if (selected.kind === 'planned') {
      const l = selected.item;
      text = `${l.id} [${l.zoningCode ?? 'LOT'}] "${l.name}" (${getDistrictName(l.islandDistrict)}, X:${Math.round(l.x)}, Z:${Math.round(l.z)}, ${l.frontageStuds ?? l.sx}×${l.depthStuds ?? l.sz}s, ${Math.round(l.areaM2 ?? 0)}m²)`;
    } else if (selected.kind === 'existing') {
      const b = selected.item;
      text = `${b.name} [Built] (${getDistrictName(b.islandDistrict)}, X:${Math.round(b.x)}, Z:${Math.round(b.z)}, ${Math.round(b.sx)}×${Math.round(b.sz)}s)`;
    } else {
      const t = selected.item;
      text = `${t.displayName} [Turf] (X:${Math.round(t.x)}, Z:${Math.round(t.z)}, r=${t.radius}s)`;
    }
    navigator.clipboard?.writeText(text).catch(() => {});
    showToast(`Copied: ${text}`);
  });
}

function updateTooltip(clientX: number, clientY: number): void {
  if (!hovered || isPanning || zenMode) {
    tooltip.hidden = true;
    return;
  }

  tooltip.hidden = false;
  if (hovered.kind === 'planned') {
    const l = hovered.item;
    tooltip.innerHTML = `
      <div class="tt-title">${esc(l.name)}</div>
      <div class="tt-sub">${esc(l.id)} · ${esc(l.zoningCode ?? l.category)} · ${esc(getDistrictName(l.islandDistrict))}</div>
      <div class="tt-meta">${l.frontageStuds ?? l.sx}×${l.depthStuds ?? l.sz}s · ${Math.round(l.areaM2 ?? 0)}m² · Sep ${l.sideSeparationStuds ?? 12}s<br/>X:${Math.round(l.x)}, Z:${Math.round(l.z)}</div>
    `;
  } else if (hovered.kind === 'existing') {
    const b = hovered.item;
    tooltip.innerHTML = `
      <div class="tt-title">${esc(b.name)}</div>
      <div class="tt-sub">Built · ${esc(getDistrictName(b.islandDistrict))}</div>
      <div class="tt-meta">${Math.round(b.sx)}×${Math.round(b.sz)}s · H:${Math.round(b.sy)}s<br/>X:${Math.round(b.x)}, Z:${Math.round(b.z)}</div>
    `;
  } else {
    const t = hovered.item;
    tooltip.innerHTML = `
      <div class="tt-title">${esc(t.displayName)}</div>
      <div class="tt-sub">Turf · ${esc(t.orgName || t.holderType)}</div>
      <div class="tt-meta">Radius ${t.radius}s · X:${Math.round(t.x)}, Z:${Math.round(t.z)}</div>
    `;
  }

  const left = Math.min(clientX + 16, window.innerWidth - 280);
  const top = Math.min(clientY + 16, window.innerHeight - 105);
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

// ---------- SEARCH & QUICK JUMP ----------

function buildDistrictJumps(): void {
  districtJumps.innerHTML = '';
  for (const d of ISLAND_DISTRICTS) {
    const btn = document.createElement('button');
    btn.className = 'dist-chip';
    btn.innerHTML = `<span class="dot" style="background:${d.color}"></span>${esc(d.displayName)}`;
    btn.addEventListener('click', () => {
      const cx = (d.minX + d.maxX) * 0.5;
      const cz = (d.minZ + d.maxZ) * 0.5;
      const spanX = d.maxX - d.minX + 120;
      const spanZ = d.maxZ - d.minZ + 120;
      const zoom = clamp(Math.min((cw * 0.78) / spanX, (ch * 0.78) / spanZ), 0.16, 1.2);
      flyTo(cx, cz, zoom);
      searchPopover.hidden = true;
    });
    districtJumps.appendChild(btn);
  }
}

function renderSearchResults(): void {
  const q = searchInput.value.trim().toLowerCase();
  searchResults.innerHTML = '';

  const matches: Array<{
    title: string;
    sub: string;
    color: string;
    x: number;
    z: number;
    ref: MapEntityRef;
  }> = [];

  for (const l of plannedBuildings) {
    const hay = `${l.id} ${l.zoningCode ?? ''} ${l.name} ${l.category} ${l.islandDistrict}`.toLowerCase();
    if (!q || hay.includes(q)) {
      matches.push({
        title: l.name,
        sub: `${l.id} · ${l.zoningCode ?? 'Plat'}`,
        color: l.color,
        x: l.x,
        z: l.z,
        ref: { kind: 'planned', item: l },
      });
    }
  }

  for (const b of LIVE_STUDIO_BUILDINGS) {
    if (b.isUtility) continue;
    const hay = `${b.name} ${b.category} ${b.islandDistrict}`.toLowerCase();
    if (!q || hay.includes(q)) {
      matches.push({
        title: b.name,
        sub: 'Built',
        color: '#94a3b8',
        x: b.x,
        z: b.z,
        ref: { kind: 'existing', item: b },
      });
    }
  }

  for (const m of matches.slice(0, 70)) {
    const row = document.createElement('div');
    row.className = 'res-row';
    row.innerHTML = `
      <div class="res-main">
        <span class="dot" style="background:${m.color}"></span>
        <span class="res-name">${esc(m.title)}</span>
      </div>
      <span class="res-sub">${esc(m.sub)}</span>
    `;
    row.addEventListener('click', () => {
      selected = m.ref;
      renderInspectCard();
      flyTo(m.x, m.z, Math.max(cam.zoom, 0.85));
      searchPopover.hidden = true;
    });
    searchResults.appendChild(row);
  }
}

// ---------- POINTER & WHEEL INTERACTION ----------

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.button !== 1) return;
  flyAnim = null;
  isPanning = true;
  panMoved = false;
  panStartScreenX = e.clientX;
  panStartScreenY = e.clientY;
  panStartCamX = cam.x;
  panStartCamZ = cam.z;
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add('dragging');
});

canvas.addEventListener('pointermove', (e) => {
  const w = screenToWorld(e.clientX, e.clientY, cam, viewMode, cw, ch);
  const dist = getDistrictAt(w.x, w.z, ISLAND_DISTRICTS);
  hudDistrict.textContent = dist ? dist.displayName : 'Open Water';
  hudCoords.textContent = `X: ${Math.round(w.x)}, Z: ${Math.round(w.z)}`;
  hudMeters.textContent = `${toM(w.x)}m, ${toM(w.z)}m`;

  if (isPanning) {
    const dx = e.clientX - panStartScreenX;
    const dy = e.clientY - panStartScreenY;
    if (Math.hypot(dx, dy) > 4) panMoved = true;

    if (viewMode === '2d') {
      cam.x = panStartCamX - dx / cam.zoom;
      cam.z = panStartCamZ + dy / cam.zoom;
    } else {
      const prevW = screenToWorld(
        panStartScreenX,
        panStartScreenY,
        { ...cam, x: panStartCamX, z: panStartCamZ },
        'iso',
        cw,
        ch,
      );
      const curW = screenToWorld(
        e.clientX,
        e.clientY,
        { ...cam, x: panStartCamX, z: panStartCamZ },
        'iso',
        cw,
        ch,
      );
      cam.x = panStartCamX - (curW.x - prevW.x);
      cam.z = panStartCamZ - (curW.z - prevW.z);
    }
    tooltip.hidden = true;
    draw();
    return;
  }

  const hit = hitTestMap(
    e.clientX,
    e.clientY,
    cam,
    viewMode,
    layers,
    cw,
    ch,
    plannedBuildings,
    LIVE_STUDIO_BUILDINGS,
    TURF_NODES,
    isoHitList,
  );
  const changed =
    (hit?.kind ?? null) !== (hovered?.kind ?? null) ||
    (hit?.item.id ?? null) !== (hovered?.item.id ?? null);
  hovered = hit;
  canvas.classList.toggle('pointer', hovered !== null);
  updateTooltip(e.clientX, e.clientY);
  if (changed) draw();
});

canvas.addEventListener('pointerup', (e) => {
  if (!isPanning) return;
  isPanning = false;
  canvas.classList.remove('dragging');
  try {
    canvas.releasePointerCapture(e.pointerId);
  } catch {
    // ignore
  }

  if (!panMoved) {
    if (e.shiftKey) {
      const w = screenToWorld(e.clientX, e.clientY, cam, viewMode, cw, ch);
      const coordText = `X: ${Math.round(w.x)}, Z: ${Math.round(w.z)}`;
      navigator.clipboard?.writeText(coordText).catch(() => {});
      showToast(`Copied point: ${coordText}`);
      return;
    }

    const hit = hitTestMap(
      e.clientX,
      e.clientY,
      cam,
      viewMode,
      layers,
      cw,
      ch,
      plannedBuildings,
      LIVE_STUDIO_BUILDINGS,
      TURF_NODES,
      isoHitList,
    );
    selected = hit;
    renderInspectCard();
    draw();
  }
});

canvas.addEventListener('pointerleave', () => {
  hovered = null;
  tooltip.hidden = true;
  draw();
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    flyAnim = null;
    const before = screenToWorld(e.clientX, e.clientY, cam, viewMode, cw, ch);
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    cam.zoom = clamp(cam.zoom * factor, 0.06, 4.5);
    const after = screenToWorld(e.clientX, e.clientY, cam, viewMode, cw, ch);
    cam.x += before.x - after.x;
    cam.z += before.z - after.z;
    draw();
  },
  { passive: false },
);

// ---------- BUTTONS & KEYBOARD ----------

document.querySelectorAll<HTMLButtonElement>('#layerBar .chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.layer as keyof MapLayers | undefined;
    if (!key) return;
    layers[key] = !layers[key];
    btn.classList.toggle('active', layers[key]);
    draw();
  });
});

btn2D.addEventListener('click', () => setViewMode('2d'));
btnIso.addEventListener('click', () => setViewMode('iso'));
document.getElementById('btnOrbitL')?.addEventListener('click', () => orbitIso(-1));
document.getElementById('btnOrbitR')?.addEventListener('click', () => orbitIso(1));
document.getElementById('btnFit')?.addEventListener('click', () => fitCity(true));
document.getElementById('btnZen')?.addEventListener('click', () => toggleZen(true));
btnZenRestore.addEventListener('click', () => toggleZen(false));

document.getElementById('btnFullscreen')?.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});

document.getElementById('btnSearch')?.addEventListener('click', () => {
  searchPopover.hidden = !searchPopover.hidden;
  if (!searchPopover.hidden) {
    renderSearchResults();
    searchInput.focus();
  }
});

document.getElementById('searchClose')?.addEventListener('click', () => {
  searchPopover.hidden = true;
});

searchInput.addEventListener('input', renderSearchResults);

window.addEventListener('keydown', (e) => {
  if (document.activeElement === searchInput) {
    if (e.key === 'Escape') {
      searchPopover.hidden = true;
      searchInput.blur();
    }
    return;
  }

  if (e.key === '/') {
    e.preventDefault();
    if (zenMode) toggleZen(false);
    searchPopover.hidden = false;
    renderSearchResults();
    searchInput.focus();
  } else if (e.key === 'Escape') {
    if (!searchPopover.hidden) {
      searchPopover.hidden = true;
    } else if (selected) {
      selected = null;
      renderInspectCard();
      draw();
    }
  } else if (e.key.toLowerCase() === 'f') {
    fitCity(true);
  } else if (e.key.toLowerCase() === 'h') {
    toggleZen();
  } else if (e.key === 'Tab') {
    e.preventDefault();
    setViewMode(viewMode === '2d' ? 'iso' : '2d');
  } else if (e.key.toLowerCase() === 'q' && viewMode === 'iso') {
    orbitIso(-1);
  } else if (e.key.toLowerCase() === 'e' && viewMode === 'iso') {
    orbitIso(1);
  }
});

window.addEventListener('resize', resizeCanvas);

// ---------- LIVE VITE HMR ----------
if (import.meta.hot) {
  import.meta.hot.accept('./data/plannedBuildings.ts', (mod) => {
    if (!mod) return;
    plannedBuildings = (mod.PLANNED_BUILDINGS as readonly PlannedBuilding[]) ?? plannedBuildings;
    if (selected?.kind === 'planned') {
      const updated = plannedBuildings.find((b) => b.id === selected?.item.id);
      selected = updated ? { kind: 'planned', item: updated } : null;
      renderInspectCard();
    }
    updateCounts();
    if (!searchPopover.hidden) renderSearchResults();
    draw();
    showToast(`Survey updated (${plannedBuildings.length} parcels)`);
  });
}

// ---------- BOOT ----------
buildDistrictJumps();
updateCounts();
resizeCanvas();
fitCity(false);
