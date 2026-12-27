/* ============================================================
   panels.js — Palette, Layers, Properties, Toolbar buttons
   ============================================================ */

/* ═══════════════ PALETTE ═══════════════ */
function buildPalette() {
  const list = document.getElementById('palette-list');
  list.innerHTML = '';
  PALETTE.forEach(cat => {
    const sec = document.createElement('div');
    sec.className = 'palette-category';
    const hdr = document.createElement('div');
    hdr.className = 'palette-cat-header';
    hdr.innerHTML = '<span class="arrow">▼</span> ' + cat.icon + ' ' + cat.cat;
    sec.appendChild(hdr);
    const items = document.createElement('div');
    items.className = 'palette-items';
    cat.items.forEach(it => {
      const d = document.createElement('div');
      d.className = 'palette-item';
      d.draggable = true;
      d.innerHTML = '<span class="pi-icon">' + cat.icon + '</span><span class="pi-tag">&lt;' + it.tag + '&gt;</span>';
      d.addEventListener('dragstart', e => {
        e.dataTransfer.setData('text/plain', JSON.stringify(it));
        const ghost = document.getElementById('drag-ghost');
        ghost.textContent = '<' + it.tag + '>';
        ghost.style.display = 'block';
        e.dataTransfer.setDragImage(ghost, 0, 0);
        setTimeout(() => ghost.style.display = 'none', 0);
      });
      // double-click to add into selected container (or Global stage)
      d.addEventListener('dblclick', () => {
        let targetParent = null;
        if (App.selected && App.selected !== '__body__') {
          const sel = findEl(App.selected);
          if (sel && canBeGridContainer(sel.tag)) {
            targetParent = sel.uid;
          }
        }
        const g = getGridForParent(targetParent);
        const useGrid = !!(g && g.enabled);
        const count = childrenOf(targetParent).length;
        const startX = 40 + (count % 8) * 30;
        const startY = 40 + (count % 8) * 30;
        const desc = createElDescriptor(it, startX, startY, targetParent);
        const hits = useGrid ? checkCandidateOverlaps(targetParent, desc.gridPos, desc.uid) : [];
        App.elements.push(desc);
        pushHistory(); saveToStorage();
        refreshCanvas();
        refreshLayers();
        selectElement(desc.uid);
        const scopeName = targetParent ? '<' + findEl(targetParent).tag + '>' : 'Global';
        if (hits.length) {
          toast('⚠ Added <' + it.tag + '> — overlaps ' + hits.map(elShortLabel).join(', '), 'warn');
        } else if (useGrid) {
          toast('Added <' + it.tag + '> in ' + scopeName + ' C' + desc.gridPos.col + ':R' + desc.gridPos.row, 'success');
        } else {
          toast('Added <' + it.tag + '> in ' + scopeName + ' (' + formatPxOffset(startX, startY) + ')', 'success');
        }
      });
      items.appendChild(d);
    });
    sec.appendChild(items);
    // collapse toggle
    hdr.addEventListener('click', () => {
      hdr.classList.toggle('collapsed');
      items.classList.toggle('hidden');
    });
    list.appendChild(sec);
  });
}

/* palette search */
document.getElementById('palette-search').addEventListener('input', e => {
  const q = e.target.value.toLowerCase();
  document.querySelectorAll('.palette-category').forEach(cat => {
    let anyVisible = false;
    cat.querySelectorAll('.palette-item').forEach(pi => {
      const show = pi.textContent.toLowerCase().includes(q);
      pi.style.display = show ? '' : 'none';
      if (show) anyVisible = true;
    });
    cat.style.display = anyVisible ? '' : 'none';
  });
});

/* ═══════════════ TABS ═══════════════ */
document.querySelectorAll('.panel-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.panel-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.panel-pane').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('pane-' + tab.dataset.pane).classList.add('active');
  });
});

/* ═══════════════ LAYERS ═══════════════ */
function refreshLayers() {
  const container = document.getElementById('layers-container');
  container.innerHTML = '';
  const overlapData = typeof detectOverlaps === 'function' ? detectOverlaps() : { byUid: new Map(), pairs: [] };

  // Body node (always shown)
  const g = App.body.grid || { cols: 16, rows: 9, enabled: true };
  const bodyNode = document.createElement('div');
  bodyNode.className = 'layer-node layer-body-node' + (App.selected === '__body__' ? ' selected' : '');
  bodyNode.dataset.uid = '__body__';
  bodyNode.style.paddingLeft = '8px';
  bodyNode.innerHTML = '<span class="layer-toggle">▼</span>' +
    '<span class="layer-tag">&lt;body&gt;</span>' +
    '<span class="layer-id-label" style="color:var(--orange)">16:9</span>' +
    (g.enabled ? '<span class="layer-grid-badge">' + g.cols + '×' + g.rows + '</span>' : '');
  bodyNode.addEventListener('click', () => selectElement('__body__'));
  // body is drop target for reparenting to root
  bodyNode.addEventListener('dragover', e => { e.preventDefault(); bodyNode.classList.add('drop-target'); });
  bodyNode.addEventListener('dragleave', () => bodyNode.classList.remove('drop-target'));
  bodyNode.addEventListener('drop', e => {
    e.preventDefault(); bodyNode.classList.remove('drop-target');
    const dragUid = e.dataTransfer.getData('application/layer-uid');
    if (!dragUid) return;
    setElGridScope(dragUid, null);
  });
  container.appendChild(bodyNode);

  if (App.elements.length === 0) {
    container.innerHTML += '<p class="layer-empty">No elements yet.<br/>Right-click canvas or add from Elements tab.</p>';
    return;
  }

  function renderNode(uid, depth) {
    const desc = findEl(uid);
    if (!desc) return;
    const isOverlap = overlapData.byUid.has(uid);
    const hasOwnGrid = desc.grid && desc.grid.enabled && canBeGridContainer(desc.tag);
    const node = document.createElement('div');
    node.className = 'layer-node'
      + (App.selected === uid ? ' selected' : '')
      + (isOverlap ? ' overlap-lit' : '');
    node.dataset.uid = uid;
    node.draggable = true;
    node.style.paddingLeft = (8 + (depth + 1) * 14) + 'px';
    const kids = childrenOf(uid);
    let toggleHtml = '<span class="layer-toggle">' + (kids.length ? '▼' : '·') + '</span>';
    const idLabel = desc.elId ? '#' + desc.elId : (desc.elClass ? '.' + desc.elClass.split(' ')[0] : '');
    const plBadge = typeof placementShortBadge === 'function' ? placementShortBadge(desc) : '';
    const gridBadge = hasOwnGrid ? '<span class="layer-grid-badge">' + desc.grid.cols + '×' + desc.grid.rows + '</span>' : '';
    const warnBadge = isOverlap ? '<span class="layer-warn-badge" title="Overlaps sibling element">⚠</span>' : '';
    node.title = typeof describePlacement === 'function' ? describePlacement(desc) : '';
    node.innerHTML = toggleHtml +
      '<span class="layer-tag">&lt;' + desc.tag + '&gt;</span>' +
      '<span class="layer-id-label">' + escapeAttr(idLabel || plBadge) + '</span>' +
      gridBadge + warnBadge +
      '<span class="layer-actions">' +
        '<button class="layer-act-btn" data-act="dup" title="Duplicate">⧉</button>' +
        '<button class="layer-act-btn" data-act="del" title="Delete">✕</button>' +
      '</span>';
    node.addEventListener('click', e => {
      if (e.target.dataset.act === 'del') {
        removeEl(uid); pushHistory(); saveToStorage(); refreshCanvas(); refreshLayers(); refreshProps(); return;
      }
      if (e.target.dataset.act === 'dup') {
        const newUid = duplicateEl(uid); pushHistory(); saveToStorage(); refreshCanvas(); refreshLayers(); selectElement(newUid); toast('Duplicated'); return;
      }
      selectElement(uid);
    });
    // right-click on layer opens element context menu
    node.addEventListener('contextmenu', e => {
      e.preventDefault();
      e.stopPropagation();
      openElementContextMenu(e.clientX, e.clientY, uid);
    });
    // layer drag start
    node.addEventListener('dragstart', e => {
      e.stopPropagation();
      e.dataTransfer.setData('application/layer-uid', uid);
      e.dataTransfer.effectAllowed = 'move';
    });
    // layer drop target (reparent into this element's grid)
    node.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); node.classList.add('drop-target'); });
    node.addEventListener('dragleave', () => node.classList.remove('drop-target'));
    node.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation(); node.classList.remove('drop-target');
      const dragUid = e.dataTransfer.getData('application/layer-uid');
      if (!dragUid || dragUid === uid) return;
      if (descendants(dragUid, 999).includes(uid)) { toast('Cannot move into own child', 'warn'); return; }
      setElGridScope(dragUid, uid);
      toast('Moved into <' + desc.tag + '>', 'success');
    });
    container.appendChild(node);
    kids.forEach(ch => renderNode(ch.uid, depth + 1));
  }
  App.elements.filter(e => !e.parentUid).forEach(e => renderNode(e.uid, 0));
}

/* ═══════════════ PROPERTIES ═══════════════ */
function refreshProps() {
  const empty = document.getElementById('props-empty');
  const content = document.getElementById('props-content');
  const badge = document.getElementById('props-tag-badge');
  const bodySection = document.getElementById('body-props-section');
  const elSections = document.querySelectorAll('.prop-section.el-only');

  if (!App.selected) {
    empty.style.display = '';
    content.style.display = 'none';
    badge.style.display = 'none';
    return;
  }

  // Body selected
  if (App.selected === '__body__') {
    empty.style.display = 'none';
    content.style.display = '';
    badge.style.display = '';
    badge.textContent = '<body>';
    elSections.forEach(s => s.style.display = 'none');
    if (bodySection) {
      ensureGridObjects();
      bodySection.style.display = '';
      document.getElementById('body-bg-color').value = App.body.bg || '#0a0c12';
      document.getElementById('body-bg-text').value = App.body.bg || '';
      document.getElementById('body-color').value = App.body.color || '#e8eaf6';
      document.getElementById('body-color-text').value = App.body.color || '';
      document.getElementById('body-font-family').value = App.body.fontFamily || '';
      document.getElementById('body-padding').value = App.body.padding || '';
      document.getElementById('body-grid-enabled').checked = !!App.body.grid.enabled;
      const gOpts = document.getElementById('global-grid-opts');
      if (gOpts) gOpts.style.display = App.body.grid.enabled ? '' : 'none';
      document.getElementById('body-grid-show').checked = !!App.body.grid.showGrid;
      document.getElementById('body-grid-cols').value = App.body.grid.cols;
      document.getElementById('body-grid-rows').value = App.body.grid.rows;
      document.getElementById('body-grid-gap').value = App.body.grid.gap;
    }
    return;
  }

  // Normal element selected
  if (bodySection) bodySection.style.display = 'none';
  elSections.forEach(s => s.style.display = '');

  empty.style.display = 'none';
  content.style.display = '';
  const d = findEl(App.selected);
  if (!d) return;
  badge.style.display = '';
  badge.textContent = '<' + d.tag + '>';

  // ── Element Self-Placement Summary & Controls ──
  const pl = ensureElPlacement(d);
  const isLocal = d.parentUid !== null;
  const pGrid = getGridForParent(d.parentUid);
  const effGrid = getElementEffectiveGrid(d);

  // Plain-English summary card
  const sumEl = document.getElementById('prop-placement-summary');
  if (sumEl) sumEl.textContent = describePlacement(d);

  // Scope segmented buttons & parent dropdown
  const bGlobal = document.getElementById('btn-scope-global');
  const bLocal = document.getElementById('btn-scope-local');
  const rowScope = document.getElementById('row-grid-scope');
  if (bGlobal) bGlobal.classList.toggle('active', !isLocal);
  if (bLocal) bLocal.classList.toggle('active', isLocal);
  if (rowScope) rowScope.style.display = isLocal ? '' : 'none';

  const scopeSel = document.getElementById('prop-grid-scope');
  if (scopeSel) {
    scopeSel.innerHTML = '';
    const blocked = new Set([d.uid, ...descendants(d.uid, 999)]);
    let hasContainer = false;
    App.elements.forEach(cand => {
      if (blocked.has(cand.uid) || !canBeGridContainer(cand.tag)) return;
      hasContainer = true;
      const o = document.createElement('option');
      o.value = cand.uid;
      const gTag = cand.grid && cand.grid.enabled ? ' [' + cand.grid.cols + '×' + cand.grid.rows + ']' : '';
      o.textContent = '<' + cand.tag + '>' + (cand.elId ? ' #' + cand.elId : '') + gTag;
      if (cand.uid === d.parentUid) o.selected = true;
      scopeSel.appendChild(o);
    });
    if (!hasContainer) {
      scopeSel.innerHTML = '<option value="">(no container elements yet)</option>';
    }
  }

  // Mode segmented buttons
  const bGridMode = document.getElementById('btn-mode-grid');
  const bPxMode = document.getElementById('btn-mode-px');
  if (bGridMode) bGridMode.classList.toggle('active', pl.mode === 'grid');
  if (bPxMode) bPxMode.classList.toggle('active', pl.mode === 'px');

  const gridControls = document.getElementById('el-grid-pos-controls');
  const pxControls = document.getElementById('el-px-pos-controls');
  if (gridControls) gridControls.style.display = pl.mode === 'grid' ? '' : 'none';
  if (pxControls) pxControls.style.display = pl.mode === 'px' ? '' : 'none';

  if (pl.mode === 'grid') {
    const bParentSrc = document.getElementById('btn-gsrc-parent');
    const bCustomSrc = document.getElementById('btn-gsrc-custom');
    if (bParentSrc) {
      bParentSrc.classList.toggle('active', !pl.useCustomGrid);
      bParentSrc.textContent = 'Parent Grid (' + pGrid.cols + '×' + pGrid.rows + ')';
    }
    if (bCustomSrc) {
      bCustomSrc.classList.toggle('active', !!pl.useCustomGrid);
      bCustomSrc.textContent = 'Own Grid (' + (pl.useCustomGrid ? pl.cols + '×' + pl.rows : 'C×R') + ')';
    }
    const rowCustom = document.getElementById('row-custom-grid-dims');
    if (rowCustom) rowCustom.style.display = pl.useCustomGrid ? '' : 'none';
    const cColsIn = document.getElementById('prop-custom-cols');
    const cRowsIn = document.getElementById('prop-custom-rows');
    if (cColsIn) cColsIn.value = pl.cols;
    if (cRowsIn) cRowsIn.value = pl.rows;

    const colIn = document.getElementById('prop-grid-col');
    const rowIn = document.getElementById('prop-grid-row');
    const csIn = document.getElementById('prop-grid-colspan');
    const rsIn = document.getElementById('prop-grid-rowspan');
    colIn.max = effGrid.cols; rowIn.max = effGrid.rows;
    csIn.max = effGrid.cols; rsIn.max = effGrid.rows;
    colIn.value = pl.col;
    rowIn.value = pl.row;
    csIn.value = pl.colSpan;
    rsIn.value = pl.rowSpan;

    const pctEl = document.getElementById('prop-grid-pct-readout');
    if (pctEl) {
      const nr = getNormalizedRect(d);
      const r1 = v => Math.round(v * 1000) / 10;
      pctEl.textContent = 'Left ' + r1(nr.x1) + '% · Top ' + r1(nr.y1) + '% · W ' + r1(nr.x2 - nr.x1) + '% · H ' + r1(nr.y2 - nr.y1) + '%';
    }
  } else {
    const anchSel = document.getElementById('prop-px-anchor');
    if (anchSel) {
      const parentName = isLocal ? elShortLabel(findEl(d.parentUid)) : 'Global (1920×1080)';
      anchSel.innerHTML = '<option value="">' + escapeAttr(parentName) + ' top-left</option>';
      getValidAnchorElements(d).forEach(cand => {
        const o = document.createElement('option');
        o.value = cand.uid;
        o.textContent = elShortLabel(cand) + ' top-left';
        if (pl.anchorUid === cand.uid) o.selected = true;
        anchSel.appendChild(o);
      });
    }
    const xDir = document.getElementById('prop-px-x-dir');
    const yDir = document.getElementById('prop-px-y-dir');
    const pxX = document.getElementById('prop-px-x');
    const pxY = document.getElementById('prop-px-y');
    const pxW = document.getElementById('prop-px-w');
    const pxH = document.getElementById('prop-px-h');
    if (xDir) xDir.value = (pl.offsetX || 0) < 0 ? '-1' : '1';
    if (yDir) yDir.value = (pl.offsetY || 0) < 0 ? '-1' : '1';
    if (pxX) pxX.value = Math.abs(Math.round(pl.offsetX || 0));
    if (pxY) pxY.value = Math.abs(Math.round(pl.offsetY || 0));
    if (pxW) pxW.value = d.w || 120;
    if (pxH) pxH.value = d.h || 40;
  }

  // Hide legacy size hint section when in px mode (already shown above)
  const legSize = document.getElementById('legacy-size-section');
  if (legSize) legSize.style.display = pl.mode === 'px' ? 'none' : '';
  // Overlap banner for selected element
  const ovBanner = document.getElementById('prop-overlap-banner');
  const ovText = document.getElementById('prop-overlap-text');
  if (ovBanner && ovText) {
    const ovData = detectOverlaps();
    const hits = ovData.byUid.get(d.uid) || [];
    if (hits.length) {
      ovBanner.style.display = 'flex';
      ovText.textContent = '⚠ Overlaps with ' + hits.map(id => elShortLabel(findEl(id))).join(', ');
    } else {
      ovBanner.style.display = 'none';
    }
  }
  // Own Inner Grid (for container elements)
  const ownWrap = document.getElementById('el-own-grid-wrap');
  if (ownWrap) {
    const allowed = canBeGridContainer(d.tag);
    ownWrap.style.display = allowed ? '' : 'none';
    if (allowed) {
      if (!d.grid) d.grid = { enabled: false, cols: 4, rows: 4, gap: 4, showGrid: true };
      document.getElementById('prop-own-grid-enabled').checked = !!d.grid.enabled;
      document.getElementById('prop-own-grid-show').checked = !!d.grid.showGrid;
      document.getElementById('prop-own-grid-cols').value = d.grid.cols;
      document.getElementById('prop-own-grid-rows').value = d.grid.rows;
      document.getElementById('prop-own-grid-gap').value = d.grid.gap;
      document.getElementById('el-own-grid-opts').style.display = d.grid.enabled ? '' : 'none';
    }
  }

  // tag select
  const tagSel = document.getElementById('prop-tag');
  tagSel.innerHTML = '';
  ALL_TAGS.forEach(t => {
    const o = document.createElement('option');
    o.value = t; o.textContent = '<' + t + '>';
    if (t === d.tag) o.selected = true;
    tagSel.appendChild(o);
  });

  document.getElementById('prop-id').value = d.elId;
  document.getElementById('prop-class').value = d.elClass;

  // parent select
  const parentSel = document.getElementById('prop-parent');
  parentSel.innerHTML = '<option value="">(root / canvas)</option>';
  App.elements.forEach(el => {
    if (el.uid === d.uid) return;
    // skip descendants of this element
    if (descendants(d.uid, 999).includes(el.uid)) return;
    const o = document.createElement('option');
    o.value = el.uid;
    o.textContent = '<' + el.tag + '>' + (el.elId ? ' #' + el.elId : '') + ' [' + el.uid + ']';
    if (el.uid === d.parentUid) o.selected = true;
    parentSel.appendChild(o);
  });

  document.getElementById('prop-text').value = d.text;

  // conditional rows
  const hasSrc = ['img','video','audio','iframe','source'].includes(d.tag);
  const hasHref = ['a'].includes(d.tag);
  const hasAlt = ['img'].includes(d.tag);
  const hasPlaceholder = ['input','textarea'].includes(d.tag);
  const hasType = ['input','button'].includes(d.tag);
  document.getElementById('row-src').style.display = hasSrc ? '' : 'none';
  document.getElementById('row-href').style.display = hasHref ? '' : 'none';
  document.getElementById('row-alt').style.display = hasAlt ? '' : 'none';
  document.getElementById('row-placeholder').style.display = hasPlaceholder ? '' : 'none';
  document.getElementById('row-type').style.display = hasType ? '' : 'none';

  if (hasSrc) document.getElementById('prop-src').value = d.src;
  if (hasHref) document.getElementById('prop-href').value = d.href;
  if (hasAlt) document.getElementById('prop-alt').value = d.alt;
  if (hasPlaceholder) document.getElementById('prop-placeholder').value = d.placeholder;
  if (hasType) document.getElementById('prop-type').value = d.inputType;

  // colors
  document.getElementById('prop-color').value = d.color || '#e8eaf6';
  document.getElementById('prop-color-text').value = d.color || '';
  document.getElementById('prop-bg-color').value = d.bg || '#1a1d27';
  document.getElementById('prop-bg-text').value = d.bg || '';
  document.getElementById('prop-border-color').value = d.borderColor || '#363c58';
  document.getElementById('prop-border-text').value = d.borderColor || '';

  // size & pos
  document.getElementById('prop-width').value = d.w;
  document.getElementById('prop-height').value = d.h;
  document.getElementById('prop-left').value = d.x;
  document.getElementById('prop-top').value = d.y;
  document.getElementById('row-position').style.display = d.parentUid ? 'none' : '';

  // typography
  document.getElementById('prop-font-family').value = d.fontFamily || '';
  document.getElementById('prop-font-size').value = d.fontSize || '';
  document.getElementById('prop-font-weight').value = d.fontWeight || '';

  // border & spacing
  document.getElementById('prop-border-width').value = d.borderWidth || '';
  document.getElementById('prop-border-radius').value = d.borderRadius || '';
  document.getElementById('prop-padding').value = d.padding || '';
  document.getElementById('prop-margin').value = d.margin || '';
  document.getElementById('prop-border-style').value = d.borderStyle || '';

  // layout
  var el = document.getElementById('prop-display'); if(el) el.value = d.display || '';
  el = document.getElementById('prop-flex-direction'); if(el) el.value = d.flexDirection || '';
  el = document.getElementById('prop-justify-content'); if(el) el.value = d.justifyContent || '';
  el = document.getElementById('prop-align-items'); if(el) el.value = d.alignItems || '';
  el = document.getElementById('prop-flex-wrap'); if(el) el.value = d.flexWrap || '';
  el = document.getElementById('prop-gap'); if(el) el.value = d.gap || '';

  // advanced
  el = document.getElementById('prop-overflow'); if(el) el.value = d.overflow || '';
  el = document.getElementById('prop-opacity'); if(el) el.value = d.opacity !== undefined ? d.opacity : '';
  el = document.getElementById('prop-zindex'); if(el) el.value = d.zIndex || '';
  el = document.getElementById('prop-cursor'); if(el) el.value = d.cursor || '';
  el = document.getElementById('prop-position'); if(el) el.value = d.position || '';

  // custom attrs (escaped to prevent XSS)
  var attrList = document.getElementById('custom-attrs-list');
  if (attrList) {
    attrList.innerHTML = '';
    if (d.customAttrs) {
      Object.entries(d.customAttrs).forEach(([k, v]) => {
        var row = document.createElement('div');
        row.className = 'prop-row custom-attr-row';
        row.innerHTML = '<input class="prop-input ca-key" value="' + escapeAttr(k) + '" style="flex:1" />' +
          '<input class="prop-input ca-val" value="' + escapeAttr(v||'') + '" style="flex:1" />' +
          '<button class="layer-act-btn ca-del" title="Remove">✕</button>';
        attrList.appendChild(row);
      });
    }
  }
}

function syncPropsPosition() {
  if (!App.selected || App.selected === '__body__') return;
  const d = findEl(App.selected);
  if (!d) return;
  const pl = ensureElPlacement(d);
  const xDir = document.getElementById('prop-px-x-dir');
  const yDir = document.getElementById('prop-px-y-dir');
  const pxX = document.getElementById('prop-px-x');
  const pxY = document.getElementById('prop-px-y');
  if (xDir) xDir.value = (pl.offsetX || 0) < 0 ? '-1' : '1';
  if (yDir) yDir.value = (pl.offsetY || 0) < 0 ? '-1' : '1';
  if (pxX) pxX.value = Math.abs(Math.round(pl.offsetX || 0));
  if (pxY) pxY.value = Math.abs(Math.round(pl.offsetY || 0));
  const l = document.getElementById('prop-left');
  const t = document.getElementById('prop-top');
  if (l) l.value = d.x;
  if (t) t.value = d.y;
  const sumEl = document.getElementById('prop-placement-summary');
  if (sumEl) sumEl.textContent = describePlacement(d);
}
function syncPropsSize() {
  if (!App.selected || App.selected === '__body__') return;
  const d = findEl(App.selected);
  if (!d) return;
  const wEl = document.getElementById('prop-width');
  const hEl = document.getElementById('prop-height');
  if (wEl) wEl.value = d.w;
  if (hEl) hEl.value = d.h;
  const pxW = document.getElementById('prop-px-w');
  const pxH = document.getElementById('prop-px-h');
  if (pxW) pxW.value = d.w;
  if (pxH) pxH.value = d.h;
  const sumEl = document.getElementById('prop-placement-summary');
  if (sumEl) sumEl.textContent = describePlacement(d);
}

/* ── Bind all prop inputs ── */
function bindProps() {
  function onChange(id, fn) {
    const el = document.getElementById(id);
    if (!el) return;
    let debounceTimer;
    el.addEventListener('input', () => {
      if (!App.selected || App.selected === '__body__') return;
      fn(findEl(App.selected), el.value);
      refreshCanvas(); // live preview
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        pushHistory(); saveToStorage(); refreshLayers();
      }, 500);
    });
  }
  function onSelect(id, fn) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => {
      if (!App.selected || App.selected === '__body__') return;
      fn(findEl(App.selected), el.value);
      pushHistory(); saveToStorage();
      refreshCanvas();
    });
  }

  // Tag change — use 'change' event and validate nesting
  onSelect('prop-tag', (d, v) => {
    d.tag = v;
    const parent = findEl(d.parentUid);
    if (parent) {
      const rules = {
        'tr': ['table','thead','tbody','tfoot'],
        'td': ['tr'], 'th': ['tr'],
        'li': ['ul','ol'],
        'option': ['select','optgroup'],
        'thead': ['table'], 'tbody': ['table'], 'tfoot': ['table'],
      };
      if (rules[v] && !rules[v].includes(parent.tag)) {
        toast('⚠️ <' + v + '> may not belong inside <' + parent.tag + '>', 'warn');
      }
    }
    refreshLayers();
  });
  onChange('prop-id', (d, v) => { d.elId = v; });
  onChange('prop-class', (d, v) => { d.elClass = v; });

  // Live text update: mutate text in-place without rebuilding entire canvas (keeps IME/focus/spaces smooth)
  (function bindTextLive() {
    const el = document.getElementById('prop-text');
    if (!el) return;
    let debounceTimer;
    el.addEventListener('input', () => {
      if (!App.selected || App.selected === '__body__') return;
      const d = findEl(App.selected);
      if (!d) return;
      d.text = el.value;
      const inner = document.querySelector('.el-wrapper[data-uid="' + d.uid + '"] > .el-content > .canvas-rendered-el');
      const hasChildren = childrenOf(d.uid).length > 0;
      const hasInnerGrid = !!(d.grid && d.grid.enabled && canBeGridContainer(d.tag));
      const isVoid = ['img','input','br','hr','progress','meter'].includes(d.tag);
      if (inner && !isVoid && !hasChildren && !hasInnerGrid) {
        inner.textContent = d.text;
        inner.style.whiteSpace = (d.text && /\s{2,}|^\s|\s$|\n/.test(d.text)) ? 'pre-wrap' : '';
      } else {
        refreshCanvas();
      }
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        pushHistory(); saveToStorage(); refreshLayers();
      }, 500);
    });
  })();
  onChange('prop-src', (d, v) => { d.src = v; });
  onChange('prop-href', (d, v) => { d.href = v; });
  onChange('prop-alt', (d, v) => { d.alt = v; });
  onChange('prop-placeholder', (d, v) => { d.placeholder = v; });

  onSelect('prop-type', (d, v) => { d.inputType = v; });

  // parent reparent
  document.getElementById('prop-parent').addEventListener('change', () => {
    if (!App.selected || App.selected === '__body__') return;
    const d = findEl(App.selected);
    const newParent = document.getElementById('prop-parent').value || null;
    d.parentUid = newParent;
    if (!newParent) { d.x = 60; d.y = 60; }
    pushHistory(); saveToStorage();
    refreshCanvas(); refreshLayers(); refreshProps();
  });

  // colors
  function colorBind(pickId, textId, prop, isBody) {
    const pick = document.getElementById(pickId);
    const text = document.getElementById(textId);
    if (!pick || !text) return;
    pick.addEventListener('input', () => {
      if (!App.selected) return;
      if (isBody) { App.body[prop] = pick.value; } else { findEl(App.selected)[prop] = pick.value; }
      text.value = pick.value;
      pushHistory(); saveToStorage(); refreshCanvas();
    });
    text.addEventListener('input', () => {
      if (!App.selected) return;
      if (isBody) { App.body[prop] = text.value; } else { findEl(App.selected)[prop] = text.value; }
      try { pick.value = text.value; } catch(e) {}
      pushHistory(); saveToStorage(); refreshCanvas();
    });
  }
  colorBind('prop-color', 'prop-color-text', 'color', false);
  colorBind('prop-bg-color', 'prop-bg-text', 'bg', false);
  colorBind('prop-border-color', 'prop-border-text', 'borderColor', false);
  // body colors
  colorBind('body-bg-color', 'body-bg-text', 'bg', true);
  colorBind('body-color', 'body-color-text', 'color', true);

  // body font family
  var bodyFF = document.getElementById('body-font-family');
  if (bodyFF) bodyFF.addEventListener('change', () => {
    App.body.fontFamily = bodyFF.value;
    pushHistory(); saveToStorage(); refreshCanvas();
  });
  // body padding
  var bodyPad = document.getElementById('body-padding');
  if (bodyPad) bodyPad.addEventListener('input', () => {
    App.body.padding = bodyPad.value;
    pushHistory(); saveToStorage(); refreshCanvas();
  });

  // ── Global Grid bindings (Body panel + Canvas bar) ──
  function applyGlobalGridChange() {
    ensureGridObjects();
    clampChildrenToGrid(null, App.body.grid);
    pushHistory(); saveToStorage();
    refreshCanvas(); refreshLayers();
    if (App.selected === '__body__') refreshProps();
  }
  const bge = document.getElementById('body-grid-enabled');
  if (bge) bge.addEventListener('change', () => {
    if (App.body.grid.enabled && !bge.checked) {
      pinChildrenToCurrentGrid(null, App.body.grid);
    }
    App.body.grid.enabled = bge.checked;
    applyGlobalGridChange();
  });
  const bgs = document.getElementById('body-grid-show');
  if (bgs) bgs.addEventListener('change', () => { App.body.grid.showGrid = bgs.checked; saveToStorage(); refreshCanvas(); });
  const bgc = document.getElementById('body-grid-cols');
  if (bgc) bgc.addEventListener('change', () => { setGridDimensions(App.body.grid, bgc.value, App.body.grid.rows, null, true); applyGlobalGridChange(); });
  const bgr = document.getElementById('body-grid-rows');
  if (bgr) bgr.addEventListener('change', () => { setGridDimensions(App.body.grid, App.body.grid.cols, bgr.value, null, true); applyGlobalGridChange(); });
  const bgg = document.getElementById('body-grid-gap');
  if (bgg) bgg.addEventListener('change', () => { App.body.grid.gap = clampInt(bgg.value, 0, 48, 4); applyGlobalGridChange(); });

  document.querySelectorAll('[data-global-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [c, r] = btn.dataset.globalPreset.split(',').map(Number);
      App.body.grid.enabled = true;
      setGridDimensions(App.body.grid, c, r, null, false);
      applyGlobalGridChange();
      toast('Global Grid → ' + c + '×' + r, 'success');
    });
  });

  // Call Grid modal buttons (canvas bar, ruler corner, body panel, element panel)
  const callGridBtn = document.getElementById('btn-call-grid');
  if (callGridBtn) callGridBtn.addEventListener('click', () => {
    const scope = (App.selected && App.selected !== '__body__' && canBeGridContainer(findEl(App.selected)?.tag))
      ? App.selected
      : null;
    openCallGridModal(scope, null);
  });
  const rulerCorner = document.getElementById('ruler-corner');
  if (rulerCorner) rulerCorner.addEventListener('click', () => openCallGridModal(null, null));
  const bodyCallBtn = document.getElementById('btn-body-call-grid');
  if (bodyCallBtn) bodyCallBtn.addEventListener('click', () => openCallGridModal(null, null));
  const elCallBtn = document.getElementById('btn-el-call-grid');
  if (elCallBtn) elCallBtn.addEventListener('click', () => {
    if (App.selected && App.selected !== '__body__') openCallGridModal(App.selected, null);
  });

  // Canvas bar controls
  const toggleBtn = document.getElementById('btn-toggle-grid-lines');
  if (toggleBtn) toggleBtn.addEventListener('click', () => {
    if (!App.body.grid.enabled) {
      App.body.grid.enabled = true;
      App.body.grid.showGrid = true;
      toast('Global Grid ON (' + App.body.grid.cols + '×' + App.body.grid.rows + ')', 'success');
    } else {
      pinChildrenToCurrentGrid(null, App.body.grid);
      App.body.grid.enabled = false;
      toast('Global Grid OFF (existing elements kept in place)');
    }
    applyGlobalGridChange();
  });
  const barCols = document.getElementById('bar-grid-cols');
  if (barCols) barCols.addEventListener('change', () => {
    setGridDimensions(App.body.grid, barCols.value, App.body.grid.rows, null, true);
    applyGlobalGridChange();
  });
  const barRows = document.getElementById('bar-grid-rows');
  if (barRows) barRows.addEventListener('change', () => {
    setGridDimensions(App.body.grid, App.body.grid.cols, barRows.value, null, true);
    applyGlobalGridChange();
  });
  const barGap = document.getElementById('bar-grid-gap');
  if (barGap) barGap.addEventListener('change', () => {
    App.body.grid.gap = clampInt(barGap.value, 0, 48, 4);
    applyGlobalGridChange();
  });
  const zoomSel = document.getElementById('stage-zoom-select');
  if (zoomSel) zoomSel.addEventListener('change', () => {
    App.stageZoom = zoomSel.value;
    fitStageTo16x9();
  });
  const ovBadge = document.getElementById('overlap-badge');
  if (ovBadge) ovBadge.addEventListener('click', () => jumpToNextOverlap());

  // ── Element Self-Placement bindings (Scope / Mode / Custom C×R / Top-Left px) ──
  const bScopeGlobal = document.getElementById('btn-scope-global');
  if (bScopeGlobal) bScopeGlobal.addEventListener('click', () => {
    if (App.selected && App.selected !== '__body__') setElGridScope(App.selected, null);
  });
  const bScopeLocal = document.getElementById('btn-scope-local');
  if (bScopeLocal) bScopeLocal.addEventListener('click', () => {
    if (!App.selected || App.selected === '__body__') return;
    const d = findEl(App.selected);
    if (d.parentUid) return;
    const blocked = new Set([d.uid, ...descendants(d.uid, 999)]);
    const firstParent = App.elements.find(c => !blocked.has(c.uid) && canBeGridContainer(c.tag));
    if (!firstParent) {
      toast('Add a container (e.g. <div>) first to place inside it', 'warn');
      return;
    }
    setElGridScope(d.uid, firstParent.uid);
  });
  const scopeSel = document.getElementById('prop-grid-scope');
  if (scopeSel) scopeSel.addEventListener('change', () => {
    if (!App.selected || App.selected === '__body__') return;
    if (scopeSel.value) setElGridScope(App.selected, scopeSel.value);
  });

  // Mode toggle: Grid vs Top-Left px
  const bModeGrid = document.getElementById('btn-mode-grid');
  if (bModeGrid) bModeGrid.addEventListener('click', () => {
    if (App.selected && App.selected !== '__body__') setElPlacementMode(App.selected, 'grid');
  });
  const bModePx = document.getElementById('btn-mode-px');
  if (bModePx) bModePx.addEventListener('click', () => {
    if (App.selected && App.selected !== '__body__') setElPlacementMode(App.selected, 'px');
  });

  // Grid source toggle: Parent Grid vs Own Custom C×R Grid
  const bSrcParent = document.getElementById('btn-gsrc-parent');
  if (bSrcParent) bSrcParent.addEventListener('click', () => {
    if (App.selected && App.selected !== '__body__') setElCustomGrid(App.selected, false);
  });
  const bSrcCustom = document.getElementById('btn-gsrc-custom');
  if (bSrcCustom) bSrcCustom.addEventListener('click', () => {
    if (!App.selected || App.selected === '__body__') return;
    const d = findEl(App.selected);
    const pl = ensureElPlacement(d);
    const pGrid = getGridForParent(d.parentUid);
    setElCustomGrid(d.uid, true, pl.cols || pGrid.cols, pl.rows || pGrid.rows);
  });

  // Own custom grid cols / rows inputs
  function bindCustomGridDim(id, key) {
    const inp = document.getElementById(id);
    if (!inp) return;
    inp.addEventListener('change', () => {
      if (!App.selected || App.selected === '__body__') return;
      const d = findEl(App.selected);
      const pl = ensureElPlacement(d);
      pl.useCustomGrid = true;
      clearPinnedSnapshot(pl);
      pl[key] = clampInt(inp.value, 1, 48, pl[key]);
      const clamped = clampGridPos(pl, { cols: pl.cols, rows: pl.rows });
      pl.col = clamped.col; pl.row = clamped.row;
      pl.colSpan = clamped.colSpan; pl.rowSpan = clamped.rowSpan;
      d.gridPos = { ...clamped };
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); refreshProps();
    });
  }
  bindCustomGridDim('prop-custom-cols', 'cols');
  bindCustomGridDim('prop-custom-rows', 'rows');

  function bindGridPosNum(id, key) {
    const inp = document.getElementById(id);
    if (!inp) return;
    inp.addEventListener('change', () => {
      if (!App.selected || App.selected === '__body__') return;
      const d = findEl(App.selected);
      const pl = ensureElPlacement(d);
      const g = getElementEffectiveGrid(d);
      clearPinnedSnapshot(pl);
      pl[key] = clampInt(inp.value, 1, 48, pl[key]);
      const clamped = clampGridPos(pl, g);
      pl.col = clamped.col; pl.row = clamped.row;
      pl.colSpan = clamped.colSpan; pl.rowSpan = clamped.rowSpan;
      d.gridPos = { ...clamped };
      const hits = checkCandidateOverlaps(d.parentUid, d.gridPos, d.uid, g.isCustom ? g : null);
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); refreshProps();
      if (hits.length) toast('⚠ Overlap with ' + hits.map(elShortLabel).join(', '), 'warn');
    });
  }
  bindGridPosNum('prop-grid-col', 'col');
  bindGridPosNum('prop-grid-row', 'row');
  bindGridPosNum('prop-grid-colspan', 'colSpan');
  bindGridPosNum('prop-grid-rowspan', 'rowSpan');

  // Top-left px offset & anchor-element bindings
  const anchSel = document.getElementById('prop-px-anchor');
  if (anchSel) anchSel.addEventListener('change', () => {
    if (!App.selected || App.selected === '__body__') return;
    setElPxAnchor(App.selected, anchSel.value || null);
  });

  function applyPxOffsetFromInputs() {
    if (!App.selected || App.selected === '__body__') return;
    const d = findEl(App.selected);
    const pl = ensureElPlacement(d);
    const xDir = Number(document.getElementById('prop-px-x-dir')?.value) || 1;
    const yDir = Number(document.getElementById('prop-px-y-dir')?.value) || 1;
    const xMag = clampInt(document.getElementById('prop-px-x')?.value, 0, 4000, 0);
    const yMag = clampInt(document.getElementById('prop-px-y')?.value, 0, 4000, 0);
    pl.offsetX = xDir * xMag;
    pl.offsetY = yDir * yMag;
    d.x = pl.offsetX;
    d.y = pl.offsetY;
    pushHistory(); saveToStorage();
    refreshCanvas(); refreshLayers(); refreshProps();
  }
  ['prop-px-x-dir', 'prop-px-y-dir', 'prop-px-x', 'prop-px-y'].forEach(id => {
    const inp = document.getElementById(id);
    if (inp) inp.addEventListener('change', applyPxOffsetFromInputs);
  });

  function bindPxSize(id, key) {
    const inp = document.getElementById(id);
    if (!inp) return;
    inp.addEventListener('change', () => {
      if (!App.selected || App.selected === '__body__') return;
      const d = findEl(App.selected);
      d[key] = clampInt(inp.value, 10, 4000, key === 'w' ? 120 : 40);
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); refreshProps();
    });
  }
  bindPxSize('prop-px-w', 'w');
  bindPxSize('prop-px-h', 'h');

  const autoBtn = document.getElementById('btn-auto-place');
  if (autoBtn) autoBtn.addEventListener('click', () => {
    if (App.selected && App.selected !== '__body__') autoPlaceEl(App.selected);
  });

  // Nudge buttons in right panel
  const nudgeMap = {
    'btn-g-left':   () => moveElByGrid(App.selected, -1, 0),
    'btn-g-up':     () => moveElByGrid(App.selected, 0, -1),
    'btn-g-down':   () => moveElByGrid(App.selected, 0, 1),
    'btn-g-right':  () => moveElByGrid(App.selected, 1, 0),
    'btn-g-wminus': () => resizeElByGrid(App.selected, -1, 0),
    'btn-g-wplus':  () => resizeElByGrid(App.selected, 1, 0),
    'btn-g-hminus': () => resizeElByGrid(App.selected, 0, -1),
    'btn-g-hplus':  () => resizeElByGrid(App.selected, 0, 1),
  };
  Object.entries(nudgeMap).forEach(([id, fn]) => {
    const b = document.getElementById(id);
    if (b) b.addEventListener('click', () => {
      if (App.selected && App.selected !== '__body__') fn();
    });
  });

  // Own inner (elemental) grid bindings
  const ownEn = document.getElementById('prop-own-grid-enabled');
  if (ownEn) ownEn.addEventListener('change', () => {
    if (!App.selected || App.selected === '__body__') return;
    const d = findEl(App.selected);
    if (!d.grid) d.grid = { enabled: false, cols: 4, rows: 4, gap: 4, showGrid: true };
    d.grid.enabled = ownEn.checked;
    if (d.grid.enabled) clampChildrenToGrid(d.uid, d.grid);
    pushHistory(); saveToStorage();
    refreshCanvas(); refreshLayers(); refreshProps();
  });
  const ownShow = document.getElementById('prop-own-grid-show');
  if (ownShow) ownShow.addEventListener('change', () => {
    if (!App.selected || App.selected === '__body__') return;
    const d = findEl(App.selected);
    if (!d.grid) return;
    d.grid.showGrid = ownShow.checked;
    saveToStorage(); refreshCanvas();
  });
  const ownCols = document.getElementById('prop-own-grid-cols');
  if (ownCols) ownCols.addEventListener('change', () => {
    if (!App.selected || App.selected === '__body__') return;
    const d = findEl(App.selected);
    if (!d.grid) return;
    setGridDimensions(d.grid, ownCols.value, d.grid.rows, d.uid, true);
    pushHistory(); saveToStorage(); refreshCanvas(); refreshLayers();
  });
  const ownRows = document.getElementById('prop-own-grid-rows');
  if (ownRows) ownRows.addEventListener('change', () => {
    if (!App.selected || App.selected === '__body__') return;
    const d = findEl(App.selected);
    if (!d.grid) return;
    setGridDimensions(d.grid, d.grid.cols, ownRows.value, d.uid, true);
    pushHistory(); saveToStorage(); refreshCanvas(); refreshLayers();
  });
  const ownGap = document.getElementById('prop-own-grid-gap');
  if (ownGap) ownGap.addEventListener('change', () => {
    if (!App.selected || App.selected === '__body__') return;
    const d = findEl(App.selected);
    if (!d.grid) return;
    d.grid.gap = clampInt(ownGap.value, 0, 48, 4);
    pushHistory(); saveToStorage(); refreshCanvas();
  });
  document.querySelectorAll('[data-el-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!App.selected || App.selected === '__body__') return;
      const d = findEl(App.selected);
      if (!d || !canBeGridContainer(d.tag)) return;
      const [c, r] = btn.dataset.elPreset.split(',').map(Number);
      if (!d.grid) d.grid = { enabled: true, cols: c, rows: r, gap: 4, showGrid: true, colTracks: null, rowTracks: null };
      d.grid.enabled = true;
      d.grid.showGrid = true;
      setGridDimensions(d.grid, c, r, d.uid, false);
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); refreshProps();
      toast('<' + d.tag + '> Grid → ' + c + '×' + r, 'success');
    });
  });

  // size & pos
  function numBind(id, prop) {
    var el = document.getElementById(id);
    if (!el) return;
    let debounceTimer;
    el.addEventListener('input', () => {
      if (!App.selected || App.selected === '__body__') return;
      const d = findEl(App.selected);
      d[prop] = parseInt(el.value) || 0;
      const w = document.querySelector('.el-wrapper[data-uid="' + d.uid + '"]');
      if (w) {
        if (prop === 'w') w.style.width = d.w + 'px';
        if (prop === 'h') w.style.height = d.h + 'px';
        if (prop === 'x') w.style.left = d.x + 'px';
        if (prop === 'y') w.style.top = d.y + 'px';
      }
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        pushHistory(); saveToStorage();
      }, 400);
    });
  }
  numBind('prop-width', 'w');
  numBind('prop-height', 'h');
  numBind('prop-left', 'x');
  numBind('prop-top', 'y');

  // typography
  onChange('prop-font-size', (d, v) => { d.fontSize = parseInt(v) || ''; });
  onSelect('prop-font-family', (d, v) => { d.fontFamily = v; });
  onSelect('prop-font-weight', (d, v) => { d.fontWeight = v; });

  // border & spacing
  onChange('prop-border-width', (d, v) => { d.borderWidth = parseInt(v) || ''; });
  onChange('prop-border-radius', (d, v) => { d.borderRadius = parseInt(v) || ''; });
  onChange('prop-padding', (d, v) => { d.padding = v; });
  onChange('prop-margin', (d, v) => { d.margin = v; });
  onSelect('prop-border-style', (d, v) => { d.borderStyle = v; });

  // layout
  onSelect('prop-display', (d, v) => { d.display = v; });
  onSelect('prop-flex-direction', (d, v) => { d.flexDirection = v; });
  onSelect('prop-justify-content', (d, v) => { d.justifyContent = v; });
  onSelect('prop-align-items', (d, v) => { d.alignItems = v; });
  onSelect('prop-flex-wrap', (d, v) => { d.flexWrap = v; });
  onChange('prop-gap', (d, v) => { d.gap = v; });

  // advanced
  onSelect('prop-overflow', (d, v) => { d.overflow = v; });
  onChange('prop-opacity', (d, v) => { d.opacity = v; });
  onChange('prop-zindex', (d, v) => { d.zIndex = v; });
  onSelect('prop-cursor', (d, v) => { d.cursor = v; });
  onSelect('prop-position', (d, v) => { d.position = v; });

  // custom attrs
  var addBtn = document.getElementById('btn-add-attr');
  if (addBtn) addBtn.addEventListener('click', () => {
    if (!App.selected || App.selected === '__body__') return;
    var d = findEl(App.selected);
    if (!d.customAttrs) d.customAttrs = {};
    var key = 'data-new';
    var i = 1; while (d.customAttrs[key]) { key = 'data-new-' + i++; }
    d.customAttrs[key] = '';
    pushHistory(); saveToStorage(); refreshProps(); refreshCanvas();
  });
  // delegate for custom attr changes/deletes
  var attrList = document.getElementById('custom-attrs-list');
  if (attrList) {
    attrList.addEventListener('click', e => {
      if (!e.target.classList.contains('ca-del')) return;
      if (!App.selected || App.selected === '__body__') return;
      var d = findEl(App.selected);
      var row = e.target.closest('.custom-attr-row');
      var key = row.querySelector('.ca-key').value;
      delete d.customAttrs[key];
      pushHistory(); saveToStorage(); refreshProps(); refreshCanvas();
    });
    attrList.addEventListener('change', e => {
      if (!App.selected || App.selected === '__body__') return;
      var d = findEl(App.selected);
      // rebuild customAttrs from all rows
      d.customAttrs = {};
      attrList.querySelectorAll('.custom-attr-row').forEach(row => {
        var k = row.querySelector('.ca-key').value.trim();
        var v = row.querySelector('.ca-val').value;
        if (k) d.customAttrs[k] = v;
      });
      pushHistory(); saveToStorage(); refreshCanvas();
    });
  }

  // delete
  document.getElementById('btn-delete-el').addEventListener('click', async () => {
    if (!App.selected || App.selected === '__body__') return;
    const d = findEl(App.selected);
    const kids = descendants(d.uid, 999);
    const msg = kids.length ? 'This will also remove ' + kids.length + ' child element(s).' : 'Remove this element?';
    if (await modalConfirm('Delete <' + d.tag + '>', msg)) {
      removeEl(d.uid);
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); refreshProps();
      toast('Deleted', 'warn');
    }
  });
}

/* ═══════════════ TOOLBAR BUTTONS ═══════════════ */
function bindToolbar() {
  document.getElementById('btn-new-page').addEventListener('click', async () => {
    const msg = App.elements.length === 0
      ? 'Canvas is empty. Reset page settings and start fresh?'
      : 'Clear all ' + App.elements.length + ' element(s) and start fresh?';
    if (await modalConfirm('New Page', msg)) {
      App.elements = [];
      App.selected = null;
      App.nextId = 1;
      App.body = {
        bg: '#0a0c12',
        color: '#e8eaf6',
        fontFamily: '',
        fontSize: '',
        padding: '',
        margin: '',
        overflow: '',
        customAttrs: {},
        grid: { enabled: false, cols: 16, rows: 9, gap: 4, showGrid: true, colTracks: null, rowTracks: null },
      };
      pushHistory(); saveToStorage();
      refreshCanvas(); refreshLayers(); refreshProps();
      toast('Canvas cleared');
    }
  });

  document.getElementById('btn-check-path').addEventListener('click', () => {
    App.pathActive = !App.pathActive;
    document.getElementById('btn-check-path').classList.toggle('active', App.pathActive);
    reapplyHighlights();
  });

  document.getElementById('btn-check-child').addEventListener('click', () => {
    App.childActive = !App.childActive;
    document.getElementById('btn-check-child').classList.toggle('active', App.childActive);
    reapplyHighlights();
  });

  document.getElementById('btn-clear-highlight').addEventListener('click', () => {
    App.pathActive = false;
    App.childActive = false;
    document.getElementById('btn-check-path').classList.remove('active');
    document.getElementById('btn-check-child').classList.remove('active');
    reapplyHighlights();
  });

  document.getElementById('max-level-input').addEventListener('input', () => {
    if (App.childActive) reapplyHighlights();
  });

  document.getElementById('btn-export-html').addEventListener('click', () => exportHTML());
  document.getElementById('btn-export-css').addEventListener('click', () => exportCSS());
  document.getElementById('btn-export-js').addEventListener('click', () => exportJS());
  document.getElementById('btn-export-zip').addEventListener('click', () => exportZIP());
}

/* ═══════════════ KEYBOARD SHORTCUTS ═══════════════ */
function bindKeyboard() {
  document.addEventListener('keydown', e => {
    // Don't intercept when typing in inputs or contenteditable elements
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.isContentEditable) return;

    // Delete selected element (with confirmation)
    if (e.key === 'Delete' && App.selected && App.selected !== '__body__') {
      const d = findEl(App.selected);
      if (d) {
        const kids = descendants(d.uid, 999);
        const msg = kids.length
          ? 'This will also remove ' + kids.length + ' child element(s).'
          : 'Remove this element?';
        modalConfirm('Delete <' + d.tag + '>', msg).then(ok => {
          if (!ok) return;
          removeEl(d.uid); pushHistory(); saveToStorage();
          refreshCanvas(); refreshLayers(); refreshProps();
          toast('Deleted', 'warn');
        });
      }
    }
    // Ctrl+Z undo
    if (e.key === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
      e.preventDefault();
      if (undo()) toast('Undo');
    }
    // Ctrl+Y or Ctrl+Shift+Z redo
    if ((e.key === 'y' && (e.ctrlKey || e.metaKey)) || (e.key === 'z' && (e.ctrlKey || e.metaKey) && e.shiftKey)) {
      e.preventDefault();
      if (redo()) toast('Redo');
    }
    // Ctrl+D duplicate
    if (e.key === 'd' && (e.ctrlKey || e.metaKey) && App.selected && App.selected !== '__body__') {
      e.preventDefault();
      const newUid = duplicateEl(App.selected);
      if (newUid) { pushHistory(); saveToStorage(); refreshCanvas(); refreshLayers(); selectElement(newUid); toast('Duplicated'); }
    }
    // Ctrl+V paste
    if (e.key === 'v' && (e.ctrlKey || e.metaKey) && App.clipboard) {
      e.preventDefault();
      let parentUid = null;
      if (App.selected && App.selected !== '__body__') {
        const sel = findEl(App.selected);
        if (sel && sel.grid && sel.grid.enabled && canBeGridContainer(sel.tag)) parentUid = sel.uid;
      }
      const g = getGridForParent(parentUid);
      const free = findFreeSlot(parentUid, Math.min(App.clipboard.gridPos?.colSpan || 2, g.cols), Math.min(App.clipboard.gridPos?.rowSpan || 1, g.rows), 1, 1);
      pasteElementAt(parentUid, free ? free.col : 1, free ? free.row : 1);
    }
    // Arrow keys move selected element (grid cell in Grid mode, 10px in Top-Left px mode!)
    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key) && App.selected && App.selected !== '__body__') {
      const d = findEl(App.selected);
      if (d) {
        e.preventDefault();
        if (e.shiftKey) {
          if (e.key === 'ArrowLeft')  resizeElByGrid(d.uid, -1, 0);
          if (e.key === 'ArrowRight') resizeElByGrid(d.uid, 1, 0);
          if (e.key === 'ArrowUp')    resizeElByGrid(d.uid, 0, -1);
          if (e.key === 'ArrowDown')  resizeElByGrid(d.uid, 0, 1);
        } else {
          if (e.key === 'ArrowLeft')  moveElByGrid(d.uid, -1, 0);
          if (e.key === 'ArrowRight') moveElByGrid(d.uid, 1, 0);
          if (e.key === 'ArrowUp')    moveElByGrid(d.uid, 0, -1);
          if (e.key === 'ArrowDown')  moveElByGrid(d.uid, 0, 1);
        }
      }
    }
  });
}

/* ═══════════════ INIT ═══════════════ */
document.addEventListener('DOMContentLoaded', () => {
  loadFromStorage();
  buildPalette();
  bindProps();
  bindToolbar();
  bindKeyboard();
  pushHistory(); // initial state
  refreshCanvas();
  refreshLayers();
});
