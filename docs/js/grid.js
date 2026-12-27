/* ============================================================
   grid.js — Global & Elemental Grid math, overlap warnings,
             right-click context menu, adjust-grid popover
   ============================================================ */

/* Virtual reference stage size (exact 16:9 ratio = 1920 × 1080) */
window.STAGE_W = 1920;
window.STAGE_H = 1080;

/* Container tags allowed to have an inner elemental grid */
const GRID_NON_CONTAINER_TAGS = new Set([
  'img','input','br','hr','progress','meter','col','video','audio','canvas','svg','iframe',
  'select','option','textarea','table','thead','tbody','tfoot','tr','th','td','caption','colgroup'
]);

function canBeGridContainer(tag) {
  return !GRID_NON_CONTAINER_TAGS.has(tag);
}

/* ── Ensure global grid & element grid objects exist ── */
function ensureGridObjects() {
  if (!App.body.grid) {
    App.body.grid = { enabled: false, cols: 16, rows: 9, gap: 4, showGrid: true, colTracks: null, rowTracks: null };
  }
  App.body.grid.cols = clampInt(App.body.grid.cols, 1, 48, 16);
  App.body.grid.rows = clampInt(App.body.grid.rows, 1, 48, 9);
  App.body.grid.gap  = clampInt(App.body.grid.gap,  0, 48, 4);
  if (App.body.grid.colTracks && App.body.grid.colTracks.length !== App.body.grid.cols) {
    App.body.grid.colTracks = fitTrackArray(App.body.grid.colTracks, App.body.grid.cols);
  }
  if (App.body.grid.rowTracks && App.body.grid.rowTracks.length !== App.body.grid.rows) {
    App.body.grid.rowTracks = fitTrackArray(App.body.grid.rowTracks, App.body.grid.rows);
  }
}

/* ── Track array helpers (custom per-row / per-column sizes) ── */
function fitTrackArray(arr, targetLen) {
  const out = Array.isArray(arr) ? arr.slice(0, targetLen).map(v => String(v || '1fr').trim() || '1fr') : [];
  while (out.length < targetLen) out.push('1fr');
  return out;
}

function getEffectiveTracks(grid, axis) {
  const count = clampInt(axis === 'col' ? grid.cols : grid.rows, 1, 48, 4);
  const raw = axis === 'col' ? grid.colTracks : grid.rowTracks;
  if (Array.isArray(raw) && raw.length === count) return raw.map(v => String(v || '1fr').trim() || '1fr');
  return Array.from({ length: count }, () => '1fr');
}

function gridTemplateCSS(grid, axis) {
  const count = clampInt(axis === 'col' ? grid.cols : grid.rows, 1, 48, 4);
  const raw = axis === 'col' ? grid.colTracks : grid.rowTracks;
  if (Array.isArray(raw) && raw.length === count) {
    return raw.map(v => sanitizeTrackSize(v)).join(' ');
  }
  return 'repeat(' + count + ', 1fr)';
}

function sanitizeTrackSize(val) {
  const s = String(val || '').trim();
  if (!s) return '1fr';
  // Allow positive numbers with fr, %, px, em, rem, vw, vh, or auto/minmax(...)
  if (/^\d+(\.\d+)?(fr|%|px|em|rem|vw|vh)$/i.test(s)) return s;
  if (/^\d+(\.\d+)?$/.test(s)) return s + '%';
  if (/^(auto|min-content|max-content|minmax\([^)]+\))$/i.test(s)) return s;
  return '1fr';
}

/* Resolve approximate % shares of track sizes for display labels & previews */
function trackPercentages(tracks, totalPx) {
  const ref = totalPx || 1000;
  let fixedPx = 0;
  let totalFr = 0;
  const parsed = tracks.map(t => {
    const s = sanitizeTrackSize(t);
    const m = s.match(/^(\d+(?:\.\d+)?)(fr|%|px)$/i);
    if (!m) return { type: 'fr', val: 1 };
    const val = parseFloat(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === 'px') { fixedPx += val; return { type: 'px', val }; }
    if (unit === '%')  { const px = (val / 100) * ref; fixedPx += px; return { type: '%', val, px }; }
    totalFr += val;
    return { type: 'fr', val };
  });
  const remPx = Math.max(0, ref - fixedPx);
  return parsed.map(p => {
    if (p.type === '%') return p.val;
    if (p.type === 'px') return (p.val / ref) * 100;
    if (totalFr <= 0) return 0;
    return ((p.val / totalFr) * remPx / ref) * 100;
  });
}

function parseComputedTracksPx(str) {
  if (!str || str === 'none') return [];
  const nums = [];
  str.trim().split(/\s+/).forEach(tok => {
    const n = parseFloat(tok);
    if (!isNaN(n) && n >= 0) nums.push(n);
  });
  return nums;
}

/* Clear any pinned % snapshot & saved custom tracks when user manually moves/edits/switches mode */
function clearPinnedSnapshot(pl) {
  if (!pl) return;
  delete pl.pinnedPct;
  delete pl.savedColTracks;
  delete pl.savedRowTracks;
}

/* Pin children that currently rely on parent's grid so they stay in their EXACT spot when grid changes */
function pinChildrenToCurrentGrid(parentUid, oldGrid) {
  const hasCustomTracks = !!(
    (Array.isArray(oldGrid.colTracks) && oldGrid.colTracks.length === oldGrid.cols) ||
    (Array.isArray(oldGrid.rowTracks) && oldGrid.rowTracks.length === oldGrid.rows)
  );
  childrenOf(parentUid).forEach(ch => {
    const pl = ensureElPlacement(ch);
    if (pl.mode === 'grid' && !pl.useCustomGrid) {
      if (hasCustomTracks) {
        const nr = getNormalizedRect(ch);
        pl.pinnedPct = {
          leftPct: nr.x1 * 100,
          topPct: nr.y1 * 100,
          widthPct: (nr.x2 - nr.x1) * 100,
          heightPct: (nr.y2 - nr.y1) * 100,
        };
        pl.savedColTracks = Array.isArray(oldGrid.colTracks) ? oldGrid.colTracks.slice() : null;
        pl.savedRowTracks = Array.isArray(oldGrid.rowTracks) ? oldGrid.rowTracks.slice() : null;
      } else {
        delete pl.pinnedPct;
        delete pl.savedColTracks;
        delete pl.savedRowTracks;
      }
      pl.useCustomGrid = true;
      pl.cols = oldGrid.cols;
      pl.rows = oldGrid.rows;
      pl.col = ch.gridPos.col;
      pl.row = ch.gridPos.row;
      pl.colSpan = ch.gridPos.colSpan;
      pl.rowSpan = ch.gridPos.rowSpan;
    }
  });
}

function setGridDimensions(grid, newCols, newRows, parentUid, keepTracks) {
  const c = clampInt(newCols, 1, 48, grid.cols);
  const r = clampInt(newRows, 1, 48, grid.rows);
  const nextColTracks = (keepTracks && Array.isArray(grid.colTracks)) ? fitTrackArray(grid.colTracks, c) : null;
  const nextRowTracks = (keepTracks && Array.isArray(grid.rowTracks)) ? fitTrackArray(grid.rowTracks, r) : null;
  const changed = c !== grid.cols || r !== grid.rows
    || JSON.stringify(nextColTracks) !== JSON.stringify(grid.colTracks || null)
    || JSON.stringify(nextRowTracks) !== JSON.stringify(grid.rowTracks || null);
  if (changed) {
    pinChildrenToCurrentGrid(parentUid, grid);
  }
  grid.cols = c;
  grid.rows = r;
  grid.colTracks = nextColTracks;
  grid.rowTracks = nextRowTracks;
  clampChildrenToGrid(parentUid, grid);
}

/* Insert a new track before index (1-indexed), shifting elements inside */
function insertGridTrack(parentUid, axis, index1, size) {
  const grid = getGridForParent(parentUid);
  const isCol = axis === 'col';
  const cur = getEffectiveTracks(grid, axis);
  if (cur.length >= 48) { toast('Max 48 tracks reached', 'warn'); return; }
  const pos0 = Math.max(0, Math.min(cur.length, index1 - 1));
  cur.splice(pos0, 0, sanitizeTrackSize(size || '1fr'));
  if (isCol) { grid.cols = cur.length; grid.colTracks = cur; }
  else       { grid.rows = cur.length; grid.rowTracks = cur; }

  // Shift children whose start >= index1
  childrenOf(parentUid).forEach(ch => {
    if (!ch.gridPos) return;
    if (isCol) {
      if (ch.gridPos.col >= index1) ch.gridPos.col += 1;
      else if (ch.gridPos.col + ch.gridPos.colSpan > index1) ch.gridPos.colSpan += 1;
    } else {
      if (ch.gridPos.row >= index1) ch.gridPos.row += 1;
      else if (ch.gridPos.row + ch.gridPos.rowSpan > index1) ch.gridPos.rowSpan += 1;
    }
    ch.gridPos = clampGridPos(ch.gridPos, grid);
  });
}

/* Split an existing track (1-indexed) into two equal halves */
function splitGridTrack(parentUid, axis, index1) {
  const grid = getGridForParent(parentUid);
  const isCol = axis === 'col';
  const cur = getEffectiveTracks(grid, axis);
  if (cur.length >= 48) { toast('Max 48 tracks reached', 'warn'); return; }
  const i0 = Math.max(0, Math.min(cur.length - 1, index1 - 1));
  const raw = sanitizeTrackSize(cur[i0]);
  const m = raw.match(/^(\d+(?:\.\d+)?)(fr|%|px)$/i);
  let half = '1fr';
  if (m) {
    const v = parseFloat(m[1]) / 2;
    half = (Math.round(v * 10) / 10) + m[2].toLowerCase();
  }
  cur.splice(i0, 1, half, half);
  if (isCol) { grid.cols = cur.length; grid.colTracks = cur; }
  else       { grid.rows = cur.length; grid.rowTracks = cur; }

  // Keep elements spanning that visual area covering both halves
  childrenOf(parentUid).forEach(ch => {
    if (!ch.gridPos) return;
    if (isCol) {
      if (ch.gridPos.col > index1) ch.gridPos.col += 1;
      else if (ch.gridPos.col <= index1 && ch.gridPos.col + ch.gridPos.colSpan > index1) ch.gridPos.colSpan += 1;
    } else {
      if (ch.gridPos.row > index1) ch.gridPos.row += 1;
      else if (ch.gridPos.row <= index1 && ch.gridPos.row + ch.gridPos.rowSpan > index1) ch.gridPos.rowSpan += 1;
    }
    ch.gridPos = clampGridPos(ch.gridPos, grid);
  });
}

/* Remove a track (1-indexed), shifting/clamping elements inside */
function removeGridTrack(parentUid, axis, index1) {
  const grid = getGridForParent(parentUid);
  const isCol = axis === 'col';
  const cur = getEffectiveTracks(grid, axis);
  if (cur.length <= 1) { toast('Grid needs at least 1 track', 'warn'); return; }
  const i0 = Math.max(0, Math.min(cur.length - 1, index1 - 1));
  cur.splice(i0, 1);
  if (isCol) { grid.cols = cur.length; grid.colTracks = cur; }
  else       { grid.rows = cur.length; grid.rowTracks = cur; }

  childrenOf(parentUid).forEach(ch => {
    if (!ch.gridPos) return;
    if (isCol) {
      if (ch.gridPos.col > index1) ch.gridPos.col -= 1;
      else if (ch.gridPos.col <= index1 && ch.gridPos.col + ch.gridPos.colSpan > index1 && ch.gridPos.colSpan > 1) {
        ch.gridPos.colSpan -= 1;
      }
    } else {
      if (ch.gridPos.row > index1) ch.gridPos.row -= 1;
      else if (ch.gridPos.row <= index1 && ch.gridPos.row + ch.gridPos.rowSpan > index1 && ch.gridPos.rowSpan > 1) {
        ch.gridPos.rowSpan -= 1;
      }
    }
    ch.gridPos = clampGridPos(ch.gridPos, grid);
  });
}

function getGridForParent(parentUid) {
  ensureGridObjects();
  if (!parentUid) return App.body.grid;
  const p = findEl(parentUid);
  if (!p) return App.body.grid;
  if (!p.grid) {
    p.grid = { enabled: false, cols: 4, rows: 4, gap: 4, showGrid: true };
  }
  return p.grid;
}

function isParentGridEnabled(parentUid) {
  const g = getGridForParent(parentUid);
  return !!(g && g.enabled);
}

function clampInt(val, min, max, fallback) {
  const n = parseInt(val, 10);
  if (isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampGridPos(pos, grid) {
  const cols = clampInt(grid.cols, 1, 48, 12);
  const rows = clampInt(grid.rows, 1, 48, 12);
  const colSpan = clampInt(pos.colSpan, 1, cols, 1);
  const rowSpan = clampInt(pos.rowSpan, 1, rows, 1);
  const col = clampInt(pos.col, 1, cols - colSpan + 1, 1);
  const row = clampInt(pos.row, 1, rows - rowSpan + 1, 1);
  return { col, row, colSpan, rowSpan };
}

/* ── Compute sensible default gridPos for a newly created element ── */
function computeDefaultGridPos(item, parentUid, override) {
  const grid = getGridForParent(parentUid);
  const cols = clampInt(grid.cols, 1, 48, 16);
  const rows = clampInt(grid.rows, 1, 48, 9);

  // Determine span from palette item hint relative to grid scope
  let colSpan, rowSpan;
  if (parentUid) {
    // Default every element added inside a container grid to 1×1 cell
    colSpan = 1;
    rowSpan = 1;
  } else {
    const pxW = item.w || 200;
    const pxH = item.h || 100;
    colSpan = Math.max(1, Math.min(cols, Math.ceil(pxW / (STAGE_W / cols))));
    rowSpan = Math.max(1, Math.min(rows, Math.ceil(pxH / (STAGE_H / rows))));
    if (item.tag === 'header' || item.tag === 'footer' || item.tag === 'nav') {
      colSpan = Math.min(cols, Math.max(colSpan, Math.round(cols * 0.75)));
      rowSpan = 1;
    }
    if (item.tag === 'hr') { colSpan = Math.min(cols, Math.max(4, colSpan)); rowSpan = 1; }
  }

  if (override && override.colSpan) colSpan = clampInt(override.colSpan, 1, cols, colSpan);
  if (override && override.rowSpan) rowSpan = clampInt(override.rowSpan, 1, rows, rowSpan);

  if (override && override.col && override.row) {
    const pos = clampGridPos({
      col: override.col,
      row: override.row,
      colSpan,
      rowSpan,
    }, grid);
    // If clicking right near the edge, shrink span gracefully to fit
    if (override.col <= cols && override.row <= rows) {
      const fitColSpan = Math.min(colSpan, cols - override.col + 1);
      const fitRowSpan = Math.min(rowSpan, rows - override.row + 1);
      return {
        col: override.col,
        row: override.row,
        colSpan: Math.max(1, fitColSpan),
        rowSpan: Math.max(1, fitRowSpan),
      };
    }
    return pos;
  }

  // Otherwise auto-find first non-overlapping slot
  const free = findFreeSlot(parentUid, colSpan, rowSpan, 1, 1);
  if (free) return { col: free.col, row: free.row, colSpan, rowSpan };
  return clampGridPos({ col: 1, row: 1, colSpan, rowSpan }, grid);
}

/* ── Anchor-element helpers (for "50px left, 100px down from <el>'s top-left corner") ── */
function wouldCreateAnchorCycle(elUid, candAnchorUid) {
  if (!candAnchorUid) return false;
  if (elUid === candAnchorUid) return true;
  const seen = new Set([elUid]);
  let cur = findEl(candAnchorUid);
  while (cur && cur.placement && cur.placement.anchorUid) {
    const nextUid = cur.placement.anchorUid;
    if (seen.has(nextUid)) return true;
    seen.add(nextUid);
    cur = findEl(nextUid);
  }
  return false;
}

function getValidAnchorElements(el) {
  if (!el) return [];
  const pUid = el.parentUid || null;
  return App.elements.filter(cand =>
    cand.uid !== el.uid
    && (cand.parentUid || null) === pUid
    && !wouldCreateAnchorCycle(el.uid, cand.uid)
  );
}

/* Human-readable offset string: e.g. "50px left, 100px down" */
function formatPxOffset(dx, dy) {
  const x = Math.round(dx || 0);
  const y = Math.round(dy || 0);
  const xStr = x < 0 ? (Math.abs(x) + 'px left') : (x + 'px right');
  const yStr = y < 0 ? (Math.abs(y) + 'px up') : (y + 'px down');
  return xStr + ', ' + yStr;
}

/* Resolve element's exact { left, top, w, h } in its parent scope's reference px space */
function getElScopeRectPx(el, visited) {
  if (!el) return { left: 0, top: 0, w: 0, h: 0 };
  const seen = visited || new Set();
  if (seen.has(el.uid)) return { left: 0, top: 0, w: el.w || 120, h: el.h || 40 };
  seen.add(el.uid);

  const pl = ensureElPlacement(el);
  const ref = getScopeRefSize(el.parentUid);
  if (pl.mode === 'px') {
    let baseLeft = 0, baseTop = 0;
    if (pl.anchorUid) {
      const anchor = findEl(pl.anchorUid);
      if (anchor && (anchor.parentUid || null) === (el.parentUid || null)) {
        const ar = getElScopeRectPx(anchor, seen);
        baseLeft = ar.left;
        baseTop = ar.top;
      }
    }
    return {
      left: Math.round(baseLeft + (pl.offsetX || 0)),
      top: Math.round(baseTop + (pl.offsetY || 0)),
      w: el.w || 120,
      h: el.h || 40,
    };
  }
  const nr = getNormalizedRect(el);
  return {
    left: Math.round(nr.x1 * ref.w),
    top: Math.round(nr.y1 * ref.h),
    w: Math.max(10, Math.round((nr.x2 - nr.x1) * ref.w)),
    h: Math.max(10, Math.round((nr.y2 - nr.y1) * ref.h)),
  };
}

/* Switch an element's px anchor target WITHOUT visually jumping */
function setElPxAnchor(uid, newAnchorUid) {
  const d = findEl(uid);
  if (!d) return;
  const pl = ensureElPlacement(d);
  const normAnchor = newAnchorUid || null;
  if (normAnchor && wouldCreateAnchorCycle(uid, normAnchor)) {
    toast('Cannot anchor element to itself or create a loop', 'warn');
    return;
  }
  const curAbs = getElScopeRectPx(d);
  let baseLeft = 0, baseTop = 0;
  if (normAnchor) {
    const a = findEl(normAnchor);
    if (!a || (a.parentUid || null) !== (d.parentUid || null)) return;
    const ar = getElScopeRectPx(a);
    baseLeft = ar.left;
    baseTop = ar.top;
  }
  pl.mode = 'px';
  pl.anchorUid = normAnchor;
  pl.offsetX = Math.round(curAbs.left - baseLeft);
  pl.offsetY = Math.round(curAbs.top - baseTop);
  d.x = pl.offsetX;
  d.y = pl.offsetY;
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers(); refreshProps();
}

/* ── Ensure every element has a complete, synced placement object ── */
function ensureElPlacement(el) {
  if (!el) return null;
  const pGrid = getGridForParent(el.parentUid);
  const gp = el.gridPos || { col: 1, row: 1, colSpan: 2, rowSpan: 1 };
  if (!el.placement) {
    el.placement = {
      mode: (pGrid && pGrid.enabled) ? 'grid' : 'px',
      useCustomGrid: false,
      cols: pGrid.cols || 16,
      rows: pGrid.rows || 9,
      col: gp.col || 1,
      row: gp.row || 1,
      colSpan: gp.colSpan || 2,
      rowSpan: gp.rowSpan || 1,
      anchorUid: null,
      offsetX: Math.round(el.x || 0),
      offsetY: Math.round(el.y || 0),
    };
  }
  const pl = el.placement;
  if (pl.mode !== 'px') pl.mode = 'grid';
  if (pl.anchorUid === undefined) pl.anchorUid = null;
  // Validate anchor target still exists in same scope and has no cycle
  if (pl.anchorUid) {
    const a = findEl(pl.anchorUid);
    if (!a || (a.parentUid || null) !== (el.parentUid || null) || wouldCreateAnchorCycle(el.uid, pl.anchorUid)) {
      pl.anchorUid = null;
    }
  }
  if (pl.mode === 'grid') {
    if (pl.useCustomGrid) {
      pl.cols = clampInt(pl.cols, 1, 48, pGrid.cols);
      pl.rows = clampInt(pl.rows, 1, 48, pGrid.rows);
      const clamped = clampGridPos(el.gridPos || pl, { cols: pl.cols, rows: pl.rows });
      pl.col = clamped.col; pl.row = clamped.row;
      pl.colSpan = clamped.colSpan; pl.rowSpan = clamped.rowSpan;
      el.gridPos = { ...clamped };
    } else {
      pl.cols = pGrid.cols;
      pl.rows = pGrid.rows;
      const clamped = clampGridPos(el.gridPos || pl, pGrid);
      pl.col = clamped.col; pl.row = clamped.row;
      pl.colSpan = clamped.colSpan; pl.rowSpan = clamped.rowSpan;
      el.gridPos = { ...clamped };
    }
  } else {
    pl.offsetX = Math.round(Number(pl.offsetX ?? el.x ?? 0)) || 0;
    pl.offsetY = Math.round(Number(pl.offsetY ?? el.y ?? 0)) || 0;
    el.x = pl.offsetX;
    el.y = pl.offsetY;
  }
  return pl;
}

/* Returns the effective grid descriptor an element uses for positioning */
function getElementEffectiveGrid(el) {
  const pl = ensureElPlacement(el);
  if (pl.mode === 'grid' && pl.useCustomGrid) {
    return { enabled: true, cols: pl.cols, rows: pl.rows, gap: 0, isCustom: true };
  }
  const pGrid = getGridForParent(el.parentUid);
  return { ...pGrid, isCustom: false };
}

/* True if element sits inside parent's CSS Grid flow (not absolute overlay) */
function isElUsingSharedParentGrid(el) {
  const pl = ensureElPlacement(el);
  const pGrid = getGridForParent(el.parentUid);
  return !!(pl.mode === 'grid' && !pl.useCustomGrid && pGrid && pGrid.enabled);
}

/* Exact percentage rect { leftPct, topPct, widthPct, heightPct } for a custom-grid / pinned element */
function customGridPosToPercent(pl) {
  if (pl.pinnedPct) {
    return {
      leftPct: pl.pinnedPct.leftPct,
      topPct: pl.pinnedPct.topPct,
      widthPct: pl.pinnedPct.widthPct,
      heightPct: pl.pinnedPct.heightPct,
    };
  }
  const cols = clampInt(pl.cols, 1, 48, 1);
  const rows = clampInt(pl.rows, 1, 48, 1);
  const gp = clampGridPos(pl, { cols, rows });
  return {
    leftPct: ((gp.col - 1) / cols) * 100,
    topPct: ((gp.row - 1) / rows) * 100,
    widthPct: (gp.colSpan / cols) * 100,
    heightPct: (gp.rowSpan / rows) * 100,
  };
}

/* Human-readable plain-English sentence describing an element's saved placement */
function describePlacement(el) {
  if (!el) return '';
  const pl = ensureElPlacement(el);
  const parent = el.parentUid ? findEl(el.parentUid) : null;
  const scopeStr = parent
    ? ('Local (' + elShortLabel(parent) + ')')
    : 'Global (1920×1080)';

  if (pl.mode === 'px') {
    const anchor = pl.anchorUid ? findEl(pl.anchorUid) : null;
    const targetName = anchor ? elShortLabel(anchor) : (parent ? elShortLabel(parent) : 'Global');
    return scopeStr + ' · ' + formatPxOffset(pl.offsetX, pl.offsetY) + " from " + targetName + "'s top-left corner (" + (el.w || 0) + '×' + (el.h || 0) + 'px)';
  }
  const gridTag = pl.useCustomGrid
    ? ('own ' + pl.cols + '×' + pl.rows + ' grid')
    : (pl.cols + '×' + pl.rows + ' grid');
  const spanTxt = (pl.colSpan > 1 || pl.rowSpan > 1) ? (' span ' + pl.colSpan + '×' + pl.rowSpan) : '';
  return scopeStr + ' · ' + gridTag + ' · pos (' + pl.col + ', ' + pl.row + ')' + spanTxt;
}

/* Short badge text for element handle */
function placementShortBadge(el) {
  if (!el) return '';
  const pl = ensureElPlacement(el);
  if (pl.mode === 'px') {
    const xB = pl.offsetX < 0 ? ('←' + Math.abs(pl.offsetX)) : ('→' + pl.offsetX);
    const yB = pl.offsetY < 0 ? ('↑' + Math.abs(pl.offsetY)) : ('↓' + pl.offsetY);
    const anchor = pl.anchorUid ? findEl(pl.anchorUid) : null;
    return (anchor ? 'from ' + elShortLabel(anchor) + ' ' : '') + xB + 'px ' + yB + 'px';
  }
  return (pl.useCustomGrid ? '[' + pl.cols + '×' + pl.rows + '] ' : '')
    + 'C' + pl.col + ':R' + pl.row
    + (pl.colSpan > 1 || pl.rowSpan > 1 ? ' ' + pl.colSpan + '×' + pl.rowSpan : '');
}

/* Get estimated pixel dimensions of a parent scope (used for px↔% conversion & overlap check) */
function getScopeRefSize(parentUid) {
  if (!parentUid) return { w: STAGE_W, h: STAGE_H };
  const dom = document.querySelector('.el-wrapper[data-uid="' + parentUid + '"] > .el-content > .canvas-rendered-el');
  if (dom && dom.offsetWidth > 0 && dom.offsetHeight > 0) {
    // Scale DOM px up to 1920×1080 reference space so saved px offsets stay consistent across zooms
    const stage = document.getElementById('canvas');
    const factor = (stage && stage.offsetWidth > 0) ? (STAGE_W / stage.offsetWidth) : 1;
    return {
      w: Math.max(100, Math.round(dom.offsetWidth * factor)),
      h: Math.max(60, Math.round(dom.offsetHeight * factor)),
    };
  }
  const p = findEl(parentUid);
  return { w: Math.max(100, (p && p.w) || 400), h: Math.max(60, (p && p.h) || 300) };
}

/* Compute normalized [0..1, 0..1] bounding box of an element inside its parent scope */
function getNormalizedRect(el) {
  const pl = ensureElPlacement(el);
  if (pl.mode === 'px') {
    const ref = getScopeRefSize(el.parentUid);
    const abs = getElScopeRectPx(el);
    const x1 = abs.left / ref.w;
    const y1 = abs.top / ref.h;
    return {
      x1,
      y1,
      x2: x1 + (el.w || 100) / ref.w,
      y2: y1 + (el.h || 40) / ref.h,
    };
  }
  if (pl.useCustomGrid) {
    const p = customGridPosToPercent(pl);
    return {
      x1: p.leftPct / 100,
      y1: p.topPct / 100,
      x2: (p.leftPct + p.widthPct) / 100,
      y2: (p.topPct + p.heightPct) / 100,
    };
  }
  // Shared parent grid — respect custom colTracks / rowTracks proportions!
  const pGrid = getGridForParent(el.parentUid);
  const gp = clampGridPos(pl, pGrid);
  const cPcts = trackPercentages(getEffectiveTracks(pGrid, 'col'), STAGE_W);
  const rPcts = trackPercentages(getEffectiveTracks(pGrid, 'row'), STAGE_H);
  const sum = arr => arr.reduce((a, b) => a + b, 0) || 100;
  const cTotal = sum(cPcts), rTotal = sum(rPcts);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < cPcts.length; i++) {
    const frac = cPcts[i] / cTotal;
    if (i < gp.col - 1) x1 += frac;
    if (i < gp.col - 1 + gp.colSpan) x2 += frac;
  }
  for (let i = 0; i < rPcts.length; i++) {
    const frac = rPcts[i] / rTotal;
    if (i < gp.row - 1) y1 += frac;
    if (i < gp.row - 1 + gp.rowSpan) y2 += frac;
  }
  return { x1, y1, x2, y2 };
}

function normRectsOverlap(a, b) {
  const eps = 0.002;
  return a.x1 < b.x2 - eps && a.x2 > b.x1 + eps && a.y1 < b.y2 - eps && a.y2 > b.y1 + eps;
}

function getNormIntersection(a, b) {
  const x1 = Math.max(a.x1, b.x1);
  const y1 = Math.max(a.y1, b.y1);
  const x2 = Math.min(a.x2, b.x2);
  const y2 = Math.min(a.y2, b.y2);
  if (x2 <= x1 + 0.002 || y2 <= y1 + 0.002) return null;
  return { leftPct: x1 * 100, topPct: y1 * 100, widthPct: (x2 - x1) * 100, heightPct: (y2 - y1) * 100 };
}

/* Switch element between 'grid' and 'px' without visually jumping */
function setElPlacementMode(uid, newMode) {
  const d = findEl(uid);
  if (!d) return;
  const pl = ensureElPlacement(d);
  if (pl.mode === newMode) return;

  const curNorm = getNormalizedRect(d);
  const ref = getScopeRefSize(d.parentUid);
  const pGrid = getGridForParent(d.parentUid);

  if (newMode === 'px') {
    clearPinnedSnapshot(pl);
    pl.mode = 'px';
    pl.offsetX = Math.max(0, Math.round(curNorm.x1 * ref.w));
    pl.offsetY = Math.max(0, Math.round(curNorm.y1 * ref.h));
    d.w = Math.max(30, Math.round((curNorm.x2 - curNorm.x1) * ref.w));
    d.h = Math.max(20, Math.round((curNorm.y2 - curNorm.y1) * ref.h));
    d.x = pl.offsetX;
    d.y = pl.offsetY;
  } else {
    clearPinnedSnapshot(pl);
    pl.mode = 'grid';
    const gCols = pl.useCustomGrid ? pl.cols : pGrid.cols;
    const gRows = pl.useCustomGrid ? pl.rows : pGrid.rows;
    const col = clampInt(Math.round(curNorm.x1 * gCols) + 1, 1, gCols, 1);
    const row = clampInt(Math.round(curNorm.y1 * gRows) + 1, 1, gRows, 1);
    const colSpan = clampInt(Math.round((curNorm.x2 - curNorm.x1) * gCols), 1, gCols - col + 1, 1);
    const rowSpan = clampInt(Math.round((curNorm.y2 - curNorm.y1) * gRows), 1, gRows - row + 1, 1);
    pl.cols = gCols; pl.rows = gRows;
    pl.col = col; pl.row = row; pl.colSpan = colSpan; pl.rowSpan = rowSpan;
    d.gridPos = { col, row, colSpan, rowSpan };
  }
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers(); refreshProps();
}

/* Switch element between parent's shared grid and its own custom C×R grid */
function setElCustomGrid(uid, useCustom, cols, rows) {
  const d = findEl(uid);
  if (!d) return;
  const pl = ensureElPlacement(d);
  const pGrid = getGridForParent(d.parentUid);
  const wasCustom = !!pl.useCustomGrid;
  const curNorm = getNormalizedRect(d);

  if (useCustom) {
    const targetCols = clampInt(cols, 1, 48, pl.cols || pGrid.cols);
    const targetRows = clampInt(rows, 1, 48, pl.rows || pGrid.rows);
    const keepExactParentSlot = !wasCustom && targetCols === pGrid.cols && targetRows === pGrid.rows;

    if (keepExactParentSlot) {
      // Snapshot the exact latest grid the element was using (including custom tracks if any)
      const hasCustomTracks = !!(
        (Array.isArray(pGrid.colTracks) && pGrid.colTracks.length === pGrid.cols) ||
        (Array.isArray(pGrid.rowTracks) && pGrid.rowTracks.length === pGrid.rows)
      );
      if (hasCustomTracks) {
        pl.pinnedPct = {
          leftPct: curNorm.x1 * 100,
          topPct: curNorm.y1 * 100,
          widthPct: (curNorm.x2 - curNorm.x1) * 100,
          heightPct: (curNorm.y2 - curNorm.y1) * 100,
        };
        pl.savedColTracks = Array.isArray(pGrid.colTracks) ? pGrid.colTracks.slice() : null;
        pl.savedRowTracks = Array.isArray(pGrid.rowTracks) ? pGrid.rowTracks.slice() : null;
      } else {
        clearPinnedSnapshot(pl);
      }
      pl.mode = 'grid';
      pl.useCustomGrid = true;
      pl.cols = targetCols;
      pl.rows = targetRows;
      const clamped = clampGridPos(d.gridPos || pl, { cols: targetCols, rows: targetRows });
      pl.col = clamped.col; pl.row = clamped.row;
      pl.colSpan = clamped.colSpan; pl.rowSpan = clamped.rowSpan;
      d.gridPos = { ...clamped };
    } else {
      clearPinnedSnapshot(pl);
      pl.mode = 'grid';
      pl.useCustomGrid = true;
      pl.cols = targetCols;
      pl.rows = targetRows;
      const col = clampInt(Math.round(curNorm.x1 * pl.cols) + 1, 1, pl.cols, 1);
      const row = clampInt(Math.round(curNorm.y1 * pl.rows) + 1, 1, pl.rows, 1);
      const colSpan = clampInt(Math.round((curNorm.x2 - curNorm.x1) * pl.cols), 1, pl.cols - col + 1, 1);
      const rowSpan = clampInt(Math.round((curNorm.y2 - curNorm.y1) * pl.rows), 1, pl.rows - row + 1, 1);
      pl.col = col; pl.row = row; pl.colSpan = colSpan; pl.rowSpan = rowSpan;
      d.gridPos = { col, row, colSpan, rowSpan };
    }
  } else {
    clearPinnedSnapshot(pl);
    pl.mode = 'grid';
    pl.useCustomGrid = false;
    pl.cols = pGrid.cols; pl.rows = pGrid.rows;
    const col = clampInt(Math.round(curNorm.x1 * pGrid.cols) + 1, 1, pGrid.cols, 1);
    const row = clampInt(Math.round(curNorm.y1 * pGrid.rows) + 1, 1, pGrid.rows, 1);
    const colSpan = clampInt(Math.round((curNorm.x2 - curNorm.x1) * pGrid.cols), 1, pGrid.cols - col + 1, 1);
    const rowSpan = clampInt(Math.round((curNorm.y2 - curNorm.y1) * pGrid.rows), 1, pGrid.rows - row + 1, 1);
    pl.col = col; pl.row = row; pl.colSpan = colSpan; pl.rowSpan = rowSpan;
    d.gridPos = { col, row, colSpan, rowSpan };
  }
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers(); refreshProps();
}

/* ── Migrate legacy elements (without gridPos/grid/placement) on load ── */
function migrateGridState() {
  ensureGridObjects();
  App.elements.forEach(el => {
    if (!el.grid) {
      el.grid = { enabled: false, cols: 4, rows: 4, gap: 4, showGrid: true, colTracks: null, rowTracks: null };
    }
    const g = getGridForParent(el.parentUid);
    if (!el.gridPos) {
      if (!el.parentUid) {
        const cellW = STAGE_W / g.cols;
        const cellH = STAGE_H / g.rows;
        const col = Math.max(1, Math.min(g.cols, Math.floor((el.x || 0) / cellW) + 1));
        const row = Math.max(1, Math.min(g.rows, Math.floor((el.y || 0) / cellH) + 1));
        const colSpan = Math.max(1, Math.min(g.cols - col + 1, Math.round((el.w || cellW) / cellW)));
        const rowSpan = Math.max(1, Math.min(g.rows - row + 1, Math.round((el.h || cellH) / cellH)));
        el.gridPos = { col, row, colSpan, rowSpan };
      } else {
        el.gridPos = { col: 1, row: 1, colSpan: Math.min(2, g.cols), rowSpan: 1 };
      }
    } else if (!el.placement || !el.placement.useCustomGrid) {
      el.gridPos = clampGridPos(el.gridPos, g);
    }
    ensureElPlacement(el);
  });
}

/* ── Overlap / Collision Detection (works across shared grid, custom grid, and px!) ── */
function rectsOverlap(a, b) {
  return (
    a.col < b.col + b.colSpan &&
    a.col + a.colSpan > b.col &&
    a.row < b.row + b.rowSpan &&
    a.row + a.rowSpan > b.row
  );
}

function getIntersectionRect(a, b) {
  const col = Math.max(a.col, b.col);
  const row = Math.max(a.row, b.row);
  const endCol = Math.min(a.col + a.colSpan, b.col + b.colSpan);
  const endRow = Math.min(a.row + a.rowSpan, b.row + b.rowSpan);
  if (endCol <= col || endRow <= row) return null;
  return { col, row, colSpan: endCol - col, rowSpan: endRow - row };
}

/* Returns { byUid: Map<uid, Array<otherUid>>, pairs: Array<{parentUid, a, b, rect, normRect}> } */
function detectOverlaps() {
  const byUid = new Map();
  const pairs = [];

  // Group all elements by their parentUid (null = global)
  const scopes = new Map();
  App.elements.forEach(el => {
    const key = el.parentUid || '__global__';
    if (!scopes.has(key)) scopes.set(key, []);
    scopes.get(key).push(el);
  });

  scopes.forEach((els, key) => {
    const parentUid = key === '__global__' ? null : key;
    if (els.length < 2) return;

    const norms = els.map(el => getNormalizedRect(el));
    for (let i = 0; i < els.length; i++) {
      const a = els[i];
      for (let j = i + 1; j < els.length; j++) {
        const b = els[j];
        if (normRectsOverlap(norms[i], norms[j])) {
          const normRect = getNormIntersection(norms[i], norms[j]);
          // Keep grid rect if both share the parent grid
          let rect = null;
          if (isElUsingSharedParentGrid(a) && isElUsingSharedParentGrid(b)) {
            rect = getIntersectionRect(a.gridPos, b.gridPos);
          }
          pairs.push({ parentUid, a: a.uid, b: b.uid, rect, normRect });
          if (!byUid.has(a.uid)) byUid.set(a.uid, []);
          if (!byUid.has(b.uid)) byUid.set(b.uid, []);
          byUid.get(a.uid).push(b.uid);
          byUid.get(b.uid).push(a.uid);
        }
      }
    }
  });

  return { byUid, pairs };
}

/* Check if placing candidateRect (in candidateGrid, or normalized) inside parentUid overlaps any sibling */
function checkCandidateOverlaps(parentUid, candidateRect, excludeUid, candidateGrid) {
  const pGrid = candidateGrid || getGridForParent(parentUid);
  const rc = clampGridPos(candidateRect, pGrid);
  const candNorm = {
    x1: (rc.col - 1) / pGrid.cols,
    y1: (rc.row - 1) / pGrid.rows,
    x2: (rc.col - 1 + rc.colSpan) / pGrid.cols,
    y2: (rc.row - 1 + rc.rowSpan) / pGrid.rows,
  };
  // If using parent's non-uniform grid tracks, compute exact track fractions
  if (!candidateGrid && (pGrid.colTracks || pGrid.rowTracks)) {
    const tempEl = { uid: '__cand__', parentUid, gridPos: rc, placement: { mode: 'grid', useCustomGrid: false, ...rc, cols: pGrid.cols, rows: pGrid.rows } };
    const exact = getNormalizedRect(tempEl);
    Object.assign(candNorm, exact);
  }
  const hits = [];
  childrenOf(parentUid).forEach(sib => {
    if (sib.uid === excludeUid) return;
    if (normRectsOverlap(candNorm, getNormalizedRect(sib))) hits.push(sib);
  });
  return hits;
}

/* Find the nearest non-overlapping grid slot for (colSpan, rowSpan) inside parentUid */
function findFreeSlot(parentUid, colSpan, rowSpan, preferCol, preferRow, excludeUid) {
  const g = getGridForParent(parentUid);
  const cols = clampInt(g.cols, 1, 48, 12);
  const rows = clampInt(g.rows, 1, 48, 12);
  const cs = Math.min(colSpan, cols);
  const rs = Math.min(rowSpan, rows);

  // First try exact preferred position
  const pCol = clampInt(preferCol || 1, 1, cols - cs + 1, 1);
  const pRow = clampInt(preferRow || 1, 1, rows - rs + 1, 1);
  if (checkCandidateOverlaps(parentUid, { col: pCol, row: pRow, colSpan: cs, rowSpan: rs }, excludeUid).length === 0) {
    return { col: pCol, row: pRow };
  }

  // Sort all candidate positions by Manhattan distance from preferred slot
  const candidates = [];
  for (let r = 1; r <= rows - rs + 1; r++) {
    for (let c = 1; c <= cols - cs + 1; c++) {
      candidates.push({ col: c, row: r, dist: Math.abs(c - pCol) + Math.abs(r - pRow) });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist || a.row - b.row || a.col - b.col);

  for (const cand of candidates) {
    if (checkCandidateOverlaps(parentUid, { col: cand.col, row: cand.row, colSpan: cs, rowSpan: rs }, excludeUid).length === 0) {
      return { col: cand.col, row: cand.row };
    }
  }
  return null;
}

/* ── Human-readable label for element ── */
function elShortLabel(d) {
  if (!d) return '';
  return '<' + d.tag + '>' + (d.elId ? '#' + d.elId : (d.text ? ' "' + d.text.slice(0, 12) + '"' : ''));
}

/* ── Convert client mouse position to grid cell (col, row) inside a container DOM rect ── */
function pointToGridCell(clientX, clientY, containerEl, grid) {
  const rect = containerEl.getBoundingClientRect();
  const cs = window.getComputedStyle(containerEl);
  const padL = parseFloat(cs.paddingLeft) || 0;
  const padR = parseFloat(cs.paddingRight) || 0;
  const padT = parseFloat(cs.paddingTop) || 0;
  const padB = parseFloat(cs.paddingBottom) || 0;
  const gapX = parseFloat(cs.columnGap) || 0;
  const gapY = parseFloat(cs.rowGap) || 0;
  const innerW = Math.max(1, rect.width - padL - padR);
  const innerH = Math.max(1, rect.height - padT - padB);
  const relX = Math.max(0, Math.min(innerW - 1, clientX - rect.left - padL));
  const relY = Math.max(0, Math.min(innerH - 1, clientY - rect.top - padT));

  // Use actual resolved CSS Grid track sizes (accurate for custom % / px / fr rows & columns!)
  const colSizes = parseComputedTracksPx(cs.gridTemplateColumns);
  const rowSizes = parseComputedTracksPx(cs.gridTemplateRows);

  let col;
  if (colSizes.length === grid.cols) {
    let acc = 0;
    col = grid.cols;
    for (let i = 0; i < colSizes.length; i++) {
      acc += colSizes[i];
      if (relX < acc + gapX * 0.5) { col = i + 1; break; }
      acc += gapX;
    }
  } else {
    col = clampInt(Math.floor((relX / innerW) * grid.cols) + 1, 1, grid.cols, 1);
  }

  let row;
  if (rowSizes.length === grid.rows) {
    let acc = 0;
    row = grid.rows;
    for (let i = 0; i < rowSizes.length; i++) {
      acc += rowSizes[i];
      if (relY < acc + gapY * 0.5) { row = i + 1; break; }
      acc += gapY;
    }
  } else {
    row = clampInt(Math.floor((relY / innerH) * grid.rows) + 1, 1, grid.rows, 1);
  }

  return { col: clampInt(col, 1, grid.cols, 1), row: clampInt(row, 1, grid.rows, 1) };
}

/* ── Grid Actions (move / resize / scope switch / auto-place) ── */
function moveElByGrid(uid, dCol, dRow) {
  const d = findEl(uid);
  if (!d) return;
  const pl = ensureElPlacement(d);
  if (pl.mode === 'px') {
    pl.offsetX = Math.round((pl.offsetX || 0) + dCol * 10);
    pl.offsetY = Math.round((pl.offsetY || 0) + dRow * 10);
    d.x = pl.offsetX;
    d.y = pl.offsetY;
    pushHistory(); saveToStorage();
    refreshCanvas(); refreshLayers(); refreshProps();
    return;
  }
  const g = getElementEffectiveGrid(d);
  if (!g.isCustom && !g.enabled) g.enabled = true;
  const next = clampGridPos({
    ...pl,
    col: pl.col + dCol,
    row: pl.row + dRow,
  }, g);
  const changed = next.col !== pl.col || next.row !== pl.row;
  if (!changed) return;
  clearPinnedSnapshot(pl);
  pl.col = next.col; pl.row = next.row; pl.colSpan = next.colSpan; pl.rowSpan = next.rowSpan;
  d.gridPos = { ...next };
  const hits = checkCandidateOverlaps(d.parentUid, d.gridPos, d.uid, g.isCustom ? g : null);
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers(); refreshProps();
  if (hits.length) {
    toast('⚠ Overlap with ' + hits.map(elShortLabel).join(', '), 'warn');
  }
}

function resizeElByGrid(uid, dColSpan, dRowSpan) {
  const d = findEl(uid);
  if (!d) return;
  const pl = ensureElPlacement(d);
  if (pl.mode === 'px') {
    d.w = Math.max(20, (d.w || 100) + dColSpan * 10);
    d.h = Math.max(16, (d.h || 40) + dRowSpan * 10);
    pushHistory(); saveToStorage();
    refreshCanvas(); refreshLayers(); refreshProps();
    return;
  }
  const g = getElementEffectiveGrid(d);
  if (!g.isCustom && !g.enabled) g.enabled = true;
  const nextColSpan = clampInt(pl.colSpan + dColSpan, 1, g.cols, pl.colSpan);
  const nextRowSpan = clampInt(pl.rowSpan + dRowSpan, 1, g.rows, pl.rowSpan);
  const next = clampGridPos({
    ...pl,
    colSpan: nextColSpan,
    rowSpan: nextRowSpan,
  }, g);
  clearPinnedSnapshot(pl);
  pl.col = next.col; pl.row = next.row; pl.colSpan = next.colSpan; pl.rowSpan = next.rowSpan;
  d.gridPos = { ...next };
  const hits = checkCandidateOverlaps(d.parentUid, d.gridPos, d.uid, g.isCustom ? g : null);
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers(); refreshProps();
  if (hits.length) {
    toast('⚠ Overlap with ' + hits.map(elShortLabel).join(', '), 'warn');
  }
}

function setElGridScope(uid, newParentUid, targetCol, targetRow) {
  const d = findEl(uid);
  if (!d) return;
  const pl = ensureElPlacement(d);
  const normParent = newParentUid || null;
  if (normParent === uid || (normParent && descendants(uid, 999).includes(normParent))) {
    toast('Cannot move element into itself', 'warn');
    return;
  }
  d.parentUid = normParent;
  pl.anchorUid = null; // reset anchor when moving to a new container
  const targetGrid = getGridForParent(normParent);
  if (!targetGrid.enabled && pl.mode === 'grid' && !pl.useCustomGrid) {
    // Do NOT auto-enable grid on the target div — smoothly switch this element to Top-Left px mode
    pl.mode = 'px';
    pl.offsetX = 24;
    pl.offsetY = 24;
    d.x = 24;
    d.y = 24;
  }
  if (pl.mode === 'px') {
    pl.offsetX = Math.max(0, Math.min(pl.offsetX || 24, 240));
    pl.offsetY = Math.max(0, Math.min(pl.offsetY || 24, 240));
    d.x = pl.offsetX; d.y = pl.offsetY;
  } else {
    const g = pl.useCustomGrid ? { cols: pl.cols, rows: pl.rows } : getGridForParent(normParent);
    const colSpan = Math.min(pl.colSpan || 2, g.cols);
    const rowSpan = Math.min(pl.rowSpan || 1, g.rows);
    let next;
    if (targetCol && targetRow) {
      next = clampGridPos({ col: targetCol, row: targetRow, colSpan, rowSpan }, g);
    } else if (!pl.useCustomGrid) {
      const free = findFreeSlot(normParent, colSpan, rowSpan, 1, 1, d.uid);
      next = free
        ? { col: free.col, row: free.row, colSpan, rowSpan }
        : clampGridPos({ col: 1, row: 1, colSpan, rowSpan }, g);
    } else {
      next = clampGridPos({ col: pl.col, row: pl.row, colSpan, rowSpan }, g);
    }
    pl.cols = g.cols; pl.rows = g.rows;
    clearPinnedSnapshot(pl);
    pl.col = next.col; pl.row = next.row; pl.colSpan = next.colSpan; pl.rowSpan = next.rowSpan;
    d.gridPos = { ...next };
  }
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers(); refreshProps();
  selectElement(d.uid);
}

function autoPlaceEl(uid) {
  const d = findEl(uid);
  if (!d) return false;
  const pl = ensureElPlacement(d);
  if (pl.mode === 'px') {
    // Switch temporarily to shared grid slot finder to locate clear space
    const pGrid = getGridForParent(d.parentUid);
    const ref = getScopeRefSize(d.parentUid);
    const cs = clampInt(Math.ceil((d.w || 100) / (ref.w / pGrid.cols)), 1, pGrid.cols, 2);
    const rs = clampInt(Math.ceil((d.h || 40) / (ref.h / pGrid.rows)), 1, pGrid.rows, 1);
    const free = findFreeSlot(d.parentUid, cs, rs, 1, 1, d.uid);
    if (!free) { toast('No free space available in this container', 'warn'); return false; }
    pl.offsetX = Math.round(((free.col - 1) / pGrid.cols) * ref.w);
    pl.offsetY = Math.round(((free.row - 1) / pGrid.rows) * ref.h);
    d.x = pl.offsetX; d.y = pl.offsetY;
    pushHistory(); saveToStorage();
    refreshCanvas(); refreshLayers(); refreshProps();
    selectElement(d.uid);
    toast('Moved to ↓' + pl.offsetY + 'px →' + pl.offsetX + 'px', 'success');
    return true;
  }
  const g = getElementEffectiveGrid(d);
  const free = findFreeSlot(d.parentUid, pl.colSpan, pl.rowSpan, pl.col, pl.row, d.uid);
  if (!free && g.isCustom) {
    // Try scanning custom grid coordinates
    for (let r = 1; r <= g.rows - pl.rowSpan + 1; r++) {
      for (let c = 1; c <= g.cols - pl.colSpan + 1; c++) {
        if (checkCandidateOverlaps(d.parentUid, { col: c, row: r, colSpan: pl.colSpan, rowSpan: pl.rowSpan }, d.uid, g).length === 0) {
          pl.col = c; pl.row = r; d.gridPos = { col: c, row: r, colSpan: pl.colSpan, rowSpan: pl.rowSpan };
          pushHistory(); saveToStorage(); refreshCanvas(); refreshLayers(); refreshProps(); selectElement(d.uid);
          toast('Moved to (' + c + ', ' + r + ')', 'success');
          return true;
        }
      }
    }
    toast('No free slot of size ' + pl.colSpan + '×' + pl.rowSpan, 'warn');
    return false;
  }
  if (!free) {
    toast('No free slot of size ' + pl.colSpan + '×' + pl.rowSpan + ' available in this grid', 'warn');
    return false;
  }
  pl.col = free.col; pl.row = free.row;
  d.gridPos.col = free.col; d.gridPos.row = free.row;
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers(); refreshProps();
  selectElement(d.uid);
  toast('Moved to C' + free.col + ':R' + free.row, 'success');
  return true;
}

/* ── Cycle through overlapping elements when user clicks toolbar warning badge ── */
let _overlapCycleIdx = 0;
function jumpToNextOverlap() {
  const { byUid } = detectOverlaps();
  const uids = Array.from(byUid.keys());
  if (!uids.length) return;
  const uid = uids[_overlapCycleIdx % uids.length];
  _overlapCycleIdx = (_overlapCycleIdx + 1) % uids.length;
  selectElement(uid);
  const d = findEl(uid);
  const others = byUid.get(uid).map(id => elShortLabel(findEl(id))).join(', ');
  toast('⚠ ' + elShortLabel(d) + ' overlaps ' + others, 'warn');
}

/* ── Add element helper (used by context menu & palette) ── */
function findPaletteItem(tag) {
  for (const cat of PALETTE) {
    for (const it of cat.items) {
      if (it.tag === tag) return it;
    }
  }
  return { tag, label: tag, w: 180, h: 80 };
}

function addElementAtGridCell(tag, parentUid, col, row, pxX, pxY) {
  const item = findPaletteItem(tag);
  const g = getGridForParent(parentUid);
  const useGrid = !!(g && g.enabled);
  const x = (pxX !== undefined && pxX !== null) ? Math.round(pxX) : 40;
  const y = (pxY !== undefined && pxY !== null) ? Math.round(pxY) : 40;
  const desc = createElDescriptor(item, x, y, parentUid, useGrid ? { col, row } : undefined);
  if (!useGrid) {
    desc.placement.mode = 'px';
    desc.placement.anchorUid = null;
    desc.placement.offsetX = x;
    desc.placement.offsetY = y;
    desc.x = x;
    desc.y = y;
  }
  const hits = useGrid ? checkCandidateOverlaps(parentUid, desc.gridPos, desc.uid) : [];
  App.elements.push(desc);
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers();
  selectElement(desc.uid);
  const scopeName = parentUid ? '<' + findEl(parentUid).tag + '>' : 'Global';
  if (hits.length) {
    toast('⚠ Added <' + tag + '> — overlaps ' + hits.map(elShortLabel).join(', '), 'warn');
  } else if (useGrid) {
    toast('Added <' + tag + '> in ' + scopeName + ' at C' + desc.gridPos.col + ':R' + desc.gridPos.row, 'success');
  } else {
    toast('Added <' + tag + '> in ' + scopeName + ' (' + formatPxOffset(x, y) + ')', 'success');
  }
  return desc;
}

/* ════════════════════════════════════════════════════════════
   RIGHT-CLICK CONTEXT MENU
   (Add / Adjust / Remove / Move by Grid)
   ════════════════════════════════════════════════════════════ */
let _ctxMenuEl = null;

function ensureContextMenu() {
  if (_ctxMenuEl) return _ctxMenuEl;
  const el = document.createElement('div');
  el.id = 'context-menu';
  el.setAttribute('role', 'menu');
  document.body.appendChild(el);
  _ctxMenuEl = el;

  // Close on outside click or Escape
  document.addEventListener('mousedown', e => {
    if (_ctxMenuEl.classList.contains('open') && !_ctxMenuEl.contains(e.target)) {
      closeContextMenu();
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeContextMenu();
  });
  window.addEventListener('resize', closeContextMenu);
  return el;
}

function closeContextMenu() {
  if (_ctxMenuEl) _ctxMenuEl.classList.remove('open');
}

function positionContextMenu(menu, x, y) {
  menu.style.left = '0px';
  menu.style.top = '0px';
  menu.classList.add('open');
  const rect = menu.getBoundingClientRect();
  const maxX = window.innerWidth - rect.width - 8;
  const maxY = window.innerHeight - rect.height - 8;
  menu.style.left = Math.max(8, Math.min(x, maxX)) + 'px';
  menu.style.top  = Math.max(8, Math.min(y, maxY)) + 'px';
}

function openCanvasContextMenu(clientX, clientY, parentUid, col, row, pxX, pxY) {
  const menu = ensureContextMenu();
  const parentEl = parentUid ? findEl(parentUid) : null;
  const g = getGridForParent(parentUid);
  const gridOn = !!(g && g.enabled);
  const scopeLabel = parentEl ? elShortLabel(parentEl) : 'Global (1920×1080)';
  const cellLabel = gridOn ? ('C' + col + ', R' + row) : (Math.round(pxX || 40) + 'px, ' + Math.round(pxY || 40) + 'px');

  menu.innerHTML = '';

  // Header
  const hdr = document.createElement('div');
  hdr.className = 'ctx-header';
  hdr.innerHTML = '<span>' + escapeAttr(scopeLabel) + '</span><span class="ctx-coord">' + cellLabel + '</span>';
  menu.appendChild(hdr);

  // Quick Add section
  const addLabel = document.createElement('div');
  addLabel.className = 'ctx-section-label';
  addLabel.textContent = 'Add Element at ' + cellLabel;
  menu.appendChild(addLabel);

  const quickGrid = document.createElement('div');
  quickGrid.className = 'ctx-quick-add';
  const quickTags = ['div','section','header','nav','main','footer','h1','p','button','img','input','form'];
  quickTags.forEach(tag => {
    const b = document.createElement('button');
    b.className = 'ctx-chip';
    b.textContent = '<' + tag + '>';
    b.addEventListener('click', () => {
      addElementAtGridCell(tag, parentUid, col, row, pxX, pxY);
      closeContextMenu();
    });
    quickGrid.appendChild(b);
  });
  menu.appendChild(quickGrid);

  // More elements submenu
  menu.appendChild(ctxSubmenu('＋ More Elements…', buildAllElementsSubmenu(parentUid, col, row, pxX, pxY)));

  // Paste
  if (App.clipboard) {
    menu.appendChild(ctxItem('📋 Paste <' + App.clipboard.tag + '> here', 'Ctrl+V', () => {
      pasteElementAt(parentUid, col, row, pxX, pxY);
      closeContextMenu();
    }));
  }

  menu.appendChild(ctxSep());

  // Adjust Grid section (optional — never forced!)
  const adjLabel = document.createElement('div');
  adjLabel.className = 'ctx-section-label';
  adjLabel.textContent = gridOn
    ? ('Grid: ' + g.cols + '×' + g.rows)
    : 'Grid: OFF (Top-Left px mode)';
  menu.appendChild(adjLabel);

  if (!gridOn && (!parentEl || canBeGridContainer(parentEl.tag))) {
    menu.appendChild(ctxItem('⊞ Turn ON Grid on ' + scopeLabel + '…', '', () => {
      closeContextMenu();
      openCallGridModal(parentUid, null);
    }));
  } else {
    menu.appendChild(ctxItem('⊞ Call Custom Grid (Rows & Cols)…', '', () => {
      closeContextMenu();
      openCallGridModal(parentUid, null);
    }));
  }

  menu.appendChild(ctxItem('＋ Spawn New Grid <div> here…', '', () => {
    closeContextMenu();
    openCallGridModal(parentUid, { col, row });
  }));

  if (gridOn) {
    const presetRow = document.createElement('div');
    presetRow.className = 'ctx-preset-row';
    const presets = parentEl
      ? [[2,2],[3,3],[4,4],[6,4],[8,6]]
      : [[12,8],[12,12],[16,9],[24,12]];
    presets.forEach(([c, r]) => {
      const b = document.createElement('button');
      b.className = 'ctx-chip' + (g.cols === c && g.rows === r && !g.colTracks && !g.rowTracks ? ' active' : '');
      b.textContent = c + '×' + r;
      b.addEventListener('click', () => {
        g.enabled = true;
        setGridDimensions(g, c, r, parentUid, false);
        pushHistory(); saveToStorage();
        refreshCanvas(); refreshProps();
        toast(scopeLabel + ' → ' + c + '×' + r, 'success');
        closeContextMenu();
      });
      presetRow.appendChild(b);
    });
    menu.appendChild(presetRow);

    menu.appendChild(ctxItem(g.showGrid ? '👁 Hide Grid Lines' : '👁 Show Grid Lines', '', () => {
      g.showGrid = !g.showGrid;
      saveToStorage();
      refreshCanvas(); refreshProps();
      closeContextMenu();
    }));
  }

  menu.appendChild(ctxItem('⚙ Configure in Panel…', '', () => {
    selectElement(parentUid || '__body__');
    const sec = document.getElementById(parentUid ? 'el-grid-section' : 'global-grid-section');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    closeContextMenu();
  }));

  positionContextMenu(menu, clientX, clientY);
}

function openElementContextMenu(clientX, clientY, uid) {
  const d = findEl(uid);
  if (!d) return;
  selectElement(uid);
  const menu = ensureContextMenu();
  const { byUid } = detectOverlaps();
  const overlaps = byUid.get(uid) || [];
  const g = getGridForParent(d.parentUid);
  const scopeName = d.parentUid ? '<' + (findEl(d.parentUid)?.tag || 'div') + '>' : 'Global';

  menu.innerHTML = '';

  // Header with plain-English saved placement
  const pl = ensureElPlacement(d);
  const hdr = document.createElement('div');
  hdr.className = 'ctx-header' + (overlaps.length ? ' is-overlap' : '');
  hdr.innerHTML = '<span>' + escapeAttr(elShortLabel(d)) + '</span>' +
    '<span class="ctx-coord">' + (overlaps.length ? '⚠ ' : '') + escapeAttr(placementShortBadge(d)) + '</span>';
  menu.appendChild(hdr);

  const summary = document.createElement('div');
  summary.style.cssText = 'font-size:9.5px;color:#b7b3ff;padding:0 8px 5px;font-family:var(--font-mono);line-height:1.35;border-bottom:1px solid var(--border);margin-bottom:4px;';
  summary.textContent = describePlacement(d);
  menu.appendChild(summary);

  // Overlap warning quick fix
  if (overlaps.length) {
    const names = overlaps.map(id => elShortLabel(findEl(id))).join(', ');
    const warnBtn = ctxItem('⚠ Auto-Fix Overlap (' + names + ')', '', () => {
      autoPlaceEl(uid);
      closeContextMenu();
    });
    warnBtn.classList.add('ctx-warn');
    menu.appendChild(warnBtn);
    menu.appendChild(ctxSep());
  }

  // Inline live "Move" control pad (grid cell or 10px offset!)
  const mvLabel = document.createElement('div');
  mvLabel.className = 'ctx-section-label';
  mvLabel.textContent = pl.mode === 'px'
    ? ('Move Top-Left px in ' + scopeName + ' (±10px)')
    : ('Move & Resize in ' + (pl.useCustomGrid ? 'Own ' + pl.cols + '×' + pl.rows : scopeName) + ' Grid');
  menu.appendChild(mvLabel);

  const pad = document.createElement('div');
  pad.className = 'ctx-grid-pad';

  function updateHdr() {
    const dd = findEl(uid);
    if (!dd) return;
    const { byUid: b2 } = detectOverlaps();
    const ov = b2.get(uid) || [];
    hdr.classList.toggle('is-overlap', ov.length > 0);
    hdr.querySelector('.ctx-coord').textContent = (ov.length ? '⚠ ' : '') + placementShortBadge(dd);
    summary.textContent = describePlacement(dd);
  }

  const controls = [
    { txt: '←', title: 'Move Left', fn: () => { moveElByGrid(uid, -1, 0); updateHdr(); } },
    { txt: '↑', title: 'Move Up',   fn: () => { moveElByGrid(uid, 0, -1); updateHdr(); } },
    { txt: '↓', title: 'Move Down', fn: () => { moveElByGrid(uid, 0, 1); updateHdr(); } },
    { txt: '→', title: 'Move Right',fn: () => { moveElByGrid(uid, 1, 0); updateHdr(); } },
    { txt: 'W−', title: 'Narrower (-1 col)', fn: () => { resizeElByGrid(uid, -1, 0); updateHdr(); } },
    { txt: 'W+', title: 'Wider (+1 col)',    fn: () => { resizeElByGrid(uid, 1, 0); updateHdr(); } },
    { txt: 'H−', title: 'Shorter (-1 row)',  fn: () => { resizeElByGrid(uid, 0, -1); updateHdr(); } },
    { txt: 'H+', title: 'Taller (+1 row)',   fn: () => { resizeElByGrid(uid, 0, 1); updateHdr(); } },
  ];
  controls.forEach(c => {
    const b = document.createElement('button');
    b.className = 'ctx-pad-btn';
    b.textContent = c.txt;
    b.title = c.title;
    b.addEventListener('click', e => {
      e.stopPropagation();
      c.fn();
    });
    pad.appendChild(b);
  });
  menu.appendChild(pad);

  // Quick align buttons
  const alignRow = document.createElement('div');
  alignRow.className = 'ctx-preset-row';
  [
    ['Full Row', () => { d.gridPos.col = 1; d.gridPos.colSpan = g.cols; pushHistory(); saveToStorage(); refreshCanvas(); refreshProps(); updateHdr(); }],
    ['Full Col', () => { d.gridPos.row = 1; d.gridPos.rowSpan = g.rows; pushHistory(); saveToStorage(); refreshCanvas(); refreshProps(); updateHdr(); }],
    ['Center', () => {
      d.gridPos.col = Math.max(1, Math.floor((g.cols - d.gridPos.colSpan) / 2) + 1);
      d.gridPos.row = Math.max(1, Math.floor((g.rows - d.gridPos.rowSpan) / 2) + 1);
      pushHistory(); saveToStorage(); refreshCanvas(); refreshProps(); updateHdr();
    }],
    ['Fill All', () => { d.gridPos = { col: 1, row: 1, colSpan: g.cols, rowSpan: g.rows }; pushHistory(); saveToStorage(); refreshCanvas(); refreshProps(); updateHdr(); }],
  ].forEach(([label, fn]) => {
    const b = document.createElement('button');
    b.className = 'ctx-chip';
    b.textContent = label;
    b.addEventListener('click', e => { e.stopPropagation(); fn(); });
    alignRow.appendChild(b);
  });
  menu.appendChild(alignRow);

  menu.appendChild(ctxSep());

  // Add child inside (if container)
  if (canBeGridContainer(d.tag)) {
    menu.appendChild(ctxSubmenu('＋ Add Child Inside <' + d.tag + '>…', buildAllElementsSubmenu(uid, 1, 1)));
    menu.appendChild(ctxItem('⊞ Custom Grid Rows & Cols on <' + d.tag + '>…', '', () => {
      closeContextMenu();
      openCallGridModal(uid, null);
    }));
    const toggleTxt = d.grid && d.grid.enabled
      ? '⊞ Inner Grid: ON (' + d.grid.cols + '×' + d.grid.rows + ') — Turn Off'
      : '⊞ Enable Own Grid (' + (d.grid?.cols || 4) + '×' + (d.grid?.rows || 4) + ')';
    menu.appendChild(ctxItem(toggleTxt, '', () => {
      if (!d.grid) d.grid = { enabled: true, cols: 4, rows: 4, gap: 4, showGrid: true, colTracks: null, rowTracks: null };
      else d.grid.enabled = !d.grid.enabled;
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); refreshProps();
      toast(d.grid.enabled ? 'Enabled inner grid on <' + d.tag + '>' : 'Disabled inner grid on <' + d.tag + '>', 'success');
      closeContextMenu();
    }));
  }

  // Move to another grid scope (Global or any container)
  const scopeSub = document.createElement('div');
  scopeSub.className = 'ctx-submenu-list';
  const gItem = ctxItem((d.parentUid === null ? '✓ ' : '') + 'Global Grid (1920×1080)', '', () => {
    setElGridScope(uid, null);
    closeContextMenu();
  });
  scopeSub.appendChild(gItem);
  const blocked = new Set([uid, ...descendants(uid, 999)]);
  App.elements.forEach(c => {
    if (blocked.has(c.uid) || !canBeGridContainer(c.tag)) return;
    const isCur = d.parentUid === c.uid;
    const tag = elShortLabel(c) + (c.grid && c.grid.enabled ? ' [' + c.grid.cols + '×' + c.grid.rows + ']' : '');
    scopeSub.appendChild(ctxItem((isCur ? '✓ ' : '') + tag, '', () => {
      setElGridScope(uid, c.uid);
      closeContextMenu();
    }));
  });
  menu.appendChild(ctxSubmenu('⇄ Move to Grid…', scopeSub));

  menu.appendChild(ctxSep());

  // Adjust Exact Coordinates / Duplicate / Copy / Z-order / Delete
  menu.appendChild(ctxItem('✎ Adjust Placement & Style…', '', () => {
    closeContextMenu();
    openAdjustModal(uid);
  }));
  menu.appendChild(ctxItem('⧉ Duplicate', 'Ctrl+D', () => {
    const newUid = duplicateEl(uid);
    if (newUid) { pushHistory(); saveToStorage(); refreshCanvas(); refreshLayers(); selectElement(newUid); toast('Duplicated', 'success'); }
    closeContextMenu();
  }));
  menu.appendChild(ctxItem('📋 Copy', '', () => {
    App.clipboard = JSON.parse(JSON.stringify(d));
    toast('Copied ' + elShortLabel(d));
    closeContextMenu();
  }));
  menu.appendChild(ctxItem('⬆ Bring Forward', '', () => {
    d.zIndex = (parseInt(d.zIndex, 10) || 1) + 1;
    pushHistory(); saveToStorage(); refreshCanvas(); refreshProps();
    closeContextMenu();
  }));
  menu.appendChild(ctxItem('⬇ Send Backward', '', () => {
    d.zIndex = Math.max(0, (parseInt(d.zIndex, 10) || 1) - 1);
    pushHistory(); saveToStorage(); refreshCanvas(); refreshProps();
    closeContextMenu();
  }));

  menu.appendChild(ctxSep());

  const delBtn = ctxItem('🗑 Remove <' + d.tag + '>', 'Del', () => {
    closeContextMenu();
    const kids = descendants(uid, 999);
    const msg = kids.length ? 'This will also remove ' + kids.length + ' child element(s).' : 'Remove this element?';
    modalConfirm('Delete <' + d.tag + '>', msg).then(ok => {
      if (!ok) return;
      removeEl(uid);
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); refreshProps();
      toast('Deleted', 'warn');
    });
  });
  delBtn.classList.add('ctx-danger');
  menu.appendChild(delBtn);

  positionContextMenu(menu, clientX, clientY);
}

function pasteElementAt(parentUid, col, row, pxX, pxY) {
  if (!App.clipboard) return;
  const clone = JSON.parse(JSON.stringify(App.clipboard));
  clone.uid = uid();
  clone.parentUid = parentUid || null;
  const g = getGridForParent(parentUid);
  if (g && g.enabled) {
    clone.gridPos = clampGridPos({
      col: col || 1,
      row: row || 1,
      colSpan: Math.min(clone.gridPos?.colSpan || 1, g.cols),
      rowSpan: Math.min(clone.gridPos?.rowSpan || 1, g.rows),
    }, g);
    clone.placement = {
      ...(clone.placement || {}),
      mode: 'grid',
      useCustomGrid: false,
      anchorUid: null,
      cols: g.cols,
      rows: g.rows,
      ...clone.gridPos,
    };
  } else {
    const x = (pxX !== undefined && pxX !== null) ? Math.round(pxX) : Math.round((clone.x || 40) + 20);
    const y = (pxY !== undefined && pxY !== null) ? Math.round(pxY) : Math.round((clone.y || 40) + 20);
    clone.x = x; clone.y = y;
    clone.placement = {
      ...(clone.placement || {}),
      mode: 'px',
      anchorUid: null,
      offsetX: x,
      offsetY: y,
    };
  }
  App.elements.push(clone);
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers();
  selectElement(clone.uid);
  toast('Pasted <' + clone.tag + '>', 'success');
}

function buildAllElementsSubmenu(parentUid, col, row, pxX, pxY) {
  const wrap = document.createElement('div');
  wrap.className = 'ctx-submenu-list';
  PALETTE.forEach(cat => {
    const catLbl = document.createElement('div');
    catLbl.className = 'ctx-section-label';
    catLbl.textContent = cat.icon + ' ' + cat.cat;
    wrap.appendChild(catLbl);
    const grid = document.createElement('div');
    grid.className = 'ctx-quick-add';
    cat.items.forEach(it => {
      const b = document.createElement('button');
      b.className = 'ctx-chip';
      b.textContent = '<' + it.tag + '>';
      b.addEventListener('click', () => {
        addElementAtGridCell(it.tag, parentUid, col, row, pxX, pxY);
        closeContextMenu();
      });
      grid.appendChild(b);
    });
    wrap.appendChild(grid);
  });
  return wrap;
}

function ctxItem(label, shortcut, onClick) {
  const row = document.createElement('button');
  row.className = 'ctx-item';
  row.type = 'button';
  const lbl = document.createElement('span');
  lbl.textContent = label;
  row.appendChild(lbl);
  if (shortcut) {
    const sc = document.createElement('span');
    sc.className = 'ctx-shortcut';
    sc.textContent = shortcut;
    row.appendChild(sc);
  }
  row.addEventListener('click', onClick);
  return row;
}

function ctxSep() {
  const s = document.createElement('div');
  s.className = 'ctx-sep';
  return s;
}

function ctxSubmenu(label, listEl) {
  const wrap = document.createElement('div');
  wrap.className = 'ctx-submenu-wrap';
  const trigger = document.createElement('div');
  trigger.className = 'ctx-item ctx-has-sub';
  trigger.innerHTML = '<span>' + label + '</span><span class="ctx-shortcut">▸</span>';
  const panel = document.createElement('div');
  panel.className = 'ctx-submenu';
  panel.appendChild(listEl);
  wrap.appendChild(trigger);
  wrap.appendChild(panel);

  wrap.addEventListener('mouseenter', () => {
    const r = wrap.getBoundingClientRect();
    panel.classList.remove('flip-left', 'flip-up');
    if (r.right + 250 > window.innerWidth) panel.classList.add('flip-left');
    if (r.top + 320 > window.innerHeight) panel.classList.add('flip-up');
  });
  return wrap;
}

function clampChildrenToGrid(parentUid, grid) {
  childrenOf(parentUid).forEach(ch => {
    const pl = ensureElPlacement(ch);
    if (pl.mode === 'grid' && !pl.useCustomGrid) {
      ch.gridPos = clampGridPos(ch.gridPos || { col: 1, row: 1, colSpan: 1, rowSpan: 1 }, grid);
      pl.cols = grid.cols;
      pl.rows = grid.rows;
      pl.col = ch.gridPos.col;
      pl.row = ch.gridPos.row;
      pl.colSpan = ch.gridPos.colSpan;
      pl.rowSpan = ch.gridPos.rowSpan;
    }
  });
}

/* ════════════════════════════════════════════════════════════
   QUICK ADJUST MODAL (from right-click → Adjust Placement & Style)
   Supports: Parent Grid / Own C×R Grid / Top-Left px Offset
   ════════════════════════════════════════════════════════════ */
function openAdjustModal(uid) {
  const d = findEl(uid);
  if (!d) return;
  const pl = ensureElPlacement(d);
  const pGrid = getGridForParent(d.parentUid);
  let mode = pl.mode;
  let useCustom = !!pl.useCustomGrid;

  let ov = document.getElementById('adjust-overlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'adjust-overlay';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => {
      if (e.target === ov) ov.classList.remove('open');
    });
  }

  const scopeName = d.parentUid ? elShortLabel(findEl(d.parentUid)) : 'Global (1920×1080)';
  ov.innerHTML = `
    <div id="adjust-box" role="dialog" aria-modal="true" style="width:380px">
      <h3>Adjust ${escapeAttr(elShortLabel(d))}</h3>
      <p class="adjust-sub">Scope: <strong>${escapeAttr(scopeName)}</strong></p>

      <div class="seg-group" style="grid-template-columns:1fr 1fr 1fr;margin-bottom:10px">
        <button type="button" class="seg-btn" id="adj-m-parent">Parent Grid</button>
        <button type="button" class="seg-btn" id="adj-m-custom">Own Grid C×R</button>
        <button type="button" class="seg-btn" id="adj-m-px">Top-Left px</button>
      </div>

      <div id="adj-grid-fields">
        <div class="adjust-grid-2" id="adj-custom-dims" style="display:none;margin-bottom:6px">
          <label>My Grid Cols<input id="adj-gcols" type="number" min="1" max="48" value="${pl.cols}"></label>
          <label>My Grid Rows<input id="adj-grows" type="number" min="1" max="48" value="${pl.rows}"></label>
        </div>
        <div class="adjust-grid-2">
          <label>Col (pos X)<input id="adj-col" type="number" min="1" max="48" value="${pl.col}"></label>
          <label>Row (pos Y)<input id="adj-row" type="number" min="1" max="48" value="${pl.row}"></label>
          <label>Col Span<input id="adj-colspan" type="number" min="1" max="48" value="${pl.colSpan}"></label>
          <label>Row Span<input id="adj-rowspan" type="number" min="1" max="48" value="${pl.rowSpan}"></label>
        </div>
      </div>

      <div id="adj-px-fields" style="display:none">
        <p class="px-anchor-hint">Relative to <strong>top-left corner</strong> of:</p>
        <select id="adj-px-anchor" class="prop-select" style="width:100%;margin-bottom:8px">
          <option value="">${escapeAttr(scopeName)} (parent corner)</option>
          ${getValidAnchorElements(d).map(a => `<option value="${a.uid}"${pl.anchorUid === a.uid ? ' selected' : ''}>${escapeAttr(elShortLabel(a))}</option>`).join('')}
        </select>
        <div class="adjust-grid-2">
          <label>Horizontal
            <div style="display:flex;gap:4px">
              <select id="adj-px-xdir" class="prop-select" style="width:66px;padding:4px"><option value="1"${pl.offsetX >= 0 ? ' selected' : ''}>right</option><option value="-1"${pl.offsetX < 0 ? ' selected' : ''}>left</option></select>
              <input id="adj-px-x" type="number" min="0" max="4000" value="${Math.abs(pl.offsetX || 0)}" style="flex:1;min-width:0">
            </div>
          </label>
          <label>Vertical
            <div style="display:flex;gap:4px">
              <select id="adj-px-ydir" class="prop-select" style="width:66px;padding:4px"><option value="1"${pl.offsetY >= 0 ? ' selected' : ''}>down</option><option value="-1"${pl.offsetY < 0 ? ' selected' : ''}>up</option></select>
              <input id="adj-px-y" type="number" min="0" max="4000" value="${Math.abs(pl.offsetY || 0)}" style="flex:1;min-width:0">
            </div>
          </label>
          <label>Width (px)<input id="adj-px-w" type="number" min="10" max="4000" value="${d.w || 120}"></label>
          <label>Height (px)<input id="adj-px-h" type="number" min="10" max="4000" value="${d.h || 40}"></label>
        </div>
      </div>

      <div class="adjust-fields">
        <label>Text<input id="adj-text" type="text" value="${escapeAttr(d.text || '')}" placeholder="Element text…"></label>
        <label>ID<input id="adj-id" type="text" value="${escapeAttr(d.elId || '')}" placeholder="element-id"></label>
        <label>Background<input id="adj-bg" type="text" value="${escapeAttr(d.bg || '')}" placeholder="#1e2130"></label>
      </div>
      <div id="adj-overlap-warn" class="overlap-banner" style="display:none"></div>
      <div class="modal-btns">
        <button class="btn" id="adj-auto-place" title="Find nearest non-overlapping spot">Auto-Place Free</button>
        <div style="flex:1"></div>
        <button class="btn" id="adj-cancel">Cancel</button>
        <button class="btn btn-accent" id="adj-apply">Apply</button>
      </div>
    </div>
  `;
  ov.classList.add('open');

  const syncModeUI = () => {
    document.getElementById('adj-m-parent').classList.toggle('active', mode === 'grid' && !useCustom);
    document.getElementById('adj-m-custom').classList.toggle('active', mode === 'grid' && useCustom);
    document.getElementById('adj-m-px').classList.toggle('active', mode === 'px');
    document.getElementById('adj-grid-fields').style.display = mode === 'grid' ? '' : 'none';
    document.getElementById('adj-px-fields').style.display = mode === 'px' ? '' : 'none';
    document.getElementById('adj-custom-dims').style.display = (mode === 'grid' && useCustom) ? 'grid' : 'none';
    checkWarn();
  };

  const checkWarn = () => {
    const w = document.getElementById('adj-overlap-warn');
    if (mode === 'px') { w.style.display = 'none'; return; }
    const gObj = useCustom
      ? { cols: clampInt(document.getElementById('adj-gcols').value, 1, 48, pl.cols), rows: clampInt(document.getElementById('adj-grows').value, 1, 48, pl.rows), enabled: true }
      : pGrid;
    const cand = clampGridPos({
      col: document.getElementById('adj-col').value,
      row: document.getElementById('adj-row').value,
      colSpan: document.getElementById('adj-colspan').value,
      rowSpan: document.getElementById('adj-rowspan').value,
    }, gObj);
    const hits = checkCandidateOverlaps(d.parentUid, cand, d.uid, useCustom ? gObj : null);
    if (hits.length) {
      w.style.display = '';
      w.textContent = '⚠ Overlaps with ' + hits.map(elShortLabel).join(', ');
    } else {
      w.style.display = 'none';
    }
  };

  document.getElementById('adj-m-parent').addEventListener('click', () => { mode = 'grid'; useCustom = false; syncModeUI(); });
  document.getElementById('adj-m-custom').addEventListener('click', () => { mode = 'grid'; useCustom = true; syncModeUI(); });
  document.getElementById('adj-m-px').addEventListener('click', () => { mode = 'px'; syncModeUI(); });
  ['adj-gcols','adj-grows','adj-col','adj-row','adj-colspan','adj-rowspan'].forEach(id => {
    document.getElementById(id).addEventListener('input', checkWarn);
  });
  syncModeUI();

  document.getElementById('adj-auto-place').addEventListener('click', () => {
    if (mode === 'px') { autoPlaceEl(d.uid); ov.classList.remove('open'); return; }
    const gObj = useCustom
      ? { cols: clampInt(document.getElementById('adj-gcols').value, 1, 48, pl.cols), rows: clampInt(document.getElementById('adj-grows').value, 1, 48, pl.rows) }
      : pGrid;
    const cs = clampInt(document.getElementById('adj-colspan').value, 1, gObj.cols, pl.colSpan);
    const rs = clampInt(document.getElementById('adj-rowspan').value, 1, gObj.rows, pl.rowSpan);
    const free = findFreeSlot(d.parentUid, cs, rs, document.getElementById('adj-col').value, document.getElementById('adj-row').value, d.uid);
    if (free) {
      document.getElementById('adj-col').value = free.col;
      document.getElementById('adj-row').value = free.row;
      checkWarn();
    } else {
      toast('No free slot of size ' + cs + '×' + rs, 'warn');
    }
  });
  document.getElementById('adj-cancel').addEventListener('click', () => ov.classList.remove('open'));
  document.getElementById('adj-apply').addEventListener('click', () => {
    pl.mode = mode;
    if (mode === 'px') {
      const aUid = document.getElementById('adj-px-anchor').value || null;
      pl.anchorUid = (aUid && !wouldCreateAnchorCycle(d.uid, aUid)) ? aUid : null;
      const xDir = Number(document.getElementById('adj-px-xdir').value) || 1;
      const yDir = Number(document.getElementById('adj-px-ydir').value) || 1;
      pl.offsetX = xDir * clampInt(document.getElementById('adj-px-x').value, 0, 4000, 0);
      pl.offsetY = yDir * clampInt(document.getElementById('adj-px-y').value, 0, 4000, 0);
      d.x = pl.offsetX;
      d.y = pl.offsetY;
      d.w = clampInt(document.getElementById('adj-px-w').value, 10, 4000, d.w || 120);
      d.h = clampInt(document.getElementById('adj-px-h').value, 10, 4000, d.h || 40);
    } else {
      pl.useCustomGrid = useCustom;
      clearPinnedSnapshot(pl);
      const gCols = useCustom ? clampInt(document.getElementById('adj-gcols').value, 1, 48, pl.cols || pGrid.cols) : pGrid.cols;
      const gRows = useCustom ? clampInt(document.getElementById('adj-grows').value, 1, 48, pl.rows || pGrid.rows) : pGrid.rows;
      const clamped = clampGridPos({
        col: document.getElementById('adj-col').value,
        row: document.getElementById('adj-row').value,
        colSpan: document.getElementById('adj-colspan').value,
        rowSpan: document.getElementById('adj-rowspan').value,
      }, { cols: gCols, rows: gRows });
      pl.cols = gCols; pl.rows = gRows;
      pl.col = clamped.col; pl.row = clamped.row;
      pl.colSpan = clamped.colSpan; pl.rowSpan = clamped.rowSpan;
      d.gridPos = { ...clamped };
    }
    d.text = document.getElementById('adj-text').value;
    d.elId = document.getElementById('adj-id').value.trim();
    d.bg   = document.getElementById('adj-bg').value.trim();
    pushHistory(); saveToStorage();
    refreshCanvas(); refreshLayers(); refreshProps();
    ov.classList.remove('open');
    toast('Saved: ' + describePlacement(d), 'success');
  });
}

/* ════════════════════════════════════════════════════════════
   TRACK HEADER CONTEXT MENU (Insert / Split / Remove Col or Row)
   ════════════════════════════════════════════════════════════ */
function openTrackContextMenu(clientX, clientY, parentUid, axis, index1) {
  const menu = ensureContextMenu();
  const g = getGridForParent(parentUid);
  const isCol = axis === 'col';
  const label = (isCol ? 'Column C' : 'Row R') + index1;
  const tracks = getEffectiveTracks(g, axis);
  const curSize = tracks[index1 - 1] || '1fr';

  menu.innerHTML = '';
  const hdr = document.createElement('div');
  hdr.className = 'ctx-header';
  hdr.innerHTML = '<span>' + label + '</span><span class="ctx-coord">' + escapeAttr(curSize) + '</span>';
  menu.appendChild(hdr);

  menu.appendChild(ctxItem('⊕ Insert ' + (isCol ? 'Column Left' : 'Row Above'), '', () => {
    insertGridTrack(parentUid, axis, index1, '1fr');
    pushHistory(); saveToStorage(); refreshCanvas(); refreshProps();
    toast('Inserted before ' + label, 'success');
    closeContextMenu();
  }));
  menu.appendChild(ctxItem('⊕ Insert ' + (isCol ? 'Column Right' : 'Row Below'), '', () => {
    insertGridTrack(parentUid, axis, index1 + 1, '1fr');
    pushHistory(); saveToStorage(); refreshCanvas(); refreshProps();
    toast('Inserted after ' + label, 'success');
    closeContextMenu();
  }));
  menu.appendChild(ctxItem('÷ Split ' + label + ' in Half', '', () => {
    splitGridTrack(parentUid, axis, index1);
    pushHistory(); saveToStorage(); refreshCanvas(); refreshProps();
    toast('Split ' + label, 'success');
    closeContextMenu();
  }));
  menu.appendChild(ctxSep());
  menu.appendChild(ctxItem('⊞ Customize All Rows & Cols…', '', () => {
    closeContextMenu();
    openCallGridModal(parentUid, null);
  }));
  menu.appendChild(ctxItem('＝ Equalize All ' + (isCol ? 'Columns' : 'Rows'), '', () => {
    if (isCol) g.colTracks = null; else g.rowTracks = null;
    pushHistory(); saveToStorage(); refreshCanvas(); refreshProps();
    toast('Equalized ' + (isCol ? 'columns' : 'rows'), 'success');
    closeContextMenu();
  }));
  menu.appendChild(ctxSep());
  const del = ctxItem('🗑 Delete ' + label, '', () => {
    removeGridTrack(parentUid, axis, index1);
    pushHistory(); saveToStorage(); refreshCanvas(); refreshProps();
    closeContextMenu();
  });
  del.classList.add('ctx-danger');
  menu.appendChild(del);

  positionContextMenu(menu, clientX, clientY);
}

/* ════════════════════════════════════════════════════════════
   CALL GRID MODAL — Pick ANY custom cols, rows & track sizes
   (configure Global Grid, container grid, OR spawn new grid div)
   ════════════════════════════════════════════════════════════ */
const GRID_TEMPLATES = [
  { name: 'Header / Main / Footer', cols: 1, rows: 3, colTracks: ['100%'], rowTracks: ['12%', '76%', '12%'] },
  { name: 'Sidebar + Main',         cols: 2, rows: 1, colTracks: ['22%', '78%'], rowTracks: ['100%'] },
  { name: 'Holy Grail',             cols: 3, rows: 3, colTracks: ['18%', '64%', '18%'], rowTracks: ['12%', '76%', '12%'] },
  { name: 'Dashboard 3-Col',        cols: 3, rows: 2, colTracks: ['1fr', '2fr', '1fr'], rowTracks: ['1fr', '1fr'] },
  { name: 'Topbar + 2×2',           cols: 2, rows: 3, colTracks: ['1fr', '1fr'], rowTracks: ['14%', '43%', '43%'] },
  { name: 'Uniform 16×9',           cols: 16, rows: 9, colTracks: null, rowTracks: null },
  { name: 'Uniform 12×12',          cols: 12, rows: 12, colTracks: null, rowTracks: null },
  { name: 'Uniform 4×4',            cols: 4, rows: 4, colTracks: null, rowTracks: null },
];

function openCallGridModal(targetParentUid, spawnAtCell) {
  const isSpawn = !!spawnAtCell;
  let scopeUid = targetParentUid || null;
  let g = isSpawn
    ? { cols: 3, rows: 2, gap: 6, colTracks: ['1fr', '1fr', '1fr'], rowTracks: ['1fr', '1fr'] }
    : getGridForParent(scopeUid);

  let cols = clampInt(g.cols, 1, 48, 16);
  let rows = clampInt(g.rows, 1, 48, 9);
  let gap = clampInt(g.gap, 0, 48, 4);
  let colTracks = getEffectiveTracks(g, 'col');
  let rowTracks = getEffectiveTracks(g, 'row');
  let customCols = Array.isArray(g.colTracks) && g.colTracks.length === cols;
  let customRows = Array.isArray(g.rowTracks) && g.rowTracks.length === rows;

  let ov = document.getElementById('call-grid-overlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'call-grid-overlay';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => {
      if (e.target === ov) ov.classList.remove('open');
    });
  }

  // Build scope dropdown options
  function buildScopeOptions() {
    let html = '<option value=""' + (!scopeUid ? ' selected' : '') + '>Global Grid (1920×1080)</option>';
    App.elements.forEach(el => {
      if (!canBeGridContainer(el.tag)) return;
      const sel = el.uid === scopeUid ? ' selected' : '';
      html += '<option value="' + el.uid + '"' + sel + '>' + escapeAttr(elShortLabel(el)) + (el.grid?.enabled ? ' [' + el.grid.cols + '×' + el.grid.rows + ']' : '') + '</option>';
    });
    return html;
  }

  const titleTxt = isSpawn
    ? 'Spawn New Grid <div> at C' + spawnAtCell.col + ':R' + spawnAtCell.row
    : 'Call Custom Grid — Rows & Columns';

  ov.innerHTML = `
    <div id="call-grid-box" role="dialog" aria-modal="true">
      <div class="cg-top">
        <div>
          <h3>⊞ ${escapeAttr(titleTxt)}</h3>
          <p class="adjust-sub">${isSpawn ? 'Creates a new container div with your custom rows & columns' : 'Set any row × column count and custom size per track (%, fr, px)'}</p>
        </div>
        <button type="button" class="btn" id="cg-close-x" style="padding:3px 8px">✕</button>
      </div>

      ${isSpawn ? '' : `
      <div class="cg-scope-row">
        <span class="prop-label" style="width:auto">Apply To:</span>
        <select id="cg-scope" class="prop-select">${buildScopeOptions()}</select>
      </div>`}

      <div class="cg-body">
        <!-- Left side: matrix picker + quick templates + preview -->
        <div class="cg-left">
          <div class="cg-sec-title">Quick Pick (Hover &amp; Click) <span id="cg-matrix-readout">${cols}×${rows}</span></div>
          <div id="cg-matrix" class="cg-matrix"></div>

          <div class="cg-dim-row">
            <label>Cols<input id="cg-cols" type="number" min="1" max="48" value="${cols}"></label>
            <label>Rows<input id="cg-rows" type="number" min="1" max="48" value="${rows}"></label>
            <label>Gap px<input id="cg-gap" type="number" min="0" max="48" value="${gap}"></label>
          </div>

          <div class="cg-sec-title">Layout Templates</div>
          <div id="cg-templates" class="cg-templates"></div>

          <div class="cg-sec-title">Live Proportion Preview</div>
          <div id="cg-preview" class="cg-preview"></div>
        </div>

        <!-- Right side: per-column and per-row track editors -->
        <div class="cg-right">
          <div class="cg-track-head">
            <span class="cg-sec-title" style="margin:0">Columns (<span id="cg-col-count">${cols}</span>)</span>
            <div>
              <button type="button" class="mini-btn" id="cg-col-add">+ Col</button>
              <button type="button" class="mini-btn" id="cg-col-eq">Equal</button>
            </div>
          </div>
          <div id="cg-col-list" class="cg-track-list"></div>

          <div class="cg-track-head" style="margin-top:10px">
            <span class="cg-sec-title" style="margin:0">Rows (<span id="cg-row-count">${rows}</span>)</span>
            <div>
              <button type="button" class="mini-btn" id="cg-row-add">+ Row</button>
              <button type="button" class="mini-btn" id="cg-row-eq">Equal</button>
            </div>
          </div>
          <div id="cg-row-list" class="cg-track-list"></div>
        </div>
      </div>

      <div class="modal-btns" style="margin-top:14px">
        <span class="cb-dim" id="cg-css-hint" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>
        <button type="button" class="btn" id="cg-cancel">Cancel</button>
        <button type="button" class="btn btn-accent" id="cg-apply">${isSpawn ? 'Create Grid <div>' : 'Apply Grid'}</button>
      </div>
    </div>
  `;
  ov.classList.add('open');

  // Build hover matrix (12 cols × 9 rows)
  const MAT_C = 12, MAT_R = 9;
  const matEl = document.getElementById('cg-matrix');
  const matReadout = document.getElementById('cg-matrix-readout');
  for (let r = 1; r <= MAT_R; r++) {
    for (let c = 1; c <= MAT_C; c++) {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cg-mat-cell';
      cell.dataset.c = c;
      cell.dataset.r = r;
      cell.addEventListener('mouseenter', () => {
        highlightMatrix(c, r);
        matReadout.textContent = c + ' Col × ' + r + ' Row';
      });
      cell.addEventListener('click', () => {
        cols = c; rows = r;
        colTracks = fitTrackArray(customCols ? colTracks : null, cols);
        rowTracks = fitTrackArray(customRows ? rowTracks : null, rows);
        document.getElementById('cg-cols').value = cols;
        document.getElementById('cg-rows').value = rows;
        syncModalUI();
      });
      matEl.appendChild(cell);
    }
  }
  matEl.addEventListener('mouseleave', () => {
    highlightMatrix(cols, rows);
    matReadout.textContent = cols + '×' + rows;
  });

  function highlightMatrix(hc, hr) {
    matEl.querySelectorAll('.cg-mat-cell').forEach(cell => {
      const c = Number(cell.dataset.c), r = Number(cell.dataset.r);
      cell.classList.toggle('lit', c <= hc && r <= hr);
    });
  }

  // Templates
  const tplWrap = document.getElementById('cg-templates');
  GRID_TEMPLATES.forEach(tpl => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mini-btn';
    b.textContent = tpl.name;
    b.addEventListener('click', () => {
      cols = tpl.cols;
      rows = tpl.rows;
      if (tpl.colTracks) { colTracks = tpl.colTracks.slice(); customCols = true; }
      else { colTracks = fitTrackArray(null, cols); customCols = false; }
      if (tpl.rowTracks) { rowTracks = tpl.rowTracks.slice(); customRows = true; }
      else { rowTracks = fitTrackArray(null, rows); customRows = false; }
      document.getElementById('cg-cols').value = cols;
      document.getElementById('cg-rows').value = rows;
      syncModalUI();
    });
    tplWrap.appendChild(b);
  });

  function renderTrackList(axis) {
    const isCol = axis === 'col';
    const listEl = document.getElementById(isCol ? 'cg-col-list' : 'cg-row-list');
    const tracks = isCol ? colTracks : rowTracks;
    const pcts = trackPercentages(tracks, isCol ? STAGE_W : STAGE_H);
    listEl.innerHTML = '';

    tracks.forEach((val, idx) => {
      const row = document.createElement('div');
      row.className = 'cg-track-row';
      const lbl = document.createElement('span');
      lbl.className = 'cg-track-lbl';
      lbl.textContent = (isCol ? 'C' : 'R') + (idx + 1);

      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'cg-track-inp';
      inp.value = val;
      inp.title = 'CSS track size: e.g. 1fr, 20%, 240px';
      inp.addEventListener('input', () => {
        if (isCol) { colTracks[idx] = inp.value; customCols = true; }
        else       { rowTracks[idx] = inp.value; customRows = true; }
        updatePreviewOnly();
      });

      const pct = document.createElement('span');
      pct.className = 'cg-track-pct';
      pct.dataset.axis = axis;
      pct.dataset.idx = idx;
      pct.textContent = Math.round(pcts[idx] * 10) / 10 + '%';

      const splitBtn = document.createElement('button');
      splitBtn.type = 'button';
      splitBtn.className = 'cg-icon-btn';
      splitBtn.textContent = '÷';
      splitBtn.title = 'Split into 2';
      splitBtn.addEventListener('click', () => {
        if (tracks.length >= 48) return;
        const m = sanitizeTrackSize(tracks[idx]).match(/^(\d+(?:\.\d+)?)(fr|%|px)$/i);
        const half = m ? ((Math.round((parseFloat(m[1]) / 2) * 10) / 10) + m[2].toLowerCase()) : '1fr';
        tracks.splice(idx, 1, half, half);
        if (isCol) { cols = tracks.length; customCols = true; document.getElementById('cg-cols').value = cols; }
        else       { rows = tracks.length; customRows = true; document.getElementById('cg-rows').value = rows; }
        syncModalUI();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'cg-icon-btn del';
      delBtn.textContent = '✕';
      delBtn.title = 'Remove track';
      delBtn.disabled = tracks.length <= 1;
      delBtn.addEventListener('click', () => {
        if (tracks.length <= 1) return;
        tracks.splice(idx, 1);
        if (isCol) { cols = tracks.length; customCols = true; document.getElementById('cg-cols').value = cols; }
        else       { rows = tracks.length; customRows = true; document.getElementById('cg-rows').value = rows; }
        syncModalUI();
      });

      row.appendChild(lbl);
      row.appendChild(inp);
      row.appendChild(pct);
      row.appendChild(splitBtn);
      row.appendChild(delBtn);
      listEl.appendChild(row);
    });
  }

  function updatePreviewOnly() {
    const pv = document.getElementById('cg-preview');
    const cStr = customCols ? colTracks.map(sanitizeTrackSize).join(' ') : ('repeat(' + cols + ', 1fr)');
    const rStr = customRows ? rowTracks.map(sanitizeTrackSize).join(' ') : ('repeat(' + rows + ', 1fr)');
    pv.style.gridTemplateColumns = cStr;
    pv.style.gridTemplateRows = rStr;
    pv.style.gap = Math.min(8, Math.max(1, Math.round(gap / 2))) + 'px';
    pv.innerHTML = '';
    const total = cols * rows;
    if (total <= 196) {
      for (let r = 1; r <= rows; r++) {
        for (let c = 1; c <= cols; c++) {
          const d = document.createElement('div');
          d.className = 'cg-pv-cell';
          if (total <= 36) d.textContent = c + ',' + r;
          pv.appendChild(d);
        }
      }
    } else {
      const msg = document.createElement('div');
      msg.className = 'cg-pv-cell';
      msg.style.gridColumn = '1 / -1';
      msg.style.gridRow = '1 / -1';
      msg.textContent = cols + ' × ' + rows + ' (' + total + ' cells)';
      pv.appendChild(msg);
    }

    // Update % labels in track lists
    const cPcts = trackPercentages(colTracks, STAGE_W);
    const rPcts = trackPercentages(rowTracks, STAGE_H);
    ov.querySelectorAll('.cg-track-pct[data-axis="col"]').forEach(el => {
      el.textContent = (Math.round(cPcts[Number(el.dataset.idx)] * 10) / 10) + '%';
    });
    ov.querySelectorAll('.cg-track-pct[data-axis="row"]').forEach(el => {
      el.textContent = (Math.round(rPcts[Number(el.dataset.idx)] * 10) / 10) + '%';
    });

    const hint = document.getElementById('cg-css-hint');
    if (hint) hint.textContent = 'cols: ' + cStr + ' | rows: ' + rStr;
  }

  function syncModalUI() {
    document.getElementById('cg-col-count').textContent = cols;
    document.getElementById('cg-row-count').textContent = rows;
    matReadout.textContent = cols + '×' + rows;
    highlightMatrix(cols, rows);
    renderTrackList('col');
    renderTrackList('row');
    updatePreviewOnly();
  }

  // Bind controls
  const scopeEl = document.getElementById('cg-scope');
  if (scopeEl) {
    scopeEl.addEventListener('change', () => {
      scopeUid = scopeEl.value || null;
      const ng = getGridForParent(scopeUid);
      cols = clampInt(ng.cols, 1, 48, 4);
      rows = clampInt(ng.rows, 1, 48, 4);
      gap = clampInt(ng.gap, 0, 48, 4);
      colTracks = getEffectiveTracks(ng, 'col');
      rowTracks = getEffectiveTracks(ng, 'row');
      customCols = Array.isArray(ng.colTracks) && ng.colTracks.length === cols;
      customRows = Array.isArray(ng.rowTracks) && ng.rowTracks.length === rows;
      document.getElementById('cg-cols').value = cols;
      document.getElementById('cg-rows').value = rows;
      document.getElementById('cg-gap').value = gap;
      syncModalUI();
    });
  }

  document.getElementById('cg-cols').addEventListener('input', e => {
    cols = clampInt(e.target.value, 1, 48, cols);
    colTracks = fitTrackArray(customCols ? colTracks : null, cols);
    syncModalUI();
  });
  document.getElementById('cg-rows').addEventListener('input', e => {
    rows = clampInt(e.target.value, 1, 48, rows);
    rowTracks = fitTrackArray(customRows ? rowTracks : null, rows);
    syncModalUI();
  });
  document.getElementById('cg-gap').addEventListener('input', e => {
    gap = clampInt(e.target.value, 0, 48, 4);
    updatePreviewOnly();
  });

  document.getElementById('cg-col-add').addEventListener('click', () => {
    if (cols >= 48) return;
    colTracks.push('1fr'); cols = colTracks.length;
    document.getElementById('cg-cols').value = cols;
    syncModalUI();
  });
  document.getElementById('cg-col-eq').addEventListener('click', () => {
    colTracks = fitTrackArray(null, cols); customCols = false;
    syncModalUI();
  });
  document.getElementById('cg-row-add').addEventListener('click', () => {
    if (rows >= 48) return;
    rowTracks.push('1fr'); rows = rowTracks.length;
    document.getElementById('cg-rows').value = rows;
    syncModalUI();
  });
  document.getElementById('cg-row-eq').addEventListener('click', () => {
    rowTracks = fitTrackArray(null, rows); customRows = false;
    syncModalUI();
  });

  document.getElementById('cg-close-x').addEventListener('click', () => ov.classList.remove('open'));
  document.getElementById('cg-cancel').addEventListener('click', () => ov.classList.remove('open'));
  document.getElementById('cg-apply').addEventListener('click', () => {
    const cleanCols = customCols ? colTracks.map(sanitizeTrackSize) : null;
    const cleanRows = customRows ? rowTracks.map(sanitizeTrackSize) : null;

    if (isSpawn) {
      const parentGrid = getGridForParent(targetParentUid);
      const item = findPaletteItem('div');
      const desc = createElDescriptor(item, 40, 40, targetParentUid, {
        col: spawnAtCell.col,
        row: spawnAtCell.row,
        colSpan: Math.min(Math.max(2, Math.ceil(parentGrid.cols / 2)), parentGrid.cols),
        rowSpan: Math.min(Math.max(2, Math.ceil(parentGrid.rows / 2)), parentGrid.rows),
      });
      desc.grid = {
        enabled: true,
        cols,
        rows,
        gap,
        showGrid: true,
        colTracks: cleanCols,
        rowTracks: cleanRows,
      };
      App.elements.push(desc);
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers();
      selectElement(desc.uid);
      ov.classList.remove('open');
      toast('Spawned Grid <div> (' + cols + '×' + rows + ')', 'success');
    } else {
      const targetGrid = getGridForParent(scopeUid);
      const changed = cols !== targetGrid.cols || rows !== targetGrid.rows
        || JSON.stringify(cleanCols) !== JSON.stringify(targetGrid.colTracks || null)
        || JSON.stringify(cleanRows) !== JSON.stringify(targetGrid.rowTracks || null);
      if (changed) {
        pinChildrenToCurrentGrid(scopeUid, targetGrid);
      }
      targetGrid.enabled = true;
      targetGrid.cols = cols;
      targetGrid.rows = rows;
      targetGrid.gap = gap;
      targetGrid.showGrid = true;
      targetGrid.colTracks = cleanCols;
      targetGrid.rowTracks = cleanRows;
      clampChildrenToGrid(scopeUid, targetGrid);
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers();
      selectElement(scopeUid || '__body__');
      ov.classList.remove('open');
      const scopeName = scopeUid ? elShortLabel(findEl(scopeUid)) : 'Global Grid';
      toast(scopeName + ' → ' + cols + '×' + rows + (changed ? ' (existing elements kept in place)' : ''), 'success');
    }
  });

  syncModalUI();
}
