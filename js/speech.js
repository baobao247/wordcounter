/**
 * WordCounter Pro — Web Speech Suite (Chunked TTS + Live Cursor-Aware STT)
 * Zero-build IIFE module sharing window.WordCounter namespace.
 */
(function (global) {
  'use strict';

  const App = (global.WordCounter = global.WordCounter || {});

  // -------- TTS State --------
  let ttsStatus = 'idle'; // 'idle' | 'speaking' | 'paused'
  let ttsChunks = [];
  let ttsChunkIndex = 0;
  let ttsLang = 'vi-VN';
  let ttsRate = 1.0;
  let ttsSessionId = 0;
  let ttsListeners = [];
  let cachedVoices = [];

  function isTTSSupported() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  function loadVoices() {
    if (!isTTSSupported()) return [];
    try {
      cachedVoices = window.speechSynthesis.getVoices() || [];
    } catch (_) {
      cachedVoices = [];
    }
    return cachedVoices;
  }

  if (isTTSSupported()) {
    loadVoices();
    if ('onvoiceschanged' in window.speechSynthesis) {
      window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    }
  }

  function pickVoice(lang) {
    const voices = cachedVoices.length ? cachedVoices : loadVoices();
    if (!voices.length) return null;
    const target = (lang || 'vi-VN').toLowerCase();
    const prefix = target.split('-')[0];
    return (
      voices.find(v => v.lang && v.lang.toLowerCase() === target) ||
      voices.find(v => v.lang && v.lang.toLowerCase().startsWith(prefix)) ||
      null
    );
  }

  function notifyTTS() {
    const state = {
      status: ttsStatus,
      chunkIndex: ttsChunkIndex,
      totalChunks: ttsChunks.length,
      lang: ttsLang,
      rate: ttsRate
    };
    ttsListeners.forEach(fn => {
      try {
        fn(state);
      } catch (_) {}
    });
  }

  function onTTSStateChange(fn) {
    if (typeof fn === 'function') ttsListeners.push(fn);
  }

  /**
   * Split long prose into natural ~180-char chunks so browsers never silently stall mid-article.
   */
  function splitIntoChunks(text, maxLen) {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const sentences = clean.match(/[^.!?\n…]+[.!?\n…]*/g) || [clean];
    const chunks = [];
    let current = '';

    for (let i = 0; i < sentences.length; i++) {
      const part = sentences[i].trim();
      if (!part) continue;
      if ((current + ' ' + part).trim().length <= maxLen) {
        current = (current ? current + ' ' : '') + part;
      } else {
        if (current) chunks.push(current);
        if (part.length <= maxLen) {
          current = part;
        } else {
          // Break very long clause on word boundaries
          const words = part.split(' ');
          let buf = '';
          for (let j = 0; j < words.length; j++) {
            const w = words[j];
            if ((buf + ' ' + w).trim().length <= maxLen) {
              buf = (buf ? buf + ' ' : '') + w;
            } else {
              if (buf) chunks.push(buf);
              buf = w;
            }
          }
          current = buf;
        }
      }
    }
    if (current) chunks.push(current);
    return chunks;
  }

  function speakCurrentChunk(sessionId) {
    if (sessionId !== ttsSessionId) return;
    if (ttsChunkIndex >= ttsChunks.length) {
      ttsStatus = 'idle';
      ttsChunks = [];
      ttsChunkIndex = 0;
      notifyTTS();
      return;
    }

    const utt = new SpeechSynthesisUtterance(ttsChunks[ttsChunkIndex]);
    utt.lang = ttsLang;
    utt.rate = ttsRate;
    const voice = pickVoice(ttsLang);
    if (voice) utt.voice = voice;

    utt.onend = () => {
      if (sessionId !== ttsSessionId || ttsStatus !== 'speaking') return;
      ttsChunkIndex++;
      speakCurrentChunk(sessionId);
    };

    utt.onerror = e => {
      if (sessionId !== ttsSessionId) return;
      // Ignore expected interruptions from cancel/pause
      if (e && (e.error === 'interrupted' || e.error === 'canceled')) return;
      ttsStatus = 'idle';
      ttsChunks = [];
      ttsChunkIndex = 0;
      notifyTTS();
    };

    try {
      window.speechSynthesis.speak(utt);
    } catch (_) {
      ttsStatus = 'idle';
      notifyTTS();
    }
  }

  function speak(text, options) {
    if (!isTTSSupported()) return false;
    const opts = typeof options === 'string' ? { lang: options } : options || {};
    const chunks = splitIntoChunks(text, 190);
    if (!chunks.length) return false;

    if (opts.lang) ttsLang = opts.lang;
    if (typeof opts.rate === 'number' && !Number.isNaN(opts.rate)) {
      ttsRate = Math.max(0.5, Math.min(2.0, opts.rate));
    }

    ttsSessionId++;
    const sessionId = ttsSessionId;
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}

    ttsChunks = chunks;
    ttsChunkIndex = 0;
    ttsStatus = 'speaking';
    notifyTTS();
    speakCurrentChunk(sessionId);
    return true;
  }

  function pauseSpeaking() {
    if (!isTTSSupported() || ttsStatus !== 'speaking') return false;
    ttsStatus = 'paused';
    ttsSessionId++; // Invalidate in-flight onend so cancel doesn't advance chunk
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
    notifyTTS();
    return true;
  }

  function resumeSpeaking() {
    if (!isTTSSupported() || ttsStatus !== 'paused' || !ttsChunks.length) return false;
    ttsSessionId++;
    const sessionId = ttsSessionId;
    ttsStatus = 'speaking';
    notifyTTS();
    speakCurrentChunk(sessionId);
    return true;
  }

  function stopSpeaking() {
    ttsSessionId++;
    ttsStatus = 'idle';
    ttsChunks = [];
    ttsChunkIndex = 0;
    if (isTTSSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {}
    }
    notifyTTS();
  }

  function setTTSRate(rate) {
    const clamped = Math.max(0.5, Math.min(2.0, Number(rate) || 1.0));
    ttsRate = clamped;
    if (ttsStatus === 'speaking') {
      // Restart current chunk smoothly with new rate
      ttsSessionId++;
      const sessionId = ttsSessionId;
      try {
        window.speechSynthesis.cancel();
      } catch (_) {}
      speakCurrentChunk(sessionId);
    }
    notifyTTS();
  }

  function setTTSLang(lang) {
    if (lang) ttsLang = lang;
    notifyTTS();
  }

  function getTTSState() {
    return {
      status: ttsStatus,
      chunkIndex: ttsChunkIndex,
      totalChunks: ttsChunks.length,
      lang: ttsLang,
      rate: ttsRate
    };
  }

  // -------- STT (Speech-to-Text) Controller --------
  function getSpeechRecognitionCtor() {
    if (typeof window === 'undefined') return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function isSTTSupported() {
    return Boolean(getSpeechRecognitionCtor());
  }

  function mapSTTError(code) {
    switch (code) {
      case 'not-allowed':
      case 'service-not-allowed':
        return 'Trình duyệt bị từ chối quyền Micro. Hãy cấp quyền Micro trong cài đặt trang.';
      case 'audio-capture':
        return 'Không tìm thấy thiết bị Micro nào đang kết nối.';
      case 'network':
        return 'Lỗi mạng khi kết nối dịch vụ nhận diện giọng nói.';
      case 'no-speech':
        return 'Không nghe thấy giọng nói nào.';
      case 'aborted':
        return '';
      default:
        return 'Lỗi nhận diện giọng nói (' + (code || 'không rõ') + ').';
    }
  }

  /**
   * Create a managed dictation controller with interim ghost text + auto-restart on Chrome silence timeouts.
   */
  function createDictationController(callbacks = {}) {
    let active = false;
    let userStopped = false;
    let currentLang = callbacks.lang || 'vi-VN';
    let recognition = null;
    let restartTimer = null;
    let silentRestarts = 0;
    const MAX_SILENT_RESTARTS = 4;

    function buildRecognition() {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) return null;
      const rec = new Ctor();
      rec.lang = currentLang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        active = true;
        if (callbacks.onStateChange) callbacks.onStateChange({ listening: true, lang: currentLang });
      };

      rec.onresult = event => {
        silentRestarts = 0;
        let finalText = '';
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result[0] ? result[0].transcript : '';
          if (result.isFinal) {
            finalText += transcript;
          } else {
            interimText += transcript;
          }
        }
        if (callbacks.onInterim) callbacks.onInterim(interimText.trim());
        if (finalText.trim() && callbacks.onFinal) {
          callbacks.onFinal(finalText.trim());
        }
      };

      rec.onerror = event => {
        const errCode = event && event.error ? event.error : 'unknown';
        // Recoverable silence timeout: let onend handle smooth auto-restart
        if (errCode === 'no-speech') {
          return;
        }
        if (errCode === 'aborted') {
          return;
        }
        // Fatal permission/hardware/network errors -> stop cleanly
        userStopped = true;
        active = false;
        clearTimeout(restartTimer);
        if (callbacks.onInterim) callbacks.onInterim('');
        if (callbacks.onError) callbacks.onError(mapSTTError(errCode), errCode);
        if (callbacks.onStateChange) callbacks.onStateChange({ listening: false, lang: currentLang });
      };

      rec.onend = () => {
        if (callbacks.onInterim) callbacks.onInterim('');
        // Chrome automatically ends continuous recognition after a quiet pause
        if (!userStopped && active && silentRestarts < MAX_SILENT_RESTARTS) {
          silentRestarts++;
          clearTimeout(restartTimer);
          restartTimer = setTimeout(() => {
            if (userStopped) return;
            try {
              recognition = buildRecognition();
              if (recognition) recognition.start();
            } catch (_) {
              active = false;
              userStopped = true;
              if (callbacks.onStateChange) callbacks.onStateChange({ listening: false, lang: currentLang });
            }
          }, 260);
          return;
        }
        active = false;
        if (callbacks.onStateChange) callbacks.onStateChange({ listening: false, lang: currentLang });
      };

      return rec;
    }

    function start(lang) {
      if (!isSTTSupported()) {
        if (callbacks.onError) {
          callbacks.onError('Trình duyệt hiện tại chưa hỗ trợ nhận diện giọng nói (Web Speech API).', 'unsupported');
        }
        return false;
      }
      if (lang) currentLang = lang;
      clearTimeout(restartTimer);
      userStopped = false;
      silentRestarts = 0;

      if (recognition) {
        try {
          recognition.abort();
        } catch (_) {}
      }

      recognition = buildRecognition();
      try {
        recognition.start();
        return true;
      } catch (err) {
        active = false;
        if (callbacks.onError) callbacks.onError('Không thể khởi động Micro. Vui lòng thử lại.', 'start-failed');
        return false;
      }
    }

    function stop() {
      userStopped = true;
      active = false;
      clearTimeout(restartTimer);
      if (callbacks.onInterim) callbacks.onInterim('');
      if (recognition) {
        try {
          recognition.stop();
        } catch (_) {}
      }
      if (callbacks.onStateChange) callbacks.onStateChange({ listening: false, lang: currentLang });
    }

    function setLang(lang) {
      if (!lang || lang === currentLang) return;
      currentLang = lang;
      if (active) {
        stop();
        setTimeout(() => start(currentLang), 220);
      }
    }

    return {
      start,
      stop,
      setLang,
      isListening: () => active,
      getLang: () => currentLang
    };
  }

  // Legacy helper kept for compatibility
  function createRecognition(options = {}) {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return null;
    const rec = new Ctor();
    rec.lang = options.lang || 'vi-VN';
    rec.continuous = options.continuous !== false;
    rec.interimResults = options.interimResults !== false;
    if (options.onStart) rec.onstart = options.onStart;
    if (options.onResult) rec.onresult = options.onResult;
    if (options.onError) rec.onerror = options.onError;
    if (options.onEnd) rec.onend = options.onEnd;
    return rec;
  }

  const SpeechAPI = {
    isTTSSupported,
    isSTTSupported,
    speak,
    pauseSpeaking,
    resumeSpeaking,
    stopSpeaking,
    setTTSRate,
    setTTSLang,
    getTTSState,
    onTTSStateChange,
    createDictationController,
    createRecognition
  };

  App.Speech = SpeechAPI;
  global.SpeechService = SpeechAPI;
})(window);
