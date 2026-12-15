/* Local quiz drafts and result receipts. No credentials, question banks or cloud writes. */
(function () {
    'use strict';
    const plainObject = value => value && typeof value === 'object' && !Array.isArray(value);

    // Content revision, not a security signature; drafts never establish a trusted score.
    function version(value) {
        const text = JSON.stringify(value);
        let a = 2166136261, b = 5381;
        for (let i = 0; i < text.length; i++) {
            a = Math.imul(a ^ text.charCodeAt(i), 16777619);
            b = Math.imul(b, 33) ^ text.charCodeAt(i);
        }
        return `v1-${text.length}-${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
    }

    function answersFor(questions, answers) {
        if (!plainObject(answers)) return null;
        const byId = new Map(questions.map(question => [question.id, question]));
        const result = Object.create(null);
        for (const [id, choice] of Object.entries(answers)) {
            const question = byId.get(id);
            if (!question || !Number.isInteger(choice) || choice < 0 || choice >= question.options.length) return null;
            result[id] = choice;
        }
        return result;
    }

    function validStart(value) {
        return Number.isSafeInteger(value) && value > 0 && value <= Date.now() + 60000;
    }

    function create(adapter) {
        let owner = null, ready = false, restoring = false, replaying = false, changingOwner = false, active = null;
        let ownerSession = null, suspended = false;
        let restoreTask = null, restoreAgain = false;
        const practiceAuth = adapter.auth;
        const uid = () => {
            try { return window.firebase?.auth().currentUser?.uid || 'guest'; }
            catch { return null; }
        };
        const id = () => window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
        const editor = id();
        const locks = window.navigator?.locks;
        const prefix = () => `edu_quiz_draft_v2:${encodeURIComponent(owner)}:${adapter.subject}:`;
        const keyFor = record => prefix() + [record.setId, record.version, record.attemptId].map(encodeURIComponent).join(':');
        const terminalKey = key => key.replace('edu_quiz_draft_v2:', 'edu_quiz_terminal_v2:');
        const currentOwner = () => ready && !changingOwner && (adapter.requireUid
            ? !!ownerSession && practiceAuth.session() === ownerSession : uid() === owner);
        const copy = data => JSON.parse(JSON.stringify(data));
        const receiptKey = () => `edu_quiz_receipt_v2:${encodeURIComponent(owner)}:${adapter.subject}`;
        const pointerKey = () => `edu_quiz_active_v2:${encodeURIComponent(owner)}:${adapter.subject}`;
        function writeReceipt(attempt, record) {
            // The shared per-tab slot belongs to the active attempt only.
            if (active !== attempt || !currentOwner() || record.owner !== owner) return false;
            try {
                const key = receiptKey();
                const text = JSON.stringify({key:attempt.key, record});
                sessionStorage.setItem(key, text);
                return sessionStorage.getItem(key) === text;
            } catch { return false; }
        }
        function remember(key) {
            try { sessionStorage.setItem(pointerKey(), key); } catch { /* An ambiguous tab cannot auto-resume later. */ }
        }
        function read(key) {
            const text = localStorage.getItem(key);
            return text === null ? null : JSON.parse(text);
        }
        function valid(record, key) {
            return plainObject(record) && record.schema === 2 && record.owner === owner
                && record.subject === adapter.subject && typeof record.setId === 'string'
                && typeof record.version === 'string' && typeof record.attemptId === 'string'
                && typeof record.editor === 'string' && validStart(record.updatedAt)
                && ['active', 'submitting', 'submitted', 'retired'].includes(record.status) && keyFor(record) === key
                && (!['active', 'submitting'].includes(record.status) || (plainObject(record.data)
                    && record.data.setId === record.setId && record.data.version === record.version));
        }
        function write(key, record) {
            const text = JSON.stringify(record);
            localStorage.setItem(key, text);
            return localStorage.getItem(key) === text;
        }
        function locked(attempt, action, permitted) {
            const session = ownerSession;
            const run = () => {
                if (attempt.record.owner !== owner || session !== ownerSession
                    || !(permitted ? permitted() : currentOwner())) return false;
                try { return action(); } catch { return false; }
            };
            if (attempt.localOnly) return Promise.resolve(run());
            if (!locks?.request) return Promise.resolve(false);
            return locks.request(attempt.key, run).catch(() => false);
        }
        function stored(attempt) {
            const completed = read(terminalKey(attempt.key));
            // A present but unverifiable terminal marker must also block resumption.
            if (completed !== null) return valid(completed, attempt.key) && completed.status !== 'active' ? completed : null;
            const record = read(attempt.key);
            return valid(record, attempt.key) ? record : null;
        }
        function terminal(attempt, status) {
            const record = attempt.localOnly ? attempt.record : stored(attempt);
            if (!record || (record.status === 'active' && record.editor !== editor)) return false;
            if (record.status !== 'active') return status === 'retired';
            const {data, ...metadata} = record;
            const completed = {...metadata, status, updatedAt:Date.now()};
            // Retiring an unfinished attempt must not erase another attempt.
            // Never depend on removeItem succeeding, and never erase another attempt.
            if (!attempt.localOnly) {
                if (!write(terminalKey(attempt.key), completed)) return false;
                try { localStorage.removeItem(attempt.key); } catch { /* Tombstone still blocks the leftover draft. */ }
            }
            attempt.record = completed;
            return true;
        }
        function start() {
            if (!currentOwner() || restoring) return Promise.resolve(false);
            const data = adapter.capture();
            if (!data) return Promise.resolve(false);
            const previous = active;
            const record = {schema:2, owner, subject:adapter.subject, setId:data.setId,
                version:data.version, attemptId:id(), editor, status:'active', updatedAt:Date.now(), data:copy(data)};
            const attempt = {record, key:keyFor(record), localOnly:!locks?.request, finishing:false};
            active = attempt;
            remember(attempt.key);
            if (previous && previous.record.setId === record.setId && previous.record.version === record.version) {
                void locked(previous, () => terminal(previous, 'retired'));
            }
            return locked(attempt, () => {
                if (attempt.localOnly) return true;
                // If storage was unavailable before any write, this unique new attempt
                // stays in this tab only; no persisted attempt is guessed or resumed.
                try { localStorage.getItem(attempt.key); }
                catch { attempt.localOnly = true; return true; }
                try { return write(attempt.key, record); }
                catch {
                    if (localStorage.getItem(attempt.key) === null) { attempt.localOnly = true; return true; }
                    return false;
                }
            });
        }
        function canEdit() {
            if (adapter.requireUid && !currentOwner()) return false;
            if (replaying) return true;
            if (!currentOwner() || !active || active.finishing) return false;
            try {
                const record = active.localOnly ? active.record : stored(active);
                return !!record && record.status === 'active' && record.editor === editor;
            } catch { return false; }
        }
        function save(forSignOut = false) {
            if (!currentOwner() || restoring || !active || active.finishing) return Promise.resolve(false);
            const data = adapter.capture();
            if (!data || data.setId !== active.record.setId || data.version !== active.record.version) return Promise.resolve(false);
            const attempt = active, snapshot = copy(data);
            return locked(attempt, () => {
                const record = attempt.localOnly ? attempt.record : stored(attempt);
                if (!record || record.status !== 'active' || record.editor !== editor) return false;
                const updated = {...record, data:snapshot, updatedAt:Date.now()};
                if (!attempt.localOnly && !write(attempt.key, updated)) return false;
                attempt.record = updated;
                return true;
            }, () => currentOwner() || (forSignOut && practiceAuth?.isSigningOut(attempt.record.owner)));
        }
        function canSubmit() {
            if (adapter.requireUid && !currentOwner()) return false;
            if (replaying) return true;
            if (!currentOwner() || !active || active.finishing || active.record.status !== 'active') return false;
            try {
                const record = active.localOnly ? active.record : stored(active);
                return record ? record.status === 'active' && record.editor === editor : active.record.editor === editor;
            } catch {
                // A retained editor may still view a grade, but cannot create shared results.
                return active.record.editor === editor;
            }
        }
        function submission(attempt, replay = false) {
            const session = ownerSession;
            const ownsSubmission = () => currentOwner() && session === ownerSession && attempt.record.owner === owner;
            const context = {replay, canPersist:!replay && !attempt.localOnly && attempt.durable === true};
            function checkpoint(update = {}) {
                if (replay) return;
                const previous = attempt.record;
                const completion = {...previous.completion, ...update};
                let record = {...previous, status:completion.phase === 'graded' ? 'submitted' : 'submitting',
                    revision:(previous.revision || 0) + 1, updatedAt:Date.now(), completion};
                if (!ownsSubmission()) {
                    attempt.record = record;
                    return;
                }
                const snapshot = attempt.snapshot || previous.data;
                if (completion.needsRecovery) record.data = snapshot; else delete record.data;
                let local = false;
                if (context.canPersist && ownsSubmission()) {
                    try { local = write(terminalKey(attempt.key), {...record, completion:{...completion, localSaved:true}}); }
                    catch { /* Keep the grade even when browser storage stops working. */ }
                }
                if (!local) {
                    context.canPersist = false;
                    record = {...record, data:snapshot, completion:{...completion, localSaved:false, needsRecovery:true, storageProblem:true}};
                } else record.completion.localSaved = true;
                // A per-tab receipt is recovery only. It never grants permission to resend cloud writes.
                if (ownsSubmission() && writeReceipt(attempt, {...record, completion:{...record.completion, localSaved:true}})) {
                    record.completion.localSaved = true;
                }
                attempt.record = record;
            }
            context.graded = result => {
                if (!replay) { checkpoint({phase:'graded', result:copy(result), needsRecovery:true}); return; }
                if (adapter.requireUid && !ownsSubmission()) return;
                const previous = attempt.record.completion;
                const completion = {...previous, phase:'graded', result:copy(result), needsRecovery:true,
                    localSaved:previous?.phase === 'graded' && previous.localSaved === true};
                attempt.record = {...attempt.record, status:'submitted', completion};
                // Read-only recovery may keep a per-tab receipt, never resend an attempt.
                if (ownsSubmission() && writeReceipt(attempt, {...attempt.record, completion:{...completion, localSaved:true}})) {
                    completion.localSaved = true;
                }
            };
            context.beginCloud = () => {
                if (replay || !context.canPersist || !ownsSubmission() || active !== attempt) return false;
                if (owner === 'guest') return true;
                checkpoint({cloud:'pending', needsRecovery:true});
                return context.canPersist;
            };
            context.cloud = outcome => checkpoint({cloud:outcome === 'saved' ? 'confirmed' : outcome === 'guest' ? 'not_applicable' : 'failed',
                needsRecovery:outcome !== 'saved' && outcome !== 'guest'});
            context.localResult = saved => checkpoint({history:saved ? 'confirmed' : 'failed', needsRecovery:!saved});
            context.previousOutcome = () => attempt.record.completion?.cloud === 'confirmed' ? 'saved'
                : attempt.record.completion?.cloud === 'not_applicable' ? 'guest'
                : attempt.record.completion?.cloud === 'pending' ? 'pending' : 'failed';
            context.finish = () => {
                if (replay) return;
                const state = attempt.record.completion;
                if (state?.phase === 'graded' && state.cloud === 'not_requested' && state.history === 'not_requested') {
                    checkpoint({needsRecovery:!!state.storageProblem});
                }
            };
            return context;
        }
        function finish(status, action) {
            if (adapter.requireUid && !currentOwner()) return Promise.resolve(false);
            if (replaying && status === 'submitted' && active) return Promise.resolve(action(submission(active, true)));
            if (!currentOwner() || !active || active.finishing) return Promise.resolve(false);
            const attempt = active;
            let completion;
            attempt.finishing = true;
            return locked(attempt, () => {
                const data = adapter.capture();
                if (active !== attempt || (!data && status === 'submitted')
                    || (data && (data.setId !== attempt.record.setId || data.version !== attempt.record.version))) return false;
                if (status === 'retired') {
                    let retired;
                    try { retired = terminal(attempt, status); }
                    catch { retired = attempt.record.editor === editor; }
                    if (!retired && attempt.record.completion?.phase !== 'graded') return false;
                    completion = Promise.resolve(action());
                    return true;
                }
                let verified = false;
                try {
                    const record = attempt.localOnly ? attempt.record : stored(attempt);
                    if (record && (record.status !== 'active' || record.editor !== editor)) return false;
                    if (!record && (attempt.record.status !== 'active' || attempt.record.editor !== editor)) return false;
                    verified = !!record && !attempt.localOnly;
                } catch {
                    if (attempt.record.status !== 'active' || attempt.record.editor !== editor) return false;
                }
                attempt.snapshot = copy(data);
                const receipt = {...attempt.record, status:'submitting', data:attempt.snapshot, updatedAt:Date.now(),
                    completion:{phase:'submitting', localSaved:false, cloud:'not_requested', history:'not_requested', needsRecovery:true}};
                attempt.record = receipt;
                attempt.durable = false;
                if (verified) {
                    try { attempt.durable = write(terminalKey(attempt.key), {...receipt, completion:{...receipt.completion, localSaved:true}}); }
                    catch { /* Grading is independent of persistence. */ }
                }
                if (attempt.durable) {
                    attempt.record.completion.localSaved = true;
                    try { localStorage.removeItem(attempt.key); } catch { /* Receipt blocks the leftover draft. */ }
                }
                const context = submission(attempt);
                // Preserve the full snapshot before grading or starting any cloud request.
                writeReceipt(attempt, attempt.record);
                completion = Promise.resolve(action(context))
                    .then(() => context.finish())
                    .catch(error => console.error('Quiz completion failed:', error));
                return true;
            }).then(result => {
                attempt.finishing = false;
                return result ? completion.then(() => true) : false;
            });
        }
        async function recover(preferred) {
            if (!preferred || !currentOwner()) return false;
            let record = null, backup = null;
            try { record = read(terminalKey(preferred)); } catch { /* Try this tab's receipt. */ }
            try {
                const saved = JSON.parse(sessionStorage.getItem(receiptKey()) || 'null');
                if (saved?.key === preferred && valid(saved.record, preferred)) backup = saved.record;
            } catch { /* Never guess a receipt from another account/attempt. */ }
            if (!valid(record, preferred)) record = null;
            if (backup && (!record || (backup.revision || 0) > (record.revision || 0)
                || (record.completion?.phase === 'submitting' && backup.completion?.phase === 'graded'))) record = backup;
            if (!record?.completion?.needsRecovery || !plainObject(record.data)
                || !['submitting', 'submitted'].includes(record.status)) return false;
            const attempt = {key:preferred, record, snapshot:record.data, localOnly:true, finishing:false};
            active = attempt;
            restoring = replaying = true;
            try {
                const result = adapter.restore(record.data, record.completion);
                if (result !== true) active = null;
                return result === true ? true : result === false ? 'blocked' : 'pending';
            }
            finally { restoring = replaying = false; }
        }
        function discard(key) {
            // Only malformed/obsolete local drafts. Valid terminal records are retained.
            try { localStorage.removeItem(key); } catch { /* Invalid data is never restored. */ }
        }
        async function restoreOnce() {
            if (!currentOwner() || restoring || adapter.capture()) return false;
            const session = ownerSession;
            let candidates;
            try {
                candidates = [];
                let preferred;
                try { preferred = sessionStorage.getItem(pointerKey()); } catch { /* A single local receipt can still be verified. */ }
                if (preferred && !preferred.startsWith(prefix())) return false;
                if (!preferred) {
                    const receiptPrefix = prefix().replace('edu_quiz_draft_v2:', 'edu_quiz_terminal_v2:');
                    const receipts = [];
                    try {
                        for (let i = 0; i < localStorage.length; i++) {
                            const key = localStorage.key(i);
                            if (!key?.startsWith(receiptPrefix)) continue;
                            const record = read(key), draftKey = key.replace('edu_quiz_terminal_v2:', 'edu_quiz_draft_v2:');
                            if (valid(record, draftKey) && record.completion?.needsRecovery && plainObject(record.data)) receipts.push(draftKey);
                        }
                    } catch { receipts.length = 0; /* Never guess when the remaining storage is unavailable. */ }
                    if (receipts.length === 1) preferred = receipts[0];
                }
                const recovered = await recover(preferred);
                if (recovered) return recovered === true;
                if (!currentOwner() || session !== ownerSession) return false;
                if (!locks?.request) return false;
                const keys = Array.from({length:localStorage.length}, (_, i) => localStorage.key(i));
                for (const key of keys) {
                    if (!key?.startsWith(prefix())) continue;
                    if (preferred && key !== preferred) continue;
                    let record;
                    try { record = read(key); } catch { discard(key); continue; }
                    if (!valid(record, key)) { discard(key); continue; }
                    if (record.status === 'active') candidates.push({key, record, localOnly:false, finishing:false});
                }
                if (!preferred && candidates.length !== 1) return false;
            } catch { return false; }
            candidates.sort((a, b) => b.record.updatedAt - a.record.updatedAt);
            for (const attempt of candidates) {
                if (!currentOwner() || session !== ownerSession) return false;
                const outcome = await locked(attempt, () => {
                    if (adapter.capture()) return false;
                    const record = stored(attempt);
                    if (!record || record.status !== 'active') return false;
                    const claimed = {...record, editor};
                    if (!write(attempt.key, claimed)) return false;
                    attempt.record = claimed;
                    active = attempt;
                    remember(attempt.key);
                    restoring = true;
                    try {
                        const result = adapter.restore(claimed.data);
                        if (result === false) { terminal(attempt, 'retired'); active = null; }
                        else if (result !== true) active = null; // Catalog not ready yet.
                        return result;
                    } finally { restoring = false; }
                });
                if (outcome === true) return true;
            }
            return false;
        }
        function restore() {
            if (restoreTask) { restoreAgain = true; return restoreTask; }
            restoreTask = restoreOnce().finally(() => {
                restoreTask = null;
                if (restoreAgain) { restoreAgain = false; void restore(); }
            });
            return restoreTask;
        }
        async function whenRestored() {
            await (restoreTask || restore());
            while (restoreTask) await restoreTask;
        }
        function onIdentity(user) {
            const nextOwner = user?.uid || 'guest';
            if (ready && nextOwner === owner) return;
            if (ready) {
                changingOwner = true;
                try { adapter.resetView(); } finally { changingOwner = false; }
                active = null;
            }
            owner = nextOwner;
            ready = true;
            if (adapter.capture()) void start(); else void restore();
        }
        function onPracticeIdentity(state) {
            if (state.status === 'signing-out') {
                suspended = true;
                if (ready) adapter.resetView();
                return;
            }
            const verified = practiceAuth.session();
            if (!suspended && verified === ownerSession) return;
            if (ready && !suspended) adapter.resetView();
            suspended = false;
            active = null;
            ownerSession = verified;
            owner = verified?.uid || null;
            ready = !!verified;
            if (ready) void restore();
        }
        window.addEventListener('pagehide', () => { void save(); });
        document.addEventListener('visibilitychange', () => { if (document.hidden) void save(); });
        if (adapter.requireUid) {
            if (practiceAuth) {
                practiceAuth.subscribe(onPracticeIdentity);
                queueMicrotask(() => onPracticeIdentity(practiceAuth.current()));
            }
        } else try {
            if (window.firebase?.apps?.length && window.firebase.auth) {
                window.firebase.auth().onAuthStateChanged(onIdentity, () => {});
            } else { queueMicrotask(() => onIdentity(null)); }
        } catch { /* Unknown authentication state: do not resume persisted work. */ }
        return { start, save, restore, whenRestored, canEdit, canSubmit, flushForSignOut: () => save(true),
            submissionState: () => active?.record.completion ? copy(active.record.completion) : null,
            submit: action => finish('submitted', action), restart: action => finish('retired', action) };
    }

    window.QuizDraft = { create, version, answersFor, validStart };
})();
