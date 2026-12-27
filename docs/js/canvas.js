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
    const pad = 64; // leave room for top/left track rulers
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
  // Keep px-mode elements (including anchor-element chains!) scaled proportionally to 1920×1080
  document.querySelectorAll('.el-wrapper.in-px-mode').forEach(elDom => {
    const d = findEl(elDom.dataset.uid);
    if (!d || !d.placement || d.placement.mode !== 'px') return;
    const rectPx = getElScopeRectPx(d);
    elDom.style.left = Math.round(rectPx.left * scale) + 'px';
    elDom.style.top = Math.round(rectPx.top * scale) + 'px';
    elDom.style.width = Math.max(16, Math.round((d.w || 120) * scale)) + 'px';
    elDom.style.height = Math.max(14, Math.round((d.h || 40) * scale)) + 'px';
  });
  renderTrackRulers();
}

/* ── Build a CSS Grid overlay showing dashed cells & edge coordinates ── */
function createGridOverlay(grid, isLocal) {
  const ov = document.createElement('div');
  ov.className = 'grid-overlay' + (isLocal ? ' is-local' : '');
  const cols = clampInt(grid.cols, 1, 48, 16);
  const rows = clampInt(grid.rows, 1, 48, 9);
  ov.style.gridTemplateColumns = gridTemplateCSS(grid, 'col');
  ov.style.gridTemplateRows = gridTemplateCSS(grid, 'row');
  ov.style.gap = (clampInt(grid.gap, 0, 48, 4)) + 'px';

  // Skip dense number clutter if > 320 cells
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

/* ── Render interactive Column & Row rulers around the 16:9 stage ── */
function renderTrackRulers() {
  const colRuler = document.getElementById('col-ruler');
  const rowRuler = document.getElementById('row-ruler');
  const corner = document.getElementById('ruler-corner');
  const canvas = document.getElementById('canvas');
  if (!colRuler || !rowRuler || !canvas) return;

  const g = App.body.grid;
  const show = !!(g && g.enabled && g.showGrid);
  const frame = document.getElementById('stage-frame');
  if (frame) {
    frame.style.gridTemplateColumns = show ? '38px auto' : '0 auto';
    frame.style.gridTemplateRows = show ? '22px auto' : '0 auto';
  }
  colRuler.style.display = show ? 'grid' : 'none';
  rowRuler.style.display = show ? 'grid' : 'none';
  if (corner) corner.style.display = show ? 'flex' : 'none';
  if (!show) return;

  const cs = window.getComputedStyle(canvas);
  colRuler.style.paddingLeft = cs.paddingLeft;
  colRuler.style.paddingRight = cs.paddingRight;
  rowRuler.style.paddingTop = cs.paddingTop;
  rowRuler.style.paddingBottom = cs.paddingBottom;

  const cStr = gridTemplateCSS(g, 'col');
  const rStr = gridTemplateCSS(g, 'row');
  const gapPx = clampInt(g.gap, 0, 48, 4);
  const cTracks = getEffectiveTracks(g, 'col');
  const rTracks = getEffectiveTracks(g, 'row');
  const cPcts = trackPercentages(cTracks, STAGE_W);
  const rPcts = trackPercentages(rTracks, STAGE_H);

  // Column ruler
  colRuler.innerHTML = '';
  colRuler.style.gridTemplateColumns = cStr;
  colRuler.style.columnGap = gapPx + 'px';
  cTracks.forEach((tr, i) => {
    const hdr = document.createElement('div');
    hdr.className = 'ruler-cell';
    hdr.title = 'Column C' + (i + 1) + ' (' + tr + ') — Right-click to insert/split/delete, drag edge to resize';
    const pctNum = Math.round(cPcts[i]);
    hdr.textContent = g.cols <= 18 ? ('C' + (i + 1) + ' ' + pctNum + '%') : ('C' + (i + 1));
    hdr.addEventListener('contextmenu', e => {
      e.preventDefault(); e.stopPropagation();
      openTrackContextMenu(e.clientX, e.clientY, null, 'col', i + 1);
    });
    hdr.addEventListener('dblclick', () => openCallGridModal(null, null));

    if (i < cTracks.length - 1) {
      const div = document.createElement('div');
      div.className = 'ruler-divider col-div';
      div.title = 'Drag to resize C' + (i + 1) + ' / C' + (i + 2);
      div.addEventListener('mousedown', e => startTrackDividerDrag(e, null, 'col', i));
      hdr.appendChild(div);
    }
    colRuler.appendChild(hdr);
  });

  // Row ruler
  rowRuler.innerHTML = '';
  rowRuler.style.gridTemplateRows = rStr;
  rowRuler.style.rowGap = gapPx + 'px';
  rTracks.forEach((tr, i) => {
    const hdr = document.createElement('div');
    hdr.className = 'ruler-cell';
    hdr.title = 'Row R' + (i + 1) + ' (' + tr + ') — Right-click to insert/split/delete, drag edge to resize';
    const pctNum = Math.round(rPcts[i]);
    hdr.textContent = g.rows <= 16 ? ('R' + (i + 1) + ' ' + pctNum + '%') : ('R' + (i + 1));
    hdr.addEventListener('contextmenu', e => {
      e.preventDefault(); e.stopPropagation();
      openTrackContextMenu(e.clientX, e.clientY, null, 'row', i + 1);
    });
    hdr.addEventListener('dblclick', () => openCallGridModal(null, null));

    if (i < rTracks.length - 1) {
      const div = document.createElement('div');
      div.className = 'ruler-divider row-div';
      div.title = 'Drag to resize R' + (i + 1) + ' / R' + (i + 2);
      div.addEventListener('mousedown', e => startTrackDividerDrag(e, null, 'row', i));
      hdr.appendChild(div);
    }
    rowRuler.appendChild(hdr);
  });
}

/* ── Drag a column or row ruler divider to resize adjacent track % live ── */
function startTrackDividerDrag(startEvent, parentUid, axis, index0) {
  startEvent.preventDefault();
  startEvent.stopPropagation();
  const isCol = axis === 'col';
  const gridDom = parentUid
    ? document.querySelector('.el-wrapper[data-uid="' + parentUid + '"] > .el-content > .canvas-rendered-el')
    : document.getElementById('canvas');
  if (!gridDom) return;

  const grid = getGridForParent(parentUid);
  const cs = window.getComputedStyle(gridDom);
  const sizesPx = parseComputedTracksPx(isCol ? cs.gridTemplateColumns : cs.gridTemplateRows);
  if (sizesPx.length !== (isCol ? grid.cols : grid.rows)) return;

  const totalPx = Math.max(1, sizesPx.reduce((a, b) => a + b, 0));
  const startCoord = isCol ? startEvent.clientX : startEvent.clientY;
  const origA = sizesPx[index0];
  const origB = sizesPx[index0 + 1];
  const minPx = 18;
  const pctArr = sizesPx.map(px => (px / totalPx) * 100);

  function onMove(ev) {
    const delta = (isCol ? ev.clientX : ev.clientY) - startCoord;
    const newA = Math.max(minPx, Math.min(origA + origB - minPx, origA + delta));
    const newB = (origA + origB) - newA;
    pctArr[index0] = (newA / totalPx) * 100;
    pctArr[index0 + 1] = (newB / totalPx) * 100;
    const formatted = pctArr.map(p => (Math.round(p * 10) / 10) + '%');
    if (isCol) {
      grid.colTracks = formatted;
      gridDom.style.gridTemplateColumns = formatted.join(' ');
    } else {
      grid.rowTracks = formatted;
      gridDom.style.gridTemplateRows = formatted.join(' ');
    }
    const ov = gridDom.querySelector(':scope > .grid-overlay');
    if (ov) {
      if (isCol) ov.style.gridTemplateColumns = formatted.join(' ');
      else ov.style.gridTemplateRows = formatted.join(' ');
    }
    renderTrackRulers();
  }

  function onUp() {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    pushHistory(); saveToStorage();
    refreshCanvas(); refreshProps();
  }

  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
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

/* ── Helper: render overlap zone stripes inside a grid/container DOM ── */
function renderOverlapZones(gridDom, parentUid, pairs) {
  const scoped = pairs.filter(p => (p.parentUid || null) === (parentUid || null) && (p.rect || p.normRect));
  scoped.forEach(p => {
    const z = document.createElement('div');
    z.className = 'grid-overlap-zone';
    if (p.normRect) {
      z.style.position = 'absolute';
      z.style.left = p.normRect.leftPct + '%';
      z.style.top = p.normRect.topPct + '%';
      z.style.width = p.normRect.widthPct + '%';
      z.style.height = p.normRect.heightPct + '%';
    } else if (p.rect) {
      z.style.gridColumn = p.rect.col + ' / span ' + p.rect.colSpan;
      z.style.gridRow = p.rect.row + ' / span ' + p.rect.rowSpan;
    }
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
    canvas.style.gridTemplateColumns = gridTemplateCSS(b.grid, 'col');
    canvas.style.gridTemplateRows = gridTemplateCSS(b.grid, 'row');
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
  if (btn) {
    btn.classList.toggle('active', !!g.enabled);
    btn.textContent = g.enabled ? '⊞ Grid: ON' : '⊞ Grid: OFF';
  }
  const dims = document.getElementById('bar-grid-dims');
  if (dims) dims.style.display = g.enabled ? 'inline-flex' : 'none';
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
  const pl = ensureElPlacement(desc);
  const parentGrid = getGridForParent(desc.parentUid);
  const sharedGrid = isElUsingSharedParentGrid(desc);
  const customGrid = pl.mode === 'grid' && pl.useCustomGrid;
  const pxMode = pl.mode === 'px';
  const ownGridEnabled = !!(desc.grid && desc.grid.enabled && canBeGridContainer(desc.tag));
  const overlaps = overlapData ? (overlapData.byUid.get(desc.uid) || []) : [];

  const wrap = document.createElement('div');
  wrap.className = 'el-wrapper'
    + (desc.parentUid ? ' is-child' : '')
    + (sharedGrid ? ' in-grid' : '')
    + (customGrid ? ' in-custom-grid' : '')
    + (pxMode ? ' in-px-mode' : '')
    + (ownGridEnabled ? ' is-grid-container' : '')
    + (overlaps.length ? ' has-overlap' : '');
  wrap.dataset.uid = desc.uid;
  if (TABLE_TAGS.includes(desc.tag)) wrap.dataset.tableEl = desc.tag;

  if (sharedGrid) {
    const gp = clampGridPos(desc.gridPos || { col: 1, row: 1, colSpan: 2, rowSpan: 1 }, parentGrid);
    desc.gridPos = gp;
    wrap.style.gridColumn = gp.col + ' / span ' + gp.colSpan;
    wrap.style.gridRow = gp.row + ' / span ' + gp.rowSpan;
  } else if (customGrid) {
    const pct = customGridPosToPercent(pl);
    wrap.style.position = 'absolute';
    wrap.style.left = pct.leftPct + '%';
    wrap.style.top = pct.topPct + '%';
    wrap.style.width = pct.widthPct + '%';
    wrap.style.height = pct.heightPct + '%';
  } else if (pxMode) {
    // Convert resolved reference px (respects anchorUid!) into current zoomed canvas px
    const stageEl = document.getElementById('canvas');
    const scale = (stageEl && stageEl.offsetWidth > 0) ? (stageEl.offsetWidth / STAGE_W) : 1;
    const rectPx = getElScopeRectPx(desc);
    wrap.style.position = 'absolute';
    wrap.style.left = Math.round(rectPx.left * scale) + 'px';
    wrap.style.top = Math.round(rectPx.top * scale) + 'px';
    wrap.style.width = Math.max(16, Math.round((desc.w || 120) * scale)) + 'px';
    wrap.style.height = Math.max(14, Math.round((desc.h || 40) * scale)) + 'px';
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

  // handle bar — displays saved placement clearly!
  const handle = document.createElement('div');
  handle.className = 'el-handle';
  const gridTag = ownGridEnabled ? ' ⊞' + desc.grid.cols + '×' + desc.grid.rows : '';
  handle.textContent = '<' + desc.tag + '>' + (desc.elId ? ' #' + desc.elId : '') + ' · ' + placementShortBadge(desc) + gridTag;
  handle.title = describePlacement(desc);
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
    inner.style.gridTemplateColumns = gridTemplateCSS(g, 'col');
    inner.style.gridTemplateRows = gridTemplateCSS(g, 'row');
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

  // render overlap zones inside this element's inner grid (including px / custom-grid collisions!)
  if (overlapData) {
    renderOverlapZones(inner, desc.uid, overlapData.pairs);
  }

  wrap.appendChild(content);

  // ── 4 side resize handles (hold top/bottom/left/right side to take more/fewer blocks) ──
  const resizeHandles = [];
  const edgeDirs = [
    ['n', 'Drag top edge to resize rows'],
    ['s', 'Drag bottom edge to resize rows'],
    ['w', 'Drag left edge to resize columns'],
    ['e', 'Drag right edge to resize columns'],
  ];
  edgeDirs.forEach(([dir, tip]) => {
    const eh = document.createElement('div');
    eh.className = 'el-edge el-edge-' + dir;
    eh.dataset.dir = dir;
    eh.title = pl.mode === 'grid' ? tip : tip.replace('rows', 'height').replace('columns', 'width');
    wrap.appendChild(eh);
    resizeHandles.push(eh);
  });

  // ── 4 corner resize handles (bottom-right is the main visible grip) ──
  [
    ['nw', 'Drag corner to resize'],
    ['ne', 'Drag corner to resize'],
    ['sw', 'Drag corner to resize'],
  ].forEach(([dir, tip]) => {
    const ch = document.createElement('div');
    ch.className = 'el-corner el-corner-' + dir;
    ch.dataset.dir = dir;
    ch.title = tip;
    wrap.appendChild(ch);
    resizeHandles.push(ch);
  });

  const rh = document.createElement('div');
  rh.className = 'el-resize';
  rh.dataset.dir = 'se';
  rh.title = pl.mode === 'grid' ? 'Drag corner to resize grid span' : 'Drag corner to resize (px)';
  wrap.appendChild(rh);
  resizeHandles.push(rh);

  parentDom.appendChild(wrap);

  // ── Left-click: select + hold-and-move anywhere on element ──
  // (Let native mouse selection/typing work inside <input>/<textarea>/<select> on canvas)
  wrap.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('.el-resize, .el-edge, .el-corner')) return;
    e.stopPropagation();
    selectElement(desc.uid);
    const t = e.target;
    const isNativeEditable = (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
      && !t.closest('.el-handle');
    if (isNativeEditable) return;
    startElementDrag(desc, wrap, e);
  });

  // ── Right-click: element context menu ──
  wrap.addEventListener('contextmenu', e => {
    e.preventDefault();
    e.stopPropagation();
    openElementContextMenu(e.clientX, e.clientY, desc.uid);
  });

  // ── Side & corner resize drag ──
  resizeHandles.forEach(hEl => {
    hEl.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      selectElement(desc.uid);
      startElementResize(desc, wrap, e, hEl.dataset.dir || 'se');
    });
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
        const g = getGridForParent(desc.uid);
        const useGrid = !!(g && g.enabled);
        const innerRect = inner.getBoundingClientRect();
        const stageEl = document.getElementById('canvas');
        const scale = (stageEl && stageEl.offsetWidth > 0) ? (stageEl.offsetWidth / STAGE_W) : 1;
        const dropX = Math.max(0, Math.round((e.clientX - innerRect.left) / scale));
        const dropY = Math.max(0, Math.round((e.clientY - innerRect.top) / scale));
        const cell = useGrid ? pointToGridCell(e.clientX, e.clientY, inner, g) : { col: 1, row: 1 };
        const newDesc = createElDescriptor(item, dropX, dropY, desc.uid, useGrid ? { col: cell.col, row: cell.row } : undefined);
        const hits = useGrid ? checkCandidateOverlaps(desc.uid, newDesc.gridPos, newDesc.uid) : [];
        App.elements.push(newDesc);
        pushHistory();
        saveToStorage();
        refreshCanvas();
        refreshLayers();
        selectElement(newDesc.uid);
        if (hits.length) {
          toast('⚠ Added <' + item.tag + '> — overlaps ' + hits.map(elShortLabel).join(', '), 'warn');
        } else if (useGrid) {
          toast('Added <' + item.tag + '> inside <' + desc.tag + '> at C' + newDesc.gridPos.col + ':R' + newDesc.gridPos.row, 'success');
        } else {
          toast('Added <' + item.tag + '> inside <' + desc.tag + '> (' + formatPxOffset(dropX, dropY) + ')', 'success');
        }
      } catch (ex) { console.error('Drop error:', ex); }
    });
  }
}

/* ── Left-hold drag to move element (Shared Grid, Custom C×R Grid, or px offset) ── */
function startElementDrag(desc, wrap, startEvent) {
  const pl = ensureElPlacement(desc);
  const startX = startEvent.clientX;
  const startY = startEvent.clientY;
  const origOffX = pl.offsetX, origOffY = pl.offsetY;
  const origParent = desc.parentUid;
  const stageEl = document.getElementById('canvas');
  const scale = (stageEl && stageEl.offsetWidth > 0) ? (stageEl.offsetWidth / STAGE_W) : 1;

  // Pixel-offset mode: smooth free drag relative to anchor element's top-left corner (or parent/Global)!
  if (pl.mode === 'px') {
    const hasAnchor = !!pl.anchorUid;
    let baseLeft = 0, baseTop = 0;
    if (hasAnchor) {
      const a = findEl(pl.anchorUid);
      if (a) {
        const ar = getElScopeRectPx(a);
        baseLeft = ar.left;
        baseTop = ar.top;
      }
    }
    let dragging = false;
    function onPxMove(ev) {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) < 3) return;
      dragging = true;
      wrap.classList.add('is-dragging');
      const nextX = Math.round(origOffX + dx / scale);
      const nextY = Math.round(origOffY + dy / scale);
      pl.offsetX = hasAnchor ? nextX : Math.max(0, nextX);
      pl.offsetY = hasAnchor ? nextY : Math.max(0, nextY);
      desc.x = pl.offsetX;
      desc.y = pl.offsetY;
      wrap.style.left = Math.round((baseLeft + pl.offsetX) * scale) + 'px';
      wrap.style.top = Math.round((baseTop + pl.offsetY) * scale) + 'px';
      const handle = wrap.querySelector(':scope > .el-handle');
      if (handle) handle.textContent = '<' + desc.tag + '> · ' + placementShortBadge(desc);
      syncPropsPosition();
    }
    function onPxUp() {
      document.removeEventListener('mousemove', onPxMove);
      document.removeEventListener('mouseup', onPxUp);
      wrap.classList.remove('is-dragging');
      if (!dragging) return;
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); selectElement(desc.uid);
    }
    document.addEventListener('mousemove', onPxMove);
    document.addEventListener('mouseup', onPxUp);
    return;
  }

  // Element's own custom C×R grid mode: snap to its OWN grid inside its scope!
  if (pl.useCustomGrid) {
    const scopeDom = origParent
      ? document.querySelector('.el-wrapper[data-uid="' + origParent + '"] > .el-content > .canvas-rendered-el')
      : stageEl;
    const customGrid = { cols: pl.cols, rows: pl.rows, enabled: true };
    const startCell = scopeDom ? pointToGridCell(startX, startY, scopeDom, customGrid) : { col: pl.col, row: pl.row };
    const offC = startCell.col - pl.col;
    const offR = startCell.row - pl.row;
    let dragging = false;
    let lastRect = null;
    function onCModeMove(ev) {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
      dragging = true;
      wrap.classList.add('is-dragging');
      if (!scopeDom) return;
      const cell = pointToGridCell(ev.clientX, ev.clientY, scopeDom, customGrid);
      const cand = clampGridPos({ col: cell.col - offC, row: cell.row - offR, colSpan: pl.colSpan, rowSpan: pl.rowSpan }, customGrid);
      const pct = customGridPosToPercent({ ...pl, ...cand });
      const hits = checkCandidateOverlaps(origParent, cand, desc.uid, customGrid);
      clearSnapGhosts();
      const g = document.createElement('div');
      g.className = 'grid-snap-ghost' + (hits.length ? ' is-overlap' : '');
      g.style.position = 'absolute';
      g.style.left = pct.leftPct + '%';
      g.style.top = pct.topPct + '%';
      g.style.width = pct.widthPct + '%';
      g.style.height = pct.heightPct + '%';
      g.textContent = (hits.length ? '⚠ ' : '') + '[' + pl.cols + '×' + pl.rows + '] (' + cand.col + ',' + cand.row + ')';
      scopeDom.appendChild(g);
      lastRect = cand;
    }
    function onCModeUp() {
      document.removeEventListener('mousemove', onCModeMove);
      document.removeEventListener('mouseup', onCModeUp);
      wrap.classList.remove('is-dragging');
      clearSnapGhosts();
      if (!dragging || !lastRect) return;
      clearPinnedSnapshot(pl);
      pl.col = lastRect.col; pl.row = lastRect.row;
      pl.colSpan = lastRect.colSpan; pl.rowSpan = lastRect.rowSpan;
      desc.gridPos = { ...lastRect };
      const hits = checkCandidateOverlaps(origParent, desc.gridPos, desc.uid, customGrid);
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); selectElement(desc.uid);
      if (hits.length) toast('⚠ Overlap with ' + hits.map(elShortLabel).join(', '), 'warn');
    }
    document.addEventListener('mousemove', onCModeMove);
    document.addEventListener('mouseup', onCModeUp);
    return;
  }

  // Shared parent grid mode (original behavior + cross-container drop!)
  const origGrid = getGridForParent(origParent);
  const inGridMode = !!(origGrid && origGrid.enabled);
  const origX = desc.x, origY = desc.y;

  let offsetCol = 0, offsetRow = 0;
  if (inGridMode && desc.gridPos) {
    const startDom = origParent
      ? document.querySelector('.el-wrapper[data-uid="' + origParent + '"] > .el-content > .canvas-rendered-el')
      : stageEl;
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
        pl.cols = lastTarget.grid.cols;
        pl.rows = lastTarget.grid.rows;
        pl.col = lastRect.col; pl.row = lastRect.row;
        pl.colSpan = lastRect.colSpan; pl.rowSpan = lastRect.rowSpan;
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

/* ── Resize element from ANY side or corner (Shared Grid, Custom C×R Grid, or px size) ── */
function startElementResize(desc, wrap, startEvent, dir) {
  dir = dir || 'se';
  const hasN = dir.includes('n');
  const hasS = dir.includes('s');
  const hasW = dir.includes('w');
  const hasE = dir.includes('e');

  const pl = ensureElPlacement(desc);
  const startX = startEvent.clientX;
  const startY = startEvent.clientY;
  const stageEl = document.getElementById('canvas');
  const scale = (stageEl && stageEl.offsetWidth > 0) ? (stageEl.offsetWidth / STAGE_W) : 1;
  const origX = pl.offsetX;
  const origY = pl.offsetY;
  const origW = desc.w || 120;
  const origH = desc.h || 40;
  const origCol = pl.col;
  const origRow = pl.row;
  const origEndCol = pl.col + pl.colSpan - 1;
  const origEndRow = pl.row + pl.rowSpan - 1;
  const inPx = pl.mode === 'px';
  const customGrid = pl.mode === 'grid' && pl.useCustomGrid;
  const effGrid = getElementEffectiveGrid(desc);
  const inGrid = pl.mode === 'grid';
  let lastRect = null;

  const gridDom = desc.parentUid
    ? document.querySelector('.el-wrapper[data-uid="' + desc.parentUid + '"] > .el-content > .canvas-rendered-el')
    : stageEl;

  wrap.classList.add('is-resizing');

  function onMove(ev) {
    const dx = (ev.clientX - startX) / scale;
    const dy = (ev.clientY - startY) / scale;

    if (inPx) {
      const hasAnchor = !!pl.anchorUid;
      let baseLeft = 0, baseTop = 0;
      if (hasAnchor) {
        const a = findEl(pl.anchorUid);
        if (a) { const ar = getElScopeRectPx(a); baseLeft = ar.left; baseTop = ar.top; }
      }
      let newX = origX, newY = origY, newW = origW, newH = origH;
      if (hasE) newW = Math.max(24, Math.round(origW + dx));
      if (hasS) newH = Math.max(16, Math.round(origH + dy));
      if (hasW) {
        const minDx = hasAnchor ? -Infinity : -origX;
        const clampedDx = Math.min(origW - 24, Math.max(minDx, Math.round(dx)));
        newX = origX + clampedDx;
        newW = origW - clampedDx;
      }
      if (hasN) {
        const minDy = hasAnchor ? -Infinity : -origY;
        const clampedDy = Math.min(origH - 16, Math.max(minDy, Math.round(dy)));
        newY = origY + clampedDy;
        newH = origH - clampedDy;
      }
      pl.offsetX = newX; pl.offsetY = newY;
      desc.x = newX; desc.y = newY;
      desc.w = newW; desc.h = newH;
      wrap.style.left = Math.round((baseLeft + newX) * scale) + 'px';
      wrap.style.top = Math.round((baseTop + newY) * scale) + 'px';
      wrap.style.width = Math.max(16, Math.round(newW * scale)) + 'px';
      wrap.style.height = Math.max(14, Math.round(newH * scale)) + 'px';
      syncPropsPosition();
      syncPropsSize();
    } else if (inGrid && gridDom) {
      const cell = pointToGridCell(ev.clientX, ev.clientY, gridDom, effGrid);
      let left = origCol;
      let right = origEndCol;
      let top = origRow;
      let bottom = origEndRow;

      if (hasE) right = clampInt(cell.col, left, effGrid.cols, right);
      if (hasW) left = clampInt(cell.col, 1, right, left);
      if (hasS) bottom = clampInt(cell.row, top, effGrid.rows, bottom);
      if (hasN) top = clampInt(cell.row, 1, bottom, top);

      const cand = {
        col: left,
        row: top,
        colSpan: right - left + 1,
        rowSpan: bottom - top + 1,
      };
      const hits = checkCandidateOverlaps(desc.parentUid, cand, desc.uid, customGrid ? effGrid : null);
      const dC = cand.colSpan - (origEndCol - origCol + 1);
      const dR = cand.rowSpan - (origEndRow - origRow + 1);
      const deltaParts = [];
      if (dC !== 0) deltaParts.push((dC > 0 ? '+' : '') + dC + ' col');
      if (dR !== 0) deltaParts.push((dR > 0 ? '+' : '') + dR + ' row');
      const deltaTxt = deltaParts.length ? (' (' + deltaParts.join(', ') + ')') : '';
      const label = (hits.length ? '⚠ ' : '') + 'C' + cand.col + ':R' + cand.row + ' · ' + cand.colSpan + '×' + cand.rowSpan + deltaTxt
        + (hits.length ? ' — overlaps ' + hits.map(elShortLabel).join(', ') : '');

      if (customGrid) {
        const pct = customGridPosToPercent({ ...pl, ...cand });
        clearSnapGhosts();
        const g = document.createElement('div');
        g.className = 'grid-snap-ghost' + (hits.length ? ' is-overlap' : '');
        g.style.position = 'absolute';
        g.style.left = pct.leftPct + '%'; g.style.top = pct.topPct + '%';
        g.style.width = pct.widthPct + '%'; g.style.height = pct.heightPct + '%';
        g.textContent = label;
        gridDom.appendChild(g);
      } else {
        showSnapGhost(gridDom, cand, label, hits.length > 0);
      }
      lastRect = cand;
    }
  }

  function onUp() {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    wrap.classList.remove('is-resizing');
    clearSnapGhosts();
    if (inGrid && lastRect) {
      const changed = lastRect.col !== origCol
        || lastRect.row !== origRow
        || lastRect.colSpan !== (origEndCol - origCol + 1)
        || lastRect.rowSpan !== (origEndRow - origRow + 1);
      if (changed) {
        clearPinnedSnapshot(pl);
        pl.col = lastRect.col; pl.row = lastRect.row;
        pl.colSpan = lastRect.colSpan; pl.rowSpan = lastRect.rowSpan;
        desc.gridPos = { ...lastRect };
        const hits = checkCandidateOverlaps(desc.parentUid, desc.gridPos, desc.uid, customGrid ? effGrid : null);
        pushHistory(); saveToStorage();
        refreshCanvas(); refreshLayers(); selectElement(desc.uid);
        if (hits.length) toast('⚠ Overlap with ' + hits.map(elShortLabel).join(', '), 'warn');
      }
    } else if (inPx) {
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); selectElement(desc.uid);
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
  // Preserve spaces (including leading/trailing/multiple ' ') and newlines in text content
  if (!voidTags.includes(desc.tag) && desc.text && /\s{2,}|^\s|\s$|\n/.test(desc.text)) {
    el.style.whiteSpace = 'pre-wrap';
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

  // Render overlap warning zones on global stage (works in both Grid and Top-Left px mode!)
  renderOverlapZones(canvas, null, overlapData.pairs);

  // Re-apply selection & show selected element's own saved placement grid
  if (App.selected && App.selected !== '__body__') {
    const w = canvas.querySelector('[data-uid="' + App.selected + '"]');
    if (w) w.classList.add('selected');
  }
  renderSelectedElementGridOverlay();
  reapplyHighlights();
  fitStageTo16x9();
}

/* ── Show the selected element's own saved grid (amber overlay) when tapped ── */
function renderSelectedElementGridOverlay() {
  document.querySelectorAll('.selected-el-grid-overlay, .selected-el-grid-badge').forEach(el => el.remove());
  if (!App.selected || App.selected === '__body__') return;
  const d = findEl(App.selected);
  if (!d) return;
  const pl = ensureElPlacement(d);

  // Only show the extra amber reference grid when the element has its own custom/saved grid
  // (e.g. pinned from an older 16×9 grid or manually set to its own C×R grid)
  if (pl.mode !== 'grid' || !pl.useCustomGrid) return;

  const scopeDom = d.parentUid
    ? document.querySelector('.el-wrapper[data-uid="' + d.parentUid + '"] > .el-content > .canvas-rendered-el')
    : document.getElementById('canvas');
  if (!scopeDom) return;

  const savedGrid = {
    cols: pl.cols,
    rows: pl.rows,
    gap: 0,
    colTracks: Array.isArray(pl.savedColTracks) && pl.savedColTracks.length === pl.cols ? pl.savedColTracks : null,
    rowTracks: Array.isArray(pl.savedRowTracks) && pl.savedRowTracks.length === pl.rows ? pl.savedRowTracks : null,
  };

  const ov = createGridOverlay(savedGrid, false);
  ov.classList.add('selected-el-grid-overlay');
  if (scopeDom.style.padding) ov.style.padding = scopeDom.style.padding;
  scopeDom.appendChild(ov);

  // Floating pill showing which saved grid is displayed
  const badge = document.createElement('div');
  badge.className = 'selected-el-grid-badge';
  badge.textContent = '⊞ ' + elShortLabel(d) + ' saved grid: ' + pl.cols + '×' + pl.rows
    + ' · pos (' + pl.col + ', ' + pl.row + ')'
    + ((pl.colSpan > 1 || pl.rowSpan > 1) ? (' span ' + pl.colSpan + '×' + pl.rowSpan) : '');
  scopeDom.appendChild(badge);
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
  renderSelectedElementGridOverlay();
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

/* ── Canvas right-click on empty Global area ── */
const canvasEl = document.getElementById('canvas');
canvasEl.addEventListener('contextmenu', e => {
  e.preventDefault();
  if (e.target.closest('.el-wrapper')) return;
  const rect = canvasEl.getBoundingClientRect();
  const pxX = Math.max(0, Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * STAGE_W));
  const pxY = Math.max(0, Math.round(((e.clientY - rect.top) / Math.max(1, rect.height)) * STAGE_H));
  const cell = App.body.grid.enabled ? pointToGridCell(e.clientX, e.clientY, canvasEl, App.body.grid) : { col: 1, row: 1 };
  openCanvasContextMenu(e.clientX, e.clientY, null, cell.col, cell.row, pxX, pxY);
});

/* ── Canvas drop from palette (root-level Global) ── */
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
    const x = Math.max(0, Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * STAGE_W));
    const y = Math.max(0, Math.round(((e.clientY - rect.top) / Math.max(1, rect.height)) * STAGE_H));
    const useGrid = !!App.body.grid.enabled;
    const cell = useGrid ? pointToGridCell(e.clientX, e.clientY, canvasEl, App.body.grid) : { col: 1, row: 1 };
    const desc = createElDescriptor(item, x, y, null, useGrid ? { col: cell.col, row: cell.row } : undefined);
    const hits = useGrid ? checkCandidateOverlaps(null, desc.gridPos, desc.uid) : [];
    App.elements.push(desc);
    pushHistory();
    saveToStorage();
    refreshCanvas();
    refreshLayers();
    selectElement(desc.uid);
    if (hits.length) {
      toast('⚠ Added <' + item.tag + '> — overlaps ' + hits.map(elShortLabel).join(', '), 'warn');
    } else if (useGrid) {
      toast('Added <' + item.tag + '> at C' + desc.gridPos.col + ':R' + desc.gridPos.row, 'success');
    } else {
      toast('Added <' + item.tag + '> (' + formatPxOffset(x, y) + ')', 'success');
    }
  } catch (ex) { console.error('Canvas drop error:', ex); }
});

/* ── Keep 16:9 stage fitted when window/panels resize ── */
window.addEventListener('resize', fitStageTo16x9);
if (typeof ResizeObserver !== 'undefined') {
  const _scroll = document.getElementById('canvas-scroll');
  if (_scroll) new ResizeObserver(() => fitStageTo16x9()).observe(_scroll);
}
