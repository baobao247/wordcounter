/**
 * WordCounter Pro — History Store (Pin/Rename/Restore/Diff/Delete) & File Import/Export
 * Zero-build IIFE module sharing window.WordCounter namespace.
 */
(function (global) {
  'use strict';

  const App = (global.WordCounter = global.WordCounter || {});

  const LS_HISTORY = 'wc_history_v1';
  const LEGACY_HISTORY_KEYS = ['wc_history', 'pro_v2_history'];
  const MAX_HISTORY = 80;
  const ALLOWED_IMPORT_EXT = new Set(['txt', 'md', 'markdown', 'srt', 'csv', 'json']);

  let items = [];
  let filterPinnedOnly = false;
  let renamingId = null;
  let activeDiffItem = null;
  let activeDiffMode = 'split';

  function safeParse(raw) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function normalizeItem(raw, idx) {
    if (!raw || typeof raw !== 'object') return null;
    const text = typeof raw.text === 'string' ? raw.text : typeof raw.content === 'string' ? raw.content : '';
    const stats = App.Stats ? App.Stats.computeStats(text) : { wordCount: 0, charCount: text.length };
    const ts = Number(raw.timestamp) || Date.now() - idx * 1000;
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : 'h_' + ts + '_' + idx,
      title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Bản lưu không tên',
      text,
      wordCount: typeof raw.wordCount === 'number' ? raw.wordCount : stats.wordCount,
      charCount: typeof raw.charCount === 'number' ? raw.charCount : stats.charCount,
      date:
        typeof raw.date === 'string' && raw.date
          ? raw.date
          : new Date(ts).toLocaleDateString('vi-VN') +
            ' ' +
            new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      timestamp: ts,
      pinned: Boolean(raw.pinned || raw.fav)
    };
  }

  function loadHistory() {
    try {
      let rawList = safeParse(localStorage.getItem(LS_HISTORY));
      if (!rawList || !rawList.length) {
        for (let i = 0; i < LEGACY_HISTORY_KEYS.length; i++) {
          const legacy = safeParse(localStorage.getItem(LEGACY_HISTORY_KEYS[i]));
          if (legacy && legacy.length) {
            rawList = legacy;
            break;
          }
        }
      }
      items = (rawList || []).map(normalizeItem).filter(Boolean);
      sortHistoryInPlace();
      if (items.length) persistHistory();
    } catch (_) {
      items = [];
    }
  }

  function sortHistoryInPlace() {
    items.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (b.timestamp || 0) - (a.timestamp || 0);
    });
  }

  function persistHistory() {
    try {
      localStorage.setItem(LS_HISTORY, JSON.stringify(items));
      return true;
    } catch (_) {
      return false;
    }
  }

  function makeIcon(paths, filled) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('fill', filled ? 'currentColor' : 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < paths.length; i++) {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', paths[i]);
      svg.appendChild(p);
    }
    return svg;
  }

  const ICONS = {
    pin: ['M12 17v5', 'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z'],
    edit: ['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'],
    diff: ['M12 3v18', 'M4 7h4', 'M6 5v4', 'M4 17h4', 'M16 12h4'],
    restore: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'],
    trash: ['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2']
  };

  function createActionBtn(cls, label, iconKey, filled) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'h-action-btn ' + cls;
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.appendChild(makeIcon(ICONS[iconKey], filled));
    return btn;
  }

  function renderHistory() {
    const listEl = document.getElementById('historyList');
    const badgeEl = document.getElementById('historyBadge');
    const searchEl = document.getElementById('searchHistory');

    if (badgeEl) {
      badgeEl.textContent = String(items.length);
      badgeEl.hidden = items.length === 0;
    }
    if (!listEl) return;

    listEl.textContent = '';

    const query = (searchEl ? searchEl.value : '').toLocaleLowerCase('vi').trim();
    const filtered = items.filter(item => {
      if (filterPinnedOnly && !item.pinned) return false;
      if (!query) return true;
      return (item.title + ' ' + item.text).toLocaleLowerCase('vi').includes(query);
    });

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      const p = document.createElement('p');
      p.textContent = items.length === 0
        ? 'Chưa có bản lưu nào. Nhấn Ctrl+S hoặc "Lưu lịch sử" để tạo mốc phiên bản.'
        : filterPinnedOnly
          ? 'Chưa có bản lưu nào được ghim phù hợp với từ khóa.'
          : 'Không tìm thấy bản lưu nào khớp với từ khóa tìm kiếm.';
      empty.appendChild(p);
      listEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < filtered.length; i++) {
      const item = filtered[i];
      const card = document.createElement('article');
      card.className = 'history-item' + (item.pinned ? ' pinned' : '');
      card.dataset.id = item.id;

      const row1 = document.createElement('div');
      row1.className = 'h-row1';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'h-title';

      if (renamingId === item.id) {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'h-rename-input';
        input.value = item.title;
        input.maxLength = 120;
        input.setAttribute('aria-label', 'Đổi tên bản lưu');
        input.addEventListener('keydown', ev => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commitRename(item.id, input.value);
          } else if (ev.key === 'Escape') {
            ev.preventDefault();
            renamingId = null;
            renderHistory();
          }
        });
        input.addEventListener('blur', () => {
          if (renamingId === item.id) commitRename(item.id, input.value);
        });
        titleWrap.appendChild(input);
        requestAnimationFrame(() => {
          input.focus();
          input.select();
        });
      } else {
        if (item.pinned) {
          const pinTag = document.createElement('span');
          pinTag.className = 'h-pin-badge';
          pinTag.textContent = 'Ghim';
          titleWrap.appendChild(pinTag);
        }
        const titleBtn = document.createElement('button');
        titleBtn.type = 'button';
        titleBtn.className = 'h-title-btn';
        titleBtn.textContent = item.title;
        titleBtn.title = 'Nhấn để nạp bản lưu này vào trình soạn thảo';
        titleWrap.appendChild(titleBtn);
      }

      const actions = document.createElement('div');
      actions.className = 'h-actions';
      actions.append(
        createActionBtn('act-pin' + (item.pinned ? ' active' : ''), item.pinned ? 'Bỏ ghim' : 'Ghim lên đầu', 'pin', item.pinned),
        createActionBtn('act-rename', 'Đổi tên bản lưu', 'edit', false),
        createActionBtn('act-diff', 'So sánh khác biệt (Diff) với văn bản hiện tại', 'diff', false),
        createActionBtn('act-restore', 'Khôi phục vào khung soạn thảo', 'restore', false),
        createActionBtn('act-del del', 'Xóa bản lưu này', 'trash', false)
      );

      row1.append(titleWrap, actions);

      const preview = document.createElement('p');
      preview.className = 'h-preview';
      preview.textContent = item.text.length > 200 ? item.text.slice(0, 200) + '…' : item.text;

      const meta = document.createElement('div');
      meta.className = 'h-meta';
      const metaParts = [
        item.date,
        item.wordCount.toLocaleString('vi-VN') + ' từ',
        item.charCount.toLocaleString('vi-VN') + ' ký tự'
      ];
      metaParts.forEach(txt => {
        const sp = document.createElement('span');
        sp.textContent = txt;
        meta.appendChild(sp);
      });

      card.append(row1, preview, meta);
      frag.appendChild(card);
    }

    listEl.appendChild(frag);
  }

  function commitRename(id, newTitle) {
    const clean = (newTitle || '').trim();
    const item = items.find(h => h.id === id);
    renamingId = null;
    if (item && clean && clean !== item.title) {
      item.title = clean;
      persistHistory();
      App.UI.showToast('Đã đổi tên bản lưu', 'success');
    }
    renderHistory();
  }

  function saveSnapshot(text, title) {
    if (!text || !text.trim()) {
      App.UI.showToast('Văn bản đang trống, không thể lưu lịch sử', 'warning');
      return false;
    }
    const stats = App.Stats.computeStats(text);
    const now = Date.now();
    const autoTitle =
      title && title.trim()
        ? title.trim()
        : text.trim().split(/\r?\n/)[0].slice(0, 48).trim() || 'Bản ghi ' + new Date(now).toLocaleDateString('vi-VN');

    const item = {
      id: 'h_' + now,
      title: autoTitle,
      text,
      wordCount: stats.wordCount,
      charCount: stats.charCount,
      date:
        new Date(now).toLocaleDateString('vi-VN') +
        ' ' +
        new Date(now).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      timestamp: now,
      pinned: false
    };

    items.unshift(item);
    sortHistoryInPlace();
    while (items.length > MAX_HISTORY) {
      // Drop oldest unpinned entry first
      let dropIdx = -1;
      for (let i = items.length - 1; i >= 0; i--) {
        if (!items[i].pinned) {
          dropIdx = i;
          break;
        }
      }
      items.splice(dropIdx >= 0 ? dropIdx : items.length - 1, 1);
    }

    if (!persistHistory()) {
      App.UI.showToast('Bộ nhớ trình duyệt đã đầy, hãy xóa bớt bản lưu cũ', 'error');
      return false;
    }
    renderHistory();
    App.UI.showToast('Đã lưu vào lịch sử', 'success');
    return true;
  }

  // -------- Diff Modal Rendering --------
  function openDiffModal(item, currentText) {
    const dialog = document.getElementById('diffModal');
    const container = document.getElementById('diffContainer');
    const subtitle = document.getElementById('diffSubtitle');
    const summary = document.getElementById('diffSummary');
    if (!dialog || !container || !App.HistoryDiff) return;

    activeDiffItem = item;
    if (subtitle) {
      subtitle.textContent = 'So sánh bản lưu "' + item.title + '" (' + item.date + ') với văn bản hiện tại';
    }

    const res = App.HistoryDiff.renderDiff(container, item.text, currentText, {
      mode: activeDiffMode,
      oldLabel: 'Bản lưu: ' + item.title,
      newLabel: 'Văn bản hiện tại'
    });

    if (summary) {
      summary.textContent = '';
      const mkBadge = (cls, txt) => {
        const sp = document.createElement('span');
        sp.className = 'diff-pill ' + cls;
        sp.textContent = txt;
        return sp;
      };
      summary.append(
        mkBadge('diff-pill-add', '+' + res.added + ' dòng thêm'),
        mkBadge('diff-pill-del', '−' + res.removed + ' dòng xóa'),
        mkBadge('diff-pill-same', res.unchanged + ' dòng giữ nguyên')
      );
    }

    App.UI.openDialog(dialog);
  }

  // -------- Export with Safari-Safe 1000ms Revoke Delay --------
  function downloadFile(content, fileName, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Delay revoke by 1000ms for Safari download safety
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    App.UI.showToast('Đã xuất tệp ' + fileName, 'success');
  }

  function exportDocument(format, text) {
    const safeText = typeof text === 'string' ? text : '';
    if (!safeText.trim()) {
      App.UI.showToast('Văn bản đang trống, không có gì để xuất', 'warning');
      return;
    }
    const stats = App.Stats.computeStats(safeText);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

    if (format === 'txt') {
      downloadFile(safeText, 'wordcounter-' + stamp + '.txt', 'text/plain;charset=utf-8');
    } else if (format === 'md') {
      const md = [
        '---',
        'title: "Tài liệu Bộ đếm từ Pro"',
        'date: "' + new Date().toISOString() + '"',
        'words: ' + stats.wordCount,
        'characters: ' + stats.charCount,
        'sentences: ' + stats.sentences,
        'reading_time: "' + App.Stats.formatDuration(stats.readMin) + '"',
        '---',
        '',
        safeText
      ].join('\n');
      downloadFile(md, 'wordcounter-' + stamp + '.md', 'text/markdown;charset=utf-8');
    } else if (format === 'json') {
      const payload = {
        exportedAt: new Date().toISOString(),
        stats: {
          wordCount: stats.wordCount,
          charCount: stats.charCount,
          charNoSpace: stats.charNoSpace,
          sentences: stats.sentences,
          paragraphs: stats.paragraphs,
          lineCount: stats.lineCount,
          uniqueWords: stats.unique,
          avgWordLength: Number(stats.avgLen.toFixed(2)),
          readingTime: App.Stats.formatDuration(stats.readMin),
          speakingTime: App.Stats.formatDuration(stats.speakMin),
          byteSize: stats.byteSize,
          readability: stats.readability
        },
        text: safeText
      };
      downloadFile(JSON.stringify(payload, null, 2), 'wordcounter-' + stamp + '.json', 'application/json;charset=utf-8');
    } else if (format === 'html') {
      const paragraphsHtml = safeText
        .replace(/\r\n/g, '\n')
        .split(/\n{2,}/)
        .map(block => '<p>' + App.UI.escapeHtml(block).replace(/\n/g, '<br>') + '</p>')
        .join('\n  ');
      const doc = [
        '<!DOCTYPE html>',
        '<html lang="vi">',
        '<head>',
        '  <meta charset="UTF-8">',
        '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
        '  <title>Tài liệu — Bộ đếm từ Pro</title>',
        '  <style>body{font-family:system-ui,-apple-system,sans-serif;max-width:740px;margin:48px auto;padding:0 20px;line-height:1.75;color:#0f172a}footer{margin-top:40px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:13px;color:#64748b}</style>',
        '</head>',
        '<body>',
        '  <article>',
        '  ' + paragraphsHtml,
        '  </article>',
        '  <footer>Xuất từ Bộ đếm từ Pro · ' + stats.wordCount + ' từ · ' + stats.charCount + ' ký tự</footer>',
        '</body>',
        '</html>'
      ].join('\n');
      downloadFile(doc, 'wordcounter-' + stamp + '.html', 'text/html;charset=utf-8');
    }
  }

  // -------- Drag-and-Drop / File Picker Import --------
  function readImportedFile(file, onTextLoaded) {
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!ALLOWED_IMPORT_EXT.has(ext)) {
      App.UI.showToast('Chỉ hỗ trợ nhập tệp .txt, .md, .srt, .csv hoặc .json', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      App.UI.showToast('Tệp vượt quá giới hạn 5 MB', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      let content = String(reader.result || '');
      if (ext === 'json') {
        try {
          const parsed = JSON.parse(content);
          if (parsed && typeof parsed.text === 'string') {
            content = parsed.text;
          }
        } catch (_) {}
      }
      if (typeof onTextLoaded === 'function') onTextLoaded(content, file.name);
      App.UI.showToast('Đã nhập tệp "' + file.name + '"', 'success');
    };
    reader.onerror = () => {
      App.UI.showToast('Không thể đọc tệp "' + file.name + '"', 'error');
    };
    reader.readAsText(file, 'UTF-8');
  }

  function initHistoryUI(callbacks) {
    loadHistory();
    renderHistory();

    const listEl = document.getElementById('historyList');
    const searchEl = document.getElementById('searchHistory');
    const clearAllBtn = document.getElementById('clearAllBtn');
    const filterPinnedBtn = document.getElementById('filterPinnedBtn');
    const diffModeSplit = document.getElementById('diffModeSplit');
    const diffModeUnified = document.getElementById('diffModeUnified');
    const diffRestoreBtn = document.getElementById('diffRestoreBtn');

    if (searchEl) {
      searchEl.addEventListener('input', renderHistory);
    }

    if (filterPinnedBtn) {
      filterPinnedBtn.addEventListener('click', () => {
        filterPinnedOnly = !filterPinnedOnly;
        filterPinnedBtn.classList.toggle('active', filterPinnedOnly);
        filterPinnedBtn.setAttribute('aria-pressed', String(filterPinnedOnly));
        renderHistory();
      });
    }

    if (clearAllBtn) {
      clearAllBtn.addEventListener('click', async () => {
        if (items.length === 0) {
          App.UI.showToast('Lịch sử đang trống', 'info');
          return;
        }
        const ok = await App.UI.confirmAction({
          title: 'Xóa toàn bộ lịch sử?',
          message: 'Thao tác này sẽ xóa vĩnh viễn tất cả ' + items.length + ' bản lưu khỏi trình duyệt.',
          confirmLabel: 'Xóa tất cả',
          danger: true
        });
        if (!ok) return;
        items = [];
        try {
          localStorage.removeItem(LS_HISTORY);
        } catch (_) {}
        renderHistory();
        App.UI.showToast('Đã dọn sạch lịch sử', 'info');
      });
    }

    if (listEl) {
      listEl.addEventListener('click', async e => {
        const card = e.target.closest('.history-item');
        if (!card) return;
        const id = card.dataset.id;
        const item = items.find(h => h.id === id);
        if (!item) return;

        if (e.target.closest('.act-pin')) {
          item.pinned = !item.pinned;
          sortHistoryInPlace();
          persistHistory();
          renderHistory();
          App.UI.showToast(item.pinned ? 'Đã ghim bản lưu lên đầu' : 'Đã bỏ ghim bản lưu', 'info');
        } else if (e.target.closest('.act-rename')) {
          renamingId = item.id;
          renderHistory();
        } else if (e.target.closest('.act-diff')) {
          openDiffModal(item, callbacks.getCurrentText());
        } else if (e.target.closest('.act-restore') || e.target.closest('.h-title-btn')) {
          callbacks.onRestore(item.text, item.title);
        } else if (e.target.closest('.act-del')) {
          const ok = await App.UI.confirmAction({
            title: 'Xóa bản lưu?',
            message: 'Xóa bản lưu "' + item.title + '" khỏi lịch sử?',
            confirmLabel: 'Xóa',
            danger: true
          });
          if (!ok) return;
          items = items.filter(h => h.id !== id);
          persistHistory();
          renderHistory();
          App.UI.showToast('Đã xóa bản lưu', 'info');
        }
      });
    }

    const syncDiffButtons = () => {
      if (diffModeSplit) {
        diffModeSplit.classList.toggle('active', activeDiffMode === 'split');
        diffModeSplit.setAttribute('aria-pressed', String(activeDiffMode === 'split'));
      }
      if (diffModeUnified) {
        diffModeUnified.classList.toggle('active', activeDiffMode === 'unified');
        diffModeUnified.setAttribute('aria-pressed', String(activeDiffMode === 'unified'));
      }
      if (activeDiffItem) {
        openDiffModal(activeDiffItem, callbacks.getCurrentText());
      }
    };

    if (diffModeSplit) {
      diffModeSplit.addEventListener('click', () => {
        activeDiffMode = 'split';
        syncDiffButtons();
      });
    }
    if (diffModeUnified) {
      diffModeUnified.addEventListener('click', () => {
        activeDiffMode = 'unified';
        syncDiffButtons();
      });
    }
    if (diffRestoreBtn) {
      diffRestoreBtn.addEventListener('click', () => {
        if (!activeDiffItem) return;
        callbacks.onRestore(activeDiffItem.text, activeDiffItem.title);
        App.UI.closeDialog(document.getElementById('diffModal'));
      });
    }
  }

  App.History = {
    initHistoryUI,
    saveSnapshot,
    renderHistory,
    exportDocument,
    readImportedFile,
    getItems: () => items
  };
})(window);
