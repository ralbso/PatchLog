/* ═══════════════════════════════════════════════════════════════════════════
   UndoManager — Client-side undo/redo for Notebook + Timeline (50 states)
   ═══════════════════════════════════════════════════════════════════════════ */

const UndoManager = {
  MAX_HISTORY: 50,
  _stacks: {}, // keyed by "notebook:id" or "timeline:id"

  _key(kind, id) { return `${kind}:${id}`; },

  _ensure(key) {
    if (!this._stacks[key]) this._stacks[key] = { undo: [], redo: [] };
    return this._stacks[key];
  },

  /** Push current state BEFORE making a change */
  pushUndo(kind, id, state) {
    const key = this._key(kind, id);
    const s = this._ensure(key);
    s.undo.push(JSON.parse(JSON.stringify(state)));
    if (s.undo.length > this.MAX_HISTORY) s.undo.shift();
    s.redo = []; // clear redo on new action
    this._updateButtons(kind);
  },

  canUndo(kind, id) { return (this._ensure(this._key(kind, id)).undo.length > 0); },
  canRedo(kind, id) { return (this._ensure(this._key(kind, id)).redo.length > 0); },

  /** Pop undo state, push current to redo, return the state to restore */
  undo(kind, id, currentState) {
    const s = this._ensure(this._key(kind, id));
    if (!s.undo.length) return null;
    s.redo.push(JSON.parse(JSON.stringify(currentState)));
    const restored = s.undo.pop();
    this._updateButtons(kind);
    return restored;
  },

  /** Pop redo state, push current to undo, return the state to restore */
  redo(kind, id, currentState) {
    const s = this._ensure(this._key(kind, id));
    if (!s.redo.length) return null;
    s.undo.push(JSON.parse(JSON.stringify(currentState)));
    const restored = s.redo.pop();
    this._updateButtons(kind);
    return restored;
  },

  _updateButtons(kind) {
    // Will be wired to UI by Notebook/Planner
    if (kind === 'notebook' && Notebook.currentProject)
      Notebook._updateUndoRedoButtons();
    if (kind === 'timeline' && Planner.currentTimeline)
      Planner._updateUndoRedoButtons();
  },

  clear(kind, id) {
    delete this._stacks[this._key(kind, id)];
  },
};


/* ═══════════════════════════════════════════════════════════════════════════
   VersionHistory — Server-side timestamped snapshots
   ═══════════════════════════════════════════════════════════════════════════ */

const VersionHistory = {
  /** Save a version snapshot to the server */
  async save(kind, itemId, data) {
    try {
      await Utils.api('POST', `/api/versions/${kind}/${itemId}`, { data });
    } catch (e) {
      console.warn('Version save failed:', e);
    }
  },

  /** List all saved versions */
  async list(kind, itemId) {
    try {
      return await Utils.api('GET', `/api/versions/${kind}/${itemId}`);
    } catch (e) {
      Utils.toast('Failed to load versions: ' + e.message, 'error');
      return [];
    }
  },

  /** Get a specific version by filename */
  async get(kind, itemId, filename) {
    try {
      return await Utils.api('GET', `/api/versions/${kind}/${itemId}/${filename}`);
    } catch (e) {
      Utils.toast('Failed to load version: ' + e.message, 'error');
      return null;
    }
  },

  /** Show version browser dialog */
  async showBrowser(kind, itemId, restoreFn) {
    const versions = await this.list(kind, itemId);
    if (!versions.length) {
      Utils.toast('No saved versions found', 'info');
      return;
    }

    const html = `<div class="version-list">
      ${versions.map(v => {
        const ts = v.timestamp;
        const display = ts ? `${ts.slice(0,4)}-${ts.slice(4,6)}-${ts.slice(6,8)} ${ts.slice(9,11)}:${ts.slice(11,13)}:${ts.slice(13,15)}` : v.filename;
        return `<div class="version-item" data-filename="${Utils.esc(v.filename)}">
          <span class="version-ts">${display}</span>
          <button class="btn btn-secondary btn-sm" onclick="VersionHistory._restore('${kind}','${itemId}','${Utils.esc(v.filename)}')">
            Restore
          </button>
        </div>`;
      }).join('')}
    </div>`;

    this._restoreFn = restoreFn;
    await Utils.showModal('Recover Past Version', html, {
      confirmText: null, cancelText: 'Close',
    });
  },

  async _restore(kind, itemId, filename) {
    const ok = await Utils.confirm('Restore this version? Current data will be saved as a new version first.');
    if (!ok) return;
    // Close the version browser
    document.querySelector('.modal-overlay')?.remove();
    if (this._restoreFn) {
      await this._restoreFn(kind, itemId, filename);
    }
  },
};


/* ═══════════════════════════════════════════════════════════════════════════
   App Module — Login, navigation, initialization, beforeunload
   ═══════════════════════════════════════════════════════════════════════════ */

const App = {
  _hasUnsavedModal: false, // tracks if a data-entry modal is open

  async init() {
    await this.loadUsers();
    this._setupBeforeUnload();
  },

  async loadUsers() {
    try {
      const users = await fetch('/api/users').then(r => r.json());
      const sel = document.getElementById('user-select');
      const input = document.createElement('input');
      input.type = 'text'; input.id = 'user-select';
      input.placeholder = 'Choose or type a username…';
      input.setAttribute('list', 'user-list');
      input.style.cssText = 'text-align:center;font-size:0.95rem;padding:0.7rem;width:100%;';
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.login(); });
      const datalist = document.createElement('datalist');
      datalist.id = 'user-list';
      datalist.innerHTML = users.map(u => `<option value="${u}">`).join('');
      sel.replaceWith(input);
      input.parentNode.appendChild(datalist);
    } catch (e) { console.error('Failed to load users:', e); }
  },

  async login() {
    const input = document.getElementById('user-select');
    const username = input.value.trim();
    if (!username) { Utils.toast('Please select or type a username', 'error'); return; }
    Utils.currentUser = username;
    try { await fetch(`/api/users/${encodeURIComponent(username)}`, { method: 'POST' }); }
    catch (e) { console.warn('User registration failed:', e); }
    await Utils.loadConfig();
    try { await Utils.api('POST', '/api/backup/create'); }
    catch (e) { console.warn('Backup on login failed:', e); }
    document.getElementById('login-screen').style.display = 'none';
    const shell = document.getElementById('app-shell');
    shell.style.display = 'flex';
    document.getElementById('user-avatar').textContent = username.slice(0, 2).toUpperCase();
    document.getElementById('user-label').textContent = username;
    await Promise.all([Notebook.init(), Database.init(), Planner.init()]);
    Utils.toast(`Welcome, ${username}!`, 'success');
  },

  logout() {
    Utils.currentUser = null;
    document.getElementById('app-shell').style.display = 'none';
    document.getElementById('login-screen').style.display = 'flex';
    Notebook.projects = []; Notebook.currentProject = null; Notebook.projectData = null;
    Database.currentTable = null; Database.rows = [];
    Planner.currentTimeline = null; Planner.timelineData = null;
  },

  switchTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `panel-${tabName}`));
  },

  async triggerBackup() {
    try {
      const result = await Utils.api('POST', '/api/backup/create');
      const total = result.backups.reduce((n, b) => n + b.files_backed_up, 0);
      Utils.toast(`Backup created (${total} files)`, 'success');
    } catch (e) { Utils.toast('Backup failed: ' + e.message, 'error'); }
  },

  /** Browser tab/window close protection */
  _setupBeforeUnload() {
    window.addEventListener('beforeunload', (e) => {
      if (!Utils.currentUser) return;
      if (Notebook.projectData && Notebook.currentProject) {
        navigator.sendBeacon(
          `/api/versions/notebook/${Notebook.currentProject}?user=${encodeURIComponent(Utils.currentUser)}`,
          JSON.stringify({ user: Utils.currentUser, data: Notebook.projectData })
        );
      }
      if (Planner.timelineData && Planner.currentTimeline) {
        navigator.sendBeacon(
          `/api/versions/timeline/${Planner.currentTimeline}?user=${encodeURIComponent(Utils.currentUser)}`,
          JSON.stringify({ user: Utils.currentUser, data: Planner.timelineData })
        );
      }
      e.preventDefault();
      e.returnValue = '';
    });

    // Ctrl+Z / Ctrl+Y keyboard shortcuts for undo/redo
    document.addEventListener('keydown', (e) => {
      if (!Utils.currentUser) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
      if (document.querySelector('.modal-overlay')) return; // don't interfere with modals

      const activeTab = document.querySelector('.tab-btn.active')?.dataset?.tab;
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'z' && !e.shiftKey) {
          e.preventDefault();
          if (activeTab === 'notebook') Notebook.performUndo();
          else if (activeTab === 'planner') Planner.performUndo();
        } else if (e.key === 'y' || (e.key === 'z' && e.shiftKey)) {
          e.preventDefault();
          if (activeTab === 'notebook') Notebook.performRedo();
          else if (activeTab === 'planner') Planner.performRedo();
        }
      }
    });
  },
};

document.addEventListener('DOMContentLoaded', () => App.init());
