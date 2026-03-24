/* ═══════════════════════════════════════════════════════════════════════════
   Utils — Shared helper functions
   ═══════════════════════════════════════════════════════════════════════════ */

const Utils = {
  currentUser: null,
  config: null,

  async loadConfig() {
    this.config = await this.api('GET', '/api/config');
  },

  async api(method, path, body = null) {
    const sep = path.includes('?') ? '&' : '?';
    const url = `${path}${sep}user=${encodeURIComponent(this.currentUser)}`;
    const opts = { method, headers: { 'Content-Type': 'application/json' } };
    if (body) opts.body = JSON.stringify({ user: this.currentUser, ...body });
    const res = await fetch(url, opts);
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(err.detail || JSON.stringify(err));
    }
    return res.json();
  },

  toast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const icons = { success: '✓', error: '✕', info: 'ℹ' };
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<span>${icons[type]||'ℹ'}</span> <span>${this.esc(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0'; toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3500);
  },

  showModal(title, contentHtml, { confirmText = 'Save', cancelText = 'Cancel', onConfirm, wide, protect } = {}) {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.innerHTML = `
        <div class="modal" ${wide ? 'style="width:min(700px,92vw);"' : ''}>
          <h2>${title}</h2>
          <div class="modal-body">${contentHtml}</div>
          <div class="modal-actions">
            <button class="btn btn-secondary cancel-btn">${cancelText}</button>
            ${confirmText ? `<button class="btn btn-primary confirm-btn">${confirmText}</button>` : ''}
          </div>
        </div>`;

      const hasContent = () => {
        if (!protect) return false;
        let found = false;
        overlay.querySelectorAll('input:not([type=hidden]):not([readonly]):not([type=checkbox]), textarea').forEach(el => {
          if (el.value && el.value.trim()) found = true;
        });
        overlay.querySelectorAll('select').forEach(el => {
          if (el.value && el.value !== '' && el.value !== '__add_new__') found = true;
        });
        return found;
      };

      const tryClose = async (result) => {
        if (result === null && hasContent()) {
          // Show native-style confirmation
          const really = window.confirm('You have unsaved input. Discard changes?');
          if (!really) return;
        }
        overlay.remove();
        resolve(result);
      };

      overlay.querySelector('.cancel-btn').onclick = () => tryClose(null);
      overlay.addEventListener('click', (e) => { if (e.target === overlay) tryClose(null); });

      // Escape key
      const escHandler = (e) => {
        if (e.key === 'Escape' && document.body.contains(overlay)) {
          e.preventDefault();
          tryClose(null);
        }
      };
      document.addEventListener('keydown', escHandler);
      // Clean up when overlay is removed
      const obs = new MutationObserver(() => {
        if (!document.body.contains(overlay)) {
          document.removeEventListener('keydown', escHandler);
          obs.disconnect();
        }
      });
      obs.observe(document.body, { childList: true });

      if (confirmText) {
        overlay.querySelector('.confirm-btn').onclick = () => {
          const result = onConfirm ? onConfirm(overlay) : true;
          overlay.remove();
          resolve(result);
        };
      }
      document.body.appendChild(overlay);
      const first = overlay.querySelector('input:not([type=hidden]):not([readonly]), select, textarea');
      if (first) setTimeout(() => first.focus(), 50);
    });
  },

  async confirm(message) {
    return this.showModal('Confirm', `<p style="color:var(--text-secondary)">${message}</p>`, {
      confirmText: 'Yes', cancelText: 'No', onConfirm: () => true,
    });
  },

  esc(str) {
    if (str == null) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  },

  // ── Date helpers ──────────────────────────────────────────────────────
  fmtDate(val) {
    if (!val) return '';
    return String(val).replace(/-/g, '').slice(0, 8);
  },
  dateToInput(val) {
    if (!val) return '';
    const s = String(val).replace(/-/g, '');
    if (/^\d{8}$/.test(s)) return `${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`;
    if (String(val).includes('-')) return String(val).slice(0,10);
    return '';
  },
  dateFromInput(val) {
    if (!val) return null;
    return String(val).replace(/-/g, '');
  },
  fmtDateDisplay(val) {
    if (!val) return '';
    const s = String(val).replace(/-/g, '');
    if (/^\d{8}$/.test(s)) return `${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`;
    return s;
  },

  // ── Config lookups ────────────────────────────────────────────────────
  isDateField(table, col) {
    return this.config?.date_fields?.includes(`${table}.${col}`) || false;
  },
  isAutoField(table, col) {
    return this.config?.auto_id_fields?.includes(`${table}.${col}`) || false;
  },
  getDropdownOpts(table, col) {
    const key = `${table}.${col}`;
    return this.config?.dropdown_options?.[key] || null;
  },

  // ── Form field generation ─────────────────────────────────────────────
  formFields(fields, values = {}) {
    return `<div class="form-row">${fields.map(f => {
      const val = values[f.key] ?? f.default ?? '';
      const req = f.required ? 'required' : '';

      if (f.type === 'hidden')
        return `<input type="hidden" name="${f.key}" value="${this.esc(val)}">`;

      if (f.type === 'readonly')
        return `<div class="form-group"><label>${this.esc(f.label)}</label>
          <input type="text" name="${f.key}" value="${this.esc(val)}" readonly style="opacity:0.5;"></div>`;

      if (f.type === 'autogen')
        return `<div class="form-group"><label>${this.esc(f.label)}</label>
          <input type="text" name="${f.key}" value="${this.esc(val)}" readonly
            style="opacity:0.5;font-style:italic;" placeholder="Auto-generated"></div>`;

      if (f.type === 'date') {
        const inputVal = this.dateToInput(val);
        return `<div class="form-group"><label>${this.esc(f.label)}</label>
          <input type="date" name="${f.key}" value="${inputVal}" ${req} data-is-date="1"></div>`;
      }

      if (f.type === 'dropdown') {
        const opts = f.options || [];
        return `<div class="form-group"><label>${this.esc(f.label)}</label>
          <select name="${f.key}" ${req} onchange="Utils._handleDropdownChange(this)">
            <option value="">—</option>
            ${opts.map(o => `<option value="${this.esc(o)}" ${String(o)===String(val)?'selected':''}>${this.esc(o)}</option>`).join('')}
            <option value="__add_new__">＋ Add new…</option>
          </select></div>`;
      }

      if (f.type === 'image_paths') {
        let paths = [];
        try { if (val) paths = JSON.parse(val); } catch(e) { if (val) paths = [val]; }
        if (!Array.isArray(paths)) paths = paths ? [paths] : [];
        return `<div class="form-group" style="grid-column:1/-1;"><label>${this.esc(f.label)}</label>
          <div class="img-path-editor" data-name="${f.key}">
            <div class="img-path-list">${paths.map((p,i) =>
              `<div class="img-path-item"><input type="text" value="${this.esc(p)}" class="img-path-input" placeholder="File path or URL">
                <button type="button" class="btn btn-ghost btn-sm" onclick="this.closest('.img-path-item').remove()">✕</button></div>`
            ).join('')}</div>
            <button type="button" class="btn btn-secondary btn-sm" onclick="Utils._addImagePath(this)">+ Add image path</button>
          </div>
          <input type="hidden" name="${f.key}" value='${this.esc(JSON.stringify(paths))}'>
        </div>`;
      }

      if (f.type === 'file')
        return `<div class="form-group" style="grid-column:1/-1;"><label>${this.esc(f.label)}</label>
          <div class="flex items-center gap-sm">
            <input type="text" name="${f.key}" value="${this.esc(val)}" placeholder="Select a file…" readonly style="flex:1;cursor:pointer;" onclick="Utils._browseFile(this.closest('.form-group'))">
            <button type="button" class="btn btn-secondary btn-sm" onclick="Utils._browseFile(this.closest('.form-group'))">Browse…</button>
          </div></div>`;

      if (f.type === 'checkbox')
        return `<div class="form-group"><label class="checkbox-label">
          <input type="checkbox" name="${f.key}" ${val?'checked':''} style="width:auto;"> ${this.esc(f.label)}</label></div>`;

      if (f.type === 'textarea')
        return `<div class="form-group" style="grid-column:1/-1;"><label>${this.esc(f.label)}</label>
          <textarea name="${f.key}" rows="3">${this.esc(val)}</textarea></div>`;

      const inputType = f.type || 'text';
      const step = f.step ? `step="${f.step}"` : '';
      const ph = f.placeholder ? `placeholder="${this.esc(f.placeholder)}"` : '';
      return `<div class="form-group"><label>${this.esc(f.label)}</label>
        <input type="${inputType}" name="${f.key}" value="${this.esc(val)}" ${req} ${ph} ${step}></div>`;
    }).join('')}</div>`;
  },

  _handleDropdownChange(select) {
    if (select.value !== '__add_new__') return;
    const label = select.closest('.form-group')?.querySelector('label')?.textContent || 'value';
    const newVal = prompt(`Enter new ${label}:`);
    if (newVal && newVal.trim()) {
      const opt = document.createElement('option');
      opt.value = newVal.trim();
      opt.textContent = newVal.trim();
      opt.selected = true;
      select.insertBefore(opt, select.querySelector('option[value="__add_new__"]'));
    } else {
      select.value = '';
    }
  },

  _browseFile(group) {
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = () => {
      if (input.files.length > 0) {
        const file = input.files[0];
        const textInput = group.querySelector('input[type="text"]');
        textInput.value = file.name;
        const ext = file.name.includes('.') ? '.' + file.name.split('.').pop() : '';
        const form = group.closest('.modal-body') || group.closest('form');
        if (form) {
          const extField = form.querySelector('[name="stim_ext"]');
          if (extField) extField.value = ext;
        }
      }
    };
    input.click();
  },

  _addImagePath(btn) {
    const editor = btn.closest('.img-path-editor');
    const list = editor.querySelector('.img-path-list');
    const item = document.createElement('div');
    item.className = 'img-path-item';
    item.innerHTML = `<input type="text" value="" class="img-path-input" placeholder="Paste file path or URL…">
      <button type="button" class="btn btn-ghost btn-sm" onclick="this.closest('.img-path-item').remove()">✕</button>`;
    list.appendChild(item);
    item.querySelector('input').focus();
  },

  /** Sync image_paths hidden field from editor inputs */
  _syncImagePaths(overlay) {
    overlay.querySelectorAll('.img-path-editor').forEach(editor => {
      const name = editor.dataset.name;
      const paths = [];
      editor.querySelectorAll('.img-path-input').forEach(inp => {
        const v = inp.value.trim();
        if (v) paths.push(v);
      });
      const hidden = overlay.querySelector(`input[type="hidden"][name="${name}"]`);
      if (hidden) hidden.value = JSON.stringify(paths);
    });
  },

  extractFormData(overlay) {
    // Sync image path editors before extracting
    this._syncImagePaths(overlay);

    const data = {};
    overlay.querySelectorAll('input, select, textarea').forEach(el => {
      if (!el.name) return;
      if (el.classList.contains('img-path-input')) return; // skip — handled via hidden
      if (el.type === 'checkbox') { data[el.name] = el.checked ? 1 : 0; }
      else if (el.dataset.isDate) { data[el.name] = this.dateFromInput(el.value); }
      else if (el.type === 'number') { data[el.name] = el.value !== '' ? parseFloat(el.value) : null; }
      else { data[el.name] = el.value || null; }
    });
    return data;
  },

  fmtNum(val, decimals) {
    if (val == null || val === '') return '';
    const n = parseFloat(val);
    return isNaN(n) ? String(val) : n.toFixed(decimals);
  },

  zeroPad(val, digits) {
    return String(parseInt(val) || 0).padStart(digits, '0');
  },
};
