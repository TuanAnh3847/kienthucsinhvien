/**
 * popup-notification.js — Edu Connect Announcement Popup 2.0
 * Reads /settings/popup from Firebase RTDB.
 * Supports frequency modes: once, session, daily, always.
 * Supports optional expiration: expiresAt (Unix milliseconds).
 * Safe: all user content via textContent, CTA internal-only validation.
 */
(function () {
    'use strict';

    // Guard: skip on Admin page and prevent double-init
    if (window.__eduPopupInit) return;
    if (window.location.pathname === '/admin.html' ||
        window.location.pathname.startsWith('/admin')) return;

    window.__eduPopupInit = true;

    // --- Storage Keys ---
    var STORAGE_KEY_ONCE = 'edu_popup_seen_ids_v1';
    var STORAGE_KEY_SESSION = 'edu_popup_session_seen_v1';
    var STORAGE_KEY_DAILY = 'edu_popup_daily_seen_v1';

    // --- Safe In-Memory Fallbacks ---
    var memoryStorage = {
        once: new Set(),
        session: new Set(),
        daily: {},
        page: new Set()
    };

    function getTodayDateString() {
        var d = new Date();
        var pad = function (n) { return String(n).padStart(2, '0'); };
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }

    // --- Frequency Helpers ---

    function isSeenOnce(id) {
        try {
            var raw = localStorage.getItem(STORAGE_KEY_ONCE);
            if (raw) {
                var arr = JSON.parse(raw);
                if (Array.isArray(arr) && arr.indexOf(id) !== -1) return true;
            }
        } catch (_) {}
        return memoryStorage.once.has(id);
    }

    function markSeenOnce(id) {
        memoryStorage.once.add(id);
        try {
            var arr = [];
            var raw = localStorage.getItem(STORAGE_KEY_ONCE);
            if (raw) {
                var parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) arr = parsed;
            }
            if (arr.indexOf(id) === -1) {
                arr.push(id);
                localStorage.setItem(STORAGE_KEY_ONCE, JSON.stringify(arr));
            }
        } catch (_) {}
    }

    function isSeenSession(id) {
        try {
            var raw = sessionStorage.getItem(STORAGE_KEY_SESSION);
            if (raw) {
                var arr = JSON.parse(raw);
                if (Array.isArray(arr) && arr.indexOf(id) !== -1) return true;
            }
        } catch (_) {}
        return memoryStorage.session.has(id);
    }

    function markSeenSession(id) {
        memoryStorage.session.add(id);
        try {
            var arr = [];
            var raw = sessionStorage.getItem(STORAGE_KEY_SESSION);
            if (raw) {
                var parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) arr = parsed;
            }
            if (arr.indexOf(id) === -1) {
                arr.push(id);
                sessionStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(arr));
            }
        } catch (_) {}
    }

    function isSeenDaily(id) {
        var today = getTodayDateString();
        try {
            var raw = localStorage.getItem(STORAGE_KEY_DAILY);
            if (raw) {
                var map = JSON.parse(raw);
                if (map && typeof map === 'object' && map[id] === today) {
                    return true;
                }
            }
        } catch (_) {}
        return memoryStorage.daily[id] === today;
    }

    function markSeenDaily(id) {
        var today = getTodayDateString();
        memoryStorage.daily[id] = today;
        try {
            var map = {};
            var raw = localStorage.getItem(STORAGE_KEY_DAILY);
            if (raw) {
                var parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') map = parsed;
            }
            map[id] = today;
            localStorage.setItem(STORAGE_KEY_DAILY, JSON.stringify(map));
        } catch (_) {}
    }

    function getFrequency(popup) {
        var freq = popup && popup.frequency;
        if (freq === 'session' || freq === 'daily' || freq === 'always' || freq === 'once') {
            return freq;
        }
        return 'once'; // Legacy fallback
    }

    function hasSeenPopup(popup) {
        var freq = getFrequency(popup);
        var id = popup.id;
        if (memoryStorage.page.has(id)) return true;
        if (freq === 'session') return isSeenSession(id);
        if (freq === 'daily') return isSeenDaily(id);
        return freq === 'once' && isSeenOnce(id);
    }

    function recordPopupSeen(popup) {
        var freq = getFrequency(popup);
        var id = popup.id;
        memoryStorage.page.add(id);

        if (freq === 'session') markSeenSession(id);
        else if (freq === 'daily') markSeenDaily(id);
        else if (freq === 'once') markSeenOnce(id);
    }

    function isExpired(popup) {
        if (!popup || typeof popup.expiresAt !== 'number' || popup.expiresAt <= 0) {
            return false;
        }
        return Date.now() >= popup.expiresAt;
    }

    // Only allow internal paths: "/" or "/something/valid"
    function isSafeCtaLink(link) {
        if (!link || typeof link !== 'string') return false;
        if (link === '/') return true;
        return /^\/[a-zA-Z0-9_\-.~#?&=%]+(\/[a-zA-Z0-9_\-.~#?&=%]*)*$/.test(link);
    }

    var popupView = null;
    var MAX_TIMEOUT_MS = 2147483647;
    var priorFocus = null;
    var currentPopupId = null;
    var expiryTimeoutId = null;
    var dbRef = null;
    var initialized = false;

    function clearExpiryTimer() {
        if (expiryTimeoutId !== null) {
            clearTimeout(expiryTimeoutId);
            expiryTimeoutId = null;
        }
    }

    function scheduleExpiryTimer(expiresAt) {
        clearExpiryTimer();
        if (!Number.isFinite(expiresAt) || expiresAt <= 0) return;

        function checkExpiry() {
            var remaining = expiresAt - Date.now();
            if (remaining <= 0) {
                closePopup();
                return;
            }
            expiryTimeoutId = setTimeout(checkExpiry, Math.min(Math.ceil(remaining), MAX_TIMEOUT_MS));
        }

        checkExpiry();
    }

    function keepFocusInPopup(event) {
        if (!popupView.overlay.contains(event.target)) popupView.closeBtn.focus();
    }

    function handlePopupKeydown(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            closePopup();
        } else if (event.key === 'Tab') {
            event.preventDefault();
            // With at most two controls, both tab directions go to the other control.
            var view = popupView;
            var goToCta = view.ctaEl.parentNode && document.activeElement === view.closeBtn;
            (goToCta ? view.ctaEl : view.closeBtn).focus();
        }
    }

    function closePopup() {
        clearExpiryTimer();
        if (!popupView) return;
        document.removeEventListener('focusin', keepFocusInPopup);
        document.removeEventListener('keydown', handlePopupKeydown);
        popupView.overlay.remove();
        popupView = null;
        currentPopupId = null;
        if (priorFocus && priorFocus.isConnected && !priorFocus.disabled && typeof priorFocus.focus === 'function') {
            priorFocus.focus();
        }
        priorFocus = null;
    }

    function renderPopupContent(view, data) {
        view.titleEl.textContent = String(data.title || '').trim();
        view.msgEl.textContent = String(data.message || '').trim();
        var label = typeof data.ctaText === 'string' ? data.ctaText.trim() : '';
        if (label && isSafeCtaLink(data.ctaLink)) {
            view.ctaEl.textContent = label;
            view.ctaEl.href = data.ctaLink;
            if (!view.ctaEl.parentNode) view.modal.appendChild(view.ctaEl);
        } else if (view.ctaEl.parentNode) {
            if (document.activeElement === view.ctaEl) view.closeBtn.focus();
            view.ctaEl.remove();
            view.ctaEl.removeAttribute('href');
        }
    }

    function buildPopupDOM() {
        // Overlay / backdrop
        var overlay = document.createElement('div');
        overlay.id = 'edu-popup-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'edu-popup-title');
        overlay.style.cssText = [
            'position:fixed',
            'inset:0',
            'z-index:9999',
            'background:rgba(15,23,42,0.55)',
            'display:flex',
            'align-items:center',
            'justify-content:center',
            'padding:16px',
            'box-sizing:border-box'
        ].join(';');

        // Modal card
        var modal = document.createElement('div');
        modal.style.cssText = [
            'background:#ffffff',
            'border-radius:16px',
            'padding:28px 24px 24px',
            'max-width:480px',
            'width:100%',
            'max-height:90dvh',
            'overflow-y:auto',
            'position:relative',
            'box-shadow:0 20px 40px -8px rgba(0,0,0,0.2)',
            'box-sizing:border-box'
        ].join(';');

        // Close button (×)
        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.setAttribute('aria-label', 'Đóng thông báo');
        closeBtn.style.cssText = [
            'position:absolute',
            'top:12px',
            'right:12px',
            'background:none',
            'border:none',
            'cursor:pointer',
            'font-size:1.5rem',
            'line-height:1',
            'color:#94a3b8',
            'padding:4px 8px',
            'border-radius:6px',
            'transition:color 0.15s'
        ].join(';');
        closeBtn.textContent = '\u00d7'; // ×
        closeBtn.addEventListener('mouseenter', function () { closeBtn.style.color = '#475569'; });
        closeBtn.addEventListener('mouseleave', function () { closeBtn.style.color = '#94a3b8'; });
        closeBtn.addEventListener('click', closePopup);

        // Title
        var titleEl = document.createElement('h2');
        titleEl.id = 'edu-popup-title';
        titleEl.style.cssText = [
            'font-size:1.15rem',
            'font-weight:700',
            'color:#0f172a',
            'margin:0 36px 10px 0',
            'line-height:1.35',
            'overflow-wrap:anywhere'
        ].join(';');

        // Message
        var msgEl = document.createElement('p');
        msgEl.id = 'edu-popup-message';
        msgEl.style.cssText = [
            'color:#475569',
            'font-size:0.9375rem',
            'line-height:1.65',
            'white-space:pre-wrap',
            'margin:0 0 20px',
            'word-break:break-word'
        ].join(';');

        modal.appendChild(closeBtn);
        modal.appendChild(titleEl);
        modal.appendChild(msgEl);

        // Keep one CTA node so safe edits preserve its focus.
        var ctaEl = document.createElement('a');
        ctaEl.style.cssText = [
            'display:inline-block',
            'max-width:100%',
            'box-sizing:border-box',
            'overflow-wrap:anywhere',
            'padding:9px 22px',
            'background:#0f766e',
            'color:#ffffff',
            'border-radius:8px',
            'text-decoration:none',
            'font-weight:600',
            'font-size:0.9rem',
            'transition:background 0.15s'
        ].join(';');
        ctaEl.addEventListener('mouseenter', function () { ctaEl.style.background = '#0d6b64'; });
        ctaEl.addEventListener('mouseleave', function () { ctaEl.style.background = '#0f766e'; });
        ctaEl.addEventListener('click', closePopup);

        overlay.appendChild(modal);

        // Click outside modal to close
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay) closePopup();
        });

        return { overlay: overlay, modal: modal, closeBtn: closeBtn, titleEl: titleEl, msgEl: msgEl, ctaEl: ctaEl };
    }

    function showPopup(data) {
        priorFocus = document.activeElement;
        popupView = buildPopupDOM();
        renderPopupContent(popupView, data);
        document.body.appendChild(popupView.overlay);
        currentPopupId = data.id;
        recordPopupSeen(data);
        document.addEventListener('keydown', handlePopupKeydown);
        document.addEventListener('focusin', keepFocusInPopup);
        popupView.closeBtn.focus();
        scheduleExpiryTimer(data.expiresAt);
    }

    function handlePopupConfig(snapshot) {
        var popup = snapshot.val();

        // Disabled or missing → hide if currently shown
        if (!popup || popup.enabled !== true) {
            closePopup();
            return;
        }

        if (typeof popup.id !== 'string' || !popup.id) return;

        // Expired → hide if currently shown and skip
        if (isExpired(popup)) {
            closePopup();
            return;
        }

        if (popupView && currentPopupId === popup.id) {
            renderPopupContent(popupView, popup);
            scheduleExpiryTimer(popup.expiresAt);
            return;
        }

        if (popupView) closePopup();

        // Already seen this version according to frequency rule → skip
        if (hasSeenPopup(popup)) return;

        showPopup(popup);
    }

    function init() {
        if (initialized) return;
        // Verify Firebase SDK is ready
        if (!window.firebase || !window.firebase.apps || !window.firebase.apps.length) return;
        initialized = true;
        dbRef = firebase.database().ref('settings/popup');
        dbRef.on('value', handlePopupConfig, function (err) {
            console.warn('[EduPopup] Cannot load popup config:', err);
        });
    }

    // --- Initialise at the right moment ---
    if (window.firebase && window.firebase.apps && window.firebase.apps.length) {
        init();
    } else if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            if (window.firebase && window.firebase.apps && window.firebase.apps.length) {
                init();
            } else {
                window.addEventListener('load', init, { once: true });
            }
        }, { once: true });
    } else {
        window.addEventListener('load', init, { once: true });
    }
})();
