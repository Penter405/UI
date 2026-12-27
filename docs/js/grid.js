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
    App.body.grid = { enabled: true, cols: 16, rows: 9, gap: 4, showGrid: true };
  }
  App.body.grid.cols = clampInt(App.body.grid.cols, 1, 48, 16);
  App.body.grid.rows = clampInt(App.body.grid.rows, 1, 48, 9);
  App.body.grid.gap  = clampInt(App.body.grid.gap,  0, 48, 4);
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
    colSpan = Math.max(1, Math.min(cols, Math.round(cols / 2)));
    rowSpan = Math.max(1, Math.min(rows, Math.round(rows / 2)));
    if (['h1','h2','h3','h4','h5','h6','p','span','label','button','input','a'].includes(item.tag)) {
      rowSpan = 1;
      colSpan = Math.min(cols, Math.max(1, Math.ceil(cols / 2)));
    }
  } else {
    const pxW = item.w || 200;
    const pxH = item.h || 100;
    colSpan = Math.max(1, Math.min(cols, Math.ceil(pxW / (STAGE_W / cols))));
    rowSpan = Math.max(1, Math.min(rows, Math.ceil(pxH / (STAGE_H / rows))));
    // Keep small elements neat
    if (colSpan < 2 && cols >= 8 && !['br','sub','sup','hr'].includes(item.tag)) colSpan = Math.min(cols, 2);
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

/* ── Migrate legacy elements (without gridPos/grid) on load ── */
function migrateGridState() {
  ensureGridObjects();
  App.elements.forEach(el => {
    if (!el.grid) {
      el.grid = { enabled: false, cols: 4, rows: 4, gap: 4, showGrid: true };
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
    } else {
      el.gridPos = clampGridPos(el.gridPos, g);
    }
  });
}

/* ── Overlap / Collision Detection ── */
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

/* Returns { byUid: Map<uid, Array<otherUid>>, pairs: Array<{parentUid, a, b, rect}> } */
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
    if (!isParentGridEnabled(parentUid)) return;
    if (els.length < 2) return;

    const g = getGridForParent(parentUid);
    for (let i = 0; i < els.length; i++) {
      const a = els[i];
      if (!a.gridPos) continue;
      const ra = clampGridPos(a.gridPos, g);
      for (let j = i + 1; j < els.length; j++) {
        const b = els[j];
        if (!b.gridPos) continue;
        const rb = clampGridPos(b.gridPos, g);
        if (rectsOverlap(ra, rb)) {
          const rect = getIntersectionRect(ra, rb);
          pairs.push({ parentUid, a: a.uid, b: b.uid, rect });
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

/* Check if placing candidateRect inside parentUid overlaps any sibling (excluding excludeUid) */
function checkCandidateOverlaps(parentUid, candidateRect, excludeUid) {
  if (!isParentGridEnabled(parentUid)) return [];
  const g = getGridForParent(parentUid);
  const rc = clampGridPos(candidateRect, g);
  const hits = [];
  childrenOf(parentUid).forEach(sib => {
    if (sib.uid === excludeUid || !sib.gridPos) return;
    const rs = clampGridPos(sib.gridPos, g);
    if (rectsOverlap(rc, rs)) hits.push(sib);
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
  const innerW = Math.max(1, rect.width - padL - padR);
  const innerH = Math.max(1, rect.height - padT - padB);
  const relX = Math.max(0, Math.min(innerW - 1, clientX - rect.left - padL));
  const relY = Math.max(0, Math.min(innerH - 1, clientY - rect.top - padT));
  const col = clampInt(Math.floor((relX / innerW) * grid.cols) + 1, 1, grid.cols, 1);
  const row = clampInt(Math.floor((relY / innerH) * grid.rows) + 1, 1, grid.rows, 1);
  return { col, row };
}

/* ── Grid Actions (move / resize / scope switch / auto-place) ── */
function moveElByGrid(uid, dCol, dRow) {
  const d = findEl(uid);
  if (!d) return;
  const g = getGridForParent(d.parentUid);
  if (!g.enabled) {
    g.enabled = true;
  }
  const next = clampGridPos({
    ...d.gridPos,
    col: d.gridPos.col + dCol,
    row: d.gridPos.row + dRow,
  }, g);
  const changed = next.col !== d.gridPos.col || next.row !== d.gridPos.row;
  if (!changed) return;
  d.gridPos = next;
  const hits = checkCandidateOverlaps(d.parentUid, d.gridPos, d.uid);
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers(); refreshProps();
  if (hits.length) {
    toast('⚠ Overlap with ' + hits.map(elShortLabel).join(', '), 'warn');
  }
}

function resizeElByGrid(uid, dColSpan, dRowSpan) {
  const d = findEl(uid);
  if (!d) return;
  const g = getGridForParent(d.parentUid);
  if (!g.enabled) g.enabled = true;
  const nextColSpan = clampInt(d.gridPos.colSpan + dColSpan, 1, g.cols, d.gridPos.colSpan);
  const nextRowSpan = clampInt(d.gridPos.rowSpan + dRowSpan, 1, g.rows, d.gridPos.rowSpan);
  const next = clampGridPos({
    ...d.gridPos,
    colSpan: nextColSpan,
    rowSpan: nextRowSpan,
  }, g);
  d.gridPos = next;
  const hits = checkCandidateOverlaps(d.parentUid, d.gridPos, d.uid);
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers(); refreshProps();
  if (hits.length) {
    toast('⚠ Overlap with ' + hits.map(elShortLabel).join(', '), 'warn');
  }
}

function setElGridScope(uid, newParentUid, targetCol, targetRow) {
  const d = findEl(uid);
  if (!d) return;
  const normParent = newParentUid || null;
  if (normParent === uid || (normParent && descendants(uid, 999).includes(normParent))) {
    toast('Cannot move element into itself', 'warn');
    return;
  }
  d.parentUid = normParent;
  if (normParent) {
    const p = findEl(normParent);
    if (p && canBeGridContainer(p.tag)) {
      if (!p.grid) p.grid = { enabled: true, cols: 4, rows: 4, gap: 4, showGrid: true };
      if (!p.grid.enabled) {
        p.grid.enabled = true;
        toast('Enabled ' + p.grid.cols + '×' + p.grid.rows + ' grid on <' + p.tag + '>', 'success');
      }
    }
  }
  const g = getGridForParent(normParent);
  const colSpan = Math.min(d.gridPos ? d.gridPos.colSpan : 2, g.cols);
  const rowSpan = Math.min(d.gridPos ? d.gridPos.rowSpan : 1, g.rows);
  if (targetCol && targetRow) {
    d.gridPos = clampGridPos({ col: targetCol, row: targetRow, colSpan, rowSpan }, g);
  } else {
    const free = findFreeSlot(normParent, colSpan, rowSpan, 1, 1, d.uid);
    d.gridPos = free
      ? { col: free.col, row: free.row, colSpan, rowSpan }
      : clampGridPos({ col: 1, row: 1, colSpan, rowSpan }, g);
  }
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers(); refreshProps();
  selectElement(d.uid);
}

function autoPlaceEl(uid) {
  const d = findEl(uid);
  if (!d) return false;
  const g = getGridForParent(d.parentUid);
  const free = findFreeSlot(d.parentUid, d.gridPos.colSpan, d.gridPos.rowSpan, d.gridPos.col, d.gridPos.row, d.uid);
  if (!free) {
    toast('No free slot of size ' + d.gridPos.colSpan + '×' + d.gridPos.rowSpan + ' available in this grid', 'warn');
    return false;
  }
  d.gridPos.col = free.col;
  d.gridPos.row = free.row;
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

function addElementAtGridCell(tag, parentUid, col, row) {
  const item = findPaletteItem(tag);
  if (parentUid) {
    const p = findEl(parentUid);
    if (p && canBeGridContainer(p.tag)) {
      if (!p.grid) p.grid = { enabled: true, cols: 4, rows: 4, gap: 4, showGrid: true };
      if (!p.grid.enabled) p.grid.enabled = true;
    }
  }
  const desc = createElDescriptor(item, 40, 40, parentUid, { col, row });
  const hits = checkCandidateOverlaps(parentUid, desc.gridPos, desc.uid);
  App.elements.push(desc);
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers();
  selectElement(desc.uid);
  if (hits.length) {
    toast('⚠ Added <' + tag + '> — overlaps ' + hits.map(elShortLabel).join(', '), 'warn');
  } else {
    const scopeName = parentUid ? '<' + findEl(parentUid).tag + '>' : 'Global';
    toast('Added <' + tag + '> in ' + scopeName + ' at C' + desc.gridPos.col + ':R' + desc.gridPos.row, 'success');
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

function openCanvasContextMenu(clientX, clientY, parentUid, col, row) {
  const menu = ensureContextMenu();
  const parentEl = parentUid ? findEl(parentUid) : null;
  const g = getGridForParent(parentUid);
  const scopeLabel = parentEl ? elShortLabel(parentEl) + ' Grid' : 'Global Grid';
  const cellLabel = 'C' + col + ', R' + row;

  menu.innerHTML = '';

  // Header
  const hdr = document.createElement('div');
  hdr.className = 'ctx-header';
  hdr.innerHTML = '<span>' + escapeAttr(scopeLabel) + '</span><span class="ctx-coord">' + cellLabel + '</span>';
  menu.appendChild(hdr);

  // If clicking inside a container that doesn't have grid enabled yet
  if (parentEl && canBeGridContainer(parentEl.tag) && !g.enabled) {
    menu.appendChild(ctxItem('⊞ Enable Grid on <' + parentEl.tag + '> (4×4)', '', () => {
      parentEl.grid = { enabled: true, cols: 4, rows: 4, gap: 4, showGrid: true };
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); refreshProps();
      toast('Grid enabled on <' + parentEl.tag + '>', 'success');
      closeContextMenu();
    }));
    menu.appendChild(ctxSep());
  }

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
      addElementAtGridCell(tag, parentUid, col, row);
      closeContextMenu();
    });
    quickGrid.appendChild(b);
  });
  menu.appendChild(quickGrid);

  // More elements submenu
  menu.appendChild(ctxSubmenu('＋ More Elements…', buildAllElementsSubmenu(parentUid, col, row)));

  // Paste
  if (App.clipboard) {
    menu.appendChild(ctxItem('📋 Paste <' + App.clipboard.tag + '> here', 'Ctrl+V', () => {
      pasteElementAt(parentUid, col, row);
      closeContextMenu();
    }));
  }

  menu.appendChild(ctxSep());

  // Adjust Grid section
  const adjLabel = document.createElement('div');
  adjLabel.className = 'ctx-section-label';
  adjLabel.textContent = 'Adjust ' + scopeLabel + ' (' + g.cols + '×' + g.rows + ')';
  menu.appendChild(adjLabel);

  const presetRow = document.createElement('div');
  presetRow.className = 'ctx-preset-row';
  const presets = parentEl
    ? [[2,2],[3,3],[4,4],[6,4],[8,6]]
    : [[12,8],[12,12],[16,9],[24,12]];
  presets.forEach(([c, r]) => {
    const b = document.createElement('button');
    b.className = 'ctx-chip' + (g.cols === c && g.rows === r ? ' active' : '');
    b.textContent = c + '×' + r;
    b.addEventListener('click', () => {
      g.enabled = true;
      g.cols = c;
      g.rows = r;
      clampChildrenToGrid(parentUid, g);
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

  menu.appendChild(ctxItem('⚙ Configure Grid…', '', () => {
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

  // Header
  const hdr = document.createElement('div');
  hdr.className = 'ctx-header' + (overlaps.length ? ' is-overlap' : '');
  const gp = d.gridPos || { col: 1, row: 1, colSpan: 1, rowSpan: 1 };
  hdr.innerHTML = '<span>' + escapeAttr(elShortLabel(d)) + '</span>' +
    '<span class="ctx-coord">' + (overlaps.length ? '⚠ ' : '') + 'C' + gp.col + ':R' + gp.row + ' (' + gp.colSpan + '×' + gp.rowSpan + ')</span>';
  menu.appendChild(hdr);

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

  // Inline live "Move by Grid" control pad
  const mvLabel = document.createElement('div');
  mvLabel.className = 'ctx-section-label';
  mvLabel.textContent = 'Move & Resize in ' + scopeName + ' Grid';
  menu.appendChild(mvLabel);

  const pad = document.createElement('div');
  pad.className = 'ctx-grid-pad';

  function updateHdr() {
    const dd = findEl(uid);
    if (!dd) return;
    const { byUid: b2 } = detectOverlaps();
    const ov = b2.get(uid) || [];
    hdr.classList.toggle('is-overlap', ov.length > 0);
    const p = dd.gridPos;
    hdr.querySelector('.ctx-coord').textContent = (ov.length ? '⚠ ' : '') + 'C' + p.col + ':R' + p.row + ' (' + p.colSpan + '×' + p.rowSpan + ')';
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
    const toggleTxt = d.grid && d.grid.enabled
      ? '⊞ Inner Grid: ON (' + d.grid.cols + '×' + d.grid.rows + ') — Turn Off'
      : '⊞ Enable Own Grid (' + (d.grid?.cols || 4) + '×' + (d.grid?.rows || 4) + ')';
    menu.appendChild(ctxItem(toggleTxt, '', () => {
      if (!d.grid) d.grid = { enabled: true, cols: 4, rows: 4, gap: 4, showGrid: true };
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

function pasteElementAt(parentUid, col, row) {
  if (!App.clipboard) return;
  const clone = JSON.parse(JSON.stringify(App.clipboard));
  clone.uid = uid();
  clone.parentUid = parentUid || null;
  if (parentUid) {
    const p = findEl(parentUid);
    if (p && canBeGridContainer(p.tag)) {
      if (!p.grid) p.grid = { enabled: true, cols: 4, rows: 4, gap: 4, showGrid: true };
      p.grid.enabled = true;
    }
  }
  const g = getGridForParent(parentUid);
  clone.gridPos = clampGridPos({
    col: col || 1,
    row: row || 1,
    colSpan: Math.min(clone.gridPos?.colSpan || 2, g.cols),
    rowSpan: Math.min(clone.gridPos?.rowSpan || 1, g.rows),
  }, g);
  App.elements.push(clone);
  pushHistory(); saveToStorage();
  refreshCanvas(); refreshLayers();
  selectElement(clone.uid);
  toast('Pasted <' + clone.tag + '>', 'success');
}

function buildAllElementsSubmenu(parentUid, col, row) {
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
        addElementAtGridCell(it.tag, parentUid, col, row);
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
    ch.gridPos = clampGridPos(ch.gridPos || { col: 1, row: 1, colSpan: 1, rowSpan: 1 }, grid);
  });
}

/* ════════════════════════════════════════════════════════════
   QUICK ADJUST MODAL (from right-click → Adjust Placement & Style)
   ════════════════════════════════════════════════════════════ */
function openAdjustModal(uid) {
  const d = findEl(uid);
  if (!d) return;
  const g = getGridForParent(d.parentUid);
  let ov = document.getElementById('adjust-overlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'adjust-overlay';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => {
      if (e.target === ov) ov.classList.remove('open');
    });
  }
  const gp = d.gridPos || { col: 1, row: 1, colSpan: 2, rowSpan: 1 };
  const scopeName = d.parentUid ? elShortLabel(findEl(d.parentUid)) + ' Grid' : 'Global Grid';
  ov.innerHTML = `
    <div id="adjust-box" role="dialog" aria-modal="true">
      <h3>Adjust ${escapeAttr(elShortLabel(d))}</h3>
      <p class="adjust-sub">Scope: <strong>${escapeAttr(scopeName)}</strong> (${g.cols}×${g.rows})</p>
      <div class="adjust-grid-2">
        <label>Col (start 1–${g.cols})<input id="adj-col" type="number" min="1" max="${g.cols}" value="${gp.col}"></label>
        <label>Row (start 1–${g.rows})<input id="adj-row" type="number" min="1" max="${g.rows}" value="${gp.row}"></label>
        <label>Col Span (1–${g.cols})<input id="adj-colspan" type="number" min="1" max="${g.cols}" value="${gp.colSpan}"></label>
        <label>Row Span (1–${g.rows})<input id="adj-rowspan" type="number" min="1" max="${g.rows}" value="${gp.rowSpan}"></label>
      </div>
      <div class="adjust-fields">
        <label>Text<input id="adj-text" type="text" value="${escapeAttr(d.text || '')}" placeholder="Element text…"></label>
        <label>ID<input id="adj-id" type="text" value="${escapeAttr(d.elId || '')}" placeholder="element-id"></label>
        <label>Background<input id="adj-bg" type="text" value="${escapeAttr(d.bg || '')}" placeholder="#1e2130"></label>
      </div>
      <div id="adj-overlap-warn" class="overlap-banner" style="display:none"></div>
      <div class="modal-btns">
        <button class="btn" id="adj-auto-place" title="Find nearest non-overlapping cells">Auto-Place Free</button>
        <div style="flex:1"></div>
        <button class="btn" id="adj-cancel">Cancel</button>
        <button class="btn btn-accent" id="adj-apply">Apply</button>
      </div>
    </div>
  `;
  ov.classList.add('open');

  const checkWarn = () => {
    const cand = clampGridPos({
      col: document.getElementById('adj-col').value,
      row: document.getElementById('adj-row').value,
      colSpan: document.getElementById('adj-colspan').value,
      rowSpan: document.getElementById('adj-rowspan').value,
    }, g);
    const hits = checkCandidateOverlaps(d.parentUid, cand, d.uid);
    const w = document.getElementById('adj-overlap-warn');
    if (hits.length) {
      w.style.display = '';
      w.textContent = '⚠ Overlaps with ' + hits.map(elShortLabel).join(', ');
    } else {
      w.style.display = 'none';
    }
  };
  ['adj-col','adj-row','adj-colspan','adj-rowspan'].forEach(id => {
    document.getElementById(id).addEventListener('input', checkWarn);
  });
  checkWarn();

  document.getElementById('adj-auto-place').addEventListener('click', () => {
    const cs = clampInt(document.getElementById('adj-colspan').value, 1, g.cols, gp.colSpan);
    const rs = clampInt(document.getElementById('adj-rowspan').value, 1, g.rows, gp.rowSpan);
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
    d.gridPos = clampGridPos({
      col: document.getElementById('adj-col').value,
      row: document.getElementById('adj-row').value,
      colSpan: document.getElementById('adj-colspan').value,
      rowSpan: document.getElementById('adj-rowspan').value,
    }, g);
    d.text = document.getElementById('adj-text').value;
    d.elId = document.getElementById('adj-id').value.trim();
    d.bg   = document.getElementById('adj-bg').value.trim();
    const hits = checkCandidateOverlaps(d.parentUid, d.gridPos, d.uid);
    pushHistory(); saveToStorage();
    refreshCanvas(); refreshLayers(); refreshProps();
    ov.classList.remove('open');
    if (hits.length) toast('⚠ Overlap with ' + hits.map(elShortLabel).join(', '), 'warn');
    else toast('Updated ' + elShortLabel(d), 'success');
  });
}
