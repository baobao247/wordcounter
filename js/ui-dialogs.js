/**
 * WordCounter Pro — Native <dialog>, Theme Switch, Toasts, Clipboard & Hub Link
 * Zero-build IIFE module sharing window.WordCounter namespace.
 */
(function (global) {
  'use strict';

  const App = (global.WordCounter = global.WordCounter || {});

  // -------- Safe HTML Escape & SVG Factory --------
  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, m => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[m]);
  }

  function createSvgIcon(type) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const paths = {
      success: ['M20 6 9 17l-5-5'],
      error: ['M12 8v5', 'M12 16h.01', 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z'],
      warning: ['M12 9v4', 'M12 17h.01', 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z'],
      info: ['M12 16v-4', 'M12 8h.01', 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z']
    };

    const list = paths[type] || paths.info;
    for (let i = 0; i < list.length; i++) {
      const p = document.createElementNS(svgNS, 'path');
      p.setAttribute('d', list[i]);
      svg.appendChild(p);
    }
    return svg;
  }

  // -------- Toast Notifications (100% XSS-Safe DOM API) --------
  function showToast(message, type = 'info', duration = 2800) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const validType = type === 'success' || type === 'error' || type === 'warning' ? type : 'info';
    const toast = document.createElement('div');
    toast.className = 'toast ' + validType;
    toast.setAttribute('role', validType === 'error' ? 'alert' : 'status');

    const iconWrap = document.createElement('span');
    iconWrap.className = 'toast-icon';
    iconWrap.appendChild(createSvgIcon(validType));

    const textSpan = document.createElement('span');
    textSpan.className = 'toast-msg';
    textSpan.textContent = String(message || '');

    toast.append(iconWrap, textSpan);
    container.appendChild(toast);

    // Keep toast stack tidy (max 4 visible)
    while (container.children.length > 4) {
      container.firstElementChild.remove();
    }

    setTimeout(() => {
      toast.classList.add('out');
      setTimeout(() => toast.remove(), 260);
    }, duration);
  }

  // -------- Clipboard Copy with Non-HTTPS Fallback --------
  async function copyText(text) {
    const str = String(text || '');
    if (!str) return false;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(str);
        return true;
      } catch (_) {
        // Fall through to execCommand fallback
      }
    }

    try {
      const helper = document.createElement('textarea');
      helper.value = str;
      helper.setAttribute('readonly', '');
      helper.style.position = 'fixed';
      helper.style.top = '-9999px';
      helper.style.left = '-9999px';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.focus();
      helper.select();
      helper.setSelectionRange(0, str.length);
      const ok = document.execCommand('copy');
      helper.remove();
      return Boolean(ok);
    } catch (_) {
      return false;
    }
  }

  // -------- Top-Layer Dialog Animation Detection & Management --------
  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (
      !window.CSS ||
      typeof window.CSS.supports !== 'function' ||
      !window.CSS.supports('transition-behavior', 'allow-discrete') ||
      !document.body
    ) {
      return false;
    }
    const probe = document.createElement('div');
    probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
    document.body.appendChild(probe);
    void getComputedStyle(probe).display;
    probe.style.display = 'none';
    supportsDisplayTransition = getComputedStyle(probe).display === 'block';
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return Boolean(window.CSS && typeof window.CSS.supports === 'function' && window.CSS.supports('overlay', 'auto') && canTransitionDisplay());
  }

  function openDialog(dialog, focusEl) {
    if (!dialog || typeof dialog.showModal !== 'function') return;
    dialog.removeAttribute('data-closing');
    if (!dialog.open) {
      dialog.showModal();
    }
    if (focusEl && typeof focusEl.focus === 'function') {
      requestAnimationFrame(() => focusEl.focus());
    }
  }

  async function closeDialog(dialog, returnValue) {
    if (!dialog || !dialog.open) return;
    if (dialog.hasAttribute('data-closing')) return;

    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '');
      const animations = typeof dialog.getAnimations === 'function' ? dialog.getAnimations({ subtree: true }) : [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map(a => a.finished)),
          new Promise(resolve => setTimeout(resolve, 300))
        ]);
      }
      if (!dialog.hasAttribute('data-closing')) return;
      dialog.removeAttribute('data-closing');
    }

    if (dialog.open) {
      dialog.close(returnValue !== undefined ? String(returnValue) : '');
    }
  }

  function isPointerOutsideDialog(event, dialog) {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  }

  function initDialogs() {
    const dialogs = document.querySelectorAll('dialog');
    const nativeClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

    dialogs.forEach(dialog => {
      // Explicit close triggers inside the dialog
      dialog.querySelectorAll('[data-dialog-close]').forEach(btn => {
        btn.addEventListener('click', () => {
          closeDialog(dialog, btn.value || '');
        });
      });

      // Reset returnValue on close so stale values never leak on next open
      dialog.addEventListener('close', () => {
        dialog.removeAttribute('data-closing');
        queueMicrotask(() => {
          dialog.returnValue = '';
        });
      });

      // Animate cancel (Esc / closedby light-dismiss) in browsers needing exit fallback
      dialog.addEventListener('cancel', event => {
        if (!supportsTopLayerExit()) {
          event.preventDefault();
          closeDialog(dialog, '');
        }
      });

      // Safari fallback for closedby="any" light dismiss (pointerdown + pointerup outside)
      if (!nativeClosedBy && dialog.getAttribute('closedby') === 'any') {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', e => {
          pressedOutside = isPointerOutsideDialog(e, dialog);
        });
        dialog.addEventListener('pointerup', e => {
          if (pressedOutside && isPointerOutsideDialog(e, dialog)) {
            closeDialog(dialog, '');
          }
          pressedOutside = false;
        });
      }
    });
  }

  // -------- Reusable Accessible Confirm <dialog> --------
  let confirmResolver = null;

  function confirmAction(options = {}) {
    const dialog = document.getElementById('confirmModal');
    const titleEl = document.getElementById('confirmTitle');
    const msgEl = document.getElementById('confirmMessage');
    const okBtn = document.getElementById('confirmOkBtn');
    const cancelBtn = document.getElementById('confirmCancelBtn');

    if (!dialog || !titleEl || !msgEl || !okBtn || !cancelBtn) {
      return Promise.resolve(false);
    }

    titleEl.textContent = options.title || 'Xác nhận thao tác';
    msgEl.textContent = options.message || 'Bạn có chắc muốn tiếp tục?';
    okBtn.textContent = options.confirmLabel || 'Xác nhận';
    cancelBtn.textContent = options.cancelLabel || 'Hủy';
    okBtn.classList.toggle('btn-danger', Boolean(options.danger));
    okBtn.classList.toggle('btn-primary', !options.danger);

    return new Promise(resolve => {
      confirmResolver = resolve;
      const finish = accepted => {
        if (!confirmResolver) return;
        const done = confirmResolver;
        confirmResolver = null;
        done(Boolean(accepted));
      };

      const onOk = () => {
        cleanup();
        closeDialog(dialog, 'confirm');
        finish(true);
      };
      const onClose = () => {
        cleanup();
        finish(dialog.returnValue === 'confirm');
      };
      const cleanup = () => {
        okBtn.removeEventListener('click', onOk);
        dialog.removeEventListener('close', onClose);
      };

      okBtn.addEventListener('click', onOk);
      dialog.addEventListener('close', onClose);
      // Put focus on safe action (Cancel) for destructive confirmations
      openDialog(dialog, options.danger ? cancelBtn : okBtn);
    });
  }

  // -------- Zero-FOUC Unified Theme Manager (bari_theme) --------
  const THEME_KEY = 'bari_theme';
  const darkMql = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function getStoredTheme() {
    try {
      const val = localStorage.getItem(THEME_KEY);
      if (val === 'light' || val === 'dark') return val;
    } catch (_) {}
    return null;
  }

  function getSystemTheme() {
    return darkMql && darkMql.matches ? 'dark' : 'light';
  }

  function getResolvedTheme() {
    return getStoredTheme() || getSystemTheme();
  }

  function syncThemeUI() {
    const stored = getStoredTheme();
    const resolved = stored || getSystemTheme();
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.content = stored ? stored : 'light dark';
    }
    document.documentElement.dataset.theme = resolved;

    const toggleBtn = document.getElementById('themeToggle');
    if (toggleBtn) {
      const isDark = resolved === 'dark';
      toggleBtn.setAttribute('aria-checked', String(isDark));
      toggleBtn.setAttribute('aria-label', isDark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối');
      toggleBtn.title = isDark ? 'Đang bật chế độ tối — Nhấn để chuyển Sáng' : 'Đang bật chế độ sáng — Nhấn để chuyển Tối';
    }
  }

  function toggleTheme() {
    const currentRendered = getResolvedTheme();
    const target = currentRendered === 'dark' ? 'light' : 'dark';
    const system = getSystemTheme();

    try {
      // Follow modern dark-mode-toggle guide: if toggling back to system, clear override
      if (target === system) {
        localStorage.removeItem(THEME_KEY);
      } else {
        localStorage.setItem(THEME_KEY, target);
      }
      // Clean legacy keys so they never overwrite user choice
      localStorage.removeItem('wc_theme');
      localStorage.removeItem('pro_v2_dark');
    } catch (_) {
      // Still update DOM even when localStorage is blocked
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.content = target;
      document.documentElement.dataset.theme = target;
    }

    syncThemeUI();
  }

  function initTheme() {
    syncThemeUI();
    const toggleBtn = document.getElementById('themeToggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', toggleTheme);
    }

    // Listen to OS preference change (NEVER retroactively erase stored override)
    if (darkMql && typeof darkMql.addEventListener === 'function') {
      darkMql.addEventListener('change', () => {
        if (!getStoredTheme()) {
          syncThemeUI();
        }
      });
    }

    // Cross-tab synchronization
    window.addEventListener('storage', e => {
      if (e.key === THEME_KEY || e.key === null) {
        syncThemeUI();
      }
    });
  }

  // -------- Back-to-Hub (in4) Auto-Resolver --------
  function initHubLink() {
    const link = document.getElementById('hubBackLink');
    if (!link) return;
    const isLocal =
      location.protocol === 'file:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1' ||
      location.pathname.indexOf('/github/') !== -1;
    link.href = isLocal ? '../in4/index.html' : 'https://baobao247.github.io/in4/';
  }

  App.UI = {
    escapeHtml,
    showToast,
    copyText,
    openDialog,
    closeDialog,
    initDialogs,
    confirmAction,
    initTheme,
    toggleTheme,
    getResolvedTheme,
    initHubLink
  };
})(window);
