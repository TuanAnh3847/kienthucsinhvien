import { pathToFileURL } from 'node:url';

const dayMs = 86400000;
const offset = 25200000;
export const retentionUid = 'edu-retention-v1';
export const dayStart = time => Math.floor((time + offset) / dayMs) * dayMs - offset;

export function plan(firstDate, now = Date.now()) {
    const start = Date.parse(firstDate + 'T00:00:00+07:00');
    if (!/^\d{4}-\d\d-\d\d$/.test(firstDate) || !Number.isFinite(start) ||
        new Date(start + offset).toISOString().slice(0, 10) !== firstDate || start < 1e12) {
        throw Error('Invalid retention start date');
    }
    const cutoff = dayStart(now) - 90 * dayMs;
    const days = Math.max(0, Math.floor((cutoff - start) / dayMs) + 1);
    if (days > 10000) throw Error('Retention plan exceeds the supported date range');
    return Array.from({ length: days }, (_, index) => start + index * dayMs);
}

export function deletionBatch(days) {
    if (days.length > 32 || days.some(day => !Number.isSafeInteger(day) || day < 1e12 || day !== dayStart(day))) {
        throw Error('Invalid retention batch');
    }
    return Object.fromEntries(days.flatMap(day => ['dailyAccounts', 'learningActivity'].map(root => [root + '/' + day, null])));
}

async function request(url, init) {
    for (let attempt = 0; attempt < 4; attempt++) {
        try {
            const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10000) });
            if (response.ok || (response.status < 500 && response.status !== 429) || attempt === 3) return response;
        } catch {
            if (attempt === 3) throw Error('Retention connection failed');
        }
        await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
    }
}

export async function run(env = process.env, execute = false) {
    const days = plan(env.RETENTION_FIRST_DATE || '');
    if (!execute) {
        console.log(JSON.stringify({ mode: 'dry-run', days: days.length, paths: days.length * 2 }));
        return;
    }
    if (env.RETENTION_EXECUTE !== 'enabled') throw Error('Retention execution disabled');
    const project = env.RETENTION_PROJECT || '';
    const namespace = env.RETENTION_NAMESPACE || '';
    if (!/^[a-z][a-z0-9-]+$/.test(project) || !/^[a-z][a-z0-9-]+$/.test(namespace)) throw Error('Invalid project or namespace');
    const emulated = project.startsWith('demo-');
    const loopback = host => /^127\.0\.0\.1:\d+$/.test(host || '');
    if (emulated && !(loopback(env.FIREBASE_AUTH_EMULATOR_HOST) && loopback(env.FIREBASE_DATABASE_EMULATOR_HOST))) {
        throw Error('Demo project requires both loopback emulators');
    }
    const database = new URL(emulated ? 'http://' + env.FIREBASE_DATABASE_EMULATOR_HOST : env.RETENTION_DATABASE_URL);
    if (!emulated && (database.protocol !== 'https:' || database.port ||
        ![namespace + '.firebaseio.com', ...['us-central1','europe-west1','asia-southeast1'].map(region =>
            namespace + '.' + region + '.firebasedatabase.app')].includes(database.hostname))) throw Error('Invalid database host');
    if (database.pathname !== '/' || database.username || database.password || database.search || database.hash) {
        throw Error('Invalid database URL');
    }
    const login = new URL((emulated ? 'http://' + env.FIREBASE_AUTH_EMULATOR_HOST + '/' : 'https://') +
        'identitytoolkit.googleapis.com/v1/accounts:signInWithPassword');
    if (!env.RETENTION_EMAIL || !env.RETENTION_PASSWORD || !env.RETENTION_API_KEY) throw Error('Missing retention identity configuration');
    login.searchParams.set('key', env.RETENTION_API_KEY);
    const response = await request(login, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: env.RETENTION_EMAIL, password: env.RETENTION_PASSWORD, returnSecureToken: true }) });
    if (!response.ok) throw Error('Retention authentication failed (' + response.status + ')');
    const { localId, idToken } = await response.json();
    const claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString());
    if (localId !== retentionUid || claims.sub !== retentionUid || claims.aud !== project) throw Error('Unexpected retention identity or project');
    database.pathname = '/.json';
    database.searchParams.set('ns', namespace);
    database.searchParams.set('auth', idToken);
    database.searchParams.set('print', 'silent');
    for (let i = 0; i < days.length; i += 32) {
        const body = deletionBatch(days.slice(i, i + 32));
        const response = await request(database, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body) });
        if (!response.ok) throw Error('Retention batch rejected (' + response.status + ')');
    }
    console.log(JSON.stringify({ mode: 'execute', days: days.length, paths: days.length * 2 }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.argv.slice(2).some(argument => argument !== '--execute')) {
        console.error('Unsupported retention option');
        process.exitCode = 1;
    } else {
        run(process.env, process.argv.includes('--execute')).catch(() => {
            console.error('Retention stopped. Check bounded inputs, identity, connectivity and server-side switch.');
            process.exitCode = 1;
        });
    }
}
