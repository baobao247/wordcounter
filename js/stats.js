/**
 * WordCounter Pro — Text Analysis, Vietnamese NLP & Metrics Engine
 * Zero-build IIFE module sharing window.WordCounter namespace.
 */
(function (global) {
  'use strict';

  const App = (global.WordCounter = global.WordCounter || {});

  // Shared TextEncoder for fast UTF-8 byte calculation without allocating Blob per keystroke
  const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

  // Shared Intl.Segmenter for grapheme-accurate character counting (emoji & combining marks = 1 char)
  let graphemeSegmenter = null;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    try {
      graphemeSegmenter = new Intl.Segmenter('vi', { granularity: 'grapheme' });
    } catch (_) {
      graphemeSegmenter = null;
    }
  }

  // Curated Vietnamese + English Stopwords (so meaningful content words & 2-3 word phrases surface)
  const STOPWORDS = new Set([
    // Vietnamese function words & common particles
    'và', 'của', 'là', 'có', 'trong', 'được', 'cho', 'với', 'một', 'các', 'những',
    'để', 'này', 'đó', 'không', 'như', 'về', 'từ', 'khi', 'đã', 'sẽ', 'đang',
    'tại', 'trên', 'dưới', 'vào', 'ra', 'đến', 'lên', 'xuống', 'qua', 'lại',
    'nhưng', 'hoặc', 'hay', 'nếu', 'thì', 'vì', 'do', 'bởi', 'nên', 'mà', 'cũng',
    'còn', 'chỉ', 'rất', 'quá', 'lắm', 'hơn', 'nhất', 'nhiều', 'ít', 'mọi', 'tất',
    'cả', 'nhau', 'mình', 'tôi', 'bạn', 'chúng', 'ta', 'họ', 'anh', 'chị', 'em',
    'ông', 'bà', 'người', 'việc', 'cái', 'con', 'chiếc', 'bài', 'sự', 'theo',
    'cùng', 'giữa', 'sau', 'trước', 'ngoài', 'bên', 'đây', 'ấy', 'kia', 'nào',
    'gì', 'ai', 'đâu', 'sao', 'bao', 'nhiêu', 'thế', 'vậy', 'thật', 'đều', 'vẫn',
    'phải', 'cần', 'muốn', 'thể', 'biết', 'làm', 'đi', 'lấy', 'thấy', 'nói',
    'rằng', 'bị', 'bằng', 'tới', 'từng', 'mỗi', 'khác', 'chưa', 'đừng', 'hãy',
    // English stopwords
    'the', 'and', 'for', 'that', 'this', 'with', 'you', 'are', 'was', 'were',
    'from', 'have', 'has', 'had', 'not', 'but', 'can', 'will', 'would', 'could',
    'should', 'into', 'out', 'about', 'there', 'their', 'they', 'them', 'then',
    'than', 'what', 'when', 'where', 'which', 'who', 'why', 'how', 'all', 'any',
    'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'only', 'own',
    'same', 'too', 'very', 'just', 'your', 'our', 'his', 'her', 'its', 'been',
    'being', 'does', 'did', 'doing', 'a', 'an', 'in', 'on', 'at', 'to', 'of',
    'by', 'as', 'is', 'it', 'be', 'or', 'if', 'no', 'so', 'up', 'do', 'we', 'he', 'she'
  ]);

  // Regex for cleaning leading/trailing punctuation from tokens while preserving letters/digits/internal apostrophes
  const EDGE_PUNCT_RE = /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu;
  const HAS_ALNUM_RE = /[\p{L}\p{N}]/u;

  // Protected abbreviations, titles, URLs, emails, initials and decimals for Vietnamese/English sentence splitting
  const SENTENCE_PROTECT_RE = new RegExp(
    [
      'https?:\\/\\/[^\\s]+',
      'www\\.[^\\s]+',
      '[\\w.+-]+@[\\w-]+\\.[\\w.-]+',
      '\\b(?:PGS\\.\\s*TS|TP\\.\\s*HCM|Th\\.\\s*S)\\.?',
      '\\b(?:ThS|TS|GS|KS|CN|BS|DS|KTS|NCS|GV|HS|SV|UBND|HĐND|BCH|TNHH|CP|STT|Q|P|H|X|TT|St|Mr|Mrs|Ms|Dr|Prof|Jr|Sr|vs|etc|No|Fig|Vol|Ch|Inc|Ltd|Co)\\.',
      '\\bv\\.v\\.',
      '\\bi\\.e\\.',
      '\\be\\.g\\.',
      '\\b(?:\\p{Lu}\\.){2,}',
      '\\d+\\.\\d+'
    ].join('|'),
    'giu'
  );

  /**
   * Count Unicode grapheme clusters accurately.
   */
  function countGraphemes(str) {
    if (!str) return 0;
    if (graphemeSegmenter) {
      let count = 0;
      for (const _ of graphemeSegmenter.segment(str)) {
        count++;
      }
      return count;
    }
    return [...str.normalize('NFC')].length;
  }

  /**
   * Split string into array of grapheme clusters.
   */
  function splitGraphemes(str) {
    if (!str) return [];
    if (graphemeSegmenter) {
      const out = [];
      for (const seg of graphemeSegmenter.segment(str)) {
        out.push(seg.segment);
      }
      return out;
    }
    return [...str.normalize('NFC')];
  }

  /**
   * Compute UTF-8 byte length quickly.
   */
  function getUtf8ByteSize(text) {
    if (!text) return 0;
    if (textEncoder) {
      return textEncoder.encode(text).length;
    }
    try {
      return unescape(encodeURIComponent(text)).length;
    } catch (_) {
      return text.length;
    }
  }

  /**
   * Tokenize words, stripping standalone punctuation/dashes/bullets.
   */
  function tokenizeWords(text) {
    if (!text || !text.trim()) return [];
    const rawTokens = text.trim().split(/\s+/);
    const cleaned = [];
    for (let i = 0; i < rawTokens.length; i++) {
      const stripped = rawTokens[i].replace(EDGE_PUNCT_RE, '');
      if (stripped && HAS_ALNUM_RE.test(stripped)) {
        cleaned.push(stripped);
      }
    }
    return cleaned;
  }

  /**
   * Split text into sentences protecting abbreviations, decimals, URLs & emails.
   */
  function splitSentences(text) {
    if (!text || !text.trim()) return [];
    const protectedText = text.replace(SENTENCE_PROTECT_RE, match => match.replace(/\./g, '\uE000'));
    // Split on sentence-ending punctuation or line breaks separating headings/bullets
    const blocks = protectedText.split(/\r?\n+/);
    const sentences = [];

    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i].trim();
      if (!block) continue;
      const matches = block.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g);
      if (!matches) continue;
      for (let j = 0; j < matches.length; j++) {
        const s = matches[j].replace(/\uE000/g, '.').trim();
        if (s && HAS_ALNUM_RE.test(s)) {
          sentences.push(s);
        }
      }
    }
    return sentences;
  }

  /**
   * Estimate Vietnamese/general readability level based on avg sentence length and avg word length.
   */
  function computeReadability(wordCount, sentenceCount, avgWordLen) {
    if (wordCount === 0 || sentenceCount === 0) {
      return { score: 0, label: '—', detail: 'Nhập văn bản để đánh giá độ dễ đọc' };
    }
    const avgWordsPerSentence = wordCount / sentenceCount;
    // Calibrated readability index (0–100) suited for Vietnamese monosyllabic & English mixed prose
    const raw = 115 - (avgWordsPerSentence * 1.45) - (avgWordLen * 6.5);
    const score = Math.max(0, Math.min(100, Math.round(raw)));
    let label = 'Trung bình';
    if (score >= 80) label = 'Rất dễ đọc';
    else if (score >= 62) label = 'Dễ đọc';
    else if (score >= 45) label = 'Trung bình';
    else if (score >= 28) label = 'Khá khó';
    else label = 'Học thuật';

    return {
      score,
      label,
      avgWordsPerSentence,
      detail: `TB ${avgWordsPerSentence.toFixed(1)} từ/câu · ${score}/100`
    };
  }

  /**
   * Compute full metrics snapshot for the given text.
   */
  function computeStats(text) {
    const safeText = typeof text === 'string' ? text : '';
    const trimmed = safeText.trim();

    const charCount = countGraphemes(safeText);
    const charNoSpace = safeText ? countGraphemes(safeText.replace(/\s+/g, '')) : 0;

    const words = tokenizeWords(safeText);
    const wordCount = words.length;

    const sentenceList = splitSentences(safeText);
    const sentences = sentenceList.length;

    const rawLines = safeText ? safeText.split(/\r?\n/) : [];
    const lineCount = safeText ? rawLines.length : 0;
    const paragraphs = trimmed
      ? rawLines.filter(line => line.trim().length > 0).length
      : 0;

    // Prototype-safe frequency map using Map
    const lowerWords = new Array(wordCount);
    const freqMap = new Map();
    let totalWordChars = 0;

    for (let i = 0; i < wordCount; i++) {
      const w = words[i];
      totalWordChars += countGraphemes(w);
      const lower = w.toLocaleLowerCase('vi');
      lowerWords[i] = lower;
      freqMap.set(lower, (freqMap.get(lower) || 0) + 1);
    }

    const avgLen = wordCount ? totalWordChars / wordCount : 0;
    const readMin = wordCount / 200;
    const speakMin = wordCount / 130;
    const byteSize = getUtf8ByteSize(safeText);

    // Longest sentence (in words)
    let longestSentenceWords = 0;
    for (let i = 0; i < sentenceList.length; i++) {
      const wc = tokenizeWords(sentenceList[i]).length;
      if (wc > longestSentenceWords) longestSentenceWords = wc;
    }

    const readability = computeReadability(wordCount, sentences, avgLen);

    return {
      wordCount,
      charCount,
      charNoSpace,
      sentences,
      paragraphs,
      lineCount,
      unique: freqMap.size,
      avgLen,
      readMin,
      speakMin,
      byteSize,
      longestSentenceWords,
      readability,
      words: lowerWords,
      freqMap
    };
  }

  /**
   * Compute 1-gram, 2-gram, or 3-gram phrase frequencies safely using Map.
   * Respects sentence/line boundaries for 2-gram and 3-gram so phrases don't bleed across periods.
   */
  function getNgrams(text, n = 1, options = {}) {
    const safeText = typeof text === 'string' ? text : '';
    if (!safeText.trim()) return [];
    const filterStopwords = options.filterStopwords !== false;
    const limit = options.limit || 30;
    const minLen = options.minLen || (n === 1 ? 2 : 3);

    const freq = new Map();
    let totalUnits = 0;

    if (n === 1) {
      const tokens = tokenizeWords(safeText);
      totalUnits = tokens.length;
      for (let i = 0; i < tokens.length; i++) {
        const w = tokens[i].toLocaleLowerCase('vi');
        if (w.length < minLen) continue;
        if (filterStopwords && STOPWORDS.has(w)) continue;
        freq.set(w, (freq.get(w) || 0) + 1);
      }
    } else {
      // Split by strong punctuation / newlines so n-grams stay within natural clauses
      const clauses = safeText.split(/[\r\n.!?;:…()[\]{}"“”«»]+/);
      for (let c = 0; c < clauses.length; c++) {
        const tokens = tokenizeWords(clauses[c]).map(w => w.toLocaleLowerCase('vi'));
        if (tokens.length < n) continue;
        totalUnits += Math.max(0, tokens.length - n + 1);
        for (let i = 0; i <= tokens.length - n; i++) {
          const slice = tokens.slice(i, i + n);
          if (filterStopwords) {
            // Skip phrases that start or end with a stopword, or are 100% stopwords
            if (STOPWORDS.has(slice[0]) || STOPWORDS.has(slice[n - 1])) continue;
            if (slice.every(t => STOPWORDS.has(t))) continue;
          }
          const phrase = slice.join(' ');
          if (phrase.length < minLen) continue;
          freq.set(phrase, (freq.get(phrase) || 0) + 1);
        }
      }
    }

    const sorted = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
      .slice(0, limit);

    return sorted.map(([phrase, count]) => ({
      phrase,
      count,
      density: totalUnits > 0 ? (count / totalUnits) * 100 : 0
    }));
  }

  /**
   * Legacy compatible helper returning [word, count] tuples from Map or Object.
   */
  function getTopKeywords(freqMap, limit = 10, filterStopwords = false) {
    if (!freqMap) return [];
    const entries = freqMap instanceof Map ? Array.from(freqMap.entries()) : Object.entries(freqMap);
    return entries
      .filter(([w]) => w.length > 1 && (!filterStopwords || !STOPWORDS.has(w)))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
      .slice(0, limit);
  }

  /**
   * Format duration (minutes float) concisely in Vietnamese.
   */
  function formatDuration(minutes) {
    if (!minutes || minutes <= 0) return '0s';
    const totalSec = Math.round(minutes * 60);
    if (totalSec < 60) return totalSec + 's';
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    if (m >= 60) {
      const h = Math.floor(m / 60);
      const remM = m % 60;
      return remM ? `${h}g ${remM}p` : `${h}g`;
    }
    return s > 0 ? `${m}p ${s}s` : `${m}p`;
  }

  /**
   * Format UTF-8 byte size cleanly.
   */
  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  /**
   * Generate a nicely formatted Markdown/text summary report for clipboard copy.
   */
  function formatStatsReport(stats, text) {
    const top2 = getNgrams(text, 2, { filterStopwords: true, limit: 5 });
    const top1 = getNgrams(text, 1, { filterStopwords: true, limit: 5 });
    const lines = [
      '## Thống kê văn bản — Bộ đếm từ Pro',
      `- **Từ:** ${stats.wordCount.toLocaleString('vi-VN')}`,
      `- **Ký tự (Grapheme):** ${stats.charCount.toLocaleString('vi-VN')} (không dấu cách: ${stats.charNoSpace.toLocaleString('vi-VN')})`,
      `- **Câu:** ${stats.sentences.toLocaleString('vi-VN')} (câu dài nhất: ${stats.longestSentenceWords} từ)`,
      `- **Đoạn văn:** ${stats.paragraphs.toLocaleString('vi-VN')} | **Dòng:** ${stats.lineCount.toLocaleString('vi-VN')}`,
      `- **Từ độc nhất:** ${stats.unique.toLocaleString('vi-VN')} | **Độ dài từ TB:** ${stats.avgLen.toFixed(1)} ký tự`,
      `- **Thời gian đọc (200 từ/p):** ${formatDuration(stats.readMin)} | **Thời gian nói (130 từ/p):** ${formatDuration(stats.speakMin)}`,
      `- **Độ dễ đọc:** ${stats.readability.label} (${stats.readability.score}/100)`,
      `- **Dung lượng UTF-8:** ${formatBytes(stats.byteSize)}`
    ];

    if (top1.length > 0) {
      lines.push(`- **Từ khóa nổi bật (1-gram):** ${top1.map(k => `${k.phrase} (${k.count})`).join(', ')}`);
    }
    if (top2.length > 0) {
      lines.push(`- **Cụm từ nổi bật (2-gram):** ${top2.map(k => `${k.phrase} (${k.count})`).join(', ')}`);
    }
    return lines.join('\n');
  }

  const StatsAPI = {
    computeStats,
    getNgrams,
    getTopKeywords,
    countGraphemes,
    splitGraphemes,
    getUtf8ByteSize,
    formatDuration,
    formatBytes,
    formatStatsReport,
    STOPWORDS
  };

  App.Stats = StatsAPI;
  global.StatsEngine = StatsAPI;
})(window);
