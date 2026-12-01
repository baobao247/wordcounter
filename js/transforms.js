/**
 * WordCounter Pro — Vietnamese-Safe Text Transforms & True Regex Find/Replace
 * Zero-build IIFE module sharing window.WordCounter namespace.
 */
(function (global) {
  'use strict';

  const App = (global.WordCounter = global.WordCounter || {});

  const viCollator =
    typeof Intl !== 'undefined' && typeof Intl.Collator === 'function'
      ? new Intl.Collator('vi', { numeric: true, sensitivity: 'base' })
      : null;

  let graphemeSegmenter = null;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    try {
      graphemeSegmenter = new Intl.Segmenter('vi', { granularity: 'grapheme' });
    } catch (_) {
      graphemeSegmenter = null;
    }
  }

  function reverseLineGraphemes(line) {
    if (!line) return '';
    if (graphemeSegmenter) {
      const clusters = [];
      for (const seg of graphemeSegmenter.segment(line)) {
        clusters.push(seg.segment);
      }
      return clusters.reverse().join('');
    }
    return [...line.normalize('NFC')].reverse().join('');
  }

  function removeVietnameseAccents(text) {
    return text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .normalize('NFC');
  }

  /**
   * Strip Markdown syntax into clean readable plain text.
   */
  function stripMarkdown(text) {
    if (!text) return '';
    let out = text.replace(/\r\n/g, '\n');

    // Remove YAML frontmatter at top of document
    out = out.replace(/^---\n[\s\S]*?\n---\n*/m, '');

    // Remove fenced code block delimiters (keep inner code content)
    out = out.replace(/^```[^\n]*\n([\s\S]*?)^```\s*$/gm, '$1');
    out = out.replace(/^~~~[^\n]*\n([\s\S]*?)^~~~\s*$/gm, '$1');

    // Images ![alt](url) -> alt, Links [label](url) -> label
    out = out.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
    out = out.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    // Reference-style links [label][ref] -> label & remove link definitions
    out = out.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1');
    out = out.replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, '');

    // Headings # ...
    out = out.replace(/^\s{0,3}#{1,6}\s+/gm, '');

    // Horizontal rules
    out = out.replace(/^\s*(?:[-*_]\s*){3,}$/gm, '');

    // Blockquotes
    out = out.replace(/^\s*>\s?/gm, '');

    // Task list & unordered/ordered list bullets
    out = out.replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '');
    out = out.replace(/^\s*[-*+]\s+/gm, '');
    out = out.replace(/^\s*\d+\.\s+/gm, '');

    // Table divider lines & outer pipes
    out = out.replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/gm, '');
    out = out.replace(/^\s*\|(.+)\|\s*$/gm, (_, row) =>
      row.split('|').map(cell => cell.trim()).join(' | ')
    );

    // Inline code `code`
    out = out.replace(/`([^`]+)`/g, '$1');

    // Bold, italic, strikethrough
    out = out.replace(/(\*\*|__)(.*?)\1/g, '$2');
    out = out.replace(/(\*|_)(.*?)\1/g, '$2');
    out = out.replace(/~~(.*?)~~/g, '$1');

    // Simple HTML tags commonly embedded in Markdown
    out = out.replace(/<br\s*\/?>/gi, '\n');
    out = out.replace(/<\/?(?:p|div|span|strong|em|b|i|u|code|pre|a|sub|sup|mark|del|ins)\b[^>]*>/gi, '');

    // Unescape escaped markdown punctuation
    out = out.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1');

    // Collapse excessive blank lines
    out = out.replace(/\n{3,}/g, '\n\n').trim();
    return out;
  }

  const transforms = {
    upper: t => t.toLocaleUpperCase('vi'),

    lower: t => t.toLocaleLowerCase('vi'),

    // Unicode-safe Vietnamese Title/Capitalize case (never uses ASCII \b)
    capitalize: t =>
      t
        .toLocaleLowerCase('vi')
        .replace(/(^|[\s\p{P}\p{S}])(\p{L})/gu, (match, sep, ch, offset, fullStr) => {
          // Preserve contractions/apostrophes inside words (e.g. don't -> Don't)
          if ((sep === "'" || sep === '’') && offset > 0 && /\p{L}/u.test(fullStr[offset - 1])) {
            return match;
          }
          return sep + ch.toLocaleUpperCase('vi');
        }),

    // Unicode-safe Vietnamese Sentence case supporting quotes/parens & newlines
    sentence: t =>
      t
        .toLocaleLowerCase('vi')
        .replace(
          /(^[\s]*|[.!?…]["'”’)\]]*[\s]+|[\r\n]+[\s]*)(["'“‘(«\[]*)(\p{L})/gu,
          (_, sep, openQuote, ch) => sep + openQuote + ch.toLocaleUpperCase('vi')
        ),

    trim: t =>
      t
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim(),

    rmlines: t => t.replace(/\s*\r?\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim(),

    rmaccents: t => removeVietnameseAccents(t),

    slug: t =>
      removeVietnameseAccents(t)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, ''),

    reverse: t =>
      t
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map(reverseLineGraphemes)
        .join('\n'),

    dedup: t => {
      const lines = t.replace(/\r\n/g, '\n').split('\n');
      const seen = new Set();
      const out = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!seen.has(line)) {
          seen.add(line);
          out.push(line);
        }
      }
      return out.join('\n');
    },

    sortaz: t =>
      t
        .replace(/\r\n/g, '\n')
        .split('\n')
        .sort((a, b) => (viCollator ? viCollator.compare(a, b) : a.localeCompare(b, 'vi')))
        .join('\n'),

    sortza: t =>
      t
        .replace(/\r\n/g, '\n')
        .split('\n')
        .sort((a, b) => (viCollator ? viCollator.compare(b, a) : b.localeCompare(a, 'vi')))
        .join('\n'),

    stripmd: t => stripMarkdown(t)
  };

  function apply(action, text) {
    if (typeof transforms[action] === 'function') {
      return transforms[action](typeof text === 'string' ? text : '');
    }
    return text;
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * Compile a safe Unicode-aware search RegExp for Find & Replace.
   */
  function compileSearchRegex(query, options = {}) {
    if (!query) return { regex: null, error: null };
    const isRegex = Boolean(options.isRegex);
    const matchCase = Boolean(options.matchCase);
    const wholeWord = Boolean(options.wholeWord);

    let pattern = isRegex ? query : escapeRegex(query);
    if (wholeWord) {
      pattern = `(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`;
    }

    const flags = matchCase ? 'gu' : 'giu';
    try {
      return { regex: new RegExp(pattern, flags), error: null };
    } catch (err) {
      return {
        regex: null,
        error: 'Biểu thức Regex không hợp lệ: ' + (err && err.message ? err.message : 'lỗi cú pháp')
      };
    }
  }

  /**
   * Find all matches safely (preventing infinite loops on zero-width regex matches).
   */
  function findMatches(text, query, options = {}) {
    const safeText = typeof text === 'string' ? text : '';
    const compiled = compileSearchRegex(query, options);
    if (compiled.error) {
      return { matches: [], count: 0, error: compiled.error };
    }
    if (!compiled.regex) {
      return { matches: [], count: 0, error: null };
    }

    const regex = compiled.regex;
    const matches = [];
    const maxCollect = options.maxCollect || 10000;
    let count = 0;
    let m;

    while ((m = regex.exec(safeText)) !== null) {
      count++;
      if (matches.length < maxCollect) {
        matches.push({
          start: m.index,
          end: m.index + m[0].length,
          text: m[0]
        });
      }
      // Guard against zero-length matches (e.g. ^ or (?=...))
      if (m[0].length === 0) {
        regex.lastIndex++;
        if (regex.lastIndex > safeText.length) break;
      }
      if (count >= 100000) break;
    }

    return { matches, count, error: null };
  }

  /**
   * Expand replacement string ($&, $1..$9, \n, \t) when isRegex is enabled, or literal otherwise.
   */
  function computeReplacement(matchArr, replacement, isRegex) {
    if (!isRegex) return replacement;
    const unescaped = replacement.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
    return unescaped.replace(/\$(\$|&|`|\'|\d{1,2})/g, (token, key) => {
      if (key === '$') return '$';
      if (key === '&') return matchArr[0] || '';
      const idx = parseInt(key, 10);
      if (!Number.isNaN(idx) && idx > 0 && idx < matchArr.length) {
        return matchArr[idx] !== undefined ? matchArr[idx] : '';
      }
      return token;
    });
  }

  /**
   * Replace the next occurrence starting from `fromIndex` (wraps around if needed).
   */
  function replaceNext(text, query, replacement, options = {}, fromIndex = 0) {
    const safeText = typeof text === 'string' ? text : '';
    const rep = typeof replacement === 'string' ? replacement : '';
    const isRegex = Boolean(options.isRegex);
    const compiled = compileSearchRegex(query, options);
    if (compiled.error || !compiled.regex) {
      return { result: safeText, replaced: false, start: -1, end: -1, error: compiled.error };
    }

    const regex = compiled.regex;
    const startSearch = Math.max(0, Math.min(fromIndex, safeText.length));
    regex.lastIndex = startSearch;
    let m = regex.exec(safeText);

    // Wrap around from beginning if nothing found after cursor
    if (!m && startSearch > 0) {
      regex.lastIndex = 0;
      m = regex.exec(safeText);
    }

    if (!m) {
      return { result: safeText, replaced: false, start: -1, end: -1, error: null };
    }

    const repText = computeReplacement(m, rep, isRegex);
    const before = safeText.slice(0, m.index);
    const after = safeText.slice(m.index + m[0].length);
    const result = before + repText + after;
    const newStart = m.index;
    const newEnd = m.index + repText.length;

    return { result, replaced: true, start: newStart, end: newEnd, error: null };
  }

  /**
   * Replace all occurrences. Supports both legacy boolean `matchCase` arg and options object.
   */
  function replaceAll(text, query, replacement, optionsOrMatchCase = false) {
    const safeText = typeof text === 'string' ? text : '';
    const rep = typeof replacement === 'string' ? replacement : '';
    const options =
      typeof optionsOrMatchCase === 'boolean'
        ? { matchCase: optionsOrMatchCase, isRegex: false, wholeWord: false }
        : optionsOrMatchCase || {};

    const compiled = compileSearchRegex(query, options);
    if (compiled.error || !compiled.regex) {
      return { result: safeText, count: 0, error: compiled.error };
    }

    const isRegex = Boolean(options.isRegex);
    let count = 0;
    const result = safeText.replace(compiled.regex, (...args) => {
      count++;
      if (!isRegex) return rep;
      // args: [match, p1, p2, ..., offset, string, groups]
      const groupsCount = args.length - 2;
      const matchArr = args.slice(0, groupsCount);
      return computeReplacement(matchArr, rep, true);
    });

    return { result, count, error: null };
  }

  const TransformsAPI = {
    apply,
    transforms,
    stripMarkdown,
    compileSearchRegex,
    findMatches,
    replaceNext,
    replaceAll
  };

  App.Transforms = TransformsAPI;
  global.TextTransforms = TransformsAPI;
})(window);
