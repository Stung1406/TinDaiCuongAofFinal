/* =========================================================
   ônthi.tin — Ôn tập Tin học đại cương
   Ứng dụng tĩnh: HTML + CSS + JavaScript thuần (không cần build)
   ========================================================= */
(function () {
  'use strict';

  const DATA = window.QUIZ_DATA;
  if (!DATA || !Array.isArray(DATA.questions)) {
    document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif">Không tải được dữ liệu câu hỏi. Hãy chắc chắn file <strong>questions.js</strong> nằm cạnh <strong>index.html</strong>.</p>';
    return;
  }

  const QUESTIONS = DATA.questions;
  const QUESTION_BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));
  const CHAPTER_BY_ID = new Map(DATA.chapters.map((c) => [c.id, c]));
  const SECTION_BY_ID = new Map(DATA.sections.map((s) => [s.id, s]));
  const LETTERS = ['A', 'B', 'C', 'D'];
  const MODE_LABEL = { practice: 'Luyện tập', exam: 'Thi thử' };
  const STORAGE_KEYS = {
    session: 'ontin_session_v1',
    history: 'ontin_history_v1',
    stats: 'ontin_stats_v1',
  };
  const COUNTS = [10, 20, 30, 50, 'all'];
  const DURATIONS = [15, 30, 45, 60, 0];

  const $ = (id) => document.getElementById(id);

  const state = {
    view: 'home',
    session: null,
    result: null,
    history: [],
    stats: {},
    setup: {
      scope: 'all',
      count: 20,
      mode: 'practice',
      duration: 30,
      durationTouched: false,
      shuffleQuestions: true,
      shuffleOptions: true,
    },
    reviewFilter: 'all',
    timerId: null,
    lastTickPersist: 0,
    confirmCallback: null,
    toastTimer: null,
  };

  /* ---------------- Tiện ích chung ---------------- */
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
  }
  function svgIcon(name, extraClass = '') {
    return `<svg class="icon${extraClass ? ' ' + extraClass : ''}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }
  /** Chuyển một đoạn markdown đơn giản (code, bold, chỉ số dưới) sang HTML an toàn. */
  function renderInline(text) {
    const codes = [];
    let safe = esc(text);
    safe = safe.replace(/`([^`]+)`/g, (_, code) => {
      codes.push(`<code>${code}</code>`);
      return `\uE000${codes.length - 1}\uE001`;
    });
    safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/\$([^$<>]*?)_(\d+)([^$<>]*?)\$/g, '$1<sub>$2</sub>$3');
    safe = safe.replace(/\uE000(\d+)\uE001/g, (_, index) => codes[Number(index)]);
    return safe;
  }
  function shuffleArray(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  function pad2(num) {
    return String(num).padStart(2, '0');
  }
  function formatClock(totalSec) {
    const sec = Math.max(0, Math.round(Number(totalSec) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
  }
  function formatScore(score) {
    const n = Number(score) || 0;
    return (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');
  }
  function formatDurationLabel(totalSec) {
    const sec = Math.max(0, Math.round(Number(totalSec) || 0));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m === 0) return `${s} giây`;
    if (s === 0) return `${m} phút`;
    return `${m} phút ${s} giây`;
  }
  function formatDateTime(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat('vi-VN', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
      }).format(d);
    } catch (_) {
      return d.toLocaleString();
    }
  }
  function plural(count, noun) {
    return `${count} ${noun}`;
  }

  /* ---------------- Lưu trữ localStorage ---------------- */
  function loadJSON(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }
  function saveJSON(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (_) {
      return false;
    }
  }
  function removeKey(key) {
    try { window.localStorage.removeItem(key); } catch (_) { /* bỏ qua */ }
  }

  function loadHistory() {
    const raw = loadJSON(STORAGE_KEYS.history, []);
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => item && typeof item === 'object' && Number.isFinite(Number(item.score)) && Number.isFinite(Number(item.total)));
  }
  function loadStats() {
    const raw = loadJSON(STORAGE_KEYS.stats, {});
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }
  function saveStats() {
    saveJSON(STORAGE_KEYS.stats, state.stats);
  }
  function applyQuestionStat(questionId, correct) {
    const key = String(questionId);
    const prev = state.stats[key] || { attempts: 0, correct: 0 };
    state.stats[key] = { attempts: (Number(prev.attempts) || 0) + 1, correct: (Number(prev.correct) || 0) + (correct ? 1 : 0) };
  }

  function loadSession() {
    const raw = loadJSON(STORAGE_KEYS.session, null);
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items) || raw.items.length === 0 || raw.finished) return null;
    const cleanItems = [];
    raw.items.forEach((item) => {
      if (!item || !QUESTION_BY_ID.has(Number(item.id))) return;
      let order = Array.isArray(item.order) ? item.order.filter((k) => LETTERS.includes(k)) : [];
      if (order.length !== 4 || new Set(order).size !== 4) order = LETTERS.slice();
      cleanItems.push({ id: Number(item.id), order });
    });
    if (!cleanItems.length) return null;
    if (!raw.config || !['practice', 'exam'].includes(raw.config.mode)) return null;
    const count = cleanItems.length;
    const durationSec = raw.config.mode === 'exam' && Number(raw.config.durationSec) > 0 ? Number(raw.config.durationSec) : null;
    const answers = {};
    const rawAnswers = raw.answers && typeof raw.answers === 'object' ? raw.answers : {};
    cleanItems.forEach((item) => {
      const picked = rawAnswers[String(item.id)];
      if (LETTERS.includes(picked)) answers[String(item.id)] = picked;
    });
    const checked = {};
    if (raw.config.mode === 'practice' && raw.checked && typeof raw.checked === 'object') {
      cleanItems.forEach((item) => {
        if (raw.checked[String(item.id)] && answers[String(item.id)]) checked[String(item.id)] = true;
      });
    }
    const flagged = Array.isArray(raw.flagged) ? raw.flagged.map(Number).filter((id) => cleanItems.some((item) => item.id === id)) : [];
    const current = Math.min(Math.max(0, Number(raw.current) || 0), count - 1);
    return {
      id: String(raw.id || `s${Date.now()}`),
      config: {
        scope: String(raw.config.scope || 'all'),
        requestedCount: raw.config.requestedCount === 'all' ? 'all' : (Number(raw.config.requestedCount) || count),
        mode: raw.config.mode,
        durationSec,
        shuffleQuestions: raw.config.shuffleQuestions !== false,
        shuffleOptions: raw.config.shuffleOptions !== false,
        questionIds: Array.isArray(raw.config.questionIds) ? raw.config.questionIds.map(Number).filter((id) => QUESTION_BY_ID.has(id)) : null,
        focusLabel: typeof raw.config.focusLabel === 'string' ? raw.config.focusLabel : '',
      },
      items: cleanItems,
      answers,
      checked,
      flagged,
      current,
      startedAt: Number(raw.startedAt) || Date.now(),
      elapsedSec: Math.max(0, Number(raw.elapsedSec) || 0),
      remainingSec: durationSec != null ? Math.max(0, Math.min(durationSec, Number(raw.remainingSec ?? durationSec))) : 0,
      finished: false,
      savedAt: Number(raw.savedAt) || Date.now(),
    };
  }
  function persistSession() {
    if (!state.session || state.session.finished) return;
    state.session.savedAt = Date.now();
    saveJSON(STORAGE_KEYS.session, state.session);
  }
  function dropSavedSession() {
    removeKey(STORAGE_KEYS.session);
  }

  /* ---------------- Phạm vi & câu hỏi ---------------- */
  function getQuestionsForScope(scope) {
    if (scope === 'all') return QUESTIONS.slice();
    if (scope.startsWith('chapter:')) {
      const id = Number(scope.split(':')[1]);
      return QUESTIONS.filter((q) => q.chapter === id);
    }
    if (scope.startsWith('section:')) {
      const id = scope.slice('section:'.length);
      return QUESTIONS.filter((q) => q.section === id);
    }
    return [];
  }
  function getScopeMeta(scope, focusLabel = '') {
    if (scope === 'all') {
      return { title: 'Toàn bộ chương trình', full: 'Toàn bộ chương trình · 300 câu', short: 'Tổng hợp' };
    }
    if (scope.startsWith('chapter:')) {
      const chapter = CHAPTER_BY_ID.get(Number(scope.split(':')[1]));
      if (chapter) {
        return {
          title: `Chương ${chapter.id}: ${chapter.shortName}`,
          full: `Chương ${chapter.id} · ${chapter.name} (${chapter.count} câu)`,
          short: `Chương ${chapter.id}`,
        };
      }
    }
    if (scope.startsWith('section:')) {
      const section = SECTION_BY_ID.get(scope.slice('section:'.length));
      if (section) {
        const chapter = CHAPTER_BY_ID.get(Number(section.id.split('.')[0]));
        return {
          title: `${section.number} ${section.name}`,
          full: `Chương ${chapter.id} · ${section.number} ${section.name} (${section.count} câu)`,
          short: `Chuyên đề ${section.number}`,
        };
      }
    }
    if (scope === 'custom') {
      const label = focusLabel || 'Bộ câu hỏi tùy chỉnh';
      return { title: label, full: label, short: label };
    }
    return { title: 'Bài luyện tập', full: 'Bài luyện tập', short: 'Bài luyện tập' };
  }
  function scopeIsValid(scope) {
    if (scope === 'all') return true;
    if (scope.startsWith('chapter:')) return CHAPTER_BY_ID.has(Number(scope.split(':')[1]));
    if (scope.startsWith('section:')) return SECTION_BY_ID.has(scope.slice('section:'.length));
    return false;
  }
  function correctLetterFor(item) {
    const question = QUESTION_BY_ID.get(item.id);
    return LETTERS[item.order.indexOf(question.answer)];
  }
  function optionEntries(item) {
    const question = QUESTION_BY_ID.get(item.id);
    return LETTERS.map((letter, index) => ({
      letter,
      originalKey: item.order[index],
      text: question.options[item.order[index]],
    }));
  }
  function isAnswerCorrect(item, displayLetter) {
    return displayLetter === correctLetterFor(item);
  }
  function countAnswered(session) {
    return session.items.reduce((total, item) => total + (session.answers[String(item.id)] ? 1 : 0), 0);
  }
  function isItemChecked(session, item) {
    return session.config.mode === 'practice' && Boolean(session.checked[String(item.id)]);
  }

  /* ---------------- Hộp thoại, toast, điều hướng view ---------------- */
  function syncBodyScroll() {
    const hasDialog = Boolean(document.querySelector('dialog[open]'));
    const drawerOpen = $('examSidebar') && $('examSidebar').classList.contains('is-open');
    document.body.classList.toggle('no-scroll', hasDialog || drawerOpen);
  }
  function openDialog(id) {
    const dialog = $(id);
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    syncBodyScroll();
  }
  function closeDialog(id) {
    const dialog = $(id);
    if (dialog && dialog.open) dialog.close();
    syncBodyScroll();
  }
  function showToast(message, type = 'info', iconName = 'info') {
    const toast = $('toast');
    toast.className = 'toast' + (type === 'error' ? ' is-error' : type === 'success' ? ' is-success' : '');
    toast.innerHTML = `${svgIcon(iconName)}<span>${esc(message)}</span>`;
    toast.hidden = false;
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3000);
  }
  function showView(name) {
    state.view = name;
    $('siteHeader').hidden = name !== 'home';
    $('homeView').hidden = name !== 'home';
    $('examView').hidden = name !== 'exam';
    $('resultView').hidden = name !== 'result';
    document.body.classList.toggle('is-exam', name === 'exam');
    closeSidebar();
    window.scrollTo(0, 0);
  }
  function goHome() {
    stopTimer();
    closeSidebar();
    state.result = null;
    showView('home');
    renderHome();
  }

  /* ---------------- Trang chủ ---------------- */
  function renderChapters() {
    $('chapterGrid').innerHTML = DATA.chapters.map((chapter) => `
      <article class="chapter-card theme-${esc(chapter.theme)}">
        <div class="chapter-top">
          <span class="chapter-ico">${svgIcon(chapter.icon)}</span>
          <span class="chapter-no" aria-hidden="true">${pad2(chapter.id)}</span>
        </div>
        <h3>${esc(chapter.name)}</h3>
        <p class="chapter-desc">${esc(chapter.description)}</p>
        <div class="chapter-sections">
          ${chapter.sections.map((section) => `
            <button type="button" class="section-row" data-action="open-setup" data-scope="section:${esc(section.id)}" title="Luyện chuyên đề ${esc(section.number)}: ${esc(section.name)}">
              <span class="sec-code">${esc(section.number)}</span>
              <span class="sec-name">${esc(section.name)}</span>
              <span class="sec-count">${section.count} câu</span>
              <span class="sec-play">${svgIcon('play')}</span>
            </button>`).join('')}
        </div>
        <div class="chapter-progress">
          <div class="chapter-progress-row">
            <span>Đã luyện <strong data-chapter-done="${chapter.id}">0</strong>/${chapter.count} câu</span>
            <span data-chapter-percent="${chapter.id}">0%</span>
          </div>
          <div class="progress-track"><i data-chapter-bar="${chapter.id}" style="width:0%"></i></div>
        </div>
        <button type="button" class="btn" data-action="open-setup" data-scope="chapter:${chapter.id}">
          Luyện chương này ${svgIcon('arrow-right')}
        </button>
      </article>`).join('');
  }

  function renderResumeBanner() {
    const banner = $('resumeBanner');
    const session = state.session;
    if (!session || session.finished) {
      banner.hidden = true;
      banner.innerHTML = '';
      return;
    }
    const meta = getScopeMeta(session.config.scope, session.config.focusLabel);
    const answered = countAnswered(session);
    const total = session.items.length;
    const timeInfo = session.config.mode === 'exam' && session.config.durationSec != null
      ? `còn ${formatClock(session.remainingSec)}`
      : `đã làm ${formatClock(session.elapsedSec)}`;
    banner.hidden = false;
    banner.innerHTML = `
      <span class="resume-ico">${svgIcon(session.config.mode === 'exam' ? 'clock' : 'edit')}</span>
      <div class="resume-info">
        <strong>Bài đang làm dở: ${MODE_LABEL[session.config.mode]} · ${esc(meta.title)}</strong>
        <small>Đã làm ${answered}/${total} câu · ${timeInfo} · lưu lúc ${esc(formatDateTime(session.savedAt))}</small>
      </div>
      <div class="resume-actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="resume-session">Làm tiếp ${svgIcon('arrow-right')}</button>
        <button type="button" class="btn-text danger" data-action="discard-session">Hủy</button>
      </div>`;
  }

  function scoreTone(score) {
    if (score >= 8) return 'is-high';
    if (score >= 5) return 'is-mid';
    return 'is-low';
  }

  function renderHistory() {
    const list = $('historyList');
    const summary = $('historySummary');
    const clearBtn = $('clearHistoryBtn');
    const history = state.history;
    const best = history.length ? Math.max(...history.map((item) => Number(item.score) || 0)) : 0;
    const avgAccuracy = history.length
      ? Math.round(history.reduce((sum, item) => sum + ((Number(item.correct) || 0) / Math.max(1, Number(item.total) || 1)) * 100, 0) / history.length)
      : 0;
    summary.textContent = history.length
      ? `${plural(history.length, 'bài')} đã hoàn thành · Điểm cao nhất ${formatScore(best)} · Độ chính xác TB ${avgAccuracy}%`
      : 'Chưa có bài nào được hoàn thành.';
    clearBtn.hidden = history.length === 0;

    if (!history.length) {
      list.innerHTML = `
        <div class="history-empty">
          <span class="history-empty-ico">${svgIcon('history')}</span>
          <strong>Chưa có bài làm nào</strong>
          <p>Hoàn thành bài luyện tập hoặc bài thi thử đầu tiên, kết quả sẽ được lưu tại đây để bạn theo dõi tiến bộ.</p>
        </div>`;
      return;
    }
    list.innerHTML = history.slice(0, 5).map((item) => {
      const isExam = item.mode === 'exam';
      const score = Number(item.score) || 0;
      return `
        <div class="history-item">
          <span class="history-mode ${isExam ? 'is-exam' : ''}">${svgIcon(isExam ? 'clock' : 'edit')}</span>
          <div class="history-info">
            <strong>${MODE_LABEL[item.mode] || 'Luyện tập'} · ${esc(item.title || 'Bài làm')}</strong>
            <small>${item.total} câu · ${item.correct} đúng · ${item.skipped} bỏ qua · ${esc(formatDateTime(item.createdAt))}</small>
          </div>
          <div class="history-score">
            <strong class="${scoreTone(score)}">${formatScore(score)}</strong>
            <small>điểm</small>
          </div>
        </div>`;
    }).join('');
  }

  function renderHome() {
    $('statTotalQuestions').textContent = DATA.meta.totalQuestions;
    $('statTotalChapters').textContent = DATA.chapters.length;
    $('statTotalSections').textContent = DATA.sections.length;
    const best = state.history.length ? Math.max(...state.history.map((item) => Number(item.score) || 0)) : null;
    $('statBestScore').textContent = best == null ? '--' : formatScore(best);

    DATA.chapters.forEach((chapter) => {
      const done = chapter.sections.reduce((total, section) => {
        for (let id = section.from; id <= section.to; id += 1) {
          if (state.stats[String(id)] && state.stats[String(id)].attempts > 0) total += 1;
        }
        return total;
      }, 0);
      const percent = Math.round((done / chapter.count) * 100);
      const doneEl = document.querySelector(`[data-chapter-done="${chapter.id}"]`);
      const percentEl = document.querySelector(`[data-chapter-percent="${chapter.id}"]`);
      const barEl = document.querySelector(`[data-chapter-bar="${chapter.id}"]`);
      if (doneEl) doneEl.textContent = done;
      if (percentEl) percentEl.textContent = `${percent}%`;
      if (barEl) barEl.style.width = `${percent}%`;
    });
    renderResumeBanner();
    renderHistory();
  }

  /* ---------------- Thiết lập bài làm ---------------- */
  function suggestDuration(questionCount) {
    if (questionCount <= 20) return 15;
    if (questionCount <= 30) return 30;
    if (questionCount <= 50) return 45;
    return 60;
  }
  function actualCountForSetup() {
    const available = getQuestionsForScope(state.setup.scope).length;
    return state.setup.count === 'all' ? available : Math.min(Number(state.setup.count), available);
  }
  function normalizeSetupCount() {
    const available = getQuestionsForScope(state.setup.scope).length;
    if (state.setup.count === 'all') return;
    const numericChoices = [50, 30, 20, 10];
    if (Number(state.setup.count) > available) {
      state.setup.count = numericChoices.find((value) => value <= available) || 'all';
    }
  }

  function buildScopeSelect() {
    const select = $('scopeSelect');
    select.innerHTML = `
      <option value="all">Toàn bộ chương trình — ${DATA.meta.totalQuestions} câu</option>
      <optgroup label="Theo chương">
        ${DATA.chapters.map((c) => `<option value="chapter:${c.id}">Chương ${c.id} · ${esc(c.name)} — ${c.count} câu</option>`).join('')}
      </optgroup>
      <optgroup label="Theo chuyên đề">
        ${DATA.sections.map((s) => {
          const c = CHAPTER_BY_ID.get(Number(s.id.split('.')[0]));
          return `<option value="section:${esc(s.id)}">${esc(s.number)} ${esc(s.name)} — ${s.count} câu (Chương ${c.id})</option>`;
        }).join('')}
      </optgroup>`;

    $('scopeQuick').innerHTML = [
      { scope: 'all', label: 'Tất cả' },
      ...DATA.chapters.map((c) => ({ scope: `chapter:${c.id}`, label: `Chương ${c.id}` })),
    ].map((chip) => `<button type="button" class="quick-chip" data-quick-scope="${chip.scope}">${esc(chip.label)}</button>`).join('');
    $('timeOptions').innerHTML = DURATIONS.map((minutes) => `
      <button type="button" class="seg-btn" data-time="${minutes}">${minutes === 0 ? 'Không giới hạn' : `${minutes} phút`}</button>`).join('');
  }

  function updateSetupUI() {
    const setup = state.setup;
    const available = getQuestionsForScope(setup.scope).length;
    const count = actualCountForSetup();
    const meta = getScopeMeta(setup.scope);

    $('scopeSelect').value = setup.scope;
    document.querySelectorAll('[data-quick-scope]').forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.quickScope === setup.scope);
    });
    $('scopeAvailable').textContent = `· ${available} câu có sẵn`;

    $('countOptions').innerHTML = COUNTS.map((value) => {
      const isAll = value === 'all';
      const disabled = !isAll && value > available;
      const active = setup.count === value;
      const label = isAll ? `Tất cả (${available})` : String(value);
      return `<button type="button" class="seg-btn${active ? ' is-active' : ''}" data-count="${value}" ${disabled ? 'disabled' : ''} aria-pressed="${active}">${label}</button>`;
    }).join('');

    document.querySelectorAll('input[name="setupMode"]').forEach((input) => {
      input.checked = input.value === setup.mode;
    });
    $('timeBlock').hidden = setup.mode !== 'exam';
    if (setup.mode === 'exam' && !setup.durationTouched) {
      setup.duration = suggestDuration(count);
    }
    $('timeOptions').querySelectorAll('[data-time]').forEach((button) => {
      const active = Number(button.dataset.time) === Number(setup.duration);
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });

    $('shuffleQuestions').checked = setup.shuffleQuestions;
    $('shuffleOptions').checked = setup.shuffleOptions;

    const timeLabel = setup.mode === 'exam'
      ? (Number(setup.duration) > 0 ? `${setup.duration} phút` : 'không giới hạn thời gian')
      : 'không giới hạn thời gian, kiểm tra được ngay';
    const activeNote = state.session ? ' <strong>Lưu ý:</strong> bài đang làm dở sẽ được thay thế.' : '';
    $('setupSummary').innerHTML = `${svgIcon('info')}<span>Bạn sắp làm <strong>${count} câu</strong> · <strong>${MODE_LABEL[setup.mode]}</strong> · ${timeLabel}.<br>${esc(meta.full)}.${activeNote}</span>`;

    $('setupTitle').textContent = setup.mode === 'exam' ? 'Thiết lập phòng thi thử' : 'Bắt đầu ôn tập';
    $('setupStartBtn').textContent = setup.mode === 'exam' ? 'Vào phòng thi' : 'Bắt đầu luyện tập';
  }

  function openSetup({ scope = 'all', mode = null } = {}) {
    const nextScope = scopeIsValid(scope) ? scope : 'all';
    state.setup.scope = nextScope;
    state.setup.mode = mode === 'exam' ? 'exam' : 'practice';
    state.setup.durationTouched = false;
    normalizeSetupCount();
    openDialog('setupDialog');
    updateSetupUI();
  }

  /* ---------------- Tạo & bắt đầu bài làm ---------------- */
  function createSession(config) {
    const normalized = {
      scope: typeof config.scope === 'string' ? config.scope : 'all',
      requestedCount: config.requestedCount === 'all' ? 'all' : (Number(config.requestedCount) || 'all'),
      mode: config.mode === 'exam' ? 'exam' : 'practice',
      durationSec: null,
      shuffleQuestions: Boolean(config.shuffleQuestions),
      shuffleOptions: Boolean(config.shuffleOptions),
      questionIds: Array.isArray(config.questionIds)
        ? config.questionIds.map(Number).filter((id) => QUESTION_BY_ID.has(id))
        : null,
      focusLabel: typeof config.focusLabel === 'string' ? config.focusLabel : '',
    };
    if (normalized.questionIds && normalized.questionIds.length === 0) normalized.questionIds = null;
    if (!normalized.questionIds && !scopeIsValid(normalized.scope)) normalized.scope = 'all';

    let selectedIds = [];
    if (normalized.questionIds) {
      const ids = normalized.questionIds.slice();
      selectedIds = normalized.shuffleQuestions ? shuffleArray(ids) : ids;
    } else {
      const pool = getQuestionsForScope(normalized.scope);
      if (normalized.requestedCount === 'all') {
        const ordered = normalized.shuffleQuestions ? shuffleArray(pool) : pool.slice();
        selectedIds = ordered.map((q) => q.id);
      } else {
        const picked = shuffleArray(pool).slice(0, Math.min(Number(normalized.requestedCount), pool.length));
        if (!normalized.shuffleQuestions) picked.sort((a, b) => a.id - b.id);
        selectedIds = picked.map((q) => q.id);
      }
    }
    if (!selectedIds.length) return null;

    if (normalized.mode === 'exam') {
      const duration = Number(config.durationSec);
      normalized.durationSec = duration > 0 ? duration : null;
    }

    const items = selectedIds.map((id) => ({
      id,
      order: normalized.shuffleOptions ? shuffleArray(LETTERS) : LETTERS.slice(),
    }));

    return {
      id: `s${Date.now()}${Math.floor(Math.random() * 1000)}`,
      config: normalized,
      items,
      answers: {},
      checked: {},
      flagged: [],
      current: 0,
      startedAt: Date.now(),
      elapsedSec: 0,
      remainingSec: normalized.durationSec,
      finished: false,
      savedAt: Date.now(),
    };
  }

  function startSession(config) {
    const session = createSession(config);
    if (!session) {
      showToast('Không thể tạo bài làm. Vui lòng thử lại.', 'error', 'alert');
      return;
    }
    stopTimer();
    state.session = session;
    state.result = null;
    persistSession();
    showView('exam');
    renderExam();
    startTimer();
  }

  function resumeSession() {
    if (!state.session) {
      showToast('Không tìm thấy bài làm đang dở.', 'error', 'alert');
      renderHome();
      return;
    }
    showView('exam');
    renderExam();
    if (state.session.config.mode === 'exam' && state.session.config.durationSec != null && state.session.remainingSec <= 0) {
      handleTimeUp();
      return;
    }
    startTimer();
  }

  function discardCurrentSession() {
    stopTimer();
    state.session = null;
    dropSavedSession();
    closeSidebar();
    showView('home');
    renderHome();
  }

  /* ---------------- Đồng hồ làm bài ---------------- */
  function stopTimer() {
    if (state.timerId) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
  }
  function startTimer() {
    stopTimer();
    state.lastTickPersist = Date.now();
    updateTimerUI();
    state.timerId = window.setInterval(tickTimer, 1000);
  }
  function tickTimer() {
    const session = state.session;
    if (!session || session.finished || state.view !== 'exam') return;
    if (session.config.mode === 'exam' && session.config.durationSec != null) {
      session.remainingSec = Math.max(0, session.remainingSec - 1);
      if (session.remainingSec <= 0) {
        updateTimerUI();
        handleTimeUp();
        return;
      }
    } else {
      session.elapsedSec += 1;
    }
    updateTimerUI();
    if (Date.now() - state.lastTickPersist >= 5000) {
      state.lastTickPersist = Date.now();
      persistSession();
    }
  }
  function updateTimerUI() {
    const session = state.session;
    const pill = $('timerPill');
    if (!session) return;
    const isExamTimed = session.config.mode === 'exam' && session.config.durationSec != null;
    const seconds = isExamTimed ? session.remainingSec : session.elapsedSec;
    $('timerText').textContent = formatClock(seconds);
    $('timerLabel').textContent = isExamTimed ? 'Còn lại' : 'Đã làm';
    pill.classList.toggle('is-warning', isExamTimed && seconds <= 300 && seconds > 60);
    pill.classList.toggle('is-danger', isExamTimed && seconds <= 60);
    pill.title = isExamTimed ? 'Thời gian còn lại của bài thi' : 'Thời gian đã làm bài';
  }
  function handleTimeUp() {
    const session = state.session;
    if (!session || session.finished) return;
    closeDialog('submitDialog');
    closeDialog('exitDialog');
    closeSidebar();
    showToast('Hết giờ làm bài! Bài làm đã được nộp tự động.', 'error', 'clock');
    finishSession({ auto: true });
  }

  /* ---------------- Phòng làm bài ---------------- */
  function currentItem() {
    const session = state.session;
    return session ? session.items[session.current] : null;
  }
  function examIsGraded(session, item) {
    return isItemChecked(session, item);
  }

  function renderExam() {
    const session = state.session;
    if (!session) return;
    const meta = getScopeMeta(session.config.scope, session.config.focusLabel);
    const isExam = session.config.mode === 'exam';
    const pill = $('examModePill');
    pill.textContent = MODE_LABEL[session.config.mode];
    pill.classList.toggle('is-exam', isExam);
    $('examTitle').textContent = meta.title;
    const timeLabel = isExam
      ? (session.config.durationSec != null ? `${Math.round(session.config.durationSec / 60)} phút` : 'Không giới hạn thời gian')
      : 'Không giới hạn thời gian';
    $('examSubtitle').textContent = `${session.items.length} câu · ${timeLabel}`;
    $('examSubmitTop').textContent = 'Nộp bài';
    $('examSubmitSide').textContent = isExam ? 'Nộp bài' : 'Kết thúc & xem kết quả';
    $('sidebarNote').innerHTML = isExam
      ? `${svgIcon('info')}<p>Trong chế độ thi thử, đáp án sẽ được chấm sau khi bạn nộp bài. Bài làm được lưu tự động trên thiết bị này.</p>`
      : `${svgIcon('info')}<p>Chọn đáp án rồi bấm <strong>Kiểm tra đáp án</strong> để biết kết quả ngay. Câu chưa kiểm tra sẽ được tính là bỏ qua khi kết thúc.</p>`;
    renderQuestion();
    updateTimerUI();
  }

  function updateExamProgress() {
    const session = state.session;
    if (!session) return;
    const answered = countAnswered(session);
    const total = session.items.length;
    const percent = total ? Math.round((answered / total) * 100) : 0;
    $('examProgressText').textContent = `${answered}/${total} câu`;
    $('examProgressBar').style.width = `${percent}%`;
    $('sidebarProgress').textContent = `Đã làm ${answered}/${total} câu`;
    $('sidebarProgressBar').style.width = `${percent}%`;
  }

  function renderPalette() {
    const session = state.session;
    if (!session) return;
    const isExam = session.config.mode === 'exam';
    $('paletteGrid').innerHTML = session.items.map((item, index) => {
      const idKey = String(item.id);
      const selected = session.answers[idKey];
      const checked = isItemChecked(session, item);
      let cls = 'palette-btn';
      let status = 'chưa làm';
      if (index === session.current) cls += ' is-current';
      if (session.flagged.includes(item.id)) cls += ' is-flagged';
      if (isExam) {
        if (selected) { cls += ' is-answered'; status = 'đã làm'; }
      } else if (checked && selected) {
        if (isAnswerCorrect(item, selected)) { cls += ' is-correct'; status = 'đúng'; }
        else { cls += ' is-wrong'; status = 'sai'; }
      } else if (selected) {
        cls += ' is-answered';
        status = 'đã chọn, chưa kiểm tra';
      }
      if (session.flagged.includes(item.id)) status += ', đã đánh dấu';
      if (index === session.current) status += ', đang xem';
      return `<button type="button" class="${cls}" data-goto="${index}" aria-label="Câu ${index + 1}: ${status}"${index === session.current ? ' aria-current="true"' : ''}>${index + 1}</button>`;
    }).join('');

    const legend = isExam
      ? [['', 'Chưa làm'], ['answered', 'Đã làm'], ['flagged', 'Đánh dấu'], ['current', 'Đang xem']]
      : [['', 'Chưa làm'], ['correct', 'Đúng'], ['wrong', 'Sai'], ['answered', 'Chưa kiểm tra'], ['flagged', 'Đánh dấu'], ['current', 'Đang xem']];
    $('paletteLegend').innerHTML = legend
      .map(([type, label]) => `<span class="legend-item"><i class="legend-dot ${type}"></i>${label}</span>`).join('');
  }

  function renderQuestion() {
    const session = state.session;
    if (!session) return;
    const item = currentItem();
    const question = QUESTION_BY_ID.get(item.id);
    const idKey = String(item.id);
    const selected = session.answers[idKey] || null;
    const graded = examIsGraded(session, item);
    const correctLetter = correctLetterFor(item);
    const isLast = session.current === session.items.length - 1;
    const isFirst = session.current === 0;
    const isFlagged = session.flagged.includes(item.id);

    const qIndex = $('qIndex');
    qIndex.textContent = `Câu ${session.current + 1}`;
    qIndex.title = `Câu ${question.id} trong bộ đề gốc`;

    const badge = $('qStatusBadge');
    if (graded) {
      const ok = isAnswerCorrect(item, selected);
      badge.className = `badge ${ok ? 'badge-correct' : 'badge-wrong'}`;
      badge.textContent = ok ? 'Chính xác' : 'Chưa đúng';
    } else if (selected) {
      badge.className = 'badge badge-answered';
      badge.textContent = 'Đã chọn đáp án';
    } else {
      badge.className = 'badge';
      badge.textContent = 'Chưa trả lời';
    }

    const flagBtn = $('qFlagBtn');
    flagBtn.classList.toggle('is-flagged', isFlagged);
    flagBtn.setAttribute('aria-pressed', String(isFlagged));
    $('qFlagText').textContent = isFlagged ? 'Đã đánh dấu' : 'Đánh dấu xem lại';

    $('qTopic').innerHTML = `<span class="topic-chip">Chương ${question.chapter}</span><span>${esc(question.section)} ${esc(question.sectionName)}</span><span>Câu gốc ${question.id}</span>`;
    $('qPrompt').innerHTML = renderInline(question.prompt);

    $('qOptions').innerHTML = optionEntries(item).map(({ letter, text }) => {
      let cls = 'option';
      let mark = '';
      if (graded) {
        cls += ' is-graded';
        if (letter === correctLetter) {
          cls += ' is-correct';
          mark = svgIcon('check');
        } else if (letter === selected) {
          cls += ' is-wrong';
          mark = svgIcon('x');
        } else {
          cls += ' is-dimmed';
        }
      } else if (letter === selected) {
        cls += ' is-selected';
      }
      return `<button type="button" class="${cls}" data-option="${letter}" role="radio" aria-checked="${letter === selected}" ${graded ? 'disabled' : ''}>
        <span class="option-letter">${letter}</span>
        <span class="option-text">${renderInline(text)}</span>
        <span class="option-mark">${mark}</span>
      </button>`;
    }).join('');

    const feedback = $('qFeedback');
    if (graded) {
      const ok = isAnswerCorrect(item, selected);
      feedback.hidden = false;
      feedback.className = `feedback ${ok ? 'is-correct' : 'is-wrong'}`;
      feedback.innerHTML = `${svgIcon(ok ? 'check-circle' : 'x-circle')}<div><strong>${ok ? 'Chính xác!' : 'Chưa đúng.'}</strong><span>${ok
        ? `Đáp án đúng là <strong>${selected}</strong>.`
        : `Bạn chọn <strong>${selected}</strong> · Đáp án đúng là <strong>${correctLetter}</strong>.`}</span></div>`;
    } else {
      feedback.hidden = true;
      feedback.className = 'feedback';
      feedback.innerHTML = '';
    }

    const prevBtn = `<button type="button" class="btn btn-ghost" data-exam-action="prev" ${isFirst ? 'disabled' : ''}>${svgIcon('chevron-left')}Câu trước</button>`;
    const kbdHint = `<span class="kbd-hint"><kbd>A</kbd><kbd>B</kbd><kbd>C</kbd><kbd>D</kbd> chọn · <kbd>←</kbd><kbd>→</kbd> chuyển câu · <kbd>F</kbd> đánh dấu</span>`;
    let rightButtons = '';
    if (graded) {
      rightButtons = isLast
        ? `<button type="button" class="btn btn-primary" data-exam-action="submit">Nộp bài &amp; xem kết quả ${svgIcon('check')}</button>`
        : `<button type="button" class="btn btn-primary" data-exam-action="next">Câu tiếp theo ${svgIcon('chevron-right')}</button>`;
    } else if (session.config.mode === 'practice') {
      const nextOrFinish = isLast
        ? `<button type="button" class="btn btn-ghost" data-exam-action="submit">Nộp bài</button>`
        : `<button type="button" class="btn btn-ghost" data-exam-action="next">Câu tiếp theo ${svgIcon('chevron-right')}</button>`;
      rightButtons = `${nextOrFinish}<button type="button" class="btn btn-primary" data-exam-action="check">${svgIcon('check-circle')}Kiểm tra đáp án</button>`;
    } else {
      rightButtons = isLast
        ? `<button type="button" class="btn btn-primary" data-exam-action="submit">Nộp bài ${svgIcon('check')}</button>`
        : `<button type="button" class="btn btn-primary" data-exam-action="next">Câu tiếp theo ${svgIcon('chevron-right')}</button>`;
    }
    $('qFooter').innerHTML = `<div class="q-footer-left">${prevBtn}${kbdHint}</div><div class="q-footer-right">${rightButtons}</div>`;

    renderPalette();
    updateExamProgress();
  }

  function selectOption(letter) {
    const session = state.session;
    if (!session || !LETTERS.includes(letter)) return;
    const item = currentItem();
    if (examIsGraded(session, item)) return;
    const idKey = String(item.id);
    if (session.answers[idKey] === letter) return;
    session.answers[idKey] = letter;
    persistSession();
    renderQuestion();
  }

  function checkCurrent() {
    const session = state.session;
    if (!session || session.config.mode !== 'practice') return;
    const item = currentItem();
    const idKey = String(item.id);
    if (session.checked[idKey]) return;
    const selected = session.answers[idKey];
    if (!selected) {
      showToast('Hãy chọn một đáp án trước khi kiểm tra.', 'info', 'info');
      return;
    }
    session.checked[idKey] = true;
    applyQuestionStat(item.id, isAnswerCorrect(item, selected));
    saveStats();
    persistSession();
    renderQuestion();
  }

  function toggleFlagCurrent() {
    const session = state.session;
    if (!session) return;
    const item = currentItem();
    const index = session.flagged.indexOf(item.id);
    if (index >= 0) session.flagged.splice(index, 1);
    else session.flagged.push(item.id);
    persistSession();
    renderQuestion();
  }

  function goToQuestion(index) {
    const session = state.session;
    if (!session) return;
    const next = Math.max(0, Math.min(session.items.length - 1, Number(index) || 0));
    session.current = next;
    persistSession();
    closeSidebar();
    renderQuestion();
    window.scrollTo(0, 0);
  }

  function nextQuestion() {
    const session = state.session;
    if (!session) return;
    if (session.current >= session.items.length - 1) {
      openSubmitDialog();
      return;
    }
    goToQuestion(session.current + 1);
  }

  function prevQuestion() {
    const session = state.session;
    if (!session || session.current <= 0) return;
    goToQuestion(session.current - 1);
  }

  function openSidebar() {
    $('examSidebar').classList.add('is-open');
    $('drawerOverlay').hidden = false;
    $('paletteToggle').setAttribute('aria-expanded', 'true');
    syncBodyScroll();
  }
  function closeSidebar() {
    const sidebar = $('examSidebar');
    if (!sidebar) return;
    sidebar.classList.remove('is-open');
    $('drawerOverlay').hidden = true;
    $('paletteToggle').setAttribute('aria-expanded', 'false');
    syncBodyScroll();
  }

  /* ---------------- Nộp bài, thoát, xác nhận ---------------- */
  function openSubmitDialog() {
    const session = state.session;
    if (!session) return;
    const total = session.items.length;
    const answered = countAnswered(session);
    const flagged = session.flagged.length;
    const isExam = session.config.mode === 'exam';
    const checkedCount = isExam ? answered : session.items.filter((item) => isItemChecked(session, item)).length;
    const remaining = isExam ? total - answered : total - checkedCount;
    const dialog = $('submitDialog');

    if (isExam) {
      $('submitTitle').textContent = 'Nộp bài thi?';
      $('submitDesc').textContent = remaining > 0
        ? `Bạn còn ${remaining} câu chưa trả lời. Các câu bỏ trống sẽ không được tính điểm. Hãy kiểm tra lại một lượt trước khi nộp nhé.`
        : `Bạn đã trả lời đủ ${total} câu. Sau khi nộp bài, bạn sẽ xem được điểm và đáp án đúng của từng câu.`;
      $('submitSummary').innerHTML = `
        <div class="sum-item"><strong>${answered}</strong><span>Đã trả lời</span></div>
        <div class="sum-item ${remaining > 0 ? 'is-red' : 'is-green'}"><strong>${remaining}</strong><span>Chưa trả lời</span></div>
        <div class="sum-item ${flagged > 0 ? 'is-amber' : ''}"><strong>${flagged}</strong><span>Đánh dấu</span></div>`;
      $('confirmSubmitBtn').textContent = 'Nộp bài & xem kết quả';
    } else {
      $('submitTitle').textContent = 'Kết thúc bài luyện tập?';
      $('submitDesc').textContent = remaining > 0
        ? `Còn ${remaining} câu chưa được kiểm tra. Những câu này sẽ được tính là bỏ qua khi xem kết quả.`
        : `Bạn đã kiểm tra xong tất cả ${total} câu. Cùng xem lại kết quả và các câu cần ôn thêm nhé!`;
      $('submitSummary').innerHTML = `
        <div class="sum-item is-green"><strong>${checkedCount}</strong><span>Đã kiểm tra</span></div>
        <div class="sum-item ${remaining > 0 ? 'is-amber' : ''}"><strong>${remaining}</strong><span>Chưa kiểm tra</span></div>
        <div class="sum-item ${flagged > 0 ? 'is-amber' : ''}"><strong>${flagged}</strong><span>Đánh dấu</span></div>`;
      $('confirmSubmitBtn').textContent = 'Kết thúc & xem kết quả';
    }
    openDialog('submitDialog');
  }

  function finishSession({ auto = false } = {}) {
    const session = state.session;
    if (!session || session.finished) return;
    session.finished = true;
    stopTimer();
    closeSidebar();
    const isExam = session.config.mode === 'exam';

    // Cập nhật thống kê tiến độ: thi thử cập nhật khi nộp, luyện tập đã cập nhật lúc kiểm tra.
    if (isExam) {
      session.items.forEach((item) => {
        const selected = session.answers[String(item.id)];
        if (selected) applyQuestionStat(item.id, isAnswerCorrect(item, selected));
      });
      saveStats();
    }

    const reviewItems = session.items.map((item, index) => {
      const selected = session.answers[String(item.id)] || null;
      const correctLetter = correctLetterFor(item);
      // Thi thử: câu đã chọn đáp án đều được chấm. Luyện tập: chỉ chấm câu đã bấm "Kiểm tra đáp án",
      // câu chưa kiểm tra được tính là bỏ qua (kể cả khi đã chọn nhưng chưa bấm kiểm tra).
      const attempted = isExam ? Boolean(selected) : Boolean(session.checked[String(item.id)]);
      const correct = attempted && selected === correctLetter;
      const status = !attempted ? 'skipped' : (correct ? 'correct' : 'wrong');
      return {
        item: { id: item.id, order: item.order.slice() },
        sequence: index + 1,
        selected,
        correctLetter,
        correct,
        status,
        flagged: session.flagged.includes(item.id),
      };
    });
    const total = reviewItems.length;
    const correctCount = reviewItems.filter((entry) => entry.status === 'correct').length;
    const wrongCount = reviewItems.filter((entry) => entry.status === 'wrong').length;
    const skippedCount = reviewItems.filter((entry) => entry.status === 'skipped').length;
    const rawScore = total ? (correctCount / total) * 10 : 0;
    const usedSec = isExam && session.config.durationSec != null
      ? Math.max(0, session.config.durationSec - session.remainingSec)
      : session.elapsedSec;

    const chapterMap = new Map();
    reviewItems.forEach((entry) => {
      const question = QUESTION_BY_ID.get(entry.item.id);
      const chapter = CHAPTER_BY_ID.get(question.chapter);
      if (!chapterMap.has(question.chapter)) {
        chapterMap.set(question.chapter, {
          id: question.chapter,
          name: chapter ? chapter.shortName : `Chương ${question.chapter}`,
          correct: 0,
          total: 0,
        });
      }
      const stat = chapterMap.get(question.chapter);
      stat.total += 1;
      if (entry.correct) stat.correct += 1;
    });
    const byChapter = Array.from(chapterMap.values()).sort((a, b) => a.id - b.id);

    const meta = getScopeMeta(session.config.scope, session.config.focusLabel);
    const result = {
      id: `r${Date.now()}`,
      config: JSON.parse(JSON.stringify(session.config)),
      title: meta.title,
      scopeFull: meta.full,
      mode: session.config.mode,
      reviewItems,
      total,
      correctCount,
      wrongCount,
      skippedCount,
      score: rawScore,
      durationSec: usedSec,
      finishedAt: Date.now(),
      autoSubmitted: Boolean(auto),
      byChapter,
    };
    const historyEntry = {
      id: `a${Date.now()}${Math.floor(Math.random() * 1000)}`,
      createdAt: result.finishedAt,
      mode: session.config.mode,
      scope: session.config.scope,
      title: meta.title,
      total,
      correct: correctCount,
      wrong: wrongCount,
      skipped: skippedCount,
      score: Math.round(rawScore * 10) / 10,
      durationSec: usedSec,
    };
    state.history.unshift(historyEntry);
    if (state.history.length > 60) state.history.length = 60;
    saveJSON(STORAGE_KEYS.history, state.history);

    state.result = result;
    state.reviewFilter = 'all';
    state.session = null;
    dropSavedSession();
    showView('result');
    renderResult();
  }

  function openConfirm({ title, desc, confirmLabel = 'Xác nhận', danger = true, icon = 'trash', onConfirm }) {
    $('confirmTitle').textContent = title;
    $('confirmDesc').textContent = desc;
    $('confirmActionBtn').textContent = confirmLabel;
    $('confirmActionBtn').className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
    $('confirmIcon').className = `confirm-ico ${danger ? 'confirm-ico-red' : 'confirm-ico-blue'}`;
    $('confirmIcon').innerHTML = svgIcon(icon);
    state.confirmCallback = typeof onConfirm === 'function' ? onConfirm : null;
    openDialog('confirmDialog');
  }

  /* ---------------- Kết quả bài làm ---------------- */
  function getGradeInfo(score) {
    if (score >= 9) {
      return {
        band: 'excellent', caption: 'Xuất sắc',
        title: 'Xuất sắc! Bạn đã làm chủ bộ đề này.',
        message: 'Kiến thức của bạn rất vững vàng. Tiếp tục giữ phong độ và thử sức với đề tổng hợp để sẵn sàng cho kỳ thi nhé.',
      };
    }
    if (score >= 8) {
      return {
        band: 'good', caption: 'Rất tốt',
        title: 'Rất tốt! Chỉ còn vài điểm nhỏ để chạm 10.',
        message: 'Bạn nắm bài rất chắc. Hãy xem lại những câu sai để lấp nốt các lỗ hổng kiến thức còn lại.',
      };
    }
    if (score >= 6.5) {
      return {
        band: 'ok', caption: 'Khá tốt',
        title: 'Khá tốt! Nền tảng của bạn đã ổn.',
        message: 'Xem kỹ phần đáp án và luyện lại các câu sai, điểm số của bạn sẽ cải thiện rõ rệt ở lần làm tiếp theo.',
      };
    }
    if (score >= 5) {
      return {
        band: 'ok', caption: 'Đạt yêu cầu',
        title: 'Đã đạt yêu cầu! Cố thêm một chút nữa nhé.',
        message: 'Bạn đã nắm được phần lớn kiến thức cơ bản. Tập trung ôn lại các câu sai và câu bỏ qua để tăng điểm nhé.',
      };
    }
    return {
      band: 'weak', caption: 'Cần cố gắng',
      title: 'Đừng lo, xem lại đáp án rồi luyện tiếp nhé!',
      message: 'Mỗi câu sai là một gợi ý để ôn đúng phần còn thiếu. Hãy đọc kỹ đáp án bên dưới rồi luyện lại các câu sai.',
    };
  }

  function renderResult() {
    const result = state.result;
    if (!result) return;
    const grade = getGradeInfo(result.score);
    const percent = Math.round((result.correctCount / Math.max(1, result.total)) * 100);
    const weakCount = result.wrongCount + result.skippedCount;
    const hero = $('resultHero');
    hero.className = `result-hero band-${grade.band}`;

    const breakdown = result.byChapter.length > 1 ? `
      <div class="result-breakdown">
        <div class="breakdown-head">
          <h3>Kết quả theo chương</h3>
          <span>${result.correctCount}/${result.total} câu đúng</span>
        </div>
        <div class="breakdown-grid">
          ${result.byChapter.map((chapter) => {
            const chapterPercent = chapter.total ? Math.round((chapter.correct / chapter.total) * 100) : 0;
            return `
              <div class="bd-item">
                <div class="bd-item-top"><span>Chương ${chapter.id} · ${esc(chapter.name)}</span><strong>${chapter.correct}/${chapter.total} câu</strong></div>
                <div class="progress-track"><i style="width:${chapterPercent}%"></i></div>
              </div>`;
          }).join('')}
        </div>
      </div>` : '';

    hero.innerHTML = `
      <div class="result-main">
        <div class="score-wrap">
          <div class="score-ring" style="--score:${percent}" role="img" aria-label="Điểm số ${formatScore(result.score)} trên 10">
            <div class="score-inner"><strong>${formatScore(result.score)}</strong><span>điểm / 10</span></div>
          </div>
          <span class="score-caption">${grade.caption}</span>
        </div>
        <div class="result-info">
          <span class="eyebrow">Kết quả · ${MODE_LABEL[result.mode]}</span>
          <h1>${grade.title}</h1>
          <p>${grade.message}</p>
          <div class="result-chips">
            <span class="result-chip ${result.mode === 'exam' ? 'is-exam' : 'is-practice'}">${svgIcon(result.mode === 'exam' ? 'clock' : 'edit')} ${MODE_LABEL[result.mode]}</span>
            <span class="result-chip">${svgIcon('book')} ${esc(result.scopeFull)}</span>
            <span class="result-chip">${svgIcon('clock')} ${formatDurationLabel(result.durationSec)}</span>
            ${result.autoSubmitted ? `<span class="result-chip">${svgIcon('alert')} Tự động nộp khi hết giờ</span>` : ''}
          </div>
          <div class="result-stats">
            <div class="res-stat is-green">
              <span class="res-stat-ico">${svgIcon('check')}</span>
              <div><strong>${result.correctCount}</strong><span>Câu đúng</span></div>
            </div>
            <div class="res-stat is-red">
              <span class="res-stat-ico">${svgIcon('x')}</span>
              <div><strong>${result.wrongCount}</strong><span>Câu sai</span></div>
            </div>
            <div class="res-stat is-amber">
              <span class="res-stat-ico">${svgIcon('alert')}</span>
              <div><strong>${result.skippedCount}</strong><span>Bỏ qua</span></div>
            </div>
            <div class="res-stat">
              <span class="res-stat-ico">${svgIcon('clock')}</span>
              <div><strong>${formatClock(result.durationSec)}</strong><span>Thời gian làm</span></div>
            </div>
          </div>
          <div class="result-actions">
            <button type="button" class="btn btn-primary" data-result-action="retry">${svgIcon('rotate')} Làm lại bài này</button>
            ${weakCount > 0 ? `<button type="button" class="btn btn-outline" data-result-action="wrong" title="Bao gồm cả câu sai và câu bỏ qua">${svgIcon('target')} Luyện câu sai (${weakCount})</button>` : ''}
            <button type="button" class="btn btn-ghost" data-result-action="home">${svgIcon('home')} Về trang chủ</button>
            <button type="button" class="btn-text" data-result-action="review">Xem lại bài làm ↓</button>
          </div>
        </div>
      </div>
      ${breakdown}`;

    renderReview();
  }

  function renderReviewCard(entry) {
    const question = QUESTION_BY_ID.get(entry.item.id);
    const badge = entry.status === 'correct'
      ? '<span class="badge badge-correct">Đúng</span>'
      : entry.status === 'wrong'
        ? '<span class="badge badge-wrong">Sai</span>'
        : '<span class="badge">Bỏ qua</span>';
    const flagged = entry.flagged ? `<span class="review-flag">${svgIcon('bookmark')}Đã đánh dấu</span>` : '';
    const options = optionEntries(entry.item).map(({ letter, text }) => {
      let cls = 'option is-graded';
      let mark = '';
      if (letter === entry.correctLetter) {
        cls += ' is-correct';
        mark = svgIcon('check');
      } else if (entry.status === 'wrong' && letter === entry.selected) {
        cls += ' is-wrong';
        mark = svgIcon('x');
      } else if (entry.status === 'skipped' && letter === entry.selected) {
        cls += ' is-picked';
      } else {
        cls += ' is-dimmed';
      }
      return `<div class="${cls}">
        <span class="option-letter">${letter}</span>
        <span class="option-text">${renderInline(text)}</span>
        <span class="option-mark">${mark}</span>
      </div>`;
    }).join('');

    let note;
    if (entry.status === 'correct') {
      note = `Bạn chọn <strong class="ok">${entry.selected}</strong> · Chính xác`;
    } else if (entry.status === 'wrong') {
      note = `Bạn chọn <strong class="bad">${entry.selected}</strong> · Đáp án đúng: <strong class="ok">${entry.correctLetter}</strong>`;
    } else if (entry.selected) {
      note = `Bạn chọn <strong>${entry.selected}</strong> nhưng chưa kiểm tra đáp án · Đáp án đúng: <strong class="ok">${entry.correctLetter}</strong>`;
    } else {
      note = `Bạn chưa trả lời · Đáp án đúng: <strong class="ok">${entry.correctLetter}</strong>`;
    }

    return `
      <article class="review-card is-${entry.status}">
        <div class="review-head-row">
          <div class="review-title-wrap">
            <span class="review-no">Câu ${entry.sequence}</span>
            ${badge}
            ${flagged}
            <span class="review-topic">Chương ${question.chapter} · ${esc(question.section)} ${esc(question.sectionName)} · Câu gốc ${question.id}</span>
          </div>
        </div>
        <div class="review-prompt">${renderInline(question.prompt)}</div>
        <div class="review-options">${options}</div>
        <div class="review-answer-note">${svgIcon('info')}<span>${note}</span></div>
      </article>`;
  }

  function renderReview() {
    const result = state.result;
    if (!result) return;
    const flaggedCount = result.reviewItems.filter((entry) => entry.flagged).length;
    const filters = [
      { id: 'all', label: 'Tất cả', count: result.total },
      { id: 'wrong', label: 'Câu sai', count: result.wrongCount },
      { id: 'skipped', label: 'Bỏ qua', count: result.skippedCount },
      { id: 'correct', label: 'Câu đúng', count: result.correctCount },
      { id: 'flagged', label: 'Đã đánh dấu', count: flaggedCount },
    ];
    $('reviewTabs').innerHTML = filters.map((filter) => `
      <button type="button" class="filter-tab${state.reviewFilter === filter.id ? ' is-active' : ''}" data-review-filter="${filter.id}" role="tab" aria-selected="${state.reviewFilter === filter.id}">
        ${filter.label} <b>${filter.count}</b>
      </button>`).join('');

    let items = result.reviewItems;
    if (state.reviewFilter === 'wrong') items = items.filter((entry) => entry.status === 'wrong');
    else if (state.reviewFilter === 'skipped') items = items.filter((entry) => entry.status === 'skipped');
    else if (state.reviewFilter === 'correct') items = items.filter((entry) => entry.status === 'correct');
    else if (state.reviewFilter === 'flagged') items = items.filter((entry) => entry.flagged);

    $('reviewCount').textContent = `Hiển thị ${items.length}/${result.total} câu`;
    if (!items.length) {
      const emptyCopy = {
        wrong: ['Không có câu sai', 'Tuyệt vời! Bạn không chọn sai câu nào trong bài này.'],
        skipped: ['Không có câu bỏ qua', 'Bạn đã hoàn thành tất cả câu hỏi trong bài.'],
        correct: ['Không có câu đúng', 'Hãy xem lại các câu sai và đáp án đúng để rút kinh nghiệm nhé.'],
        flagged: ['Không có câu nào được đánh dấu', 'Những câu bạn đánh dấu xem lại trong lúc làm bài sẽ xuất hiện tại đây.'],
      }[state.reviewFilter] || ['Không có câu hỏi', 'Thử chọn bộ lọc khác để xem thêm.'];
      $('reviewList').innerHTML = `
        <div class="review-empty">
          <span class="stat-ico stat-teal">${svgIcon('sparkles')}</span>
          <strong>${emptyCopy[0]}</strong>
          <p>${emptyCopy[1]}</p>
        </div>`;
      return;
    }
    $('reviewList').innerHTML = items.map(renderReviewCard).join('');
  }

  function handleResultAction(action) {
    const result = state.result;
    if (!result) return;
    if (action === 'retry') {
      startSession(JSON.parse(JSON.stringify(result.config)));
      return;
    }
    if (action === 'wrong') {
      const ids = result.reviewItems.filter((entry) => !entry.correct).map((entry) => entry.item.id);
      if (!ids.length) {
        showToast('Bạn không còn câu sai nào để luyện. Tuyệt vời!', 'success', 'trophy');
        return;
      }
      startSession({
        scope: 'custom',
        requestedCount: 'all',
        mode: 'practice',
        durationSec: null,
        shuffleQuestions: false,
        shuffleOptions: false,
        questionIds: ids,
        focusLabel: 'Luyện câu sai',
      });
      return;
    }
    if (action === 'home') {
      goHome();
      return;
    }
    if (action === 'review') {
      const section = $('reviewSection');
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  /* ---------------- Sự kiện ---------------- */
  function onDocumentClick(event) {
    const closeEl = event.target.closest('[data-close-dialog]');
    if (closeEl) {
      closeDialog(closeEl.dataset.closeDialog);
      return;
    }

    const actionEl = event.target.closest('[data-action]');
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === 'home') {
        event.preventDefault();
        if (state.view === 'home') {
          const top = $('top');
          if (top) top.scrollIntoView({ behavior: 'smooth', block: 'start' });
          else window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          goHome();
        }
        return;
      }
      if (action === 'open-setup') {
        event.preventDefault();
        openSetup({ scope: actionEl.dataset.scope || 'all', mode: actionEl.dataset.mode || null });
        return;
      }
      if (action === 'resume-session') {
        resumeSession();
        return;
      }
      if (action === 'discard-session') {
        openConfirm({
          title: 'Hủy bài đang làm dở?',
          desc: 'Toàn bộ câu trả lời của bài làm hiện tại sẽ bị xóa khỏi thiết bị này. Hành động này không thể hoàn tác.',
          confirmLabel: 'Hủy bài làm',
          danger: true,
          icon: 'trash',
          onConfirm: () => {
            discardCurrentSession();
            showToast('Đã hủy bài làm đang dở.', 'info', 'trash');
          },
        });
        return;
      }
    }

    const quickEl = event.target.closest('[data-quick-scope]');
    if (quickEl) {
      state.setup.scope = quickEl.dataset.quickScope;
      normalizeSetupCount();
      updateSetupUI();
      return;
    }
    const countEl = event.target.closest('[data-count]');
    if (countEl && !countEl.disabled) {
      state.setup.count = countEl.dataset.count === 'all' ? 'all' : Number(countEl.dataset.count);
      updateSetupUI();
      return;
    }
    const timeEl = event.target.closest('[data-time]');
    if (timeEl) {
      state.setup.duration = Number(timeEl.dataset.time);
      state.setup.durationTouched = true;
      updateSetupUI();
      return;
    }

    if (state.view === 'exam') {
      const optionEl = event.target.closest('[data-option]');
      if (optionEl) {
        selectOption(optionEl.dataset.option);
        return;
      }
      const gotoEl = event.target.closest('[data-goto]');
      if (gotoEl) {
        goToQuestion(Number(gotoEl.dataset.goto));
        return;
      }
      const examActionEl = event.target.closest('[data-exam-action]');
      if (examActionEl) {
        const action = examActionEl.dataset.examAction;
        if (action === 'prev') prevQuestion();
        else if (action === 'next') nextQuestion();
        else if (action === 'check') checkCurrent();
        else if (action === 'submit') openSubmitDialog();
        return;
      }
    }

    if (state.view === 'result') {
      const filterEl = event.target.closest('[data-review-filter]');
      if (filterEl) {
        state.reviewFilter = filterEl.dataset.reviewFilter;
        renderReview();
        return;
      }
      const resultActionEl = event.target.closest('[data-result-action]');
      if (resultActionEl) {
        handleResultAction(resultActionEl.dataset.resultAction);
      }
    }
  }

  function onKeyDown(event) {
    if (document.querySelector('dialog[open]')) return;
    if (state.view !== 'exam' || !state.session) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const tag = (event.target && event.target.tagName ? event.target.tagName : '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    const session = state.session;
    const item = currentItem();
    if (!item) return;
    const graded = examIsGraded(session, item);
    const key = event.key.toLowerCase();
    const letterFromKey = ['a', 'b', 'c', 'd'].includes(key)
      ? key.toUpperCase()
      : (['1', '2', '3', '4'].includes(key) ? LETTERS[Number(key) - 1] : null);

    if (letterFromKey) {
      event.preventDefault();
      if (!graded) selectOption(letterFromKey);
      return;
    }
    if (key === 'f') {
      event.preventDefault();
      toggleFlagCurrent();
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      prevQuestion();
      return;
    }
    if (event.key === 'ArrowRight') {
      if (session.current < session.items.length - 1) {
        event.preventDefault();
        nextQuestion();
      }
      return;
    }
    if (event.key === 'Enter' && session.config.mode === 'practice') {
      event.preventDefault();
      if (!graded) {
        if (session.answers[String(item.id)]) checkCurrent();
        else showToast('Hãy chọn một đáp án trước khi kiểm tra.', 'info', 'info');
      } else {
        nextQuestion();
      }
    }
  }

  function bindEvents() {
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', onKeyDown);

    document.querySelectorAll('dialog.modal').forEach((dialog) => {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) closeDialog(dialog.id);
      });
      dialog.addEventListener('close', () => {
        if (dialog.id === 'confirmDialog') state.confirmCallback = null;
        syncBodyScroll();
      });
    });

    $('scopeSelect').addEventListener('change', (event) => {
      state.setup.scope = event.target.value;
      normalizeSetupCount();
      updateSetupUI();
    });
    $('setupForm').addEventListener('change', (event) => {
      const target = event.target;
      if (target.name === 'setupMode') {
        state.setup.mode = target.value === 'exam' ? 'exam' : 'practice';
        updateSetupUI();
      } else if (target.id === 'shuffleQuestions') {
        state.setup.shuffleQuestions = target.checked;
      } else if (target.id === 'shuffleOptions') {
        state.setup.shuffleOptions = target.checked;
      }
    });
    $('setupForm').addEventListener('submit', (event) => {
      event.preventDefault();
      const setup = state.setup;
      const count = actualCountForSetup();
      const config = {
        scope: setup.scope,
        requestedCount: setup.count === 'all' ? 'all' : count,
        mode: setup.mode,
        durationSec: setup.mode === 'exam' && Number(setup.duration) > 0 ? Number(setup.duration) * 60 : null,
        shuffleQuestions: Boolean(setup.shuffleQuestions),
        shuffleOptions: Boolean(setup.shuffleOptions),
      };
      closeDialog('setupDialog');
      startSession(config);
    });

    $('qFlagBtn').addEventListener('click', toggleFlagCurrent);
    $('paletteToggle').addEventListener('click', () => {
      if ($('examSidebar').classList.contains('is-open')) closeSidebar();
      else openSidebar();
    });
    $('sidebarClose').addEventListener('click', closeSidebar);
    $('drawerOverlay').addEventListener('click', closeSidebar);
    $('examSubmitTop').addEventListener('click', openSubmitDialog);
    $('examSubmitSide').addEventListener('click', openSubmitDialog);
    $('examExitBtn').addEventListener('click', () => openDialog('exitDialog'));
    $('examHomeBtn').addEventListener('click', () => openDialog('exitDialog'));

    $('confirmSubmitBtn').addEventListener('click', () => {
      closeDialog('submitDialog');
      finishSession({ auto: false });
    });
    $('exitSaveBtn').addEventListener('click', () => {
      persistSession();
      closeDialog('exitDialog');
      stopTimer();
      closeSidebar();
      showView('home');
      renderHome();
      showToast('Đã lưu bài làm. Bạn có thể làm tiếp bất cứ lúc nào.', 'success', 'check-circle');
    });
    $('exitDiscardBtn').addEventListener('click', () => {
      closeDialog('exitDialog');
      discardCurrentSession();
      showToast('Đã hủy bài làm đang dở.', 'info', 'trash');
    });
    $('confirmActionBtn').addEventListener('click', () => {
      const callback = state.confirmCallback;
      state.confirmCallback = null;
      closeDialog('confirmDialog');
      if (callback) callback();
    });
    $('clearHistoryBtn').addEventListener('click', () => {
      openConfirm({
        title: 'Xóa toàn bộ lịch sử làm bài?',
        desc: 'Các bài đã hoàn thành sẽ không còn trong lịch sử. Tiến độ luyện theo chương vẫn được giữ nguyên.',
        confirmLabel: 'Xóa lịch sử',
        danger: true,
        icon: 'trash',
        onConfirm: () => {
          state.history = [];
          saveJSON(STORAGE_KEYS.history, []);
          renderHome();
          showToast('Đã xóa lịch sử làm bài.', 'info', 'trash');
        },
      });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && state.session) persistSession();
    });
    window.addEventListener('pagehide', () => {
      if (state.session) persistSession();
    });
  }

  /* ---------------- Khởi tạo ---------------- */
  function init() {
    state.history = loadHistory().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    state.stats = loadStats();
    state.session = loadSession();
    buildScopeSelect();
    renderChapters();
    renderHome();
    bindEvents();
  }

  init();
})();
