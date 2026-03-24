/* ═══════════════════════════════════════════════════════════════════════════
   Notebook Module — with undo/redo, version history, protected modals
   ═══════════════════════════════════════════════════════════════════════════ */

const Notebook = {
  projects: [],
  currentProject: null,
  projectData: null,
  openNodes: new Set(),

  async init() { await this.loadProjects(); },

  async loadProjects() {
    try {
      this.projects = await Utils.api('GET', '/api/notebook/projects');
      this.renderProjectList();
    } catch (e) { Utils.toast('Failed to load projects: ' + e.message, 'error'); }
  },

  renderProjectList() {
    const el = document.getElementById('project-list');
    if (!this.projects.length) {
      el.innerHTML = `<div class="empty-state" style="padding:2rem 0;"><p>No projects yet</p></div>`;
      return;
    }
    el.innerHTML = this.projects.map(p => `
      <div class="project-item ${p.id===this.currentProject?'active':''}" onclick="Notebook.selectProject('${p.id}')">
        <span>📓</span><span>${Utils.esc(p.name)}</span><span class="count">${p.session_count}</span>
      </div>`).join('');
  },

  async selectProject(projectId) {
    this.currentProject = projectId;
    this.renderProjectList();
    await this.loadProjectData();
  },

  async loadProjectData() {
    if (!this.currentProject) return;
    try {
      this.projectData = await Utils.api('GET', `/api/notebook/projects/${this.currentProject}`);
      document.getElementById('notebook-project-name').textContent = this.projectData.name;
      document.getElementById('btn-add-session').classList.remove('hidden');
      document.getElementById('notebook-undo-redo').classList.remove('hidden');
      this._updateUndoRedoButtons();
      this.renderTree();
    } catch (e) { Utils.toast('Failed to load project: ' + e.message, 'error'); }
  },

  /** Push current state to undo before any mutation */
  _pushUndo() {
    if (this.projectData && this.currentProject) {
      UndoManager.pushUndo('notebook', this.currentProject, this.projectData);
    }
  },

  /** Save a version snapshot on every manual save */
  async _saveVersion() {
    if (this.projectData && this.currentProject) {
      await VersionHistory.save('notebook', this.currentProject, this.projectData);
    }
  },

  _updateUndoRedoButtons() {
    const undoBtn = document.getElementById('nb-undo-btn');
    const redoBtn = document.getElementById('nb-redo-btn');
    if (!undoBtn) return;
    undoBtn.disabled = !UndoManager.canUndo('notebook', this.currentProject);
    redoBtn.disabled = !UndoManager.canRedo('notebook', this.currentProject);
  },

  async performUndo() {
    if (!this.currentProject || !this.projectData) return;
    const restored = UndoManager.undo('notebook', this.currentProject, this.projectData);
    if (!restored) return;
    this.projectData = restored;
    await Utils.api('POST', `/api/notebook/projects/${this.currentProject}/restore`, { data: restored });
    this.renderTree();
    this._updateUndoRedoButtons();
    Utils.toast('Undone', 'info');
  },

  async performRedo() {
    if (!this.currentProject || !this.projectData) return;
    const restored = UndoManager.redo('notebook', this.currentProject, this.projectData);
    if (!restored) return;
    this.projectData = restored;
    await Utils.api('POST', `/api/notebook/projects/${this.currentProject}/restore`, { data: restored });
    this.renderTree();
    this._updateUndoRedoButtons();
    Utils.toast('Redone', 'info');
  },

  async showVersionHistory() {
    if (!this.currentProject) return;
    await VersionHistory.showBrowser('notebook', this.currentProject, async (kind, itemId, filename) => {
      // Save current as a version first
      await this._saveVersion();
      const data = await VersionHistory.get(kind, itemId, filename);
      if (!data) return;
      this._pushUndo();
      this.projectData = data;
      await Utils.api('POST', `/api/notebook/projects/${this.currentProject}/restore`, { data });
      this.renderTree();
      Utils.toast('Version restored', 'success');
    });
  },

  // ── Tree rendering ────────────────────────────────────────────────────

  renderTree() {
    const el = document.getElementById('notebook-content');
    if (!this.projectData?.sessions?.length) {
      el.innerHTML = `<div class="empty-state"><div class="icon">📝</div><p>No entries yet. Click "+ New Session" to start logging.</p></div>`;
      return;
    }
    // Sessions are stored in order (newest first from server), just render as-is
    const sessions = this.projectData.sessions;
    el.innerHTML = sessions.map(s => this.renderSession(s)).join('');
  },

  renderSession(session) {
    const isOpen = this.openNodes.has(session.id);
    const date = Utils.fmtDateDisplay(session.date);
    const pipCount = session.pipettes?.length || 0;
    const sweepCount = session.pipettes?.reduce((n,p) => n + (p.sweeps?.length||0), 0) || 0;
    const customCols = this.projectData.custom_session_columns || [];
    const customMeta = customCols.map(col => {
      const val = session[col];
      return val ? `<span><span class="label">${Utils.esc(col)}:</span> ${Utils.esc(val)}</span>` : '';
    }).filter(Boolean).join('');

    return `<div class="tree-node level-0">
      <div class="tree-header session-header" onclick="Notebook.toggleNode('${session.id}')">
        <span class="tree-toggle ${isOpen?'open':''}">▶</span>
        <div class="tree-content">
          <div class="tree-label">
            <span class="badge badge-blue">${Utils.esc(date)}</span>
            ${Utils.esc(session.animal_id||'')}
            ${session.sex?`<span class="badge badge-${session.sex==='F'?'rose':'blue'}">${Utils.esc(session.sex)}</span>`:''}
            ${session.day?`<span class="badge badge-accent">Day ${Utils.esc(session.day)}</span>`:''}
          </div>
          <div class="tree-meta"><span>${pipCount} pipette${pipCount!==1?'s':''}</span><span>·</span><span>${sweepCount} sweep${sweepCount!==1?'s':''}</span>${customMeta}</div>
          ${session.overall_notes?`<div class="tree-notes">${Utils.esc(session.overall_notes)}</div>`:''}
        </div>
        <div class="tree-actions">
          <button class="btn-icon" onclick="event.stopPropagation();Notebook.showAddPipetteForm('${session.id}')" title="Add pipette">+🔬</button>
          <button class="btn-icon" onclick="event.stopPropagation();Notebook.editSession('${session.id}')" title="Edit">✏️</button>
          <button class="btn-icon danger" onclick="event.stopPropagation();Notebook.deleteSession('${session.id}')" title="Delete">🗑</button>
        </div>
      </div>
      <div class="tree-children ${isOpen?'open':''}">
        ${(session.pipettes||[]).map(p => this.renderPipette(session.id, p)).join('')}
      </div>
    </div>`;
  },

  renderPipette(sessionId, pipette) {
    const nodeId = `${sessionId}__${pipette.id}`;
    const isOpen = this.openNodes.has(nodeId);
    const sweepCount = pipette.sweeps?.length || 0;
    const meta = [];
    if (pipette.rp!=null) meta.push(`<span><span class="label">Rp:</span> ${pipette.rp}</span>`);
    if (pipette.depth!=null) meta.push(`<span><span class="label">Depth:</span> ${pipette.depth}</span>`);
    if (pipette.ri!=null) meta.push(`<span><span class="label">Ri:</span> ${pipette.ri}</span>`);
    if (pipette.bridge!=null) meta.push(`<span><span class="label">Br:</span> ${pipette.bridge}</span>`);
    if (pipette.vm!=null) meta.push(`<span><span class="label">Vm:</span> ${pipette.vm}</span>`);

    return `<div class="tree-node">
      <div class="tree-header pipette-header" onclick="Notebook.toggleNode('${nodeId}')">
        <span class="tree-toggle ${isOpen?'open':''}">▶</span>
        <div class="tree-content">
          <div class="tree-label">🔬 Pipette ${Utils.esc(pipette.pipette||'?')} <span class="text-xs text-muted">(${sweepCount} sweep${sweepCount!==1?'s':''})</span></div>
          ${meta.length?`<div class="tree-meta">${meta.join('')}</div>`:''}
          ${pipette.notes?`<div class="tree-notes">${Utils.esc(pipette.notes)}</div>`:''}
        </div>
        <div class="tree-actions">
          <button class="btn-icon" onclick="event.stopPropagation();Notebook.showAddSweepForm('${sessionId}','${pipette.id}')" title="Add sweep">+📊</button>
          <button class="btn-icon" onclick="event.stopPropagation();Notebook.editPipette('${sessionId}','${pipette.id}')" title="Edit">✏️</button>
          <button class="btn-icon danger" onclick="event.stopPropagation();Notebook.deletePipette('${sessionId}','${pipette.id}')" title="Delete">🗑</button>
        </div>
      </div>
      <div class="tree-children ${isOpen?'open':''}">
        ${(pipette.sweeps||[]).map(sw => this.renderSweep(sessionId, pipette.id, sw)).join('')}
      </div>
    </div>`;
  },

  renderSweep(sessionId, pipetteId, sweep) {
    const customCols = this.projectData.custom_sweep_columns || [];
    const customMeta = customCols.map(col => {
      const val = sweep[col];
      return val ? `<span><span class="label">${Utils.esc(col)}:</span> ${Utils.esc(val)}</span>` : '';
    }).filter(Boolean).join('');

    return `<div class="tree-node">
      <div class="tree-header sweep-header" style="cursor:default;">
        <span style="width:20px;"></span>
        <div class="tree-content">
          <div class="tree-label">📊 Sweep ${Utils.esc(sweep.sweep||'?')} ${sweep.test?`<span class="badge badge-purple">${Utils.esc(sweep.test)}</span>`:''}</div>
          ${sweep.sweep_notes||customMeta?`<div class="tree-meta">${sweep.sweep_notes?`<span style="color:var(--text-secondary);font-family:var(--font-body);font-style:italic;">${Utils.esc(sweep.sweep_notes)}</span>`:''}${customMeta}</div>`:''}
        </div>
        <div class="tree-actions">
          <button class="btn-icon" onclick="Notebook.editSweep('${sessionId}','${pipetteId}','${sweep.id}')" title="Edit">✏️</button>
          <button class="btn-icon danger" onclick="Notebook.deleteSweep('${sessionId}','${pipetteId}','${sweep.id}')" title="Delete">🗑</button>
        </div>
      </div>
    </div>`;
  },

  toggleNode(nodeId) {
    if (this.openNodes.has(nodeId)) this.openNodes.delete(nodeId);
    else this.openNodes.add(nodeId);
    this.renderTree();
  },

  // ── CRUD (all protected + undo-tracked) ───────────────────────────────

  async showNewProjectDialog() {
    const html = `<div class="form-row">
      <div class="form-group" style="grid-column:1/-1;"><label>Project Name</label>
        <input type="text" name="name" placeholder="e.g., WT V2" required></div></div>
      <div style="margin-top:1rem;"><p class="text-sm text-muted mb-1">Custom columns (comma-separated, optional):</p>
      <div class="form-row"><div class="form-group"><label>Extra Session Cols</label>
        <input type="text" name="custom_session" placeholder="e.g., gen, inj_date"></div>
      <div class="form-group"><label>Extra Sweep Cols</label>
        <input type="text" name="custom_sweep" placeholder="e.g., opto_protocol"></div></div></div>`;
    const result = await Utils.showModal('New Project', html, {
      protect: true,
      onConfirm: (overlay) => Utils.extractFormData(overlay),
    });
    if (!result?.name) return;
    const parseList = s => s ? s.split(',').map(x => x.trim()).filter(Boolean) : [];
    try {
      await Utils.api('POST', '/api/notebook/projects', {
        data: {}, name: result.name,
        custom_session_columns: parseList(result.custom_session),
        custom_sweep_columns: parseList(result.custom_sweep),
      });
      Utils.toast(`Project "${result.name}" created`, 'success');
      await this.loadProjects();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async showAddSessionForm() {
    if (!this.projectData) return;
    const customCols = this.projectData.custom_session_columns || [];
    const fields = [
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'animal_id', label: 'Animal ID', type: 'text', required: true },
      { key: 'sex', label: 'Sex', type: 'dropdown', options: ['M','F'] },
      { key: 'day', label: 'Day', type: 'number' },
      ...customCols.map(c => ({ key: c, label: c, type: 'text' })),
      { key: 'overall_notes', label: 'Overall Notes', type: 'textarea' },
    ];
    const result = await Utils.showModal('New Session', Utils.formFields(fields), {
      protect: true,
      onConfirm: (overlay) => Utils.extractFormData(overlay),
    });
    if (!result) return;
    this._pushUndo();
    try {
      await Utils.api('POST', `/api/notebook/projects/${this.currentProject}/sessions`, { data: result });
      await this._saveVersion();
      Utils.toast('Session added', 'success');
      await this.loadProjectData();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async editSession(sessionId) {
    const session = this.projectData.sessions.find(s => s.id === sessionId);
    if (!session) return;
    const customCols = this.projectData.custom_session_columns || [];
    const fields = [
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'animal_id', label: 'Animal ID', type: 'text' },
      { key: 'sex', label: 'Sex', type: 'dropdown', options: ['M','F'] },
      { key: 'day', label: 'Day', type: 'number' },
      ...customCols.map(c => ({ key: c, label: c, type: 'text' })),
      { key: 'overall_notes', label: 'Overall Notes', type: 'textarea' },
    ];
    const result = await Utils.showModal('Edit Session', Utils.formFields(fields, session), {
      protect: true,
      onConfirm: (overlay) => Utils.extractFormData(overlay),
    });
    if (!result) return;
    this._pushUndo();
    try {
      await Utils.api('PUT', `/api/notebook/projects/${this.currentProject}/sessions/${sessionId}`, { data: result });
      await this._saveVersion();
      Utils.toast('Session updated', 'success');
      await this.loadProjectData();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async deleteSession(sessionId) {
    if (!await Utils.confirm('Delete this session and all its pipettes/sweeps?')) return;
    this._pushUndo();
    try {
      await Utils.api('DELETE', `/api/notebook/projects/${this.currentProject}/sessions/${sessionId}`);
      await this._saveVersion();
      Utils.toast('Session deleted', 'success');
      await this.loadProjectData();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async showAddPipetteForm(sessionId) {
    const fields = [
      { key: 'pipette', label: 'Pipette #', type: 'number', required: true },
      { key: 'rp', label: 'Rp (MΩ)', type: 'number', step: '0.1' },
      { key: 'depth', label: 'Depth (μm)', type: 'number', step: '0.01' },
      { key: 'ri', label: 'Ri (MΩ)', type: 'number' },
      { key: 'bridge', label: 'Bridge (MΩ)', type: 'number' },
      { key: 'vm', label: 'Vm (mV)', type: 'number' },
    ];
    const result = await Utils.showModal('New Pipette', Utils.formFields(fields), {
      protect: true,
      onConfirm: (overlay) => Utils.extractFormData(overlay),
    });
    if (!result) return;
    this.openNodes.add(sessionId);
    this._pushUndo();
    try {
      await Utils.api('POST', `/api/notebook/projects/${this.currentProject}/sessions/${sessionId}/pipettes`, { data: result });
      await this._saveVersion();
      Utils.toast('Pipette added', 'success');
      await this.loadProjectData();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async editPipette(sessionId, pipetteId) {
    const session = this.projectData.sessions.find(s => s.id === sessionId);
    const pipette = session?.pipettes?.find(p => p.id === pipetteId);
    if (!pipette) return;
    const fields = [
      { key: 'pipette', label: 'Pipette #', type: 'number' },
      { key: 'rp', label: 'Rp (MΩ)', type: 'number', step: '0.1' },
      { key: 'depth', label: 'Depth (μm)', type: 'number', step: '0.01' },
      { key: 'ri', label: 'Ri (MΩ)', type: 'number' },
      { key: 'bridge', label: 'Bridge (MΩ)', type: 'number' },
      { key: 'vm', label: 'Vm (mV)', type: 'number' },
    ];
    const result = await Utils.showModal('Edit Pipette', Utils.formFields(fields, pipette), {
      protect: true,
      onConfirm: (overlay) => Utils.extractFormData(overlay),
    });
    if (!result) return;
    this._pushUndo();
    try {
      await Utils.api('PUT', `/api/notebook/projects/${this.currentProject}/sessions/${sessionId}/pipettes/${pipetteId}`, { data: result });
      await this._saveVersion();
      Utils.toast('Pipette updated', 'success');
      await this.loadProjectData();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async deletePipette(sessionId, pipetteId) {
    if (!await Utils.confirm('Delete this pipette and all its sweeps?')) return;
    this._pushUndo();
    try {
      await Utils.api('DELETE', `/api/notebook/projects/${this.currentProject}/sessions/${sessionId}/pipettes/${pipetteId}`);
      await this._saveVersion();
      Utils.toast('Pipette deleted', 'success');
      await this.loadProjectData();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async showAddSweepForm(sessionId, pipetteId) {
    const customCols = this.projectData.custom_sweep_columns || [];
    const fields = [
      { key: 'sweep', label: 'Sweep #', type: 'number', required: true },
      { key: 'test', label: 'Test', type: 'text', placeholder: 'IV, Movies, Plasticize…' },
      ...customCols.map(c => ({ key: c, label: c, type: 'text' })),
      { key: 'sweep_notes', label: 'Sweep Notes', type: 'textarea' },
    ];
    const result = await Utils.showModal('New Sweep', Utils.formFields(fields), {
      protect: true,
      onConfirm: (overlay) => Utils.extractFormData(overlay),
    });
    if (!result) return;
    this.openNodes.add(sessionId);
    this.openNodes.add(`${sessionId}__${pipetteId}`);
    this._pushUndo();
    try {
      await Utils.api('POST', `/api/notebook/projects/${this.currentProject}/sessions/${sessionId}/pipettes/${pipetteId}/sweeps`, { data: result });
      await this._saveVersion();
      Utils.toast('Sweep added', 'success');
      await this.loadProjectData();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async editSweep(sessionId, pipetteId, sweepId) {
    const session = this.projectData.sessions.find(s => s.id === sessionId);
    const pipette = session?.pipettes?.find(p => p.id === pipetteId);
    const sweep = pipette?.sweeps?.find(sw => sw.id === sweepId);
    if (!sweep) return;
    const customCols = this.projectData.custom_sweep_columns || [];
    const fields = [
      { key: 'sweep', label: 'Sweep #', type: 'number' },
      { key: 'test', label: 'Test', type: 'text' },
      ...customCols.map(c => ({ key: c, label: c, type: 'text' })),
      { key: 'sweep_notes', label: 'Sweep Notes', type: 'textarea' },
    ];
    const result = await Utils.showModal('Edit Sweep', Utils.formFields(fields, sweep), {
      protect: true,
      onConfirm: (overlay) => Utils.extractFormData(overlay),
    });
    if (!result) return;
    this._pushUndo();
    try {
      await Utils.api('PUT', `/api/notebook/projects/${this.currentProject}/sessions/${sessionId}/pipettes/${pipetteId}/sweeps/${sweepId}`, { data: result });
      await this._saveVersion();
      Utils.toast('Sweep updated', 'success');
      await this.loadProjectData();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async deleteSweep(sessionId, pipetteId, sweepId) {
    if (!await Utils.confirm('Delete this sweep?')) return;
    this._pushUndo();
    try {
      await Utils.api('DELETE', `/api/notebook/projects/${this.currentProject}/sessions/${sessionId}/pipettes/${pipetteId}/sweeps/${sweepId}`);
      await this._saveVersion();
      Utils.toast('Sweep deleted', 'success');
      await this.loadProjectData();
    } catch (e) { Utils.toast(e.message, 'error'); }
  },
};
