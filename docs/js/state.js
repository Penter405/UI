/* ============================================================
   state.js — App state, helpers, toast, modal
   ============================================================ */
window.App = {
  elements: [],      // array of element descriptors
  nextId: 1,
  selected: null,    // uid of selected element ('__body__' for body)
  pathActive: false,
  childActive: false,
  // body virtual element — stores styles & global grid for <body>
  body: {
    bg: '#0a0c12',
    color: '#e8eaf6',
    fontFamily: '',
    fontSize: '',
    padding: '',
    margin: '',
    overflow: '',
    customAttrs: {},  // key-value pairs
    grid: {
      enabled: false,
      cols: 16,
      rows: 9,
      gap: 4,
      showGrid: true,
      colTracks: null,  // optional array of CSS sizes e.g. ['20%', '60%', '20%']
      rowTracks: null,  // optional array of CSS sizes e.g. ['12%', '76%', '12%']
    },
  },
  // stage viewport zoom ('fit' or numeric scale)
  stageZoom: 'fit',
  // clipboard for copy/paste in context menu
  clipboard: null,
  // undo / redo
  history: [],
  historyIndex: -1,
  maxHistory: 60,
};

/* ── Unique ID generator ── */
function uid() { return 'el-' + (App.nextId++); }

/* ── Find element descriptor by uid ── */
function findEl(uid) { return App.elements.find(e => e.uid === uid); }

/* ── Get children of a parent uid (null = root) ── */
function childrenOf(parentUid) {
  return App.elements.filter(e => e.parentUid === (parentUid || null));
}

/* ── Get all ancestor uids ── */
function ancestors(uid) {
  const res = [];
  let el = findEl(uid);
  while (el && el.parentUid) {
    res.push(el.parentUid);
    el = findEl(el.parentUid);
  }
  return res;
}

/* ── Get all descendants up to maxLevel ── */
function descendants(uid, maxLevel) {
  const res = [];
  function walk(pid, level) {
    if (level > maxLevel) return;
    childrenOf(pid).forEach(ch => {
      res.push(ch.uid);
      walk(ch.uid, level + 1);
    });
  }
  walk(uid, 1);
  return res;
}

/* ── Remove element + all descendants ── */
function removeEl(uid) {
  const toRemove = new Set([uid, ...descendants(uid, 999)]);
  App.elements = App.elements.filter(e => !toRemove.has(e.uid));
  if (App.selected && toRemove.has(App.selected)) App.selected = null;
}

/* ── Duplicate element + all descendants ── */
function duplicateEl(uid) {
  const src = findEl(uid);
  if (!src) return null;
  const uidMap = {};   // old uid -> new uid
  const allUids = [uid, ...descendants(uid, 999)];
  // create uid mappings
  allUids.forEach(u => { uidMap[u] = 'el-' + (App.nextId++); });
  // clone elements
  allUids.forEach(u => {
    const orig = findEl(u);
    const clone = JSON.parse(JSON.stringify(orig));
    clone.uid = uidMap[u];
    clone.parentUid = clone.parentUid ? (uidMap[clone.parentUid] || clone.parentUid) : clone.parentUid;
    // offset root clone slightly / find nearby free grid slot
    if (u === uid) {
      clone.x = (clone.x || 0) + 30;
      clone.y = (clone.y || 0) + 30;
      if (clone.gridPos && typeof getGridForParent === 'function') {
        const g = getGridForParent(clone.parentUid);
        if (g && g.enabled) {
          const free = findFreeSlot(clone.parentUid, clone.gridPos.colSpan, clone.gridPos.rowSpan, clone.gridPos.col, clone.gridPos.row);
          if (free) {
            clone.gridPos.col = free.col;
            clone.gridPos.row = free.row;
          } else {
            clone.gridPos.col = Math.min(g.cols - clone.gridPos.colSpan + 1, clone.gridPos.col + 1);
            clone.gridPos.row = Math.min(g.rows - clone.gridPos.rowSpan + 1, clone.gridPos.row + 1);
          }
        }
      }
    }
    App.elements.push(clone);
  });
  return uidMap[uid];
}

/* ── History (Undo/Redo) ── */
function pushHistory() {
  // trim future states
  App.history = App.history.slice(0, App.historyIndex + 1);
  // snapshot
  const snapshot = {
    elements: JSON.parse(JSON.stringify(App.elements)),
    nextId: App.nextId,
    body: JSON.parse(JSON.stringify(App.body)),
  };
  App.history.push(snapshot);
  if (App.history.length > App.maxHistory) App.history.shift();
  App.historyIndex = App.history.length - 1;
}

function undo() {
  if (App.historyIndex <= 0) return false;
  App.historyIndex--;
  restoreSnapshot(App.history[App.historyIndex]);
  return true;
}

function redo() {
  if (App.historyIndex >= App.history.length - 1) return false;
  App.historyIndex++;
  restoreSnapshot(App.history[App.historyIndex]);
  return true;
}

function restoreSnapshot(snap) {
  App.elements = JSON.parse(JSON.stringify(snap.elements));
  App.nextId = snap.nextId;
  App.body = JSON.parse(JSON.stringify(snap.body));
  // make sure selection is still valid
  if (App.selected && App.selected !== '__body__' && !findEl(App.selected)) {
    App.selected = null;
  }
  refreshCanvas();
  refreshLayers();
  refreshProps();
}

/* ── Toast ── */
function toast(msg, type) {
  const c = document.getElementById('toast-container');
  const t = document.createElement('div');
  t.className = 'toast' + (type ? ' ' + type : '');
  t.textContent = msg;
  c.appendChild(t);
  setTimeout(() => { t.style.animation = 'toastOut .3s ease forwards'; setTimeout(() => t.remove(), 300); }, 2400);
}

/* ── Modal confirm (supports Escape to cancel, Enter to confirm) ── */
function modalConfirm(title, body) {
  return new Promise(resolve => {
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').textContent = body;
    document.getElementById('modal-overlay').classList.add('open');
    const ok = document.getElementById('modal-ok');
    const cancel = document.getElementById('modal-cancel');
    ok.focus();
    function cleanup() {
      document.getElementById('modal-overlay').classList.remove('open');
      ok.removeEventListener('click', onOk);
      cancel.removeEventListener('click', onCancel);
      document.removeEventListener('keydown', onKey);
    }
    function onOk() { cleanup(); resolve(true); }
    function onCancel() { cleanup(); resolve(false); }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
      if (e.key === 'Enter')  { e.preventDefault(); onOk(); }
    }
    ok.addEventListener('click', onOk);
    cancel.addEventListener('click', onCancel);
    document.addEventListener('keydown', onKey);
  });
}

/* ── Default text color for dark background ── */
const DEFAULT_TEXT_COLOR = '#eef0fa';

/* ── Create a new element descriptor from palette item ── */
function createElDescriptor(item, x, y, parentUid, gridPosOverride) {
  let defaultGridPos = { col: 1, row: 1, colSpan: 3, rowSpan: 2 };
  if (typeof computeDefaultGridPos === 'function') {
    defaultGridPos = computeDefaultGridPos(item, parentUid, gridPosOverride);
  } else if (gridPosOverride) {
    defaultGridPos = { ...defaultGridPos, ...gridPosOverride };
  }
  const pGrid = typeof getGridForParent === 'function'
    ? getGridForParent(parentUid)
    : { enabled: false, cols: 16, rows: 9 };
  const useCustom = !!(gridPosOverride && gridPosOverride.useCustomGrid);
  const startInGrid = !!(pGrid && pGrid.enabled) || useCustom;
  const gCols = useCustom ? (gridPosOverride.cols || pGrid.cols) : pGrid.cols;
  const gRows = useCustom ? (gridPosOverride.rows || pGrid.rows) : pGrid.rows;
  return {
    uid: uid(),
    tag: item.tag,
    elId: '',
    elClass: '',
    text: item.text || '',
    src: item.src || '',
    href: item.href || '',
    alt: '',
    placeholder: '',
    inputType: item.inputType || '',
    // position (kept in sync with placement.offsetX / offsetY for px mode)
    x: Math.round(x || 40),
    y: Math.round(y || 40),
    // size (used in px mode or as initial hint)
    w: item.w || 120,
    h: item.h || 40,
    // placement within parent's grid (kept in sync with placement)
    gridPos: defaultGridPos,
    // element's own saved placement setting (Global/Local + grid/px + anchorUid + signed offset)
    placement: {
      mode: startInGrid ? 'grid' : 'px',
      useCustomGrid: useCustom,
      cols: gCols,
      rows: gRows,
      col: defaultGridPos.col,
      row: defaultGridPos.row,
      colSpan: defaultGridPos.colSpan,
      rowSpan: defaultGridPos.rowSpan,
      anchorUid: null,  // null = parent/Global top-left corner, or uid of a sibling element
      offsetX: Math.round(x || 40),
      offsetY: Math.round(y || 40),
    },
    // this element's own inner grid (for container elements)
    grid: {
      enabled: false,
      cols: 4,
      rows: 4,
      gap: 4,
      showGrid: true,
      colTracks: null,
      rowTracks: null,
    },
    // style
    color: item.color || DEFAULT_TEXT_COLOR,
    bg: item.bg || '',
    borderColor: '',
    borderWidth: '',
    borderRadius: '',
    borderStyle: '',
    padding: item.tag === 'div' || item.tag === 'section' ? '8px' : '',
    margin: '',
    fontFamily: item.ff || '',
    fontSize: item.fs || '',
    fontWeight: item.fw || '',
    // layout
    display: '',
    flexDirection: '',
    justifyContent: '',
    alignItems: '',
    flexWrap: '',
    gap: '',
    // advanced
    overflow: '',
    opacity: '',
    zIndex: '',
    cursor: '',
    position: '',
    // custom HTML attributes (key-value pairs)
    customAttrs: {},
    // nesting
    parentUid: parentUid || null,
  };
}

/* ── Download helper ── */
function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime || 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 100);
}

/* ── HTML attribute escaping helper ── */
function escapeAttr(s) {
  return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

/* ── LocalStorage persistence ── */
function saveToStorage() {
  try {
    const data = {
      gridInitVersion: 2,
      elements: App.elements,
      nextId: App.nextId,
      body: App.body,
    };
    localStorage.setItem('ui-builder-state', JSON.stringify(data));
  } catch (e) {
    console.warn('localStorage save failed:', e);
    toast('⚠️ Auto-save failed — storage full. Export your work!', 'warn');
  }
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem('ui-builder-state');
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (data.elements) App.elements = data.elements;
    if (data.nextId) App.nextId = data.nextId;
    if (data.body) {
      App.body = { ...App.body, ...data.body };
      App.body.grid = {
        enabled: false,
        cols: 16,
        rows: 9,
        gap: 4,
        showGrid: true,
        ...(data.body.grid || {}),
      };
    }
    // Migrate legacy auto-saved state that had Global Grid forced ON before v2
    if (data.gridInitVersion !== 2 && App.body.grid.enabled) {
      if (App.elements.length === 0) {
        App.body.grid.enabled = false;
      } else if (typeof pinChildrenToCurrentGrid === 'function') {
        pinChildrenToCurrentGrid(null, App.body.grid);
        App.body.grid.enabled = false;
      }
      saveToStorage();
    }
    if (typeof migrateGridState === 'function') migrateGridState();
    return true;
  } catch (e) {
    console.error('Failed to load state:', e);
    return false;
  }
}
