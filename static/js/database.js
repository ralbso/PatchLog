/* ═══════════════════════════════════════════════════════════════════════════
   Database Module — Browse and edit relational experiment data
   Auto-generated IDs, dropdown fields, date pickers, number formatting
   ═══════════════════════════════════════════════════════════════════════════ */

const Database = {
  tables: [],
  currentTable: null,
  rows: [],
  filter: { col: null, val: null },

  async init() {
    await this.loadTables();
  },

  async loadTables() {
    try {
      this.tables = await Utils.api('GET', '/api/db/tables');
      this.renderTableTabs();
      if (this.tables.length > 0) this.selectTable(this.tables[0].name);
    } catch (e) { Utils.toast('Failed to load tables: ' + e.message, 'error'); }
  },

  renderTableTabs() {
    const el = document.getElementById('db-table-tabs');
    const labels = {
      animals: '🐭 Animals', sessions: '📅 Sessions', cells: '🔬 Cells',
      recordings: '📊 Recordings', plasticity_experiments: '⚡ Plasticity',
    };
    el.innerHTML = this.tables.map(t => `
      <button class="table-tab ${t.name === this.currentTable ? 'active' : ''}"
              onclick="Database.selectTable('${t.name}')">${labels[t.name]||t.name}</button>`).join('');
  },

  async selectTable(name) {
    this.currentTable = name;
    this.filter = { col: null, val: null };
    this.renderTableTabs();
    await this.loadRows();
  },

  async loadRows() {
    if (!this.currentTable) return;
    try {
      let path = `/api/db/tables/${this.currentTable}/rows`;
      if (this.filter.col && this.filter.val)
        path += `&filter_col=${encodeURIComponent(this.filter.col)}&filter_val=${encodeURIComponent(this.filter.val)}`;
      this.rows = await Utils.api('GET', path);
      this.renderTable();
    } catch (e) { Utils.toast('Failed to load rows: ' + e.message, 'error'); }
  },

  // ── Rendering ─────────────────────────────────────────────────────────

  renderTable() {
    const container = document.getElementById('db-table-container');
    const info = document.getElementById('db-info');
    const td = this.tables.find(t => t.name === this.currentTable);
    if (!td) return;

    info.innerHTML = `<span>${this.rows.length} row${this.rows.length!==1?'s':''}</span>`;
    if (this.filter.col)
      info.innerHTML += `<span class="badge badge-accent">${Utils.esc(this.filter.col)} = ${Utils.esc(this.filter.val)}</span>
        <button class="btn btn-ghost btn-sm" onclick="Database.clearFilter()">✕ Clear</button>`;

    if (!this.rows.length) {
      container.innerHTML = `<div class="empty-state" style="padding:3rem;"><div class="icon">📭</div><p>No rows found</p></div>`;
      return;
    }

    const cols = td.columns;
    const pk = td.primary_key;
    const boolCols = new Set(['perfused','room','lfp','per_sweep_vid','daq_locom','exclude','final_dataset']);

    container.innerHTML = `
      <table class="data-table">
        <thead><tr>${cols.map(c => `<th>${Utils.esc(c)}</th>`).join('')}<th style="width:70px;"></th></tr></thead>
        <tbody>
          ${this.rows.map(row => `<tr>
            ${cols.map(c => {
              const val = row[c];
              // Image paths (animals.image_paths)
              if (c === 'image_paths')
                return `<td>${this._renderImageThumb(val, row[pk])}</td>`;
              // FK link
              if (td.foreign_key && c === td.foreign_key.column)
                return `<td><a href="#" class="fk-link" onclick="event.preventDefault();Database.filterByParent('${td.foreign_key.parent_table}','${td.foreign_key.parent_pk}','${Utils.esc(val)}')">${Utils.esc(val)}</a></td>`;
              // Bool
              if (boolCols.has(c))
                return `<td class="bool-cell">${val ? '<span class="bool-check">✓</span>' : '<span class="bool-empty">·</span>'}</td>`;
              // Rp: 1 decimal
              if (c === 'Rp' && val != null)
                return `<td>${Utils.fmtNum(val, 1)}</td>`;
              // depth: 2 decimals
              if (c === 'depth' && val != null)
                return `<td>${Utils.fmtNum(val, 2)}</td>`;
              // Date: display as YYYYMMDD
              if (Utils.isDateField(this.currentTable, c))
                return `<td>${Utils.fmtDate(val)}</td>`;
              return `<td title="${Utils.esc(val)}">${Utils.esc(val)}</td>`;
            }).join('')}
            <td><div class="cell-actions">
              <button class="btn-icon" onclick="Database.editRow('${Utils.esc(row[pk])}')" title="Edit">✏️</button>
              <button class="btn-icon danger" onclick="Database.deleteRow('${Utils.esc(row[pk])}')" title="Delete">🗑</button>
            </div></td>
          </tr>`).join('')}
        </tbody>
      </table>`;
  },

  clearFilter() { this.filter = { col: null, val: null }; this.loadRows(); },

  filterByParent(parentTable, parentPk, value) {
    this.selectTable(parentTable);
    setTimeout(() => { this.filter = { col: parentPk, val: value }; this.loadRows(); }, 100);
  },

  // ── Build form fields for a table ─────────────────────────────────────

  async buildFields(tableDef, isEdit = false, existingRow = null) {
    const fields = [];
    const boolCols = new Set(['perfused','room','lfp','per_sweep_vid','daq_locom','exclude','final_dataset']);
    const table = tableDef.name;

    // Parent selector for child tables
    let parentOptions = [];
    if (!isEdit && tableDef.foreign_key) {
      try { parentOptions = await Utils.api('GET', `/api/db/tables/${table}/parents`); }
      catch(e) { Utils.toast(e.message, 'error'); return null; }
      if (!parentOptions.length) {
        Utils.toast(`No entries in "${tableDef.foreign_key.parent_table}" yet. Add parent entries first.`, 'error');
        return null;
      }
      fields.push({
        key: tableDef.foreign_key.column,
        label: `${tableDef.foreign_key.column} (from ${tableDef.foreign_key.parent_table})`,
        type: 'dropdown', options: parentOptions, required: true,
      });
    }

    for (const col of tableDef.columns) {
      if (!isEdit && tableDef.foreign_key && col === tableDef.foreign_key.column) continue;
      if (col === 'id') continue; // autoincrement

      // Auto-generated fields
      if (Utils.isAutoField(table, col)) {
        if (isEdit) {
          fields.push({ key: col, label: col, type: 'readonly' });
        } else {
          fields.push({ key: col, label: `${col} (auto-generated)`, type: 'autogen' });
        }
        continue;
      }

      // PK in edit mode = readonly
      if (isEdit && col === tableDef.primary_key) {
        fields.push({ key: col, label: `${col} (read-only)`, type: 'readonly' });
        continue;
      }

      // Date fields
      if (Utils.isDateField(table, col)) {
        fields.push({ key: col, label: col, type: 'date', required: col === 'date' });
        continue;
      }

      // Dropdown fields
      const ddOpts = Utils.getDropdownOpts(table, col);
      if (ddOpts) {
        fields.push({ key: col, label: col, type: 'dropdown', options: ddOpts });
        continue;
      }

      // Special: recordings.stimulus — dynamic dropdown from existing values
      if (table === 'recordings' && col === 'stimulus') {
        let dynOpts = [];
        try { dynOpts = await Utils.api('GET', `/api/db/tables/recordings/distinct/stimulus`); }
        catch(e) { /* ignore */ }
        fields.push({ key: col, label: col, type: 'dropdown', options: dynOpts });
        continue;
      }

      // Special: recordings.stim_file — file browser
      if (table === 'recordings' && col === 'stim_file') {
        fields.push({ key: col, label: 'stim_file (select file)', type: 'file' });
        continue;
      }

      // Special: recordings.stim_ext — auto-populated from file, hidden
      if (table === 'recordings' && col === 'stim_ext') {
        fields.push({ key: col, label: 'stim_ext', type: 'text', placeholder: 'Auto from file' });
        continue;
      }

      // Special: cells.pipette — prepend p
      if (table === 'cells' && col === 'pipette') {
        fields.push({ key: col, label: 'Pipette # (p will be prepended)', type: 'text',
          placeholder: 'e.g., 6 → p6', required: true });
        continue;
      }

      // Special: recordings.sweep — zero-padded
      if (table === 'recordings' && col === 'sweep') {
        fields.push({ key: col, label: 'Sweep # (zero-padded to 4 digits)', type: 'text',
          placeholder: 'e.g., 4 → 0004', required: true });
        continue;
      }

      // Special: cells.Rp
      if (table === 'cells' && col === 'Rp') {
        fields.push({ key: col, label: 'Rp (MΩ, 1 decimal)', type: 'number', step: '0.1' });
        continue;
      }
      // Special: cells.depth
      if (table === 'cells' && col === 'depth') {
        fields.push({ key: col, label: 'Depth (μm, 2 decimals)', type: 'number', step: '0.01' });
        continue;
      }

      // Bool
      if (boolCols.has(col)) {
        fields.push({ key: col, label: col, type: 'checkbox' });
        continue;
      }

      // Special: animals.image_paths — multi-path editor
      if (col === 'image_paths') {
        fields.push({ key: col, label: 'Histology Images', type: 'image_paths' });
        continue;
      }

      // Default
      fields.push({ key: col, label: col, type: 'text' });
    }
    return fields;
  },

  // ── Add Row ───────────────────────────────────────────────────────────

  async showAddRowForm() {
    const td = this.tables.find(t => t.name === this.currentTable);
    if (!td) return;
    const fields = await this.buildFields(td, false);
    if (!fields) return;

    // Set up auto-ID live preview if applicable
    const values = {};
    const result = await Utils.showModal(`Add to ${this.currentTable}`, Utils.formFields(fields, values), {
      wide: true,
      onConfirm: (overlay) => this._processFormData(overlay, td),
    });
    if (!result) return;

    try {
      await Utils.api('POST', `/api/db/tables/${this.currentTable}/rows`, { data: result });
      Utils.toast('Row added', 'success');
      await this.loadRows();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  // ── Edit Row ──────────────────────────────────────────────────────────

  async editRow(pkVal) {
    const td = this.tables.find(t => t.name === this.currentTable);
    if (!td) return;
    const row = this.rows.find(r => String(r[td.primary_key]) === String(pkVal));
    if (!row) return;

    const fields = await this.buildFields(td, true, row);
    if (!fields) return;

    const result = await Utils.showModal(`Edit ${this.currentTable}`, Utils.formFields(fields, row), {
      wide: true,
      onConfirm: (overlay) => {
        const data = Utils.extractFormData(overlay);
        delete data[td.primary_key];
        return data;
      },
    });
    if (!result) return;

    try {
      await Utils.api('PUT', `/api/db/tables/${this.currentTable}/rows/${encodeURIComponent(pkVal)}`, { data: result });
      Utils.toast('Row updated', 'success');
      await this.loadRows();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  // ── Delete Row ────────────────────────────────────────────────────────

  async deleteRow(pkVal) {
    const ok = await Utils.confirm(`Delete row "${pkVal}" from ${this.currentTable}?`);
    if (!ok) return;
    try {
      await Utils.api('DELETE', `/api/db/tables/${this.currentTable}/rows/${encodeURIComponent(pkVal)}`);
      Utils.toast('Row deleted', 'success');
      await this.loadRows();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  // ── Process form data with auto-generation ────────────────────────────

  _processFormData(overlay, td) {
    const data = Utils.extractFormData(overlay);
    const table = td.name;

    // Format cells.pipette: prepend 'p' if not already there
    if (table === 'cells' && data.pipette) {
      const p = String(data.pipette).replace(/^p/i, '');
      data.pipette = 'p' + p;
    }

    // Format recordings.sweep: zero-pad to 4 digits
    if (table === 'recordings' && data.sweep) {
      data.sweep = Utils.zeroPad(data.sweep, 4);
    }

    // Format cells.Rp: 1 decimal
    if (table === 'cells' && data.Rp != null) {
      data.Rp = parseFloat(parseFloat(data.Rp).toFixed(1));
    }

    // Format cells.depth: 2 decimals
    if (table === 'cells' && data.depth != null) {
      data.depth = parseFloat(parseFloat(data.depth).toFixed(2));
    }

    // Auto-generate session_id: mouse_id-date
    if (table === 'sessions') {
      const mouseId = data.mouse_id || '';
      const date = data.date || '';
      data.session_id = `${mouseId}-${date}`;
    }

    // Auto-generate cell_id: session_id + pipette
    if (table === 'cells') {
      const sessionId = data.session_id || '';
      const pipette = data.pipette || '';
      data.cell_id = `${sessionId}${pipette}`;
    }

    // Auto-generate sweep_id: cell_id + _ + zero-padded sweep
    if (table === 'recordings') {
      const cellId = data.cell_id || '';
      const sweep = data.sweep || '0000';
      data.sweep_id = `${cellId}_${sweep}`;
    }

    // Clean nulls
    const clean = {};
    for (const [k, v] of Object.entries(data)) {
      if (v !== null && v !== '') clean[k] = v;
    }
    return clean;
  },

  // ── Image helpers ─────────────────────────────────────────────────────

  _imagePaths: [],  // current gallery paths
  _imageMouseId: '',

  _renderImageThumb(val, mouseId) {
    if (!val) return `<span class="text-muted text-xs">—</span>`;
    let paths = [];
    try { paths = JSON.parse(val); } catch(e) { if (val) paths = [val]; }
    if (!Array.isArray(paths) || !paths.length) return `<span class="text-muted text-xs">—</span>`;

    const src = this._imgSrc(paths[0]);
    const count = paths.length;
    return `<div class="histo-thumb-wrap" onclick="Database.showImageGallery('${Utils.esc(mouseId)}')">
      <img class="histo-thumb" src="${src}" alt="Histology" onerror="this.style.display='none';this.nextElementSibling.style.display='inline';">
      <span class="histo-fallback" style="display:none;">🖼</span>
      ${count > 1 ? `<span class="histo-count">+${count - 1}</span>` : ''}
    </div>`;
  },

  _imgSrc(path) {
    if (!path) return '';
    if (path.startsWith('http://') || path.startsWith('https://')) return path;
    return `/api/serve-image?path=${encodeURIComponent(path)}`;
  },

  async showImageGallery(mouseId) {
    const row = this.rows.find(r => r.mouse_id === mouseId);
    if (!row || !row.image_paths) return;
    let paths = [];
    try { paths = JSON.parse(row.image_paths); } catch(e) { if (row.image_paths) paths = [row.image_paths]; }
    if (!paths.length) return;

    this._imagePaths = paths;
    this._imageMouseId = mouseId;

    const html = `<div class="histo-gallery">
      ${paths.map((p, i) => `
        <div class="histo-gallery-item" onclick="Database.openLightbox(${i})">
          <img src="${this._imgSrc(p)}" alt="Image ${i+1}" onerror="this.outerHTML='<div class=\\'histo-gallery-error\\'>Could not load:<br><code>${Utils.esc(p)}</code></div>';">
          <div class="histo-gallery-path" title="${Utils.esc(p)}">${Utils.esc(p.split(/[/\\]/).pop())}</div>
        </div>`).join('')}
    </div>`;

    await Utils.showModal(`Histology — ${mouseId}`, html, {
      confirmText: null, cancelText: 'Close', wide: true,
    });
  },

  openLightbox(index) {
    // Close the gallery modal first
    document.querySelector('.modal-overlay')?.remove();
    this._currentLightboxIdx = null;
    this._createLightbox();
    this._navigateLightbox(index);
  },

  _createLightbox() {
    document.getElementById('histo-lightbox')?.remove();
    const paths = this._imagePaths;

    const lb = document.createElement('div');
    lb.id = 'histo-lightbox';
    lb.className = 'lightbox-overlay';
    lb.innerHTML = `
      <div class="lightbox-close" onclick="Database._closeLightbox()">✕</div>
      <div class="lightbox-counter"></div>
      ${paths.length > 1 ? `
        <div class="lightbox-prev" onclick="Database._navigateLightbox(Database._currentLightboxIdx - 1)">‹</div>
        <div class="lightbox-next" onclick="Database._navigateLightbox(Database._currentLightboxIdx + 1)">›</div>
      ` : ''}
      <div class="lightbox-img-wrap"><img alt="Histology"></div>
      <div class="lightbox-filename"></div>
    `;

    lb.addEventListener('click', (e) => {
      if (e.target === lb) Database._closeLightbox();
    });

    this._lightboxKeyHandler = (e) => {
      if (e.key === 'Escape') Database._closeLightbox();
      else if (e.key === 'ArrowLeft' && paths.length > 1) Database._navigateLightbox(Database._currentLightboxIdx - 1);
      else if (e.key === 'ArrowRight' && paths.length > 1) Database._navigateLightbox(Database._currentLightboxIdx + 1);
    };
    document.addEventListener('keydown', this._lightboxKeyHandler);
    document.body.appendChild(lb);
  },

  _navigateLightbox(index) {
    const paths = this._imagePaths;
    if (!paths.length) return;
    const idx = ((index % paths.length) + paths.length) % paths.length;
    this._currentLightboxIdx = idx;

    const lb = document.getElementById('histo-lightbox');
    if (!lb) return;

    lb.querySelector('.lightbox-counter').textContent = `${idx + 1} / ${paths.length}`;
    lb.querySelector('.lightbox-filename').textContent = paths[idx].split(/[/\\]/).pop();

    const img = lb.querySelector('.lightbox-img-wrap img');
    img.src = this._imgSrc(paths[idx]);
    img.alt = `Image ${idx + 1}`;
    img.onerror = function() { this.outerHTML = '<div class="lightbox-error">Could not load image</div>'; };
  },

  _closeLightbox() {
    document.getElementById('histo-lightbox')?.remove();
    if (this._lightboxKeyHandler) {
      document.removeEventListener('keydown', this._lightboxKeyHandler);
      this._lightboxKeyHandler = null;
    }
    this._currentLightboxIdx = null;
    // Reopen gallery
    this.showImageGallery(this._imageMouseId);
  },
};
