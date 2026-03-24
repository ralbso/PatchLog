/* ═══════════════════════════════════════════════════════════════════════════
   Planner Module — Gantt chart
   Terminology: "Project" (top-level) → "Task" (subtask/step)
   Unified row layout for perfect label/bar alignment.
   ═══════════════════════════════════════════════════════════════════════════ */

const Planner = {
  timelines: [],
  currentTimeline: null,
  timelineData: null,
  collapsedProjects: new Set(),

  DAY_WIDTH: 32,
  LABEL_WIDTH: 360,

  async init() { await this.loadTimelines(); },

  async loadTimelines() {
    try {
      this.timelines = await Utils.api('GET', '/api/timeline/timelines');
      const sel = document.getElementById('timeline-select');
      sel.innerHTML = `<option value="">Select a timeline…</option>` +
        this.timelines.map(t => `<option value="${t.id}" ${t.id===this.currentTimeline?'selected':''}>${Utils.esc(t.name)}</option>`).join('');
    } catch (e) { Utils.toast('Failed to load timelines: ' + e.message, 'error'); }
  },

  async loadTimeline(timelineId) {
    if (!timelineId) {
      this.currentTimeline = null; this.timelineData = null;
      document.getElementById('btn-add-task').classList.add('hidden');
      document.getElementById('gantt-container').innerHTML = `<div class="empty-state" style="padding:4rem;"><div class="icon">📅</div><p>Select or create a timeline</p></div>`;
      return;
    }
    this.currentTimeline = timelineId;
    try {
      this.timelineData = await Utils.api('GET', `/api/timeline/timelines/${timelineId}`);
      document.getElementById('btn-add-task').classList.remove('hidden');
      this.renderGantt();
    } catch (e) { Utils.toast('Failed to load timeline: ' + e.message, 'error'); }
  },

  /** Push current state to undo before any mutation */
  _pushUndo() {
    if (this.timelineData && this.currentTimeline)
      UndoManager.pushUndo('timeline', this.currentTimeline, this.timelineData);
  },

  async _saveVersion() {
    if (this.timelineData && this.currentTimeline)
      await VersionHistory.save('timeline', this.currentTimeline, this.timelineData);
  },

  _updateUndoRedoButtons() {
    // Planner undo/redo buttons are in the toolbar
    const undoBtn = document.getElementById('tl-undo-btn');
    const redoBtn = document.getElementById('tl-redo-btn');
    if (!undoBtn) return;
    undoBtn.disabled = !UndoManager.canUndo('timeline', this.currentTimeline);
    redoBtn.disabled = !UndoManager.canRedo('timeline', this.currentTimeline);
  },

  async performUndo() {
    if (!this.currentTimeline || !this.timelineData) return;
    const restored = UndoManager.undo('timeline', this.currentTimeline, this.timelineData);
    if (!restored) return;
    this.timelineData = restored;
    await Utils.api('POST', `/api/timeline/timelines/${this.currentTimeline}/restore`, { data: restored });
    this.renderGantt();
    this._updateUndoRedoButtons();
    Utils.toast('Undone', 'info');
  },

  async performRedo() {
    if (!this.currentTimeline || !this.timelineData) return;
    const restored = UndoManager.redo('timeline', this.currentTimeline, this.timelineData);
    if (!restored) return;
    this.timelineData = restored;
    await Utils.api('POST', `/api/timeline/timelines/${this.currentTimeline}/restore`, { data: restored });
    this.renderGantt();
    this._updateUndoRedoButtons();
    Utils.toast('Redone', 'info');
  },

  async showVersionHistory() {
    if (!this.currentTimeline) return;
    await VersionHistory.showBrowser('timeline', this.currentTimeline, async (kind, itemId, filename) => {
      await this._saveVersion();
      const data = await VersionHistory.get(kind, itemId, filename);
      if (!data) return;
      this._pushUndo();
      this.timelineData = data;
      await Utils.api('POST', `/api/timeline/timelines/${this.currentTimeline}/restore`, { data });
      this.renderGantt();
      Utils.toast('Version restored', 'success');
    });
  },

  // ── Colors ────────────────────────────────────────────────────────────

  _getProjectColor(project) {
    return project.color || Utils.config?.gantt_colors?.[0] || '#00d4aa';
  },

  _getTaskBarStyle(project, task) {
    const color = this._getProjectColor(project);
    if (!task.workweek_dependent) {
      // Passive/background task: same hue, lower opacity, striped pattern
      return `background:repeating-linear-gradient(135deg,${color}88,${color}88 4px,${color}44 4px,${color}44 8px);`;
    }
    // Active/workday task: solid project color
    return `background:${color};`;
  },

  // ── Gantt rendering ───────────────────────────────────────────────────

  renderGantt() {
    const container = document.getElementById('gantt-container');
    if (!this.timelineData?.tasks?.length) {
      container.innerHTML = `<div class="empty-state" style="padding:3rem;"><div class="icon">📋</div><p>No projects yet. Click "+ Add Project".</p></div>`;
      return;
    }

    const { startDate, totalDays } = this._getDateRange();
    const chartWidth = totalDays * this.DAY_WIDTH;
    const totalWidth = this.LABEL_WIDTH + chartWidth;

    // Build rows (projects = top-level "tasks" in JSON, tasks = "subtasks")
    const rows = [];
    for (const project of this.timelineData.tasks) {
      rows.push({ type: 'project', project });
      if (!this.collapsedProjects.has(project.id))
        (project.subtasks || []).forEach((task, idx) =>
          rows.push({ type: 'task', project, task, index: idx }));
    }

    // Date headers
    const today = new Date(); today.setHours(0,0,0,0);
    let todayOffset = -1;
    const dateHeaders = [];
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(startDate); d.setDate(d.getDate() + i);
      const isWeekend = d.getDay() === 0 || d.getDay() === 6;
      const isToday = d.getTime() === today.getTime();
      if (isToday) todayOffset = i;
      dateHeaders.push({ label: d.getDate(), isWeekend, isToday, date: d });
    }

    // Month markers
    const months = []; let lastM = '';
    dateHeaders.forEach((d, i) => {
      const k = d.date.toLocaleDateString('en', { month: 'short', year: 'numeric' });
      if (k !== lastM) { months.push({ label: k, offset: i }); lastM = k; }
    });

    // Header height = month row (20) + date row (28) = 48px
    container.innerHTML = `
      <div class="gantt-scroll" style="overflow:auto;height:100%;">
        <div style="min-width:${totalWidth}px;">
          <!-- Unified header row -->
          <div class="gantt-unified-header">
            <div class="gantt-label-cell gantt-header-label">
              <span class="gantt-col-task">Project</span>
              <span class="gantt-col-days">Days</span>
              <span class="gantt-col-owner">Owner</span>
            </div>
            <div class="gantt-header-dates" style="width:${chartWidth}px;">
              <div class="gantt-month-row">${months.map((m, i) => {
                const next = months[i+1]?.offset ?? totalDays;
                return `<div style="width:${(next-m.offset)*this.DAY_WIDTH}px;">${m.label}</div>`;
              }).join('')}</div>
              <div class="gantt-date-row">${dateHeaders.map(d =>
                `<div class="gantt-date-cell ${d.isWeekend?'weekend':''} ${d.isToday?'today':''}" style="width:${this.DAY_WIDTH}px;">${d.label}</div>`
              ).join('')}</div>
            </div>
          </div>
          <!-- Data rows -->
          <div class="gantt-body">
            ${rows.map(r => this._unifiedRow(r, startDate, chartWidth, dateHeaders, todayOffset)).join('')}
          </div>
        </div>
      </div>`;

    // Scroll to today
    if (todayOffset >= 0) {
      const s = container.querySelector('.gantt-scroll');
      if (s) s.scrollLeft = Math.max(0, this.LABEL_WIDTH + todayOffset * this.DAY_WIDTH - 400);
    }
  },

  _unifiedRow(row, startDate, chartWidth, dateHeaders, todayOffset) {
    const isProject = row.type === 'project';
    const rowClass = isProject ? 'gantt-urow project-row' : 'gantt-urow';

    let labelHtml;
    if (isProject) {
      const p = row.project;
      const collapsed = this.collapsedProjects.has(p.id);
      const color = this._getProjectColor(p);
      const n = (p.subtasks || []).length;
      labelHtml = `
        <span class="gantt-col-task">
          <span class="gantt-fold-btn" onclick="Planner.toggleFold('${p.id}')">${collapsed ? '▸' : '▾'}</span>
          <span class="gantt-project-color" style="background:${color};"></span>
          <span class="subtask-name" title="${Utils.esc(p.name)}">${Utils.esc(p.name)}</span>
          <span class="text-xs text-muted">(${n})</span>
        </span>
        <span class="gantt-col-days"></span>
        <span class="gantt-col-owner">
          <button class="btn-icon btn-sm" onclick="Planner.showAddTaskDialog('${p.id}')" title="Add task">+</button>
          <button class="btn-icon btn-sm" onclick="Planner.editProject('${p.id}')" title="Edit">✏️</button>
          <button class="btn-icon btn-sm danger" onclick="Planner.deleteProject('${p.id}')" title="Delete">🗑</button>
        </span>`;
    } else {
      const t = row.task;
      const isPassive = !t.workweek_dependent;
      labelHtml = `
        <span class="gantt-col-task" style="padding-left:2rem;">
          ${isPassive ? '<span class="task-passive-tag">⏳</span>' : ''}
          <span class="subtask-name" title="${Utils.esc(t.name)}">${Utils.esc(t.name)}</span>
        </span>
        <span class="gantt-col-days">${t.duration_days || ''}</span>
        <span class="gantt-col-owner">
          <span class="owner-tag">${Utils.esc(t.owner || '')}</span>
          <div class="subtask-actions">
            <button class="btn-icon btn-sm" onclick="Planner.editTask('${row.project.id}','${t.id}')" title="Edit">✏️</button>
            <button class="btn-icon btn-sm danger" onclick="Planner.deleteTask('${row.project.id}','${t.id}')" title="Delete">🗑</button>
          </div>
        </span>`;
    }

    // Bar
    let barHtml = '';
    if (!isProject && row.task.start) {
      const t = row.task;
      const d = new Date(t.start);
      const offset = Math.ceil((d - startDate) / 864e5);
      const width = Math.max((t.duration_days || 1) * this.DAY_WIDTH, 8);
      const style = this._getTaskBarStyle(row.project, t);
      const lbl = t.duration_days > 2 ? Utils.esc(t.name) : '';
      barHtml = `<div class="gantt-bar" style="left:${offset*this.DAY_WIDTH}px;width:${width}px;${style}"
        title="${Utils.esc(t.name)} — ${t.duration_days}d${t.hours ? ` (${t.hours}h)` : ''}${!t.workweek_dependent ? ' (passive)' : ''}"
        onclick="Planner.editTask('${row.project.id}','${t.id}')">${lbl}</div>`;
    }

    // Weekend stripes + today line
    const stripes = dateHeaders.map((d, i) => d.isWeekend ?
      `<div class="gantt-weekend-stripe" style="left:${i*this.DAY_WIDTH}px;width:${this.DAY_WIDTH}px;"></div>` : '').join('');
    const todayLine = todayOffset >= 0 ?
      `<div class="gantt-today-line" style="left:${todayOffset*this.DAY_WIDTH + this.DAY_WIDTH/2}px;"></div>` : '';

    return `<div class="${rowClass}">
      <div class="gantt-label-cell">${labelHtml}</div>
      <div class="gantt-bars-cell" style="width:${chartWidth}px;position:relative;">
        ${stripes}${todayLine}${barHtml}
      </div>
    </div>`;
  },

  _getDateRange() {
    let min = null, max = null;
    for (const p of this.timelineData.tasks) for (const t of p.subtasks || []) {
      if (!t.start) continue;
      const d = new Date(t.start);
      if (!min || d < min) min = new Date(d);
      const e = new Date(d); e.setDate(e.getDate() + (t.duration_days || 1));
      if (!max || e > max) max = new Date(e);
    }
    if (!min) { min = new Date(); max = new Date(); max.setDate(max.getDate() + 30); }
    const startDate = new Date(min); startDate.setDate(startDate.getDate() - 5);
    const endDate = new Date(max); endDate.setDate(endDate.getDate() + 5);
    return { startDate, endDate, totalDays: Math.ceil((endDate - startDate) / 864e5) };
  },

  toggleFold(projectId) {
    if (this.collapsedProjects.has(projectId)) this.collapsedProjects.delete(projectId);
    else this.collapsedProjects.add(projectId);
    this.renderGantt();
  },

  // ── Color picker ──────────────────────────────────────────────────────

  _colorPicker(sel) {
    const colors = Utils.config?.gantt_colors || ['#00d4aa'];
    return `<div class="color-picker-grid">${colors.map(c =>
      `<div class="color-swatch ${c===sel?'selected':''}" style="background:${c};" data-color="${c}" onclick="Planner._selectColor(this)"></div>`
    ).join('')}</div><input type="hidden" name="color" value="${sel || colors[0]}">`;
  },
  _selectColor(el) {
    el.closest('.color-picker-grid').querySelectorAll('.color-swatch').forEach(s => s.classList.remove('selected'));
    el.classList.add('selected');
    el.closest('.modal-body').querySelector('input[name="color"]').value = el.dataset.color;
  },

  // ── CRUD — Projects (stored as "tasks" in JSON) ──────────────────────

  async showNewTimelineDialog() {
    const html = `<div class="form-group"><label>Timeline Name</label>
      <input type="text" name="name" placeholder="e.g., Spring 2026 Experiments" required></div>`;
    const r = await Utils.showModal('New Timeline', html, { onConfirm: o => Utils.extractFormData(o) });
    if (!r?.name) return;
    try {
      const tl = await Utils.api('POST', '/api/timeline/timelines', { name: r.name });
      Utils.toast(`Timeline "${r.name}" created`, 'success');
      await this.loadTimelines();
      document.getElementById('timeline-select').value = tl.id;
      this.loadTimeline(tl.id);
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async showAddProjectDialog() {
    const dc = Utils.config?.gantt_colors?.[this.timelineData.tasks.length % (Utils.config?.gantt_colors?.length || 1)] || '#00d4aa';
    const html = `<div class="form-row">
      <div class="form-group" style="grid-column:1/-1;"><label>Project Name</label>
        <input type="text" name="name" placeholder="e.g., ChRmine-oScarlet for patching" required></div>
      <div class="form-group" style="grid-column:1/-1;"><label>Description</label>
        <textarea name="description" rows="2" placeholder="Details, mouse counts, etc."></textarea></div>
      <div class="form-group" style="grid-column:1/-1;"><label>Color</label>${this._colorPicker(dc)}</div>
    </div>`;
    const r = await Utils.showModal('New Project', html, { protect: true, onConfirm: o => Utils.extractFormData(o) });
    if (!r?.name) return;
    this._pushUndo();
    try {
      await Utils.api('POST', `/api/timeline/timelines/${this.currentTimeline}/tasks`, { data: r });
      await this._saveVersion();
      Utils.toast('Project added', 'success');
      await this.loadTimeline(this.currentTimeline);
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async editProject(projectId) {
    const project = this.timelineData.tasks.find(t => t.id === projectId);
    if (!project) return;
    const html = `<div class="form-row">
      ${Utils.formFields([{ key: 'name', label: 'Project Name', type: 'text' }, { key: 'description', label: 'Description', type: 'textarea' }], project)}
      <div class="form-group" style="grid-column:1/-1;"><label>Color</label>${this._colorPicker(this._getProjectColor(project))}</div>
    </div>`;
    const r = await Utils.showModal('Edit Project', html, { protect: true, onConfirm: o => Utils.extractFormData(o) });
    if (!r) return;
    this._pushUndo();
    try {
      await Utils.api('PUT', `/api/timeline/timelines/${this.currentTimeline}/tasks/${projectId}`, { data: r });
      await this._saveVersion();
      Utils.toast('Project updated', 'success');
      await this.loadTimeline(this.currentTimeline);
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async deleteProject(projectId) {
    if (!await Utils.confirm('Delete this project and all its tasks?')) return;
    this._pushUndo();
    try {
      await Utils.api('DELETE', `/api/timeline/timelines/${this.currentTimeline}/tasks/${projectId}`);
      await this._saveVersion();
      Utils.toast('Project deleted', 'success');
      await this.loadTimeline(this.currentTimeline);
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  // ── CRUD — Tasks (stored as "subtasks" in JSON) ──────────────────────

  async showAddTaskDialog(projectId) {
    const fields = [
      { key: 'name', label: 'Task Name', type: 'text', required: true, placeholder: 'Injections, Expression, Patching…' },
      { key: 'start', label: 'Start Date', type: 'date', required: true },
      { key: 'duration_days', label: 'Duration (days)', type: 'number', default: 1 },
      { key: 'owner', label: 'Owner', type: 'text', placeholder: 'RM, WL, CY…' },
      { key: 'hours', label: 'Hours (estimated)', type: 'number' },
      { key: 'workweek_dependent', label: 'Workday-dependent (active work, not passive)', type: 'checkbox', default: true },
    ];
    const r = await Utils.showModal('New Task', Utils.formFields(fields), {
      protect: true,
      onConfirm: o => { const d = Utils.extractFormData(o); d.workweek_dependent = !!d.workweek_dependent; d.duration_days = parseInt(d.duration_days) || 1; d.hours = parseFloat(d.hours) || 0; return d; },
    });
    if (!r?.name) return;
    this._pushUndo();
    try {
      await Utils.api('POST', `/api/timeline/timelines/${this.currentTimeline}/tasks/${projectId}/subtasks`, { data: r });
      await this._saveVersion();
      Utils.toast('Task added', 'success');
      await this.loadTimeline(this.currentTimeline);
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async editTask(projectId, taskId) {
    const project = this.timelineData.tasks.find(t => t.id === projectId);
    const task = project?.subtasks?.find(s => s.id === taskId);
    if (!task) return;
    const fields = [
      { key: 'name', label: 'Task Name', type: 'text' },
      { key: 'start', label: 'Start Date', type: 'date' },
      { key: 'duration_days', label: 'Duration (days)', type: 'number' },
      { key: 'owner', label: 'Owner', type: 'text' },
      { key: 'hours', label: 'Hours (estimated)', type: 'number' },
      { key: 'workweek_dependent', label: 'Workday-dependent (active work)', type: 'checkbox' },
    ];
    const r = await Utils.showModal('Edit Task', Utils.formFields(fields, task), {
      protect: true,
      onConfirm: o => { const d = Utils.extractFormData(o); d.workweek_dependent = !!d.workweek_dependent; d.duration_days = parseInt(d.duration_days) || 1; d.hours = parseFloat(d.hours) || 0; return d; },
    });
    if (!r) return;
    this._pushUndo();
    try {
      await Utils.api('PUT', `/api/timeline/timelines/${this.currentTimeline}/tasks/${projectId}/subtasks/${taskId}`, { data: r });
      await this._saveVersion();
      Utils.toast('Task updated', 'success');
      await this.loadTimeline(this.currentTimeline);
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  async deleteTask(projectId, taskId) {
    if (!await Utils.confirm('Delete this task?')) return;
    this._pushUndo();
    try {
      await Utils.api('DELETE', `/api/timeline/timelines/${this.currentTimeline}/tasks/${projectId}/subtasks/${taskId}`);
      await this._saveVersion();
      Utils.toast('Task deleted', 'success');
      await this.loadTimeline(this.currentTimeline);
    } catch (e) { Utils.toast(e.message, 'error'); }
  },
};
