import { courses } from './course-catalog.js';
import { isDailyMetricsDemo, vietnamDayStart } from './daily-account-metrics.js';
import { learningKinds, slotsPerKind } from './learning-tracker.js';

const dayMs = 86400000;
const TODAY_TTL_MS = 60 * 1000;
const PAST_DAY_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;
const MAX_CACHE_BYTES = 4 * 1024 * 1024;
const MAX_A3_CONCURRENCY = 2;
const EMPTY_DAY_SLICE = Object.freeze([]);
const courseNames = new Map(courses.map(course => [course.code, course.name]));
// Titles from the local course pages, keyed by the tab IDs recorded by the tracker.
const contentTitles = {
    KTQT: {
        ch1: "Chương 1: Classical Theories of International Trade",
        ch2: "Chương 2: Modern / Standard Theory of International Trade",
        ch3: "Chương 3: International Trade Policy — Tariffs",
        ch4: "Chương 4: Non-Tariff Trade Barriers and the New Protectionism",
        ch5: "Chương 5: International Mobility of Resources",
        ch6: "Chương 6: International Economic Integration",
        review: "Global Review: International Economics",
    },
    KTTC: {
        ch1: "Chương 1: Accounting for Main Business Transactions in Enterprises",
        ch2: "Chương 2: Accounting for Investments",
        ch3: "Chương 3: Accounting for Receivables and Payables / Payments",
        ch4: "Chương 4: Other Activities and Determination of Business Results",
        ch5: "Chương 5: Equity",
        ch6: "Chương 6: Financial Statements",
        review: "Ôn tập toàn môn / Whole-course Review",
    },
    NMLH: {
        ch1: "Chương 1: Những Vấn Đề Cơ Bản Về Nhà Nước",
        ch2: "Chương 2: Tổ Chức Liên Chính Phủ (IGOs)",
        ch3: "Chương 3: Những Vấn Đề Chung Về Pháp Luật",
        ch4: "Chương 4: Quy Phạm Pháp Luật (Legal Norms)",
        ch5: "Chương 5: Quan Hệ Pháp Luật",
        ch6: "Chương 6: Vi Phạm Pháp Luật & Trách Nhiệm Pháp Lý",
        ch7: "Chương 7: Hệ Thống Pháp Luật Việt Nam",
    },
    NLKT: {
        ch1: "Chương 1: Introduction to Accounting",
        ch2: "Chương 2: Financial Statements",
        ch3: "Chương 3: Accounts and Double Entries",
        ch4: "Chương 4: Measurement Method",
        ch5: "Chương 5: Accounting Documents, Accounting Books and Physical Counts",
        ch6: "Chương 6: Recording Business Transactions in a Manufacturer",
        coa: "Chart of Accounts Lookup",
        review: "Review: Formula, Rules & Compact Review",
    },
    VHDDTKD: {
        ch1: "Chương 1: Culture and Cross-Cultural Management",
        ch2: "Chương 2: Cultural Differences in International Business",
        ch3: "Chương 3: Organizational Culture & Diversity",
        ch4: "Chương 4: Motivation Across Cultures",
        ch5: "Chương 5: Ethics, Corporate Social Responsibility, and Sustainability",
        review: "Global Review",
    },
    KTCTMLN: {
        ch1: "Chương 1: Đối tượng, Phương pháp và Chức năng",
        ch2: "Chương 2: Hàng hóa, Thị trường và Các chủ thể",
        ch3: "Chương 3: Giá Trị Thặng Dư",
        ch4: "Chương 4: Cạnh Tranh & Độc Quyền",
        ch5: "Chương 5: KTTT Định Hướng XHCN",
        ch6: "Chương 6: CNH, HĐH & Hội Nhập",
    },
    LTMQT: {
        ch1: "Chương 1: Overview of International Trade Law & Global Trade Regime",
        ch2: "Chương 2: Non-Discrimination — Most-Favoured-Nation Treatment (MFN)",
        ch3: "Chương 3: Non-Discrimination — National Treatment (NT)",
        ch4: "Chương 4: Trade in Goods",
        ch5: "Chương 5: WTO Dispute Settlement Mechanism",
    },
    TCCN: {
        ch1: "Chương 1: Overview of Personal Finance",
        ch2: "Chương 2: Career Planning",
        ch3: "Chương 3: Financial Instruments and Banking Services",
        ch4: "Chương 4: Personal Financial Statement and Spending Action Plan",
        ch5: "Chương 5: Personal Financial Protection Plan",
        ch6: "Chương 6: Personal Loan and Repayment",
        review: "Course Review Toolkit",
    },
    NLTTTC: {
        ch1: "Chương 1: An Overview of Money and Finance",
        ch2: "Chương 2: Overview of Financial Markets",
        ch3: "Chương 3: Asymmetric Information and the Roles of Financial Intermediaries",
        ch4: "Chương 4: Theory of Asset Demand",
        ch5: "Chương 5: Interest Rate",
        ch6: "Chương 6: The Basics of Exchange Rates",
        review: "Theory Review",
    },
    PTBV: {
        ch1: "Chương 1: Overview of Sustainable Development",
        ch2: "Chương 2: Challenges and Opportunities for Sustainable Development",
        ch3: "Chương 3: Stakeholders and Actions for Sustainable Development",
        ch4: "Chương 4: International Cooperation in Sustainable Development",
        ch5: "Chương 5: Nghiên cứu một số vấn đề về phát triển bền vững ở Việt Nam",
        review: "Review: Global Review",
    },
    STKN: {
        ch1: "Chương 1: Creativity Skills",
        ch2: "Chương 2: Brainstorm",
        ch3: "Chương 3: Critical Thinking",
        ch4: "Chương 4: Design Thinking",
        ch5: "Chương 5: Creative in Persuading",
        ch6: "Chương 6: Entrepreneurship & Recognizing Entrepreneurial Opportunities",
        ch7: "Chương 7: The Entrepreneurial Mindset",
        review: "Review: Global Theory Map",
    },
    TLUD: {
        ch1: "Chương 1: Introduction to Psychology",
        ch2: "Chương 2: Feeling and Perception",
        ch3: "Chương 3: Memory and Thinking",
        ch4: "Chương 4: Emotion, Stress and Motivation",
        ch5: "Chương 5: Development Psychology",
        ch6: "Chương 6: Personality",
        ch7: "Chương 7: Supplement — Operant Conditioning Framework",
        review: "Review: Course Review",
    },
};
const commonTitles = new Map([
    ['index', 'Trang tổng quan'], ['overview', 'Trang tổng quan'], ['review', 'Ôn tập'],
    ['quick20', 'Luyện nhanh 20 câu'], ['weak20', 'Luyện câu còn yếu'], ['mistakes', 'Câu làm sai']
]);

function contentLabel({ course, mode, content }) {
    const chapter = /^(?:ch|chapter)[-_]?(\d+)$/i.exec(content);
    if (mode === 'theory') {
        const key = chapter ? `ch${Number(chapter[1])}` : content;
        const titles = contentTitles[course];
        if (titles && Object.hasOwn(titles, key)) return titles[key];
        if (chapter) return `Chương ${Number(chapter[1])}`;
    }
    const set = /^set[-_]?(\d+)$/i.exec(content);
    if (mode === 'practice' && set) return `Đề ${Number(set[1])}`;
    return commonTitles.get(content) || (mode === 'practice' ? 'Bộ đề luyện tập' : 'Nội dung học');
}
const date = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short' });
const axisDate = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' });
const dateTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const titles = { page: 'Mở trang', chapter: 'Mở chương', start: 'Bắt đầu', finish: 'Hoàn thành', time: 'Hoạt động' };
const duration = seconds => `${number.format(seconds / 60)} phút`;

let globalRunning = 0;
const globalQueue = [];
const panelOwners = new WeakMap();

function scheduleA3Query(job) {
    globalQueue.push(job);
    drainA3Queue();
}

function pruneA3Queue(predicate) {
    for (let i = globalQueue.length - 1; i >= 0; i--) {
        const job = globalQueue[i];
        if (!predicate(job)) continue;
        globalQueue.splice(i, 1);
        job.cancel();
    }
}

function drainA3Queue() {
    while (globalRunning < MAX_A3_CONCURRENCY && globalQueue.length) {
        const job = globalQueue.shift();
        if (!job.shouldRun()) {
            job.cancel();
            continue;
        }
        globalRunning++;
        Promise.resolve().then(job.run).then(job.resolve, job.reject).finally(() => {
            globalRunning--;
            drainA3Queue();
        });
    }
}

function isPermissionDenied(error) {
    const code = String(error?.code || '').toUpperCase();
    const msg = String(error?.message || '').toLowerCase();
    return code === 'PERMISSION_DENIED' || msg.includes('permission_denied') || msg.includes('permission denied');
}

function estimateEntriesBytes(uid, entries) {
    let bytes = 48 + uid.length * 2;
    for (const row of entries) {
        bytes += 96 + (typeof row.content === 'string' ? row.content.length * 2 : 0) +
            (typeof row.course === 'string' ? row.course.length * 2 : 0);
    }
    return bytes;
}

function buildFullDayEntry(day, records, fetchedAt, todayAtFetch, seq, todayTtlMs, pastDayTtlMs) {
    const byUid = new Map();
    const entries = [];
    let capped = false;
    let bytes = 64;
    for (const [uid, groups] of Object.entries(records || {})) {
        const uidEntries = [];
        let uidCapped = false;
        for (const kind of learningKinds) {
            const slots = Object.values(groups?.[kind] || {});
            if (slots.length >= slotsPerKind) {
                uidCapped = true;
                capped = true;
            }
            for (const row of slots) {
                if (row && row.kind === kind) {
                    const entry = { ...row, uid, day };
                    uidEntries.push(entry);
                    entries.push(entry);
                }
            }
        }
        bytes += estimateEntriesBytes(uid, uidEntries);
        byUid.set(uid, { entries: uidEntries, capped: uidCapped });
    }
    const ttl = day >= todayAtFetch ? todayTtlMs : pastDayTtlMs;
    return { kind: 'full', day, byUid, entries, capped, fetchedAt, expiresAt: fetchedAt + ttl, seq, bytes };
}

function buildUidDayEntry(day, uid, groups, fetchedAt, todayAtFetch, seq, todayTtlMs, pastDayTtlMs) {
    const { entries, capped } = flattenLearningDay(day, groups ? { [uid]: groups } : null);
    const bytes = estimateEntriesBytes(uid, entries);
    const ttl = day >= todayAtFetch ? todayTtlMs : pastDayTtlMs;
    return { kind: 'uid', day, uid, entries, capped, fetchedAt, expiresAt: fetchedAt + ttl, seq, bytes };
}

function element(tag, text = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
}

export function flattenLearningDay(day, records) {
    const entries = [];
    let capped = false;
    for (const [uid, groups] of Object.entries(records || {})) {
        for (const kind of learningKinds) {
            const slots = Object.values(groups?.[kind] || {});
            if (slots.length >= slotsPerKind) capped = true;
            for (const row of slots) if (row && row.kind === kind) entries.push({ ...row, uid, day });
        }
    }
    return { entries, capped };
}

export function summarizeLearning(entries) {
    const uids = new Set();
    let opens = 0, seconds = 0, started = 0, finished = 0;
    for (const entry of entries) {
        uids.add(entry.uid);
        if (entry.kind === 'page' || entry.kind === 'chapter') opens++;
        if (entry.kind === 'time') seconds += entry.seconds;
        if (entry.kind === 'start') started++;
        if (entry.kind === 'finish') finished++;
    }
    return { students: uids.size, opens, seconds, started, finished };
}

function trend(days) {
    const figure = element('figure');
    figure.dataset.learningChart = '';
    const legend = element('div', 'Tài khoản có hoạt động');
    legend.dataset.learningLegend = '';
    const note = element('figcaption', 'Chọn một cột để xem ngày và số tài khoản.');
    note.dataset.learningChartNote = '';
    note.setAttribute('aria-live', 'polite');
    const chart = element('div');
    chart.dataset.learningPlot = '';
    chart.setAttribute('role', 'group');
    chart.setAttribute('aria-label', 'Số tài khoản học tập theo ngày; ngày thiếu dữ liệu không có cột');
    const counts = days.map(day => new Set(day.entries.map(row => row.uid)).size);
    const max = Math.max(1, ...counts);
    for (const value of new Set([0, Math.floor(max / 2), max])) {
        const line = element('div');
        line.dataset.learningGridline = '';
        line.style.bottom = `${value / max * 100}%`;
        line.append(element('span', number.format(value)));
        chart.append(line);
    }
    const bars = element('div');
    bars.dataset.learningBars = '';
    bars.style.gridTemplateColumns = `repeat(${days.length}, minmax(0, 1fr))`;
    counts.forEach((count, index) => {
        if (!count) return;
        const label = `${date.format(days[index].day)} · ${number.format(count)} tài khoản`;
        const bar = element('button');
        bar.type = 'button';
        bar.dataset.learningBar = '';
        bar.style.gridColumn = String(index + 1);
        bar.style.height = `${count / max * 100}%`;
        bar.setAttribute('aria-label', label);
        const show = () => { note.textContent = label; };
        for (const event of ['pointerenter', 'focus', 'click']) bar.addEventListener(event, show);
        bars.append(bar);
    });
    chart.append(bars);
    const labels = element('div');
    labels.dataset.learningDates = '';
    const last = days.length - 1;
    for (const index of new Set([0, Math.floor(last / 2), last])) {
        const label = element('span', axisDate.format(days[index].day));
        const center = (index + 0.5) / days.length * 100;
        label.style.left = `clamp(17px, ${center}%, calc(100% - 17px))`;
        labels.append(label);
    }
    figure.append(legend, chart, labels, note);
    return figure;
}

export function initAdminLearning(root, database, allowed, getUsers, options) {
    const field = name => root.querySelector(`[data-learning-${name}]`);
    const range = field('range'), status = field('status'), results = field('results');
    const retry = field('retry');
    const course = field('course').querySelector('select');
    const student = field('student').querySelector('select');
    const search = field('search').querySelector('input');
    const from = field('from').querySelector('input'), to = field('to').querySelector('input');
    const tabs = [...field('tabs').querySelectorAll('button')];
    const controller = new AbortController();
    const signal = controller.signal;
    const maxCacheEntries = options?.maxEntries ?? MAX_CACHE_ENTRIES;
    const maxCacheBytes = options?.maxBytes ?? MAX_CACHE_BYTES;
    const todayTtlMs = options?.todayTtlMs ?? TODAY_TTL_MS;
    const pastDayTtlMs = options?.pastDayTtlMs ?? PAST_DAY_TTL_MS;
    const cache = new Map(), pending = new Map();
    const instanceToken = {};
    panelOwners.set(root, instanceToken);
    let view = 'overview', version = 0, enabled = false, cachedBytes = 0, fetchSeq = 0;
    let retryAction;
    const ownsPanel = () => panelOwners.get(root) === instanceToken;
    const currentSession = () => !signal.aborted && ownsPanel();
    const active = () => currentSession() && allowed();
    if (!course.options.length) {
        for (const item of courses) course.add(new Option(item.name, item.code));
    }
    const todayString = () => new Date(vietnamDayStart(Date.now()) + dayMs).toISOString().slice(0, 10);

    function setStatus(message, state, action) {
        status.textContent = message;
        status.dataset.state = state;
        retryAction = action;
        if (!action && document.activeElement === retry) status.focus();
        retry.hidden = !action;
    }

    function deleteCacheKey(key) {
        const existing = cache.get(key);
        if (!existing) return;
        cachedBytes -= existing.bytes;
        cache.delete(key);
    }

    function getFreshCache(key, now) {
        const entry = cache.get(key);
        if (!entry) return null;
        if (now >= entry.expiresAt) {
            deleteCacheKey(key);
            return null;
        }
        cache.delete(key);
        cache.set(key, entry);
        return entry;
    }

    function setCacheEntry(key, entry) {
        deleteCacheKey(key);
        if (entry.bytes > maxCacheBytes) return;
        const now = entry.fetchedAt;
        for (const [oldKey, oldEntry] of cache) {
            if (now >= oldEntry.expiresAt) deleteCacheKey(oldKey);
        }
        while (cache.size > 0 && (cache.size >= maxCacheEntries || cachedBytes + entry.bytes > maxCacheBytes)) {
            deleteCacheKey(cache.keys().next().value);
        }
        cache.set(key, entry);
        cachedBytes += entry.bytes;
    }

    function sliceFullEntry(fullEntry, uid) {
        if (!uid) return { day: fullEntry.day, entries: fullEntry.entries, capped: fullEntry.capped };
        const hit = fullEntry.byUid.get(uid);
        return { day: fullEntry.day, entries: hit ? hit.entries : EMPTY_DAY_SLICE, capped: Boolean(hit?.capped) };
    }

    function resolveFromCache(day, uid, now) {
        const full = getFreshCache(`F:${day}`, now);
        if (!uid) return full ? sliceFullEntry(full, '') : null;
        const single = getFreshCache(`U:${day}:${uid}`, now);
        if (full && single) {
            // Order by observed completion, since these snapshots carry no server revision.
            const useFull = full.fetchedAt > single.fetchedAt ||
                (full.fetchedAt === single.fetchedAt && full.seq >= single.seq);
            return useFull ? sliceFullEntry(full, uid) : { day, entries: single.entries, capped: single.capped };
        }
        if (full) return sliceFullEntry(full, uid);
        if (single) return { day, entries: single.entries, capped: single.capped };
        return null;
    }

    function invalidateSession(denied = true) {
        if (signal.aborted) return;
        version++;
        controller.abort();
        enabled = false;
        pruneA3Queue(job => job.owner === instanceToken);
        pending.clear();
        cache.clear();
        cachedBytes = 0;
        if (!ownsPanel()) return;
        results.replaceChildren();
        student.replaceChildren();
        setStatus(denied ? 'Không có quyền truy cập thống kê học tập.' :
            'Thu thập thống kê học tập chưa bật.', denied ? 'denied' : 'idle');
    }

    function refreshUsers() {
        if (!active()) return;
        const key = student.value;
        const term = search.value.trim().toLocaleLowerCase('vi-VN');
        student.replaceChildren(new Option('Chọn sinh viên', ''));
        for (const user of getUsers()) {
            const label = [user.name, user.email].filter(Boolean).join(' · ') || user.uid;
            if (user.uid && label.toLocaleLowerCase('vi-VN').includes(term)) student.add(new Option(label, user.uid));
        }
        if ([...student.options].some(option => option.value === key)) student.value = key;
    }

    function getDay(day, uid, interested) {
        if (!active()) {
            if (currentSession()) invalidateSession();
            return Promise.reject(new Error('Unauthorized'));
        }
        const cached = resolveFromCache(day, uid, Date.now());
        if (cached) return Promise.resolve(cached);

        if (uid) {
            const fullPending = pending.get(`F:${day}`);
            if (fullPending?.started) {
                fullPending.listeners.push(interested);
                return fullPending.promise.then(entry => sliceFullEntry(entry, uid));
            }
        }

        const key = uid ? `U:${day}:${uid}` : `F:${day}`;
        const existing = pending.get(key);
        if (existing) {
            existing.listeners.push(interested);
            return existing.promise.then(entry => (uid ? { day, entries: entry.entries, capped: entry.capped } : sliceFullEntry(entry, '')));
        }

        const listeners = [interested];
        const entryRef = { promise: null, listeners, started: false };
        let resolvePromise, rejectPromise;
        const promise = new Promise((resolve, reject) => {
            resolvePromise = resolve;
            rejectPromise = reject;
        });
        entryRef.promise = promise;
        pending.set(key, entryRef);

        scheduleA3Query({
            owner: instanceToken,
            shouldRun: () => active() && listeners.some(check => check()),
            cancel: () => {
                if (pending.get(key) === entryRef) pending.delete(key);
                rejectPromise(new Error('Filter changed'));
            },
            resolve: value => {
                if (pending.get(key) === entryRef) pending.delete(key);
                resolvePromise(value);
            },
            reject: error => {
                if (pending.get(key) === entryRef) pending.delete(key);
                if (currentSession() && (isPermissionDenied(error) || !allowed())) invalidateSession();
                rejectPromise(error);
            },
            run: async () => {
                entryRef.started = true;
                if (!active()) {
                    const error = new Error('Unauthorized');
                    error.code = 'PERMISSION_DENIED';
                    throw error;
                }
                const ref = uid ? database.ref(`learningActivity/${day}/${uid}`) :
                    database.ref('learningActivity').orderByKey().startAt(String(day)).endAt(String(day));
                const snapshot = await ref.once('value');
                if (!active()) {
                    const error = new Error('Unauthorized');
                    error.code = 'PERMISSION_DENIED';
                    throw error;
                }
                const raw = snapshot.val();
                const fetchedAt = Date.now();
                const todayAtFetch = vietnamDayStart(fetchedAt);
                const seq = ++fetchSeq;
                const cacheEntry = uid
                    ? buildUidDayEntry(day, uid, raw, fetchedAt, todayAtFetch, seq, todayTtlMs, pastDayTtlMs)
                    : buildFullDayEntry(day, raw?.[day], fetchedAt, todayAtFetch, seq, todayTtlMs, pastDayTtlMs);
                setCacheEntry(key, cacheEntry);
                return cacheEntry;
            }
        });

        return promise.then(entry => (uid ? { day, entries: entry.entries, capped: entry.capped } : sliceFullEntry(entry, '')));
    }

    function renderRows(days, selectedView, selectedCourse) {
        const all = days.flatMap(day => day.entries);
        const rows = selectedView === 'course' ? all.filter(row => row.course === selectedCourse) : all;
        if (!rows.length) {
            setStatus('Chưa có dữ liệu được ghi nhận cho lựa chọn này.', 'empty');
            return;
        }
        const observed = new Set(rows.map(row => row.day)).size;
        setStatus(`${observed}/${days.length} ngày có dữ liệu quan sát.` +
            (days.some(day => day.capped) ? ' Có dữ liệu chạm giới hạn slot, số lượt có thể thiếu.' : ''), 'ready');
        const summary = summarizeLearning(rows);
        const dl = element('dl');
        dl.dataset.learningMetrics = '';
        for (const [label, value] of [
            ['Sinh viên có hoạt động', summary.students], ['Lượt mở nội dung', summary.opens],
            ['Thời gian ước tính', duration(summary.seconds)], ['Bài luyện bắt đầu', summary.started],
            ['Bài luyện hoàn thành', summary.finished]
        ]) {
            const card = element('div');
            card.append(element('dt', label), element('dd', value === 0 ? '—' : String(value)));
            dl.append(card);
        }
        results.append(dl);
        if (selectedView === 'overview') {
            const ranked = courses.map(item => ({ item, ...summarizeLearning(rows.filter(row => row.course === item.code)) }))
                .filter(item => item.opens > 0).sort((a, b) => b.opens - a.opens || a.item.name.localeCompare(b.item.name, 'vi'));
            const list = element('ol');
            ranked.forEach(({ item, opens, seconds }) => list.append(element('li', `${item.name} · ${opens || '—'} lượt mở · ${seconds ? duration(seconds) : '—'}`)));
            results.append(element('h3', 'Xu hướng hoạt động theo ngày'), trend(days), element('h3', 'Xếp hạng môn theo lượt mở'),
                ranked.length ? list : element('p', 'Chưa ghi nhận lượt mở môn học trong khoảng này.'));
        }
        if (selectedView === 'course') {
            const content = [...new Set(rows.filter(row => row.kind === 'chapter').map(contentLabel))];
            results.append(element('h3', 'Chương và bài đã mở'), element('p', content.join(' · ') || 'Chưa có chương được ghi nhận.'));
            for (const mode of ['theory', 'practice']) {
                if (mode === 'practice' && !courses.find(item => item.code === selectedCourse)?.practiceUrl) continue;
                const counts = summarizeLearning(rows.filter(row => row.mode === mode));
                results.append(element('p', `${mode === 'theory' ? 'Lý thuyết' : 'Luyện đề'} · ${counts.opens || '—'} lượt mở · ${counts.students || '—'} sinh viên`));
            }
        }
        const timeline = element('ul');
        rows.slice().sort((a, b) => b.at - a.at).slice(0, selectedView === 'student' ? 50 : 12).forEach(row => {
            const content = contentLabel(row);
            const detail = row.kind === 'time' ? `${content} · ${duration(row.seconds)}` : content;
            timeline.append(element('li', `${dateTime.format(row.at)} · ${courseNames.get(row.course) || row.course} · ${titles[row.kind]} · ${detail}`));
        });
        results.append(element('h3', selectedView === 'student' ? 'Dòng thời gian học tập' : 'Hoạt động gần đây'), timeline);
    }

    function updateFilters() {
        const custom = range.value === 'custom';
        field('from').hidden = field('to').hidden = !custom;
        field('course').hidden = view !== 'course';
        field('search').hidden = field('student').hidden = view !== 'student';
        tabs.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === view)));
        return custom;
    }

    async function render() {
        if (!currentSession()) return;
        if (!allowed()) {
            invalidateSession();
            return;
        }
        const request = ++version;
        results.replaceChildren();
        const custom = updateFilters();
        if (!enabled) return;
        const uid = view === 'student' ? student.value : '';
        if (view === 'student' && !uid) {
            pruneA3Queue(job => job.owner === instanceToken && !job.shouldRun());
            setStatus('Chọn sinh viên để xem lịch sử học tập.', 'idle');
            return;
        }
        const today = vietnamDayStart(Date.now());
        from.max = to.max = todayString();
        if (custom && !from.value && !to.value) from.value = to.value = from.max;
        const first = custom ? from.valueAsNumber - 25200000 : today - (Number(range.value) - 1) * dayMs;
        const last = custom ? to.valueAsNumber - 25200000 : today;
        if (!Number.isFinite(first) || !Number.isFinite(last) || first > last || last > today || last - first >= 30 * dayMs) {
            pruneA3Queue(job => job.owner === instanceToken && !job.shouldRun());
            setStatus('Chọn khoảng hợp lệ tối đa 30 ngày.', 'idle');
            return;
        }
        setStatus('Đang tải dữ liệu học tập…', 'loading');
        let failed = false;
        const current = () => active() && version === request && !failed;
        pruneA3Queue(job => job.owner === instanceToken && !job.shouldRun());
        const selectedView = view, selectedCourse = course.value;
        try {
            const days = await Promise.all(Array.from({ length: (last - first) / dayMs + 1 }, (_, index) =>
                getDay(first + index * dayMs, uid, current)));
            if (current()) renderRows(days, selectedView, selectedCourse);
        } catch (error) {
            if (!currentSession()) return;
            failed = true;
            pruneA3Queue(job => job.owner === instanceToken && !job.shouldRun());
            if (isPermissionDenied(error) || !allowed()) invalidateSession();
            else if (active() && version === request) setStatus('Không tải được dữ liệu học tập.', 'error', render);
        }
    }

    for (const tab of tabs) tab.addEventListener('click', () => {
        view = tab.dataset.view;
        if (view === 'student') refreshUsers();
        void render();
    }, { signal });
    for (const input of [range, course, student, from, to]) input.addEventListener('change', () => void render(), { signal });
    search.addEventListener('input', () => { refreshUsers(); void render(); }, { signal });
    retry.addEventListener('click', () => {
        if (active() && retryAction) void retryAction();
    }, { signal });

    async function loadConfig() {
        if (!active()) return;
        setStatus('Đang tải cấu hình thống kê học tập…', 'loading');
        try {
            const snapshot = await database.ref('settings/learningTracking').once('value');
            if (!active()) {
                if (currentSession()) invalidateSession();
                return;
            }
            enabled = snapshot.val()?.enabled === true;
            if (enabled) void render();
            else setStatus('Thu thập thống kê học tập chưa bật.', 'idle');
        } catch (error) {
            if (!currentSession()) return;
            if (isPermissionDenied(error) || !allowed()) invalidateSession();
            else setStatus('Không tải được cấu hình thống kê.', 'error', loadConfig);
        }
    }
    setStatus('Thu thập thống kê học tập chưa bật.', 'idle');
    if (isDailyMetricsDemo(database.app?.options)) void loadConfig();
    return {
        refreshUsers,
        stop() {
            invalidateSession(false);
            if (!ownsPanel()) return;
            search.value = from.value = to.value = '';
            range.value = '1';
            view = 'overview';
            updateFilters();
            panelOwners.delete(root);
        }
    };
}
