/**
 * WordCounter Pro — Main Application Controller
 * Zero-build IIFE module coordinating Editor, Stats, Undo/Redo, Limits, Voice, Modals & Shortcuts.
 */
(function (global) {
  'use strict';

  const App = (global.WordCounter = global.WordCounter || {});

  const LS_DRAFT = 'wc_draft_text';
  const LS_LIMIT = 'wc_char_limit';
  const LS_LIMIT_MODE = 'wc_limit_mode';
  const LS_LIMIT_PRESET = 'wc_limit_preset';
  const LS_SPEECH_PREFS = 'wc_speech_prefs';

  const PRESETS = {
    none: { label: 'Không giới hạn', limit: 0, mode: 'chars' },
    x: { label: 'X / Twitter', limit: 280, mode: 'chars' },
    'seo-title': { label: 'SEO Title', limit: 60, mode: 'chars' },
    'seo-meta': { label: 'SEO Meta Description', limit: 160, mode: 'chars' },
    tiktok: { label: 'TikTok Caption', limit: 2200, mode: 'chars' },
    linkedin: { label: 'LinkedIn Post', limit: 3000, mode: 'chars' },
    instagram: { label: 'Instagram Caption', limit: 2200, mode: 'chars' }
  };

  const $ = id => document.getElementById(id);

  // -------- State --------
  let currentStats = null;
  let limitPreset = 'none';
  let limitMode = 'chars'; // 'chars' | 'words'
  let limitValue = 0;
  let activeNgram = 1;

  // Undo / Redo State Machine
  const MAX_UNDO = 80;
  let undoHistory = [''];
  let undoCursor = 0;
  let typingSnapshotTimer = null;
  let lastLeadingCommit = 0;

  // Speech state
  let dictation = null;
  let speechPrefs = { lang: 'vi-VN', rate: 1.0 };

  // Scheduling & Autosave
  let rafId = null;
  let largeDebounceTimer = null;
  let saveDraftTimer = null;
  let saveHideTimer = null;

  // -------- Undo / Redo Engine --------
  function syncUndoButtons() {
    const textarea = $('textInput');
    const undoBtn = $('undoBtn');
    const redoBtn = $('redoBtn');
    const val = textarea ? textarea.value : '';
    const canUndo = undoCursor > 0 || val !== undoHistory[undoCursor];
    const canRedo = undoCursor < undoHistory.length - 1;
    if (undoBtn) undoBtn.disabled = !canUndo;
    if (redoBtn) redoBtn.disabled = !canRedo;
  }

  function commitUndoSnapshot(val) {
    clearTimeout(typingSnapshotTimer);
    if (undoHistory[undoCursor] === val) {
      syncUndoButtons();
      return;
    }
    undoHistory = undoHistory.slice(0, undoCursor + 1);
    undoHistory.push(val);
    if (undoHistory.length > MAX_UNDO) {
      undoHistory.shift();
    }
    undoCursor = undoHistory.length - 1;
    syncUndoButtons();
  }

  function scheduleTypingSnapshot(val) {
    const now = Date.now();
    // Leading-edge checkpoint for long uninterrupted typing bursts
    if (now - lastLeadingCommit > 3000 && val !== undoHistory[undoCursor]) {
      lastLeadingCommit = now;
      commitUndoSnapshot(val);
    }
    clearTimeout(typingSnapshotTimer);
    typingSnapshotTimer = setTimeout(() => {
      lastLeadingCommit = Date.now();
      commitUndoSnapshot(val);
    }, 600);
    syncUndoButtons();
  }

  function performUndo() {
    const textarea = $('textInput');
    if (!textarea) return;
    clearTimeout(typingSnapshotTimer);

    // If user typed something not yet committed, save it as redo target before stepping back
    if (textarea.value !== undoHistory[undoCursor]) {
      undoHistory = undoHistory.slice(0, undoCursor + 1);
      undoHistory.push(textarea.value);
      undoCursor = undoHistory.length - 1;
    }
    if (undoCursor <= 0) {
      syncUndoButtons();
      return;
    }
    undoCursor--;
    textarea.value = undoHistory[undoCursor];
    syncUndoButtons();
    updateAllNow();
    App.UI.showToast('Đã hoàn tác (Undo)', 'info', 1600);
  }

  function performRedo() {
    const textarea = $('textInput');
    if (!textarea) return;
    clearTimeout(typingSnapshotTimer);
    if (undoCursor >= undoHistory.length - 1) {
      syncUndoButtons();
      return;
    }
    undoCursor++;
    textarea.value = undoHistory[undoCursor];
    syncUndoButtons();
    updateAllNow();
    App.UI.showToast('Đã làm lại (Redo)', 'info', 1600);
  }

  function applyProgrammaticText(nextText, selectionPos) {
    const textarea = $('textInput');
    if (!textarea) return;
    commitUndoSnapshot(textarea.value);
    textarea.value = nextText;
    commitUndoSnapshot(nextText);
    if (typeof selectionPos === 'number') {
      textarea.focus();
      textarea.setSelectionRange(selectionPos, selectionPos);
    }
    updateAllNow();
  }

  // -------- Autosave Indicator --------
  function persistDraft(text) {
    const indicator = $('saveIndicator');
    const indicatorText = $('saveIndicatorText');
    clearTimeout(saveDraftTimer);
    clearTimeout(saveHideTimer);

    if (indicator && indicatorText) {
      indicatorText.textContent = 'Đang lưu…';
      indicator.classList.add('show');
    }

    saveDraftTimer = setTimeout(() => {
      try {
        localStorage.setItem(LS_DRAFT, text);
        if (indicator && indicatorText) {
          indicatorText.textContent = 'Đã lưu tự động';
          indicator.classList.add('show');
          saveHideTimer = setTimeout(() => indicator.classList.remove('show'), 1800);
        }
      } catch (_) {
        if (indicator && indicatorText) {
          indicatorText.textContent = 'Bộ nhớ đầy';
          indicator.classList.add('show');
        }
      }
    }, 350);
  }

  // -------- Limit Bar & 2026 Platform Presets --------
  function loadLimitPrefs() {
    try {
      const savedLimit = parseInt(localStorage.getItem(LS_LIMIT) || localStorage.getItem('pro_v2_limit') || '0', 10) || 0;
      const savedMode = localStorage.getItem(LS_LIMIT_MODE) === 'words' ? 'words' : 'chars';
      const savedPreset = localStorage.getItem(LS_LIMIT_PRESET) || '';

      limitValue = Math.max(0, savedLimit);
      limitMode = savedMode;
      if (savedPreset && (PRESETS[savedPreset] || savedPreset === 'custom')) {
        limitPreset = savedPreset;
      } else if (limitValue > 0) {
        const matched = Object.keys(PRESETS).find(k => PRESETS[k].limit === limitValue && PRESETS[k].mode === limitMode);
        limitPreset = matched || 'custom';
      } else {
        limitPreset = 'none';
      }
    } catch (_) {
      limitPreset = 'none';
      limitMode = 'chars';
      limitValue = 0;
    }
  }

  function saveLimitPrefs() {
    try {
      localStorage.setItem(LS_LIMIT, String(limitValue));
      localStorage.setItem(LS_LIMIT_MODE, limitMode);
      localStorage.setItem(LS_LIMIT_PRESET, limitPreset);
    } catch (_) {}
  }

  function syncPresetUI() {
    document.querySelectorAll('.preset-chip').forEach(btn => {
      const active = btn.dataset.preset === limitPreset;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    const customBox = $('customLimitWrap');
    const customInput = $('customLimitInput');
    const modeSelect = $('limitModeSelect');
    if (customBox) customBox.hidden = limitPreset !== 'custom';
    if (customInput && document.activeElement !== customInput) {
      customInput.value = limitValue > 0 ? String(limitValue) : '';
    }
    if (modeSelect) modeSelect.value = limitMode;
  }

  function renderLimitBar(stats) {
    const fill = $('limitFill');
    const labelEl = $('limitLabel');
    const valEl = $('limitValue');
    if (!fill || !labelEl || !valEl) return;

    const current = limitMode === 'words' ? stats.wordCount : stats.charCount;
    const unit = limitMode === 'words' ? 'từ' : 'ký tự';

    if (!limitValue || limitValue <= 0) {
      fill.style.width = '0%';
      fill.classList.remove('warning', 'danger');
      labelEl.textContent = 'Không giới hạn mục tiêu';
      valEl.textContent = current.toLocaleString('vi-VN') + ' ' + unit + ' / ∞';
      valEl.classList.remove('over-limit');
      return;
    }

    const ratio = current / limitValue;
    const pct = Math.min(100, Math.round(ratio * 1000) / 10);
    fill.style.width = pct + '%';
    fill.classList.toggle('danger', current > limitValue);
    fill.classList.toggle('warning', current <= limitValue && ratio >= 0.8);

    const presetName = PRESETS[limitPreset] ? PRESETS[limitPreset].label : 'Mục tiêu tùy chỉnh';
    labelEl.textContent = presetName + ' (' + limitValue.toLocaleString('vi-VN') + ' ' + unit + ')';

    const diff = limitValue - current;
    if (diff >= 0) {
      valEl.textContent =
        current.toLocaleString('vi-VN') + ' / ' + limitValue.toLocaleString('vi-VN') + ' ' + unit + ' (còn ' + diff.toLocaleString('vi-VN') + ')';
      valEl.classList.remove('over-limit');
    } else {
      valEl.textContent =
        current.toLocaleString('vi-VN') + ' / ' + limitValue.toLocaleString('vi-VN') + ' ' + unit + ' (vượt ' + Math.abs(diff).toLocaleString('vi-VN') + '!)';
      valEl.classList.add('over-limit');
    }
  }

  // -------- Stats Rendering & Scheduling --------
  function updateAllNow(skipDraftSave) {
    const textarea = $('textInput');
    if (!textarea) return;
    const text = textarea.value;
    const s = App.Stats.computeStats(text);
    currentStats = s;

    const set = (id, val) => {
      const el = $(id);
      if (el) el.textContent = val;
    };

    set('wordCount', s.wordCount.toLocaleString('vi-VN'));
    set('charCount', s.charCount.toLocaleString('vi-VN'));
    set('charNoSpace', s.charNoSpace.toLocaleString('vi-VN'));
    set('sentenceCount', s.sentences.toLocaleString('vi-VN'));
    set('paragraphCount', s.paragraphs.toLocaleString('vi-VN'));
    set('lineCount', s.lineCount.toLocaleString('vi-VN'));
    set('uniqueWords', s.unique.toLocaleString('vi-VN'));
    set('avgWordLen', s.avgLen.toFixed(1));
    set('readingTime', App.Stats.formatDuration(s.readMin));
    set('speakingTime', App.Stats.formatDuration(s.speakMin));
    set('byteSize', App.Stats.formatBytes(s.byteSize));
    set('readabilityScore', s.readability.label);

    const readTile = $('readabilityTile');
    const readSub = $('readabilitySub');
    if (readSub) {
      readSub.textContent =
        s.wordCount > 0 ? 'Câu dài nhất: ' + s.longestSentenceWords + ' từ · ' + s.readability.score + '/100' : 'Độ dễ đọc';
    }
    if (readTile) {
      readTile.title = s.readability.detail + (s.longestSentenceWords ? ' · Câu dài nhất: ' + s.longestSentenceWords + ' từ' : '');
    }

    renderLimitBar(s);

    // Refresh Find & Replace match counter live if dialog is open
    const findModal = $('findReplaceModal');
    if (findModal && findModal.open) {
      updateFindPreview();
    }

    if (!skipDraftSave) {
      persistDraft(text);
    }
  }

  function scheduleUpdate() {
    const textarea = $('textInput');
    const len = textarea ? textarea.value.length : 0;
    if (len > 50000) {
      clearTimeout(largeDebounceTimer);
      largeDebounceTimer = setTimeout(() => updateAllNow(false), 120);
      return;
    }
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = null;
      updateAllNow(false);
    });
  }

  // -------- Transforms --------
  function runTransform(action) {
    const textarea = $('textInput');
    if (!textarea || !textarea.value) {
      App.UI.showToast('Văn bản đang trống', 'info');
      return;
    }
    const current = textarea.value;
    const next = App.Transforms.apply(action, current);
    if (next === current) {
      App.UI.showToast('Không có nội dung nào cần thay đổi', 'info');
      return;
    }
    applyProgrammaticText(next);
    App.UI.showToast('Đã chuyển đổi văn bản', 'success');
  }

  // -------- Find & Replace Modal Logic --------
  function getFindOptions() {
    return {
      matchCase: Boolean($('matchCaseCheck') && $('matchCaseCheck').checked),
      isRegex: Boolean($('regexCheck') && $('regexCheck').checked),
      wholeWord: Boolean($('wholeWordCheck') && $('wholeWordCheck').checked)
    };
  }

  function updateFindPreview() {
    const textarea = $('textInput');
    const findInput = $('findInput');
    const statusEl = $('findMatchStatus');
    const errorEl = $('findErrorMsg');
    if (!textarea || !findInput || !statusEl || !errorEl) return;

    const query = findInput.value;
    if (!query) {
      statusEl.textContent = 'Nhập từ khóa hoặc biểu thức để tìm kiếm';
      statusEl.className = 'find-status';
      errorEl.textContent = '';
      errorEl.hidden = true;
      return;
    }

    const res = App.Transforms.findMatches(textarea.value, query, getFindOptions());
    if (res.error) {
      statusEl.textContent = 'Regex không hợp lệ';
      statusEl.className = 'find-status is-error';
      errorEl.textContent = res.error;
      errorEl.hidden = false;
      return;
    }

    errorEl.textContent = '';
    errorEl.hidden = true;
    statusEl.textContent =
      res.count > 0 ? 'Tìm thấy ' + res.count.toLocaleString('vi-VN') + ' kết quả khớp' : 'Không tìm thấy kết quả nào';
    statusEl.className = 'find-status ' + (res.count > 0 ? 'is-found' : 'is-empty');
  }

  function openFindReplace(prefillQuery) {
    const dialog = $('findReplaceModal');
    const findInput = $('findInput');
    if (!dialog || !findInput) return;
    if (typeof prefillQuery === 'string' && prefillQuery) {
      findInput.value = prefillQuery;
    }
    App.UI.openDialog(dialog, findInput);
    updateFindPreview();
    requestAnimationFrame(() => findInput.select());
  }

  function handleReplaceNext() {
    const textarea = $('textInput');
    const query = $('findInput') ? $('findInput').value : '';
    const replacement = $('replaceInput') ? $('replaceInput').value : '';
    if (!query) return App.UI.showToast('Vui lòng nhập nội dung cần tìm', 'warning');

    const startFrom = textarea.selectionEnd || 0;
    const res = App.Transforms.replaceNext(textarea.value, query, replacement, getFindOptions(), startFrom);
    if (res.error) {
      updateFindPreview();
      return App.UI.showToast(res.error, 'error');
    }
    if (!res.replaced) {
      return App.UI.showToast('Không tìm thấy vị trí khớp để thay thế', 'info');
    }
    commitUndoSnapshot(textarea.value);
    textarea.value = res.result;
    commitUndoSnapshot(res.result);
    textarea.setSelectionRange(res.start, res.end);
    updateAllNow();
    updateFindPreview();
    App.UI.showToast('Đã thay thế 1 vị trí', 'success', 1800);
  }

  function handleReplaceAll() {
    const textarea = $('textInput');
    const query = $('findInput') ? $('findInput').value : '';
    const replacement = $('replaceInput') ? $('replaceInput').value : '';
    if (!query) return App.UI.showToast('Vui lòng nhập nội dung cần tìm', 'warning');

    const res = App.Transforms.replaceAll(textarea.value, query, replacement, getFindOptions());
    if (res.error) {
      updateFindPreview();
      return App.UI.showToast(res.error, 'error');
    }
    if (res.count === 0) {
      return App.UI.showToast('Không có vị trí nào khớp để thay thế', 'info');
    }
    applyProgrammaticText(res.result);
    updateFindPreview();
    App.UI.showToast('Đã thay thế ' + res.count.toLocaleString('vi-VN') + ' vị trí', 'success');
    App.UI.closeDialog($('findReplaceModal'));
  }

  // -------- Keyword & N-gram Analysis Modal --------
  function renderFreqList() {
    const textarea = $('textInput');
    const listEl = $('freqList');
    const stopCheck = $('stopwordToggle');
    if (!textarea || !listEl) return;

    const filterStopwords = stopCheck ? stopCheck.checked : true;
    const rows = App.Stats.getNgrams(textarea.value, activeNgram, { filterStopwords, limit: 30 });
    listEl.textContent = '';

    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      const p = document.createElement('p');
      p.textContent = 'Chưa đủ dữ liệu để phân tích cụm ' + activeNgram + ' từ. Hãy nhập thêm văn bản hoặc tắt bộ lọc từ dừng.';
      empty.appendChild(p);
      listEl.appendChild(empty);
      return;
    }

    const maxCount = rows[0].count;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < rows.length; i++) {
      const item = rows[i];
      const pct = Math.max(4, Math.round((item.count / maxCount) * 100));

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'freq-item';
      btn.title = 'Nhấn để mở "' + item.phrase + '" trong Tìm & Thay thế';
      btn.addEventListener('click', () => {
        App.UI.closeDialog($('freqModal'));
        openFindReplace(item.phrase);
      });

      const rank = document.createElement('span');
      rank.className = 'freq-rank';
      rank.textContent = String(i + 1);

      const word = document.createElement('span');
      word.className = 'freq-word';
      word.textContent = item.phrase;

      const barWrap = document.createElement('span');
      barWrap.className = 'freq-bar';
      const barFill = document.createElement('span');
      barFill.className = 'freq-bar-fill';
      barFill.style.width = pct + '%';
      barWrap.appendChild(barFill);

      const count = document.createElement('span');
      count.className = 'freq-count';
      count.textContent = item.count + ' (' + item.density.toFixed(1) + '%)';

      btn.append(rank, word, barWrap, count);
      frag.appendChild(btn);
    }
    listEl.appendChild(frag);
  }

  function openFreqModal() {
    document.querySelectorAll('[data-ngram]').forEach(tab => {
      const on = Number(tab.dataset.ngram) === activeNgram;
      tab.classList.toggle('active', on);
      tab.setAttribute('aria-selected', String(on));
    });
    renderFreqList();
    App.UI.openDialog($('freqModal'));
  }

  // -------- Speech (TTS + Cursor-Aware STT) --------
  function loadSpeechPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_SPEECH_PREFS) || 'null');
      if (raw && typeof raw === 'object') {
        if (raw.lang === 'vi-VN' || raw.lang === 'en-US') speechPrefs.lang = raw.lang;
        if (typeof raw.rate === 'number' && raw.rate >= 0.8 && raw.rate <= 1.5) speechPrefs.rate = raw.rate;
      }
    } catch (_) {}
  }

  function saveSpeechPrefs() {
    try {
      localStorage.setItem(LS_SPEECH_PREFS, JSON.stringify(speechPrefs));
    } catch (_) {}
  }

  function insertAtCursor(insertText) {
    const textarea = $('textInput');
    if (!textarea || !insertText) return;
    const val = textarea.value;
    const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : val.length;
    const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : val.length;

    const before = val.slice(0, start);
    const after = val.slice(end);
    const needLeadingSpace = before.length > 0 && !/[\s(\[“‘"'—–-]$/.test(before);
    const needTrailingSpace = after.length > 0 && !/^[\s.,!?;:…)\]”’"']/.test(after);

    const piece = (needLeadingSpace ? ' ' : '') + insertText + (needTrailingSpace ? ' ' : '');
    const nextVal = before + piece + after;
    const nextCursor = before.length + (needLeadingSpace ? 1 : 0) + insertText.length;

    applyProgrammaticText(nextVal, nextCursor);
  }

  function initVoiceControls() {
    loadSpeechPrefs();

    const langSelect = $('speechLangSelect');
    const rateSelect = $('ttsRateSelect');
    const ttsPlayBtn = $('ttsPlayBtn');
    const ttsPlayLabel = $('ttsPlayLabel');
    const ttsStopBtn = $('ttsStopBtn');
    const micBtn = $('micBtn');
    const micLabel = $('micLabel');
    const interimPill = $('sttInterimPill');
    const interimText = $('sttInterimText');

    if (langSelect) {
      langSelect.value = speechPrefs.lang;
      App.Speech.setTTSLang(speechPrefs.lang);
      langSelect.addEventListener('change', () => {
        speechPrefs.lang = langSelect.value;
        saveSpeechPrefs();
        App.Speech.setTTSLang(speechPrefs.lang);
        if (dictation) dictation.setLang(speechPrefs.lang);
      });
    }

    if (rateSelect) {
      rateSelect.value = String(speechPrefs.rate);
      App.Speech.setTTSRate(speechPrefs.rate);
      rateSelect.addEventListener('change', () => {
        speechPrefs.rate = parseFloat(rateSelect.value) || 1.0;
        saveSpeechPrefs();
        App.Speech.setTTSRate(speechPrefs.rate);
      });
    }

    // Sync TTS button state
    App.Speech.onTTSStateChange(state => {
      const speaking = state.status === 'speaking';
      const paused = state.status === 'paused';
      if (ttsPlayBtn) {
        ttsPlayBtn.classList.toggle('is-active', speaking || paused);
        ttsPlayBtn.setAttribute('aria-pressed', String(speaking));
        ttsPlayBtn.title = speaking ? 'Tạm dừng đọc' : paused ? 'Tiếp tục đọc' : 'Đọc văn bản (TTS)';
      }
      if (ttsPlayLabel) {
        ttsPlayLabel.textContent = speaking ? 'Tạm dừng' : paused ? 'Tiếp tục' : 'Đọc';
      }
      if (ttsStopBtn) {
        ttsStopBtn.hidden = state.status === 'idle';
      }
    });

    if (ttsPlayBtn) {
      ttsPlayBtn.addEventListener('click', () => {
        if (!App.Speech.isTTSSupported()) {
          return App.UI.showToast('Trình duyệt không hỗ trợ đọc văn bản (SpeechSynthesis)', 'warning');
        }
        const st = App.Speech.getTTSState();
        if (st.status === 'speaking') {
          App.Speech.pauseSpeaking();
          App.UI.showToast('Đã tạm dừng đọc', 'info', 1600);
          return;
        }
        if (st.status === 'paused') {
          App.Speech.resumeSpeaking();
          return;
        }
        const textarea = $('textInput');
        const selected =
          textarea && textarea.selectionStart !== textarea.selectionEnd
            ? textarea.value.slice(textarea.selectionStart, textarea.selectionEnd).trim()
            : '';
        const source = selected || (textarea ? textarea.value.trim() : '');
        if (!source) {
          return App.UI.showToast('Văn bản đang trống để đọc', 'info');
        }
        const ok = App.Speech.speak(source, { lang: speechPrefs.lang, rate: speechPrefs.rate });
        if (ok) {
          App.UI.showToast(selected ? 'Đang đọc đoạn văn bản đang chọn…' : 'Đang đọc văn bản…', 'info', 2000);
        }
      });
    }

    if (ttsStopBtn) {
      ttsStopBtn.addEventListener('click', () => {
        App.Speech.stopSpeaking();
        App.UI.showToast('Đã dừng đọc văn bản', 'info', 1600);
      });
    }

    // Live cursor-aware STT dictation
    dictation = App.Speech.createDictationController({
      lang: speechPrefs.lang,
      onInterim: text => {
        if (!interimPill || !interimText) return;
        if (text) {
          interimText.textContent = text;
          interimPill.hidden = false;
        } else {
          interimText.textContent = '';
          interimPill.hidden = true;
        }
      },
      onFinal: text => {
        insertAtCursor(text);
      },
      onError: msg => {
        if (msg) App.UI.showToast(msg, 'error', 3600);
      },
      onStateChange: ({ listening }) => {
        if (micBtn) {
          micBtn.classList.toggle('is-recording', listening);
          micBtn.setAttribute('aria-pressed', String(listening));
        }
        if (micLabel) {
          micLabel.textContent = listening ? 'Đang nghe…' : 'Nói';
        }
        if (!listening && interimPill) {
          interimPill.hidden = true;
        }
      }
    });

    if (micBtn) {
      micBtn.addEventListener('click', () => {
        if (dictation.isListening()) {
          dictation.stop();
          App.UI.showToast('Đã dừng nhập giọng nói', 'info', 1600);
        } else {
          const started = dictation.start(speechPrefs.lang);
          if (started) {
            App.UI.showToast(
              'Đang lắng nghe (' + (speechPrefs.lang === 'vi-VN' ? 'Tiếng Việt' : 'English') + ')…',
              'info',
              2200
            );
          }
        }
      });
    }

    window.addEventListener('beforeunload', () => {
      App.Speech.stopSpeaking();
      if (dictation && dictation.isListening()) dictation.stop();
    });
  }

  // -------- Dropdowns --------
  function closeAllDropdowns() {
    document.querySelectorAll('.dropdown.open').forEach(dd => {
      dd.classList.remove('open');
      const toggle = dd.querySelector('.dropdown-toggle');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    });
  }

  function initDropdowns() {
    document.querySelectorAll('.dropdown').forEach(dd => {
      const toggle = dd.querySelector('.dropdown-toggle');
      if (!toggle) return;
      toggle.addEventListener('click', e => {
        e.stopPropagation();
        const willOpen = !dd.classList.contains('open');
        closeAllDropdowns();
        if (willOpen) {
          dd.classList.add('open');
          toggle.setAttribute('aria-expanded', 'true');
        }
      });
    });

    document.addEventListener('click', e => {
      const actionBtn = e.target.closest('.dropdown-menu button[data-action]');
      if (actionBtn) {
        const action = actionBtn.dataset.action;
        closeAllDropdowns();
        dispatchDropdownAction(action);
        return;
      }
      if (!e.target.closest('.dropdown')) {
        closeAllDropdowns();
      }
    });
  }

  async function dispatchDropdownAction(action) {
    const textarea = $('textInput');
    const text = textarea ? textarea.value : '';

    if (App.Transforms.transforms[action]) {
      runTransform(action);
    } else if (action === 'find-replace') {
      openFindReplace();
    } else if (action === 'frequency') {
      openFreqModal();
    } else if (action === 'stats-to-clipboard') {
      const stats = currentStats || App.Stats.computeStats(text);
      const report = App.Stats.formatStatsReport(stats, text);
      const ok = await App.UI.copyText(report);
      App.UI.showToast(ok ? 'Đã sao chép báo cáo thống kê' : 'Không thể sao chép thống kê', ok ? 'success' : 'error');
    } else if (action === 'export-txt') {
      App.History.exportDocument('txt', text);
    } else if (action === 'export-md') {
      App.History.exportDocument('md', text);
    } else if (action === 'export-json') {
      App.History.exportDocument('json', text);
    } else if (action === 'export-html') {
      App.History.exportDocument('html', text);
    }
  }

  // -------- Actions Shared Between Toolbar & Keyboard Shortcuts --------
  async function handleCopyEditor() {
    const textarea = $('textInput');
    if (!textarea || !textarea.value) {
      return App.UI.showToast('Văn bản đang trống', 'info');
    }
    const ok = await App.UI.copyText(textarea.value);
    App.UI.showToast(ok ? 'Đã sao chép văn bản vào clipboard' : 'Không thể sao chép tự động', ok ? 'success' : 'error');
  }

  async function handleClearEditor() {
    const textarea = $('textInput');
    if (!textarea) return;
    if (!textarea.value) {
      textarea.focus();
      return App.UI.showToast('Khung soạn thảo đang trống', 'info', 1600);
    }
    const ok = await App.UI.confirmAction({
      title: 'Xóa sạch văn bản?',
      message: 'Toàn bộ nội dung trong khung soạn thảo sẽ bị xóa (bạn vẫn có thể nhấn Ctrl+Z để hoàn tác).',
      confirmLabel: 'Xóa sạch',
      danger: true
    });
    if (!ok) return;
    applyProgrammaticText('');
    textarea.focus();
    App.UI.showToast('Đã xóa sạch văn bản (Ctrl+Z để hoàn tác)', 'info');
  }

  function openSaveDialog() {
    const textarea = $('textInput');
    if (!textarea || !textarea.value.trim()) {
      return App.UI.showToast('Không có nội dung để lưu vào lịch sử', 'warning');
    }
    const input = $('saveTitleInput');
    const preview = $('savePreviewMeta');
    if (input) {
      const firstLine = textarea.value.trim().split(/\r?\n/)[0].slice(0, 56).trim();
      input.value = firstLine;
    }
    if (preview && currentStats) {
      preview.textContent =
        currentStats.wordCount.toLocaleString('vi-VN') + ' từ · ' + currentStats.charCount.toLocaleString('vi-VN') + ' ký tự';
    }
    App.UI.openDialog($('saveModal'), input);
    if (input) requestAnimationFrame(() => input.select());
  }

  // -------- Drag-and-Drop + File Picker Import --------
  function initFileImport() {
    const wrap = $('editorWrap');
    const fileInput = $('fileInput');
    const importBtn = $('importFileBtn');

    const loadContent = content => {
      applyProgrammaticText(content, 0);
    };

    if (importBtn && fileInput) {
      importBtn.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', () => {
        if (fileInput.files && fileInput.files[0]) {
          App.History.readImportedFile(fileInput.files[0], loadContent);
          fileInput.value = '';
        }
      });
    }

    if (wrap) {
      let dragDepth = 0;
      wrap.addEventListener('dragenter', e => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
          e.preventDefault();
          dragDepth++;
          wrap.classList.add('is-dragover');
        }
      });
      wrap.addEventListener('dragover', e => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      });
      wrap.addEventListener('dragleave', () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) wrap.classList.remove('is-dragover');
      });
      wrap.addEventListener('drop', e => {
        e.preventDefault();
        dragDepth = 0;
        wrap.classList.remove('is-dragover');
        const file = e.dataTransfer && e.dataTransfer.files ? e.dataTransfer.files[0] : null;
        if (file) App.History.readImportedFile(file, loadContent);
      });
    }
  }

  // -------- Global Keyboard Shortcuts --------
  function initShortcuts() {
    document.addEventListener('keydown', e => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const inSmallInput =
        document.activeElement &&
        (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'SELECT');

      if (key === 'escape') {
        closeAllDropdowns();
        return;
      }

      if (!mod) return;

      if (key === 's' && !e.shiftKey) {
        e.preventDefault();
        openSaveDialog();
      } else if (key === 'c' && e.shiftKey) {
        e.preventDefault();
        handleCopyEditor();
      } else if (key === 'h' || key === 'f') {
        e.preventDefault();
        const textarea = $('textInput');
        const sel =
          textarea && document.activeElement === textarea && textarea.selectionStart !== textarea.selectionEnd
            ? textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)
            : '';
        openFindReplace(sel);
      } else if (key === 'k' && !e.shiftKey) {
        e.preventDefault();
        handleClearEditor();
      } else if (e.key === '/' || e.code === 'Slash') {
        e.preventDefault();
        App.UI.openDialog($('helpModal'));
      } else if (key === 'z' && !inSmallInput) {
        e.preventDefault();
        if (e.shiftKey) performRedo();
        else performUndo();
      } else if (key === 'y' && !inSmallInput) {
        e.preventDefault();
        performRedo();
      }
    });
  }

  // -------- Service Worker (HTTPS / Localhost Only) --------
  function registerServiceWorker() {
    const isSecureOrigin =
      location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (isSecureOrigin && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  // -------- Bootstrap --------
  document.addEventListener('DOMContentLoaded', () => {
    App.UI.initTheme();
    App.UI.initHubLink();
    App.UI.initDialogs();
    initDropdowns();
    initVoiceControls();
    initFileImport();
    initShortcuts();
    registerServiceWorker();

    const textarea = $('textInput');
    // Restore draft with legacy fallback (wc_draft_text -> wc_draft -> pro_v2_current)
    let savedDraft = '';
    try {
      savedDraft =
        localStorage.getItem(LS_DRAFT) ||
        localStorage.getItem('wc_draft') ||
        localStorage.getItem('pro_v2_current') ||
        '';
    } catch (_) {}

    if (textarea) {
      textarea.value = savedDraft;
      undoHistory = [savedDraft];
      undoCursor = 0;
      syncUndoButtons();

      textarea.addEventListener('input', () => {
        scheduleTypingSnapshot(textarea.value);
        scheduleUpdate();
      });

      textarea.addEventListener('paste', () => {
        commitUndoSnapshot(textarea.value);
        setTimeout(() => commitUndoSnapshot(textarea.value), 0);
      });
    }

    // Load & bind Limit Presets
    loadLimitPrefs();
    syncPresetUI();
    document.querySelectorAll('.preset-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.preset;
        limitPreset = key;
        if (PRESETS[key]) {
          limitValue = PRESETS[key].limit;
          limitMode = PRESETS[key].mode;
        } else if (key === 'custom') {
          if (!limitValue) limitValue = 500;
        }
        saveLimitPrefs();
        syncPresetUI();
        if (currentStats) renderLimitBar(currentStats);
        if (key === 'custom' && $('customLimitInput')) {
          $('customLimitInput').focus();
        }
      });
    });

    if ($('customLimitInput')) {
      $('customLimitInput').addEventListener('input', e => {
        const n = parseInt(e.target.value, 10);
        limitValue = !Number.isNaN(n) && n > 0 ? Math.min(1000000, n) : 0;
        limitPreset = 'custom';
        saveLimitPrefs();
        if (currentStats) renderLimitBar(currentStats);
      });
    }

    if ($('limitModeSelect')) {
      $('limitModeSelect').addEventListener('change', e => {
        limitMode = e.target.value === 'words' ? 'words' : 'chars';
        limitPreset = 'custom';
        saveLimitPrefs();
        if (currentStats) renderLimitBar(currentStats);
      });
    }

    // Primary Editor Toolbar buttons
    if ($('copyBtn')) $('copyBtn').addEventListener('click', handleCopyEditor);
    if ($('undoBtn')) $('undoBtn').addEventListener('click', performUndo);
    if ($('redoBtn')) $('redoBtn').addEventListener('click', performRedo);
    if ($('clearBtn')) $('clearBtn').addEventListener('click', handleClearEditor);
    if ($('saveHistoryBtn')) $('saveHistoryBtn').addEventListener('click', openSaveDialog);
    if ($('helpBtn')) $('helpBtn').addEventListener('click', () => App.UI.openDialog($('helpModal')));

    // Save Modal Form Submit
    const saveForm = $('saveForm');
    if (saveForm) {
      saveForm.addEventListener('submit', e => {
        e.preventDefault();
        const title = $('saveTitleInput') ? $('saveTitleInput').value.trim() : '';
        if (App.History.saveSnapshot(textarea ? textarea.value : '', title)) {
          App.UI.closeDialog($('saveModal'));
        }
      });
    }

    // Find & Replace Modal events
    ['findInput', 'matchCaseCheck', 'regexCheck', 'wholeWordCheck'].forEach(id => {
      const el = $(id);
      if (el) el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', updateFindPreview);
    });
    if ($('doReplaceNextBtn')) $('doReplaceNextBtn').addEventListener('click', handleReplaceNext);
    if ($('doReplaceAllBtn')) $('doReplaceAllBtn').addEventListener('click', handleReplaceAll);
    const findForm = $('findReplaceForm');
    if (findForm) {
      findForm.addEventListener('submit', e => {
        e.preventDefault();
        handleReplaceNext();
      });
    }

    // Frequency / N-gram Modal events
    document.querySelectorAll('[data-ngram]').forEach(tab => {
      tab.addEventListener('click', () => {
        activeNgram = Number(tab.dataset.ngram) || 1;
        document.querySelectorAll('[data-ngram]').forEach(t => {
          const on = t === tab;
          t.classList.toggle('active', on);
          t.setAttribute('aria-selected', String(on));
        });
        renderFreqList();
      });
    });
    if ($('stopwordToggle')) {
      $('stopwordToggle').addEventListener('change', renderFreqList);
    }

    // History UI
    App.History.initHistoryUI({
      getCurrentText: () => (textarea ? textarea.value : ''),
      onRestore: (text, title) => {
        applyProgrammaticText(text, 0);
        App.UI.showToast('Đã khôi phục "' + title + '"', 'success');
      }
    });

    // Initial render
    updateAllNow(true);
  });
})(window);
