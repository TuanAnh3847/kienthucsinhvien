(function () {
    'use strict';

    const listeners = new Set();
    let state = { status: 'initializing', uid: null };
    let pending = null;
    let connection = null;
    let prompt = null;
    let loggingIn = false;
    const authTimeout = setTimeout(() => setState('error'), 10000);

    function firebaseUid() {
        try { return window.firebase?.auth().currentUser?.uid || null; }
        catch { return null; }
    }

    function session() {
        return state.status === 'authenticated' && typeof state.uid === 'string' && state.uid && state.uid === firebaseUid()
            ? state : null;
    }

    function isSigningOut(uid) {
        return state.status === 'signing-out' && (uid === undefined || (state.uid === uid && firebaseUid() === uid));
    }

    function dismiss(restoreFocus = false) {
        const trigger = pending?.trigger || prompt?.trigger;
        pending = null;
        if (prompt) prompt.panel.hidden = true;
        if (restoreFocus) {
            const target = trigger?.isConnected ? trigger : document.getElementById('nav-login-btn');
            target?.focus();
        }
    }

    function showPrompt(message, offerLogin = false, focus = false) {
        if (!prompt) {
            const panel = document.createElement('section');
            panel.id = 'practice-auth-notice';
            panel.className = 'mx-auto mb-4 max-w-3xl rounded-xl border border-teal-200 bg-white p-4 text-sm text-stone-800';
            const status = document.createElement('p');
            status.setAttribute('role', 'status');
            const controls = document.createElement('div');
            controls.className = 'mt-3 flex flex-wrap gap-2';
            const login = document.createElement('button');
            login.type = 'button';
            login.className = 'rounded-lg bg-teal-700 px-4 py-2 font-bold text-white';
            login.textContent = 'Đăng nhập bằng Google';
            login.addEventListener('click', async () => {
                if (loggingIn || state.status !== 'guest' || typeof window.loginGoogleReal !== 'function') return;
                loggingIn = true;
                login.disabled = true;
                const selection = pending;
                try { await window.loginGoogleReal(); }
                finally {
                    loggingIn = false;
                    login.disabled = false;
                    if (pending && state.status === 'guest') {
                        renderPending(pending === selection ? 'Bạn có thể thử đăng nhập Google lại.' : undefined);
                    }
                }
            });
            const close = document.createElement('button');
            close.type = 'button';
            close.className = 'rounded-lg bg-stone-100 px-4 py-2 font-bold text-stone-700';
            close.textContent = 'Đóng';
            close.addEventListener('click', () => dismiss(true));
            panel.addEventListener('keydown', event => {
                if (event.key === 'Escape') { event.preventDefault(); dismiss(true); }
            });
            controls.append(login, close);
            panel.append(status, controls);
            document.querySelector('main').prepend(panel);
            prompt = {panel, status, login, close, trigger: null};
        }
        const loginHadFocus = document.activeElement === prompt.login;
        prompt.trigger = pending?.trigger || document.activeElement;
        prompt.status.textContent = message;
        prompt.login.hidden = !offerLogin;
        prompt.login.disabled = loggingIn;
        prompt.panel.hidden = false;
        if (focus || (loginHadFocus && !offerLogin)) {
            (offerLogin && !loggingIn ? prompt.login : prompt.close).focus();
        }
    }

    function renderPending(message, focus = false) {
        if (!pending) return;
        if (state.status === 'guest') {
            showPrompt(message || 'Đăng nhập Google để mở bài luyện bạn vừa chọn.', true, focus);
        } else if (state.status === 'error') {
            showPrompt('Chưa xác minh được phiên đăng nhập. Vui lòng tải lại trang để thử lại.', false, focus);
        } else {
            showPrompt('Đang kiểm tra phiên đăng nhập và chuẩn bị bài luyện…', false, focus);
        }
    }

    async function continuePending() {
        const selection = pending;
        const verified = session();
        if (!selection || !verified || !connection) return;
        await connection.catalog;
        if (selection !== pending || session() !== verified) return;
        await connection.draft.whenRestored();
        if (selection !== pending || session() !== verified) return;
        dismiss();
        if (selection.validate && !selection.validate()) return;
        if (connection.openSetId() !== selection.id) selection.open();
        if (connection.openSetId() === selection.id) {
            const panel = document.getElementById('practice-panel');
            panel.tabIndex = -1;
            panel.focus({preventScroll: true});
        }
    }

    function setState(status, uid = null) {
        if (state.status === status && state.uid === uid) return;
        clearTimeout(authTimeout);
        if (status === 'signing-out' || (state.uid && state.uid !== uid) || (pending?.uid && pending.uid !== uid)) dismiss();
        state = {status, uid};
        for (const listener of listeners) listener(state);
        if (pending) {
            const focus = status === 'guest' && document.activeElement === prompt?.close;
            renderPending(undefined, focus);
            void continuePending();
        }
    }

    function open(id, action, validate) {
        if (session() && !pending) {
            dismiss();
            return action();
        }
        if (isSigningOut()) return;
        pending = {id, open: action, validate, uid: firebaseUid(), trigger: document.activeElement};
        renderPending(undefined, true);
        void continuePending();
    }

    async function beginSignOut() {
        const uid = session()?.uid;
        const saved = uid ? connection?.draft.flushForSignOut() : null;
        setState('signing-out', uid || null);
        if (!saved) return;
        let timeout;
        try { await Promise.race([saved, new Promise(resolve => { timeout = setTimeout(resolve, 250); })]); }
        finally { clearTimeout(timeout); }
    }

    window.addEventListener('pagehide', () => dismiss());
    window.PracticeAuth = {
        session, isSigningOut, beginSignOut, setState, open,
        current: () => state,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        connect(draft, openSetId, catalog) {
            connection = {draft, openSetId, catalog};
            void continuePending();
        },
        showUnavailable: (message = 'Bộ đề đã chọn hiện không khả dụng. Vui lòng chọn bộ đề khác.') =>
            showPrompt(message, false, true)
    };
})();
