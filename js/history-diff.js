/**
 * WordCounter Pro — Side-by-Side & Unified Text Diff Engine
 * 100% DOM-safe rendering (createElement + textContent, zero raw HTML injection).
 */
(function (global) {
  'use strict';

  const App = (global.WordCounter = global.WordCounter || {});

  /**
   * Compute line-level diff operations between `oldText` (history) and `newText` (current).
   * Returns { ops: Array<{type: 'same'|'del'|'add', oldLine?, newLine?, text}>, added, removed, unchanged }
   */
  function computeLineDiff(oldText, newText) {
    const a = (oldText || '').replace(/\r\n/g, '\n').split('\n');
    const b = (newText || '').replace(/\r\n/g, '\n').split('\n');

    // Trim matching prefix & suffix first for speed
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
      prefix++;
    }
    let suffix = 0;
    while (
      suffix < a.length - prefix &&
      suffix < b.length - prefix &&
      a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
    ) {
      suffix++;
    }

    const midA = a.slice(prefix, a.length - suffix);
    const midB = b.slice(prefix, b.length - suffix);

    const ops = [];
    for (let i = 0; i < prefix; i++) {
      ops.push({ type: 'same', oldNum: i + 1, newNum: i + 1, text: a[i] });
    }

    // DP LCS table with matrix size guard (<= 300,000 cells -> instant in browser)
    const m = midA.length;
    const n = midB.length;
    let added = 0;
    let removed = 0;
    let unchanged = prefix + suffix;

    if (m * n <= 300000) {
      // Int32Array flat DP matrix for memory efficiency
      const cols = n + 1;
      const dp = new Int32Array((m + 1) * cols);

      for (let i = m - 1; i >= 0; i--) {
        const rowOff = i * cols;
        const nextRowOff = (i + 1) * cols;
        for (let j = n - 1; j >= 0; j--) {
          if (midA[i] === midB[j]) {
            dp[rowOff + j] = dp[nextRowOff + j + 1] + 1;
          } else {
            const down = dp[nextRowOff + j];
            const right = dp[rowOff + j + 1];
            dp[rowOff + j] = down >= right ? down : right;
          }
        }
      }

      let i = 0;
      let j = 0;
      while (i < m && j < n) {
        if (midA[i] === midB[j]) {
          ops.push({ type: 'same', oldNum: prefix + i + 1, newNum: prefix + j + 1, text: midA[i] });
          unchanged++;
          i++;
          j++;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
          ops.push({ type: 'del', oldNum: prefix + i + 1, newNum: null, text: midA[i] });
          removed++;
          i++;
        } else {
          ops.push({ type: 'add', oldNum: null, newNum: prefix + j + 1, text: midB[j] });
          added++;
          j++;
        }
      }
      while (i < m) {
        ops.push({ type: 'del', oldNum: prefix + i + 1, newNum: null, text: midA[i] });
        removed++;
        i++;
      }
      while (j < n) {
        ops.push({ type: 'add', oldNum: null, newNum: prefix + j + 1, text: midB[j] });
        added++;
        j++;
      }
    } else {
      // Greedy line fallback for gigantic documents (> ~550 changed lines on both sides)
      let i = 0;
      let j = 0;
      while (i < m || j < n) {
        if (i < m && j < n && midA[i] === midB[j]) {
          ops.push({ type: 'same', oldNum: prefix + i + 1, newNum: prefix + j + 1, text: midA[i] });
          unchanged++;
          i++;
          j++;
        } else {
          if (i < m) {
            ops.push({ type: 'del', oldNum: prefix + i + 1, newNum: null, text: midA[i] });
            removed++;
            i++;
          }
          if (j < n) {
            ops.push({ type: 'add', oldNum: null, newNum: prefix + j + 1, text: midB[j] });
            added++;
            j++;
          }
        }
      }
    }

    for (let k = 0; k < suffix; k++) {
      const oldIdx = a.length - suffix + k;
      const newIdx = b.length - suffix + k;
      ops.push({ type: 'same', oldNum: oldIdx + 1, newNum: newIdx + 1, text: a[oldIdx] });
    }

    return { ops, added, removed, unchanged };
  }

  /**
   * Pair adjacent del/add blocks into side-by-side rows for crystal-clear visual comparison.
   */
  function buildSideBySideRows(ops) {
    const rows = [];
    let i = 0;
    while (i < ops.length) {
      if (ops[i].type === 'same') {
        rows.push({ left: ops[i], right: ops[i], kind: 'same' });
        i++;
        continue;
      }
      const dels = [];
      const adds = [];
      while (i < ops.length && ops[i].type !== 'same') {
        if (ops[i].type === 'del') dels.push(ops[i]);
        else adds.push(ops[i]);
        i++;
      }
      const maxLen = Math.max(dels.length, adds.length);
      for (let k = 0; k < maxLen; k++) {
        rows.push({
          left: dels[k] || null,
          right: adds[k] || null,
          kind: dels[k] && adds[k] ? 'change' : dels[k] ? 'del' : 'add'
        });
      }
    }
    return rows;
  }

  /**
   * Compute lightweight inline word highlight tokens for a modified line pair.
   */
  function buildInlineTokens(leftText, rightText) {
    const a = leftText.split(/(\s+)/);
    const b = rightText.split(/(\s+)/);
    if (a.length * b.length > 40000) {
      return {
        leftNodes: [{ text: leftText, changed: true }],
        rightNodes: [{ text: rightText, changed: true }]
      };
    }

    const m = a.length;
    const n = b.length;
    const cols = n + 1;
    const dp = new Int32Array((m + 1) * cols);

    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[i * cols + j] = dp[(i + 1) * cols + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * cols + j];
          const right = dp[i * cols + (j + 1)];
          dp[i * cols + j] = down >= right ? down : right;
        }
      }
    }

    const leftNodes = [];
    const rightNodes = [];
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        leftNodes.push({ text: a[i], changed: false });
        rightNodes.push({ text: b[j], changed: false });
        i++;
        j++;
      } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
        leftNodes.push({ text: a[i], changed: true });
        i++;
      } else {
        rightNodes.push({ text: b[j], changed: true });
        j++;
      }
    }
    while (i < m) leftNodes.push({ text: a[i++], changed: true });
    while (j < n) rightNodes.push({ text: b[j++], changed: true });

    return { leftNodes, rightNodes };
  }

  function appendHighlightedText(cell, nodes, markClass) {
    if (!nodes || !nodes.length) {
      cell.textContent = '';
      return;
    }
    const frag = document.createDocumentFragment();
    for (let i = 0; i < nodes.length; i++) {
      const seg = nodes[i];
      if (!seg.text) continue;
      if (seg.changed) {
        const mark = document.createElement('mark');
        mark.className = markClass;
        mark.textContent = seg.text;
        frag.appendChild(mark);
      } else {
        frag.appendChild(document.createTextNode(seg.text));
      }
    }
    cell.appendChild(frag);
  }

  /**
   * Render diff safely into containerElement.
   * @param {HTMLElement} container
   * @param {string} oldText - Historical snapshot text
   * @param {string} newText - Current editor text
   * @param {{ mode?: 'split'|'unified', oldLabel?: string, newLabel?: string }} opts
   */
  function renderDiff(container, oldText, newText, opts = {}) {
    if (!container) return { added: 0, removed: 0, unchanged: 0, identical: true };
    const mode = opts.mode === 'unified' ? 'unified' : 'split';
    const diff = computeLineDiff(oldText, newText);
    const identical = diff.added === 0 && diff.removed === 0;

    container.textContent = '';

    if (identical) {
      const sameBox = document.createElement('div');
      sameBox.className = 'diff-identical';
      sameBox.textContent = 'Hai phiên bản hoàn toàn giống nhau — không có thay đổi nào.';
      container.appendChild(sameBox);
      return { ...diff, identical: true };
    }

    if (mode === 'unified') {
      const wrap = document.createElement('div');
      wrap.className = 'diff-unified';

      for (let i = 0; i < diff.ops.length; i++) {
        const op = diff.ops[i];
        const row = document.createElement('div');
        row.className = 'diff-u-row diff-' + op.type;

        const nOld = document.createElement('span');
        nOld.className = 'diff-ln';
        nOld.textContent = op.oldNum !== null && op.oldNum !== undefined ? String(op.oldNum) : '';

        const nNew = document.createElement('span');
        nNew.className = 'diff-ln';
        nNew.textContent = op.newNum !== null && op.newNum !== undefined ? String(op.newNum) : '';

        const sign = document.createElement('span');
        sign.className = 'diff-sign';
        sign.textContent = op.type === 'add' ? '+' : op.type === 'del' ? '−' : ' ';

        const code = document.createElement('span');
        code.className = 'diff-code';
        code.textContent = op.text || '\u00A0';

        row.append(nOld, nNew, sign, code);
        wrap.appendChild(row);
      }

      container.appendChild(wrap);
      return { ...diff, identical: false };
    }

    // Side-by-side table layout
    const rows = buildSideBySideRows(diff.ops);
    const grid = document.createElement('div');
    grid.className = 'diff-split';

    const header = document.createElement('div');
    header.className = 'diff-split-head';
    const hLeft = document.createElement('div');
    hLeft.textContent = opts.oldLabel || 'Bản lưu lịch sử';
    const hRight = document.createElement('div');
    hRight.textContent = opts.newLabel || 'Văn bản hiện tại';
    header.append(hLeft, hRight);
    grid.appendChild(header);

    const body = document.createElement('div');
    body.className = 'diff-split-body';

    for (let i = 0; i < rows.length; i++) {
      const pair = rows[i];
      const row = document.createElement('div');
      row.className = 'diff-s-row';

      const leftPane = document.createElement('div');
      leftPane.className = 'diff-cell ' + (pair.left ? 'diff-' + pair.left.type : 'diff-empty');
      const leftLn = document.createElement('span');
      leftLn.className = 'diff-ln';
      leftLn.textContent = pair.left && pair.left.oldNum ? String(pair.left.oldNum) : '';
      const leftCode = document.createElement('span');
      leftCode.className = 'diff-code';

      const rightPane = document.createElement('div');
      rightPane.className = 'diff-cell ' + (pair.right ? 'diff-' + pair.right.type : 'diff-empty');
      const rightLn = document.createElement('span');
      rightLn.className = 'diff-ln';
      rightLn.textContent = pair.right && pair.right.newNum ? String(pair.right.newNum) : '';
      const rightCode = document.createElement('span');
      rightCode.className = 'diff-code';

      if (pair.kind === 'change' && pair.left && pair.right) {
        const inline = buildInlineTokens(pair.left.text, pair.right.text);
        appendHighlightedText(leftCode, inline.leftNodes, 'diff-mark-del');
        appendHighlightedText(rightCode, inline.rightNodes, 'diff-mark-add');
      } else {
        leftCode.textContent = pair.left ? pair.left.text || '\u00A0' : '';
        rightCode.textContent = pair.right ? pair.right.text || '\u00A0' : '';
      }

      leftPane.append(leftLn, leftCode);
      rightPane.append(rightLn, rightCode);
      row.append(leftPane, rightPane);
      body.appendChild(row);
    }

    grid.appendChild(body);
    container.appendChild(grid);
    return { ...diff, identical: false };
  }

  App.HistoryDiff = {
    computeLineDiff,
    renderDiff
  };
})(window);
