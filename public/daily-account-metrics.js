const dayMs = 86400000;
const vietnamOffset = 25200000;
const windowMs = 300000;

export const vietnamDayStart = milliseconds => Math.floor((milliseconds + vietnamOffset) / dayMs) * dayMs - vietnamOffset;

export function isDailyMetricsDemo(options) {
    return /^demo-/.test(options?.projectId || '') &&
        /^http:\/\/(?:127\.0\.0\.1|localhost):\d+(?:[/?]|$)/.test(options?.databaseURL || '');
}

export function createDailyAccountMetrics(database, timestamp, canWrite) {
    let current;
    let settings;
    let offset = 0;
    let offsetAt = -Infinity;
    const read = path => database.ref(path).once('value').then(snapshot => snapshot.val());

    function session(user) {
        if (current?.user !== user) current = user ? { user, pending: new Set(), done: new Set(), attempt: new Map() } : undefined;
        return current;
    }

    async function record(user, type, retryDay) {
        const own = current;
        const valid = () => own && own === current && own.user === user && canWrite(user, type);
        if (!valid() || own.pending.has(type)) return;
        const candidateDay = vietnamDayStart(Date.now() + offset);
        if (retryDay !== undefined && retryDay !== candidateDay) return;
        if (navigator.onLine === false) {
            if (type === 'active' && retryDay === undefined) own.reconnectDay = candidateDay;
            return 'retry';
        }
        if (type === 'active' && own.done.has(`${database.app.options.projectId}:${candidateDay}:${user.uid}:${type}`)) return;
        const previous = own.attempt.get(type);
        if (type === 'active' && previous?.day === candidateDay &&
            (previous.count >= 3 || (retryDay === undefined && performance.now() - previous.at < 30000))) return;
        own.attempt.set(type, { day: candidateDay, at: performance.now(), count: previous?.day === candidateDay ? previous.count + 1 : 1 });
        own.pending.add(type);
        try {
            settings ??= read('dailyAccountsConfig').catch(() => { settings = undefined; return null; });
            const config = await settings;
            if (!valid() || config?.enabled !== true) return;
            const elapsed = performance.now();
            if (type === 'active' && elapsed - offsetAt > windowMs) {
                offset = Number(await read('.info/serverTimeOffset')) || 0;
                offsetAt = performance.now();
            }
            if (!valid() || performance.now() - elapsed > windowMs) return;
            const now = Date.now() + (Number(offset) || 0);
            const token = type === 'login' ? await user.getIdTokenResult() : null;
            const authTime = token?.claims.auth_time;
            if (type === 'login' && !Number.isSafeInteger(authTime)) return;
            const day = vietnamDayStart(type === 'login' ? authTime * 1000 : now);
            if (!valid() || day < config.startDay || (retryDay !== undefined && day !== retryDay)) return;
            const key = `${database.app.options.projectId}:${day}:${user.uid}:${type}`;
            if (own.done.has(key)) return;
            try { if (sessionStorage.getItem(key) === '1') return; } catch {}
            const ref = database.ref(`dailyAccounts/${day}/${user.uid}/${type}`);
            try {
                await ref.set(type === 'login' ? { authTime, recordedAt: timestamp } : { recordedAt: timestamp });
            } catch {
                if (!valid()) return;
                if (!(await ref.once('value')).exists()) return 'retry';
            }
            if (!valid()) return;
            own.done.add(key);
            if (type === 'active' && own.reconnectDay === day) delete own.reconnectDay;
            try { sessionStorage.setItem(key, '1'); } catch {}
        } catch {
            // Analytics must never interrupt authentication or lesson access.
            if (valid()) return 'retry';
        } finally {
            if (valid() && type === 'active' && retryDay === undefined && navigator.onLine === false) own.reconnectDay = candidateDay;
            own.pending.delete(type);
        }
    }

    function reconnect() {
        const own = current;
        if (own?.reconnectDay === undefined) return;
        const day = own.reconnectDay;
        delete own.reconnectDay;
        return record(own.user, 'active', day);
    }

    return { session, record, reconnect };
}
