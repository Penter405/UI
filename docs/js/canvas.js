/* ============================================================
   canvas.js — 16:9 Stage, Global & Elemental Grid rendering,
               left-hold drag & drop, grid resize, overlap warnings
   ============================================================ */

/* ── Table-family tags — rendered as divs with flex layout on canvas ── */
const TABLE_TAGS = ['table','thead','tbody','tfoot','tr','th','td','caption','colgroup','col'];
const VOID_TAGS = ['img','input','br','hr','progress','meter','col'];

/* ── Fit the 1920×1080 (16:9) stage cleanly inside #canvas-scroll ── */
function fitStageTo16x9() {
  const scroll = document.getElementById('canvas-scroll');
  const sizer = document.getElementById('stage-sizer');
  const label = document.getElementById('stage-scale-label');
  if (!scroll || !sizer) return;

  let scale;
  if (!App.stageZoom || App.stageZoom === 'fit') {
    const pad = 40;
    const availW = Math.max(240, scroll.clientWidth - pad);
    const availH = Math.max(135, scroll.clientHeight - pad);
    scale = Math.min(availW / STAGE_W, availH / STAGE_H);
  } else {
    scale = Math.max(0.15, Math.min(2, parseFloat(App.stageZoom) || 0.6));
  }

  const w = Math.round(STAGE_W * scale);
  const h = Math.round(STAGE_H * scale);
  sizer.style.width = w + 'px';
  sizer.style.height = h + 'px';
  if (label) label.textContent = Math.round(scale * 100) + '%';
}

/* ── Build a CSS Grid overlay showing dashed cells & edge coordinates ── */
function createGridOverlay(grid, isLocal) {
  const ov = document.createElement('div');
  ov.className = 'grid-overlay' + (isLocal ? ' is-local' : '');
  const cols = clampInt(grid.cols, 1, 48, 16);
  const rows = clampInt(grid.rows, 1, 48, 9);
  ov.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
  ov.style.gridTemplateRows = 'repeat(' + rows + ', 1fr)';
  ov.style.gap = (clampInt(grid.gap, 0, 48, 4)) + 'px';

  // Skip dense number clutter if > 600 cells
  const showAllCoords = cols * rows <= 320;
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      const cell = document.createElement('div');
      cell.className = 'grid-cell-guide';
      if (showAllCoords && (r === 1 || c === 1)) {
        const sp = document.createElement('span');
        sp.className = 'grid-cell-coord';
        if (r === 1 && c === 1) sp.textContent = '1,1';
        else if (r === 1) sp.textContent = 'C' + c;
        else sp.textContent = 'R' + r;
        cell.appendChild(sp);
      }
      ov.appendChild(cell);
    }
  }
  return ov;
}

/* ── Helper: build live snap ghost placed inside a grid container ── */
function showSnapGhost(gridDom, rect, label, isOverlap) {
  clearSnapGhosts();
  const g = document.createElement('div');
  g.className = 'grid-snap-ghost' + (isOverlap ? ' is-overlap' : '');
  g.style.position = 'relative';
  g.style.gridColumn = rect.col + ' / span ' + rect.colSpan;
  g.style.gridRow = rect.row + ' / span ' + rect.rowSpan;
  g.style.width = '100%';
  g.style.height = '100%';
  g.style.minHeight = '0';
  g.style.minWidth = '0';
  g.style.pointerEvents = 'none';
  g.textContent = label || ('C' + rect.col + ':R' + rect.row + ' (' + rect.colSpan + '×' + rect.rowSpan + ')');
  gridDom.appendChild(g);
}

function clearSnapGhosts() {
  document.querySelectorAll('.grid-snap-ghost').forEach(el => el.remove());
  document.querySelectorAll('.drop-target').forEach(el => el.classList.remove('drop-target'));
}

/* ── Helper: render overlap zone stripes inside a grid container DOM ── */
function renderOverlapZones(gridDom, parentUid, pairs) {
  const scoped = pairs.filter(p => (p.parentUid || null) === (parentUid || null) && p.rect);
  scoped.forEach(p => {
    const z = document.createElement('div');
    z.className = 'grid-overlap-zone';
    z.style.gridColumn = p.rect.col + ' / span ' + p.rect.colSpan;
    z.style.gridRow = p.rect.row + ' / span ' + p.rect.rowSpan;
    const tag = document.createElement('span');
    tag.textContent = '⚠ Overlap';
    z.appendChild(tag);
    gridDom.appendChild(z);
  });
}

/* ── Find best hovered grid container DOM (excluding dragged el & its descendants) ── */
function findTargetGridUnderPoint(clientX, clientY, excludeUid, forceGlobal) {
  const canvas = document.getElementById('canvas');
  if (!forceGlobal) {
    const blocked = new Set();
    if (excludeUid) {
      blocked.add(excludeUid);
      descendants(excludeUid, 999).forEach(id => blocked.add(id));
    }
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const node of stack) {
      if (!node.classList) continue;
      if (node.classList.contains('el-wrapper') && node.classList.contains('is-grid-container')) {
        const cUid = node.dataset.uid;
        if (!blocked.has(cUid)) {
          const gridInner = node.querySelector(':scope > .el-content > .canvas-rendered-el');
          const cDesc = findEl(cUid);
          if (gridInner && cDesc && cDesc.grid && cDesc.grid.enabled) {
            return { parentUid: cUid, gridDom: gridInner, wrapEl: node, grid: cDesc.grid };
          }
        }
      }
    }
  }
  return { parentUid: null, gridDom: canvas, wrapEl: null, grid: App.body.grid };
}

/* ── Apply body styles & global grid to #canvas ── */
function applyBodyStyles() {
  ensureGridObjects();
  const canvas = document.getElementById('canvas');
  const b = App.body;
  canvas.style.backgroundColor = b.bg || '#0a0c12';
  canvas.style.color = b.color || '';
  canvas.style.fontFamily = b.fontFamily || '';
  canvas.style.fontSize = b.fontSize ? b.fontSize + 'px' : '';
  canvas.style.padding = b.padding || '';
  canvas.style.margin = b.margin || '';
  canvas.style.overflow = b.overflow || 'hidden';

  if (b.grid.enabled) {
    canvas.classList.add('is-grid');
    canvas.style.display = 'grid';
    canvas.style.gridTemplateColumns = 'repeat(' + b.grid.cols + ', 1fr)';
    canvas.style.gridTemplateRows = 'repeat(' + b.grid.rows + ', 1fr)';
    canvas.style.gap = (b.grid.gap || 0) + 'px';
  } else {
    canvas.classList.remove('is-grid');
    canvas.style.display = 'block';
    canvas.style.gridTemplateColumns = '';
    canvas.style.gridTemplateRows = '';
    canvas.style.gap = '';
  }
}

/* ── Sync global toolbar grid inputs with state ── */
function syncCanvasBar() {
  ensureGridObjects();
  const g = App.body.grid;
  const btn = document.getElementById('btn-toggle-grid-lines');
  if (btn) btn.classList.toggle('active', !!g.showGrid);
  const cIn = document.getElementById('bar-grid-cols');
  const rIn = document.getElementById('bar-grid-rows');
  const gIn = document.getElementById('bar-grid-gap');
  if (cIn && document.activeElement !== cIn) cIn.value = g.cols;
  if (rIn && document.activeElement !== rIn) rIn.value = g.rows;
  if (gIn && document.activeElement !== gIn) gIn.value = g.gap;
  const zoomSel = document.getElementById('stage-zoom-select');
  if (zoomSel) zoomSel.value = String(App.stageZoom || 'fit');
}

function updateOverlapBadge(overlapData) {
  const badge = document.getElementById('overlap-badge');
  const count = document.getElementById('overlap-count');
  if (!badge || !count) return;
  const n = overlapData.pairs.length;
  if (n > 0) {
    badge.style.display = 'inline-flex';
    count.textContent = n + ' overlap' + (n > 1 ? 's' : '');
  } else {
    badge.style.display = 'none';
  }
}

/* ── Render one element onto the canvas ── */
function renderElToCanvas(desc, parentDom, overlapData) {
  const parentGrid = getGridForParent(desc.parentUid);
  const inGrid = !!(parentGrid && parentGrid.enabled);
  const ownGridEnabled = !!(desc.grid && desc.grid.enabled && canBeGridContainer(desc.tag));
  const overlaps = overlapData ? (overlapData.byUid.get(desc.uid) || []) : [];

  const wrap = document.createElement('div');
  wrap.className = 'el-wrapper'
    + (desc.parentUid ? ' is-child' : '')
    + (inGrid ? ' in-grid' : '')
    + (ownGridEnabled ? ' is-grid-container' : '')
    + (overlaps.length ? ' has-overlap' : '');
  wrap.dataset.uid = desc.uid;
  if (TABLE_TAGS.includes(desc.tag)) wrap.dataset.tableEl = desc.tag;

  if (inGrid) {
    const gp = clampGridPos(desc.gridPos || { col: 1, row: 1, colSpan: 2, rowSpan: 1 }, parentGrid);
    desc.gridPos = gp;
    wrap.style.gridColumn = gp.col + ' / span ' + gp.colSpan;
    wrap.style.gridRow = gp.row + ' / span ' + gp.rowSpan;
  } else {
    if (!desc.parentUid) {
      wrap.style.left = desc.x + 'px';
      wrap.style.top  = desc.y + 'px';
    }
    if (desc.parentUid && TABLE_TAGS.includes(desc.tag)) {
      wrap.style.width = ['tr','thead','tbody','tfoot','caption'].includes(desc.tag) ? '100%' : (desc.w + 'px');
      wrap.style.height = desc.h + 'px';
    } else {
      wrap.style.width  = desc.w + 'px';
      wrap.style.height = desc.h + 'px';
    }
  }
  if (desc.zIndex !== '' && desc.zIndex !== undefined) wrap.style.zIndex = desc.zIndex;

  // handle bar
  const handle = document.createElement('div');
  handle.className = 'el-handle';
  const coordTxt = inGrid
    ? ' C' + desc.gridPos.col + ':R' + desc.gridPos.row + ' ' + desc.gridPos.colSpan + '×' + desc.gridPos.rowSpan
    : '';
  const gridTag = ownGridEnabled ? ' ⊞' + desc.grid.cols + '×' + desc.grid.rows : '';
  handle.textContent = '<' + desc.tag + '>' + (desc.elId ? ' #' + desc.elId : '') + coordTxt + gridTag;
  wrap.appendChild(handle);

  // overlap badge
  if (overlaps.length) {
    const ot = document.createElement('div');
    ot.className = 'el-overlap-tag';
    ot.textContent = '⚠ Overlap';
    ot.title = 'Overlaps with ' + overlaps.map(id => elShortLabel(findEl(id))).join(', ');
    wrap.appendChild(ot);
  }

  // content
  const content = document.createElement('div');
  content.className = 'el-content';

  const inner = createRenderedEl(desc);

  // If this element has its own elemental grid enabled, configure inner as CSS Grid
  if (ownGridEnabled) {
    const g = desc.grid;
    inner.style.display = 'grid';
    inner.style.gridTemplateColumns = 'repeat(' + clampInt(g.cols, 1, 48, 4) + ', 1fr)';
    inner.style.gridTemplateRows = 'repeat(' + clampInt(g.rows, 1, 48, 4) + ', 1fr)';
    inner.style.gap = clampInt(g.gap, 0, 48, 4) + 'px';
    inner.style.position = 'relative';
    if (g.showGrid) {
      const ov = createGridOverlay(g, true);
      if (inner.style.padding) ov.style.padding = inner.style.padding;
      inner.appendChild(ov);
    }
  }

  content.appendChild(inner);

  // render children inside
  childrenOf(desc.uid).forEach(ch => renderElToCanvas(ch, inner, overlapData));

  // render overlap zones inside this element's inner grid
  if (ownGridEnabled && overlapData) {
    renderOverlapZones(inner, desc.uid, overlapData.pairs);
  }

  wrap.appendChild(content);

  // resize handle
  const rh = document.createElement('div');
  rh.className = 'el-resize';
  rh.title = inGrid ? 'Drag to resize grid span' : 'Drag to resize';
  wrap.appendChild(rh);

  parentDom.appendChild(wrap);

  // ── Left-click: select + hold-and-move anywhere on element ──
  wrap.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.classList.contains('el-resize')) return;
    e.stopPropagation();
    selectElement(desc.uid);
    startElementDrag(desc, wrap, e);
  });

  // ── Right-click: element context menu ──
  wrap.addEventListener('contextmenu', e => {
    e.preventDefault();
    e.stopPropagation();
    openElementContextMenu(e.clientX, e.clientY, desc.uid);
  });

  // ── Resize handle drag ──
  rh.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    selectElement(desc.uid);
    startElementResize(desc, wrap, e);
  });

  // ── Drop target for palette drag (skip void elements) ──
  if (!VOID_TAGS.includes(desc.tag)) {
    wrap.addEventListener('dragover', e => {
      e.preventDefault();
      e.stopPropagation();
      wrap.classList.add('drop-target');
      if (ownGridEnabled) {
        const cell = pointToGridCell(e.clientX, e.clientY, inner, desc.grid);
        showSnapGhost(inner, { col: cell.col, row: cell.row, colSpan: 1, rowSpan: 1 }, 'Drop C' + cell.col + ':R' + cell.row, false);
        wrap.classList.add('drop-target');
      }
    });
    wrap.addEventListener('dragleave', e => {
      if (!wrap.contains(e.relatedTarget)) {
        wrap.classList.remove('drop-target');
      }
    });
    wrap.addEventListener('drop', e => {
      e.preventDefault();
      e.stopPropagation();
      clearSnapGhosts();
      const data = e.dataTransfer.getData('text/plain');
      if (!data) return;
      try {
        const item = JSON.parse(data);
        if (canBeGridContainer(desc.tag) && (!desc.grid || !desc.grid.enabled)) {
          desc.grid = { enabled: true, cols: 4, rows: 4, gap: 4, showGrid: true };
          toast('Enabled 4×4 inner grid on <' + desc.tag + '>', 'success');
        }
        const g = getGridForParent(desc.uid);
        const cell = pointToGridCell(e.clientX, e.clientY, inner, g);
        const newDesc = createElDescriptor(item, 0, 0, desc.uid, { col: cell.col, row: cell.row });
        const hits = checkCandidateOverlaps(desc.uid, newDesc.gridPos, newDesc.uid);
        App.elements.push(newDesc);
        pushHistory();
        saveToStorage();
        refreshCanvas();
        refreshLayers();
        selectElement(newDesc.uid);
        if (hits.length) {
          toast('⚠ Added <' + item.tag + '> — overlaps ' + hits.map(elShortLabel).join(', '), 'warn');
        } else {
          toast('Added <' + item.tag + '> inside <' + desc.tag + '> at C' + newDesc.gridPos.col + ':R' + newDesc.gridPos.row, 'success');
        }
      } catch (ex) { console.error('Drop error:', ex); }
    });
  }
}

/* ── Left-hold drag to move element (Grid snap + cross-container OR free px) ── */
function startElementDrag(desc, wrap, startEvent) {
  const startX = startEvent.clientX;
  const startY = startEvent.clientY;
  const origX = desc.x, origY = desc.y;
  const origParent = desc.parentUid;
  const origGrid = getGridForParent(origParent);
  const inGridMode = !!(origGrid && origGrid.enabled);

  // Record grab cell offset so element moves naturally from where user grabbed
  let offsetCol = 0, offsetRow = 0;
  if (inGridMode && desc.gridPos) {
    const startDom = origParent
      ? document.querySelector('.el-wrapper[data-uid="' + origParent + '"] > .el-content > .canvas-rendered-el')
      : document.getElementById('canvas');
    if (startDom) {
      const startCell = pointToGridCell(startX, startY, startDom, origGrid);
      offsetCol = startCell.col - desc.gridPos.col;
      offsetRow = startCell.row - desc.gridPos.row;
    }
  }

  let dragging = false;
  let lastTarget = null;
  let lastRect = null;

  function onMove(ev) {
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    if (!dragging && Math.hypot(dx, dy) < 4) return;
    dragging = true;
    wrap.classList.add('is-dragging');

    if (inGridMode || App.body.grid.enabled) {
      // Hold Alt to stay/drop onto Global Grid instead of entering a div grid
      const forceGlobal = ev.altKey;
      const target = findTargetGridUnderPoint(ev.clientX, ev.clientY, desc.uid, forceGlobal);
      const cell = pointToGridCell(ev.clientX, ev.clientY, target.gridDom, target.grid);

      const cs = Math.min((desc.gridPos?.colSpan || 2), target.grid.cols);
      const rs = Math.min((desc.gridPos?.rowSpan || 1), target.grid.rows);
      const wantCol = (target.parentUid === origParent) ? (cell.col - offsetCol) : cell.col;
      const wantRow = (target.parentUid === origParent) ? (cell.row - offsetRow) : cell.row;
      const cand = clampGridPos({ col: wantCol, row: wantRow, colSpan: cs, rowSpan: rs }, target.grid);

      const hits = checkCandidateOverlaps(target.parentUid, cand, desc.uid);
      const scopeHint = target.parentUid !== origParent
        ? ('→ ' + (target.parentUid ? '<' + findEl(target.parentUid).tag + '>' : 'Global') + ' ')
        : '';
      const label = (hits.length ? '⚠ ' : '') + scopeHint + 'C' + cand.col + ':R' + cand.row
        + (hits.length ? ' overlaps ' + hits.map(elShortLabel).join(', ') : '');

      showSnapGhost(target.gridDom, cand, label, hits.length > 0);
      if (target.wrapEl) target.wrapEl.classList.add('drop-target');

      lastTarget = target;
      lastRect = cand;
    } else {
      // Free pixel drag fallback
      desc.x = Math.max(0, Math.round(origX + dx));
      desc.y = Math.max(0, Math.round(origY + dy));
      wrap.style.left = desc.x + 'px';
      wrap.style.top  = desc.y + 'px';
      syncPropsPosition();
    }
  }

  function onUp() {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    wrap.classList.remove('is-dragging');
    clearSnapGhosts();

    if (!dragging) return;

    if (lastTarget && lastRect) {
      const changedParent = lastTarget.parentUid !== origParent;
      const changedPos = !desc.gridPos
        || desc.gridPos.col !== lastRect.col
        || desc.gridPos.row !== lastRect.row
        || desc.gridPos.colSpan !== lastRect.colSpan
        || desc.gridPos.rowSpan !== lastRect.rowSpan;

      if (changedParent || changedPos) {
        desc.parentUid = lastTarget.parentUid;
        desc.gridPos = lastRect;
        const hits = checkCandidateOverlaps(desc.parentUid, desc.gridPos, desc.uid);
        pushHistory();
        saveToStorage();
        refreshCanvas();
        refreshLayers();
        selectElement(desc.uid);
        if (hits.length) {
          toast('⚠ Overlap with ' + hits.map(elShortLabel).join(', '), 'warn');
        } else if (changedParent) {
          const destName = desc.parentUid ? '<' + findEl(desc.parentUid).tag + '>' : 'Global Grid';
          toast('Moved into ' + destName + ' at C' + desc.gridPos.col + ':R' + desc.gridPos.row, 'success');
        }
      }
    } else {
      pushHistory();
      saveToStorage();
    }
  }

  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

/* ── Resize element (snapped to grid cells OR pixel resize) ── */
function startElementResize(desc, wrap, startEvent) {
  const startX = startEvent.clientX;
  const startY = startEvent.clientY;
  const parentGrid = getGridForParent(desc.parentUid);
  const inGrid = !!(parentGrid && parentGrid.enabled);
  const origW = wrap.offsetWidth;
  const origH = wrap.offsetHeight;
  let lastRect = null;

  const gridDom = desc.parentUid
    ? document.querySelector('.el-wrapper[data-uid="' + desc.parentUid + '"] > .el-content > .canvas-rendered-el')
    : document.getElementById('canvas');

  function onMove(ev) {
    if (inGrid && gridDom) {
      const cell = pointToGridCell(ev.clientX, ev.clientY, gridDom, parentGrid);
      const colSpan = clampInt(cell.col - desc.gridPos.col + 1, 1, parentGrid.cols - desc.gridPos.col + 1, desc.gridPos.colSpan);
      const rowSpan = clampInt(cell.row - desc.gridPos.row + 1, 1, parentGrid.rows - desc.gridPos.row + 1, desc.gridPos.rowSpan);
      const cand = { col: desc.gridPos.col, row: desc.gridPos.row, colSpan, rowSpan };
      const hits = checkCandidateOverlaps(desc.parentUid, cand, desc.uid);
      const label = (hits.length ? '⚠ ' : '') + colSpan + '×' + rowSpan
        + (hits.length ? ' overlaps ' + hits.map(elShortLabel).join(', ') : '');
      showSnapGhost(gridDom, cand, label, hits.length > 0);
      lastRect = cand;
    } else {
      desc.w = Math.max(30, origW + ev.clientX - startX);
      desc.h = Math.max(16, origH + ev.clientY - startY);
      wrap.style.width  = desc.w + 'px';
      wrap.style.height = desc.h + 'px';
      syncPropsSize();
    }
  }

  function onUp() {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    clearSnapGhosts();
    if (inGrid && lastRect) {
      desc.gridPos = lastRect;
      const hits = checkCandidateOverlaps(desc.parentUid, desc.gridPos, desc.uid);
      pushHistory();
      saveToStorage();
      refreshCanvas();
      refreshLayers();
      selectElement(desc.uid);
      if (hits.length) {
        toast('⚠ Overlap with ' + hits.map(elShortLabel).join(', '), 'warn');
      }
    } else {
      pushHistory();
      saveToStorage();
    }
  }

  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

/* ── Create the rendered HTML element from descriptor ── */
function createRenderedEl(desc) {
  const voidTags = ['img','input','br','hr','progress','meter'];
  let el;

  if (TABLE_TAGS.includes(desc.tag)) {
    el = document.createElement('div');
    el.dataset.tableTag = desc.tag;
    if (desc.tag === 'table') {
      el.style.display = 'flex';
      el.style.flexDirection = 'column';
      el.style.border = '2px solid #6c63ff';
      el.style.background = desc.bg || 'rgba(26,30,46,.85)';
      el.style.borderRadius = '4px';
      el.style.overflow = 'visible';
    } else if (['thead','tbody','tfoot'].includes(desc.tag)) {
      el.style.display = 'flex';
      el.style.flexDirection = 'column';
      el.style.background = desc.bg || 'rgba(30,34,50,.6)';
      el.style.borderBottom = '1px solid #363c58';
      el.style.overflow = 'visible';
    } else if (desc.tag === 'tr') {
      el.style.display = 'flex';
      el.style.flexDirection = 'row';
      el.style.background = desc.bg || 'rgba(34,38,58,.5)';
      el.style.borderBottom = '1px solid #2a2f45';
      el.style.minHeight = '28px';
      el.style.overflow = 'visible';
    } else if (desc.tag === 'th') {
      el.style.flex = '1';
      el.style.padding = '4px 8px';
      el.style.border = '1px solid #363c58';
      el.style.fontWeight = '700';
      el.style.background = desc.bg || 'rgba(108,99,255,.12)';
      el.style.minHeight = '28px';
      el.style.display = 'flex';
      el.style.alignItems = 'center';
    } else if (desc.tag === 'td') {
      el.style.flex = '1';
      el.style.padding = '4px 8px';
      el.style.border = '1px solid #2a2f45';
      el.style.background = desc.bg || 'rgba(26,29,39,.6)';
      el.style.minHeight = '28px';
      el.style.display = 'flex';
      el.style.alignItems = 'center';
    } else if (desc.tag === 'caption') {
      el.style.padding = '6px 8px';
      el.style.fontWeight = '600';
      el.style.background = desc.bg || 'rgba(108,99,255,.08)';
      el.style.borderBottom = '1px solid #363c58';
    }
    if (desc.text) el.textContent = desc.text;
  } else if (voidTags.includes(desc.tag)) {
    el = document.createElement(desc.tag);
    if (desc.tag === 'img') { el.src = desc.src || 'https://placehold.co/200x150/1a1d27/6c63ff?text=Image'; el.alt = desc.alt || ''; el.style.objectFit = 'cover'; }
    if (desc.tag === 'input') { el.type = desc.inputType || 'text'; el.placeholder = desc.placeholder || ''; }
    if (desc.tag === 'progress') { el.value = 60; el.max = 100; }
    if (desc.tag === 'meter') { el.value = 0.6; }
  } else {
    el = document.createElement(desc.tag);
    if (desc.text) el.textContent = desc.text;
  }
  if (desc.href && desc.tag === 'a') el.href = desc.href;
  if (desc.tag === 'iframe' && desc.src) el.src = desc.src;

  if (desc.customAttrs) {
    Object.entries(desc.customAttrs).forEach(([key, val]) => {
      try { el.setAttribute(key, val); } catch (e) { /* invalid attr name */ }
    });
  }

  el.className = 'canvas-rendered-el' + (TABLE_TAGS.includes(desc.tag) ? ' canvas-table-el' : '');
  if (TABLE_TAGS.includes(desc.tag)) {
    applyTableTextStyles(el, desc);
  } else {
    applyDescStyles(el, desc);
  }
  return el;
}

/* ── Apply inline styles from descriptor ── */
function applyDescStyles(el, d) {
  const s = el.style;
  if (d.color) s.color = d.color;
  if (d.bg) s.backgroundColor = d.bg;
  if (d.borderColor) s.borderColor = d.borderColor;
  if (d.borderWidth) s.borderWidth = d.borderWidth + 'px';
  if (d.borderRadius) s.borderRadius = d.borderRadius + 'px';
  if (d.borderStyle) s.borderStyle = d.borderStyle;
  if (d.padding) s.padding = d.padding;
  if (d.margin) s.margin = d.margin;
  if (d.fontFamily) s.fontFamily = d.fontFamily;
  if (d.fontSize) s.fontSize = d.fontSize + 'px';
  if (d.fontWeight) s.fontWeight = d.fontWeight;
  // layout (skip display override if element uses own inner grid)
  if (!(d.grid && d.grid.enabled && canBeGridContainer(d.tag))) {
    if (d.display) s.display = d.display;
    if (d.flexDirection) s.flexDirection = d.flexDirection;
    if (d.justifyContent) s.justifyContent = d.justifyContent;
    if (d.alignItems) s.alignItems = d.alignItems;
    if (d.flexWrap) s.flexWrap = d.flexWrap;
    if (d.gap) s.gap = d.gap;
  }
  // advanced
  if (d.overflow) s.overflow = d.overflow;
  if (d.opacity !== '' && d.opacity !== undefined) s.opacity = d.opacity;
  if (d.zIndex !== '' && d.zIndex !== undefined) s.zIndex = d.zIndex;
  if (d.cursor) s.cursor = d.cursor;
  if (d.position) s.position = d.position;

  s.boxSizing = 'border-box';
  if (!d.overflow) s.overflow = 'hidden';
}

function applyTableTextStyles(el, d) {
  const s = el.style;
  if (d.color) s.color = d.color;
  if (d.fontFamily) s.fontFamily = d.fontFamily;
  if (d.fontSize) s.fontSize = d.fontSize + 'px';
  if (d.fontWeight) s.fontWeight = d.fontWeight;
  if (d.opacity !== '' && d.opacity !== undefined) s.opacity = d.opacity;
  if (d.cursor) s.cursor = d.cursor;
  s.boxSizing = 'border-box';
}

/* ── Full canvas refresh ── */
function refreshCanvas() {
  ensureGridObjects();
  const canvas = document.getElementById('canvas');
  canvas.innerHTML = '';
  applyBodyStyles();
  syncCanvasBar();

  // Compute overlaps across global + all div grids
  const overlapData = detectOverlaps();
  updateOverlapBadge(overlapData);

  // Global grid guide overlay
  if (App.body.grid.enabled && App.body.grid.showGrid) {
    const gOv = createGridOverlay(App.body.grid, false);
    if (App.body.padding) gOv.style.padding = App.body.padding;
    canvas.appendChild(gOv);
  }

  // Render root-level elements
  App.elements.filter(e => !e.parentUid).forEach(e => renderElToCanvas(e, canvas, overlapData));

  // Render overlap warning zones on global grid
  if (App.body.grid.enabled) {
    renderOverlapZones(canvas, null, overlapData.pairs);
  }

  // Re-apply selection
  if (App.selected && App.selected !== '__body__') {
    const w = canvas.querySelector('[data-uid="' + App.selected + '"]');
    if (w) w.classList.add('selected');
  }
  reapplyHighlights();
  fitStageTo16x9();
}

/* ── Select element ── */
function selectElement(uid) {
  App.selected = uid;
  document.querySelectorAll('.el-wrapper.selected').forEach(w => w.classList.remove('selected'));
  document.querySelectorAll('.layer-node.selected').forEach(n => n.classList.remove('selected'));
  const bodyNode = document.querySelector('.layer-node[data-uid="__body__"]');
  if (bodyNode) bodyNode.classList.remove('selected');

  if (uid && uid !== '__body__') {
    const w = document.querySelector('.el-wrapper[data-uid="' + uid + '"]');
    if (w) w.classList.add('selected');
    const ln = document.querySelector('.layer-node[data-uid="' + uid + '"]');
    if (ln) ln.classList.add('selected');
  } else if (uid === '__body__') {
    if (bodyNode) bodyNode.classList.add('selected');
  }
  refreshProps();
  if (App.pathActive || App.childActive) reapplyHighlights();
}

/* ── Highlight helpers ── */
function reapplyHighlights() {
  document.querySelectorAll('.el-wrapper.path-highlight, .el-wrapper.child-highlight').forEach(w => {
    w.classList.remove('path-highlight', 'child-highlight');
  });
  document.querySelectorAll('.layer-node.path-lit, .layer-node.child-lit').forEach(n => {
    n.classList.remove('path-lit', 'child-lit');
  });
  if (!App.selected || App.selected === '__body__') return;
  if (App.pathActive) {
    ancestors(App.selected).forEach(auid => {
      const w = document.querySelector('.el-wrapper[data-uid="' + auid + '"]');
      if (w) w.classList.add('path-highlight');
      const ln = document.querySelector('.layer-node[data-uid="' + auid + '"]');
      if (ln) ln.classList.add('path-lit');
    });
  }
  if (App.childActive) {
    const maxLv = parseInt(document.getElementById('max-level-input').value) || 3;
    descendants(App.selected, maxLv).forEach(duid => {
      const w = document.querySelector('.el-wrapper[data-uid="' + duid + '"]');
      if (w) w.classList.add('child-highlight');
      const ln = document.querySelector('.layer-node[data-uid="' + duid + '"]');
      if (ln) ln.classList.add('child-lit');
    });
  }
}

/* ── Canvas left-click (select body when clicking empty area) ── */
document.getElementById('canvas-wrapper').addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  const target = e.target;
  if (target.id === 'canvas' || target.id === 'canvas-scroll' || target.id === 'stage-sizer' || target.id === 'canvas-wrapper') {
    selectElement('__body__');
  }
});

/* ── Canvas right-click on empty Global Grid area ── */
const canvasEl = document.getElementById('canvas');
canvasEl.addEventListener('contextmenu', e => {
  e.preventDefault();
  if (e.target.closest('.el-wrapper')) return;
  const cell = pointToGridCell(e.clientX, e.clientY, canvasEl, App.body.grid);
  openCanvasContextMenu(e.clientX, e.clientY, null, cell.col, cell.row);
});

/* ── Canvas drop from palette (root-level Global Grid) ── */
canvasEl.addEventListener('dragover', e => {
  e.preventDefault();
  if (App.body.grid.enabled && !e.target.closest('.el-wrapper')) {
    const cell = pointToGridCell(e.clientX, e.clientY, canvasEl, App.body.grid);
    showSnapGhost(canvasEl, { col: cell.col, row: cell.row, colSpan: 1, rowSpan: 1 }, 'Drop C' + cell.col + ':R' + cell.row, false);
  }
});
canvasEl.addEventListener('dragleave', e => {
  if (!canvasEl.contains(e.relatedTarget)) clearSnapGhosts();
});
canvasEl.addEventListener('drop', e => {
  e.preventDefault();
  clearSnapGhosts();
  const data = e.dataTransfer.getData('text/plain');
  if (!data) return;
  try {
    const item = JSON.parse(data);
    const rect = canvasEl.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * STAGE_W);
    const y = Math.round(((e.clientY - rect.top) / Math.max(1, rect.height)) * STAGE_H);
    const cell = pointToGridCell(e.clientX, e.clientY, canvasEl, App.body.grid);
    const desc = createElDescriptor(item, x, y, null, { col: cell.col, row: cell.row });
    const hits = checkCandidateOverlaps(null, desc.gridPos, desc.uid);
    App.elements.push(desc);
    pushHistory();
    saveToStorage();
    refreshCanvas();
    refreshLayers();
    selectElement(desc.uid);
    if (hits.length) {
      toast('⚠ Added <' + item.tag + '> — overlaps ' + hits.map(elShortLabel).join(', '), 'warn');
    } else {
      toast('Added <' + item.tag + '> at C' + desc.gridPos.col + ':R' + desc.gridPos.row, 'success');
    }
  } catch (ex) { console.error('Canvas drop error:', ex); }
});

/* ── Keep 16:9 stage fitted when window/panels resize ── */
window.addEventListener('resize', fitStageTo16x9);
if (typeof ResizeObserver !== 'undefined') {
  const _scroll = document.getElementById('canvas-scroll');
  if (_scroll) new ResizeObserver(() => fitStageTo16x9()).observe(_scroll);
}
