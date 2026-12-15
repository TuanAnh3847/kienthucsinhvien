import { courses } from './course-catalog.js';
import { isDailyMetricsDemo, vietnamDayStart } from './daily-account-metrics.js';

export const learningKinds = Object.freeze(['page', 'chapter', 'start', 'finish', 'time']);
export const slotsPerKind = 16;
export const eventLifetime = 86400000;
const checkpointMs = 300000;
const idleMs = 60000;
const tickMs = 15000;
const normalize = value => String(value ?? '').replace(/[^a-zA-Z0-9_.:-]/g, '-').slice(0, 72);
let tracker;

export function slotOrder(id) {
    let hash = 0;
    for (const char of id) hash = (Math.imul(31, hash) + char.charCodeAt(0)) >>> 0;
    return Array.from({ length: slotsPerKind }, (_, index) => (hash + index) % slotsPerKind);
}

export async function storeLearningEvent(database, uid, day, event, isCurrent) {
    for (const slot of slotOrder(event.eventId)) {
        if (!isCurrent()) return false;
        const ref = database.ref(`learningActivity/${day}/${uid}/${event.kind}/${slot}`);
        const result = await ref.transaction(existing => {
            if (!isCurrent() || existing !== null) return undefined;
            return event;
        }, undefined, false);
        if (result.committed || result.snapshot.val()?.eventId === event.eventId) return true;
    }
    return isCurrent() ? 'full' : false;
}

function connect(course, mode, initialChapter) {
    const firebase = window.firebase;
    const db = firebase?.database?.();
    if (!isDailyMetricsDemo(db?.app?.options)) return;
    const auth = firebase.auth();
    const project = db.app.options.projectId;
    const browserSession = crypto.randomUUID();
    const timestamp = firebase.database.ServerValue.TIMESTAMP;
    let session;
    let chapter = normalize(initialChapter);
    let config;
    let ready = Promise.resolve();
    let enabled = false;
    let clockOffset = 0;
    let lastSample = performance.now();
    let lastWall = Date.now();
    let lastInput = lastSample;
    const canUse = own => own && session === own && auth.currentUser === own.user &&
        !window.PracticeAuth?.isSigningOut() && window.eduSessionAllowed?.() !== false;
    const serverNow = () => Math.trunc(Date.now() + clockOffset);
    const stash = (key, value) => {
        try {
            if (value) localStorage.setItem(key, JSON.stringify(value));
            else localStorage.removeItem(key);
        } catch {}
    };

    async function flush(own) {
        if (!canUse(own) || own.flushing || navigator.onLine === false || !own.queue.size) return;
        own.flushing = true;
        try {
            config ??= db.ref('settings/learningTracking').once('value').then(snap => snap.val()).catch(() => {
                config = undefined;
                return null;
            });
            if ((await config)?.enabled !== true || !canUse(own)) return;
            clockOffset = Number((await db.ref('.info/serverTimeOffset').once('value')).val()) || 0;
            for (const [key, item] of own.queue) {
                if (!canUse(own) || navigator.onLine === false) break;
                const expired = serverNow() - item.event.at > eventLifetime;
                if (!expired && item.tries < 3) {
                    item.tries++;
                    stash(key, item);
                    try {
                        const outcome = await storeLearningEvent(db, own.user.uid, item.day,
                            { ...item.event, recordedAt: timestamp }, () => canUse(own));
                        if (!outcome) break;
                    } catch {
                        if (item.tries < 3) break;
                    }
                }
                if (!canUse(own)) break;
                stash(key);
                own.queue.delete(key);
            }
        } finally {
            own.flushing = false;
        }
    }

    function enqueue(own, kind, content, id, seconds = 0, at = serverNow()) {
        if (!enabled || !canUse(own) || own.queue.size >= 48) return;
        const eventId = normalize(id);
        const key = `${own.prefix}${kind}:${eventId}`;
        if (own.queue.has(key)) return;
        const item = { day: vietnamDayStart(at), tries: 0, event: {
            course: course.code, mode, kind, content: normalize(content) || 'index',
            sessionId: browserSession, eventId, at, seconds
        } };
        own.queue.set(key, item);
        stash(key, item);
    }

    function sample() {
        const wall = serverNow();
        const now = performance.now();
        const since = now - lastSample;
        const wallElapsed = wall - lastWall;
        const idleLeft = idleMs - (lastSample - lastInput);
        lastSample = now;
        lastWall = wall;
        const own = session;
        if (!enabled || !canUse(own) || document.visibilityState !== 'visible' ||
            since <= 0 || since > tickMs * 1.5 || Math.abs(wallElapsed - since) > 2000 || idleLeft <= 0) return;
        const duration = Math.min(since, idleLeft);
        const previousDay = vietnamDayStart(wall - duration);
        const currentDay = vietnamDayStart(wall);
        function add(day, at, ms) {
            if (ms <= 0) return;
            const current = own.timing.get(day) || { ms: 0, at };
            current.ms += ms;
            own.timing.set(day, current);
        }
        if (previousDay !== currentDay) {
            add(previousDay, currentDay - 1, duration - (wall - currentDay));
            add(currentDay, wall, wall - currentDay);
        } else add(currentDay, wall, duration);
    }

    function checkpoint() {
        const own = session;
        if (!canUse(own)) return;
        sample();
        for (const item of own.timing.values()) {
            const seconds = Math.floor(item.ms / 1000);
            if (seconds) enqueue(own, 'time', chapter, crypto.randomUUID(), Math.min(330, seconds), item.at);
        }
        own.timing.clear();
        void flush(own).catch(() => {});
    }

    function openContent(own) {
        if (!enabled || !canUse(own) || own.opened || document.visibilityState !== 'visible') return;
        own.opened = true;
        enqueue(own, 'page', 'index', browserSession);
        if (chapter) enqueue(own, 'chapter', chapter, crypto.randomUUID());
        void flush(own).catch(() => {});
    }

    auth.onAuthStateChanged(user => {
        if ((user ?? null) !== (auth.currentUser ?? null)) return;
        if (session?.user === user) return;
        session = undefined;
        if (!user) return;
        session = { user, queue: new Map(), timing: new Map(), prefix: `edu-learning:${project}:${user.uid}:` };
        lastInput = lastSample = performance.now();
        lastWall = serverNow();
        try {
            for (let index = 0; index < localStorage.length && session.queue.size < 48; index++) {
                const key = localStorage.key(index);
                if (key?.startsWith(session.prefix)) {
                    const item = JSON.parse(localStorage.getItem(key));
                    if (item?.event && Number.isFinite(item.event.at)) session.queue.set(key, item);
                }
            }
        } catch {}
        const own = session;
        config ??= db.ref('settings/learningTracking').once('value').then(snap => snap.val()).catch(() => null);
        ready = config.then(async settings => {
            await window.eduSessionReady;
            if (settings?.enabled !== true || !canUse(own)) return;
            clockOffset = Number((await db.ref('.info/serverTimeOffset').once('value')).val()) || 0;
            if (!canUse(own)) return;
            enabled = true;
            openContent(own);
            void flush(own).catch(() => {});
        }).catch(() => {});
    });

    function showContent(next) {
        if (next === chapter) return;
        checkpoint();
        chapter = next;
        if (document.visibilityState !== 'visible') return;
        enqueue(session, 'chapter', chapter, crypto.randomUUID());
        void flush(session).catch(() => {});
    }

    window.addEventListener('edu:tabchange', event => showContent(normalize(event.detail?.tabId)));
    for (const kind of ['pointerdown', 'keydown', 'scroll']) {
        window.addEventListener(kind, event => {
            if (!event.isTrusted || document.visibilityState !== 'visible') return;
            sample();
            lastInput = performance.now();
        }, { passive: true });
    }
    document.addEventListener('visibilitychange', () => {
        lastSample = performance.now();
        lastWall = serverNow();
        if (document.visibilityState === 'hidden') checkpoint();
        else openContent(session);
    });
    window.addEventListener('online', () => void flush(session).catch(() => {}));
    setInterval(sample, tickMs);
    setInterval(checkpoint, checkpointMs);

    return (kind, set, startedAt, uid) => {
        const user = auth.currentUser;
        if (user?.uid !== uid || !Number.isSafeInteger(startedAt)) return;
        let remaining = 2;
        const process = async () => {
            if (auth.currentUser !== user) return;
            if (session?.user !== user && remaining-- > 0) { setTimeout(process, 50); return; }
            const own = session;
            await ready;
            if (!canUse(own) || !enabled) return;
            if (kind === 'finish') checkpoint();
            enqueue(own, kind, set, `${startedAt}:${normalize(set).slice(0, 48)}`);
            void flush(own).catch(() => {});
        };
        void process().catch(() => {});
    };
}

export function startLearningTheory(route, tabId) {
    const course = courses.find(item => item.theoryUrl === route);
    if (course && !tracker) tracker = connect(course, 'theory', tabId);
}

export function trackLearningPractice(kind, set, startedAt, uid) {
    const route = location.pathname.replace(/\.html$/i, '').replace(/\/$/, '');
    const course = courses.find(item => item.practiceUrl?.toLowerCase() === route.toLowerCase());
    if (!course) return;
    tracker ??= connect(course, 'practice');
    tracker?.(kind, set, startedAt, uid);
}
