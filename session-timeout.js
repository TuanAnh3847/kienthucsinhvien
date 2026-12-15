export const defaults = Object.freeze({ idleMinutes: 1440, maxMinutes: 0, warningMinutes: 5 });
export const maxMinutes = 365 * 1440;
export const warnings = [0, 1, 3, 5, 10, 15];

export function validPolicy(policy) {
    return policy && ['idleMinutes', 'maxMinutes'].every(key =>
        Number.isSafeInteger(policy[key]) && policy[key] >= 0 && policy[key] <= maxMinutes) &&
        warnings.includes(policy.warningMinutes);
}

function readLocal(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function writeLocal(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* In-memory state remains usable. */ }
}

async function bounded(operation, fallback) {
    let timer;
    try {
        return await Promise.race([
            Promise.resolve().then(operation).catch(() => fallback),
            new Promise(resolve => { timer = setTimeout(() => resolve(fallback), 1200); })
        ]);
    } finally { clearTimeout(timer); }
}

export async function createSessionTimeout({ user, auth, database, expire, activity }) {
    const project = database?.app?.options?.projectId || auth.app?.options?.projectId || 'default';
    const policyKey = 'edu:session-policy:' + project;
    const [token, remote] = await Promise.all([
        bounded(() => user.getIdTokenResult(), null),
        bounded(async () => (await database.ref('settings/sessionTimeout').once('value')).val(), undefined)
    ]);
    if (auth.currentUser !== user) return null;
    const saved = readLocal(policyKey);
    const policy = validPolicy(remote) ? remote : remote === undefined && validPolicy(saved) ? saved : defaults;
    if (remote !== undefined) writeLocal(policyKey, policy);
    const now = Date.now();
    const authTime = Date.parse(token?.authTime || user.metadata?.lastSignInTime) || now;
    const key = 'edu:session:' + JSON.stringify([project, user.uid, authTime]);
    const expiredKey = key + ':expired';
    const controller = new AbortController();
    const { signal } = controller;
    const options = { signal, passive: true };
    const savedState = readLocal(key);
    let lastActive = Number.isFinite(savedState?.active) && savedState.active <= now ? savedState.active : now;
    let expired = false, signingOut = false, timer, notice, message, action;
    const localMinutes = 60000;
    const absolute = policy.maxMinutes ? authTime + policy.maxMinutes * localMinutes : Infinity;

    function show(text, label, handler) {
        if (!notice) {
            notice = document.createElement('aside');
            notice.setAttribute('aria-label', 'Phiên đăng nhập');
            Object.assign(notice.style, { position: 'fixed', inset: 'auto 12px 12px', zIndex: 2147483647,
                maxWidth: '32rem', margin: '0 auto', padding: '12px', background: '#fff', color: '#123b39',
                border: '2px solid #0f766e', borderRadius: '8px', boxShadow: '0 4px 18px #0003' });
            message = document.createElement('span');
            message.setAttribute('role', 'status');
            action = document.createElement('button');
            action.type = 'button';
            action.style.marginInlineStart = '8px';
            notice.append(message, action);
            document.body.append(notice);
        }
        if (message.textContent !== text) message.textContent = text;
        action.hidden = !label;
        if (label) action.textContent = label;
        action.onclick = handler || null;
    }

    async function signOut() {
        if (signingOut || signal.aborted || auth.currentUser !== user) return;
        signingOut = true;
        show('Phiên đã hết hạn. Đang đăng xuất…');
        try { await expire(); }
        catch { if (!signal.aborted) show('Phiên đã hết hạn. Không thể đăng xuất.', 'Thử lại', signOut); }
        finally { signingOut = false; }
    }

    function check(interaction = false) {
        if (signal.aborted || auth.currentUser !== user || expired) return false;
        clearTimeout(timer);
        const time = Date.now(), shared = readLocal(key);
        if (Number.isFinite(shared?.active) && shared.active <= time) lastActive = Math.max(lastActive, shared.active);
        const idle = policy.idleMinutes ? lastActive + policy.idleMinutes * localMinutes : Infinity;
        let deadline = Math.min(idle, absolute);
        if (readLocal(expiredKey) === true || time >= deadline) {
            expired = true;
            writeLocal(expiredKey, true);
            void signOut();
            return false;
        }
        if (interaction && time - lastActive >= 1000) {
            lastActive = time;
            writeLocal(key, { active: time });
            deadline = Math.min(policy.idleMinutes ? time + policy.idleMinutes * localMinutes : Infinity, absolute);
        }
        const warnAt = policy.warningMinutes ? deadline - policy.warningMinutes * localMinutes : deadline;
        if (time >= warnAt) {
            const idleCanExtend = policy.idleMinutes && lastActive + policy.idleMinutes * localMinutes < absolute;
            show(idleCanExtend ? 'Phiên sắp hết hạn do không hoạt động.' : 'Phiên sắp đạt thời hạn đăng nhập tối đa.',
                idleCanExtend ? 'Tiếp tục' : null, event => { if (event.isTrusted) check(true); });
        } else { notice?.remove(); notice = null; }
        const next = time >= warnAt ? deadline : warnAt;
        if (Number.isFinite(next)) timer = setTimeout(() => check(), Math.min(next - time, 2147483647));
        return true;
    }

    if (!savedState) writeLocal(key, { active: lastActive });
    for (const type of ['pointerdown', 'keydown', 'scroll']) window.addEventListener(type, event => {
        if (event.isTrusted && document.visibilityState === 'visible' && check(true)) activity?.();
    }, options);
    for (const type of ['click', 'submit', 'keydown']) window.addEventListener(type, event => {
        if (!check() && !notice?.contains(event.target)) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, { signal, capture: true });
    for (const type of ['pageshow', 'focus', 'online']) window.addEventListener(type, () => check(), options);
    document.addEventListener('visibilitychange', () => check(), options);
    window.addEventListener('storage', event => { if (event.key === key || event.key === expiredKey) check(); }, options);
    return {
        policy,
        check,
        stop() {
            controller.abort();
            clearTimeout(timer);
            notice?.remove();
        }
    };
}

export function mountSessionSettings(form, database, allowed, policy) {
    const controller = new AbortController();
    const { signal } = controller;
    const status = form.querySelector('[role="status"]');
    const button = form.querySelector('button[type="submit"]');
    let saving = false;
    const limits = ['idleMinutes', 'maxMinutes'].map(key => {
        const value = form.elements[key], unit = form.elements[`${key}Unit`];
        const update = () => {
            value.disabled = unit.value === '0';
            if (!value.disabled) value.max = Math.floor(maxMinutes / Number(unit.value));
        };
        unit.value = policy[key] === 0 ? '0' : policy[key] % 1440 === 0 ? '1440' :
            policy[key] % 60 === 0 ? '60' : '1';
        value.value = unit.value === '0' ? 1 : policy[key] / Number(unit.value);
        unit.addEventListener('change', update, { signal });
        update();
        return [key, value, unit];
    });
    form.elements.warningMinutes.value = policy.warningMinutes;
    form.hidden = false;
    status.textContent = '';
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!allowed() || saving || !form.reportValidity()) return;
        const next = Object.fromEntries(limits.map(([key, value, unit]) =>
            [key, Number(value.value) * Number(unit.value)]));
        next.warningMinutes = Number(form.elements.warningMinutes.value);
        if (!validPolicy(next)) { status.textContent = 'Thời hạn tối đa là 365 ngày.'; return; }
        saving = true;
        button.disabled = true;
        status.textContent = 'Đang lưu…';
        try {
            await database.ref('settings/sessionTimeout').set(next);
            if (!signal.aborted && allowed()) status.textContent = 'Đã lưu. Có hiệu lực khi mở hoặc tải lại trang.';
        } catch {
            if (!signal.aborted && allowed()) status.textContent = 'Không thể lưu cấu hình.';
        } finally {
            saving = false;
            if (!signal.aborted) button.disabled = false;
        }
    }, { signal });
    button.disabled = false;
    return () => { controller.abort(); form.hidden = true; };
}
