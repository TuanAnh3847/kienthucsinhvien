const AdminLoginChart = (() => {
    const dayMs = 86400000;
    const firstYear = 2000;
    const lastYear = 2099;
    const TODAY_TTL_MS = 60 * 1000;
    const PAST_DAY_TTL_MS = 10 * 60 * 1000;
    const MAX_CACHE_ENTRIES = 400;
    const MAX_CACHE_BYTES = 2 * 1024 * 1024;
    const vietnamDay = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'
    });
    const displayDay = new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', dateStyle: 'short' });
    const formatNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
    const svgNS = 'http://www.w3.org/2000/svg';

    function estimateBucketBytes(bucket) {
        if (!bucket || typeof bucket !== 'object') return 16;
        let bytes = 32;
        for (const [uid, entry] of Object.entries(bucket)) {
            bytes += 32 + uid.length * 2;
            if (entry && typeof entry === 'object') {
                if (entry.login) bytes += 64;
                if (entry.active) bytes += 48;
            }
        }
        return bytes;
    }

    function isPermissionDenied(error) {
        const code = String(error?.code || '').toUpperCase();
        const msg = String(error?.message || '').toLowerCase();
        return code === 'PERMISSION_DENIED' || msg.includes('permission_denied') || msg.includes('permission denied');
    }

    function countBucket(bucket) {
        let login = 0, active = 0;
        for (const entry of Object.values(bucket || {})) {
            if (entry?.login) login++;
            if (entry?.active) active++;
        }
        return { login: login || undefined, active: active || undefined };
    }

    function calendarDay(year, month, date) {
        const utc = new Date(Date.UTC(year, month - 1, date));
        if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== date) return null;
        return utc.getTime() / dayMs;
    }

    function dayForTimestamp(milliseconds) {
        const parts = Object.fromEntries(vietnamDay.formatToParts(milliseconds).map(({ type, value }) => [type, Number(value)]));
        return calendarDay(parts.year, parts.month, parts.day);
    }

    function parseHistoryDay(value) {
        if (typeof value === 'number') {
            // Numeric RTDB values are epoch milliseconds. Reject other units and implausible dates.
            if (!Number.isSafeInteger(value) || value < Date.UTC(firstYear, 0, 1) || value >= Date.UTC(lastYear + 1, 0, 1)) return null;
            return dayForTimestamp(value);
        }
        if (typeof value !== 'string') return null;
        const text = value.trim();
        const timeFirst = /^(\d{1,2}):(\d{2}):(\d{2})(?:\s*,\s*|\s+)(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
        const dateFirst = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s*,\s*|\s+)(\d{1,2}):(\d{2}):(\d{2})$/.exec(text);
        if (!timeFirst && !dateFirst) return null;
        const [hour, minute, second, date, month, year] = (timeFirst ? timeFirst.slice(1) : [...dateFirst.slice(4), ...dateFirst.slice(1, 4)]).map(Number);
        if (hour > 23 || minute > 59 || second > 59 || year < firstYear || year > lastYear) return null;
        return calendarDay(year, month, date);
    }

    function aggregate(users, today) {
        const usersByDay = new Map();
        for (const { uid, login_history: history } of users) {
            if (!uid || !history || typeof history !== 'object') continue;
            for (const value of Object.values(history)) {
                const day = parseHistoryDay(value);
                if (day === null || day > today) continue;
                if (!usersByDay.has(day)) usersByDay.set(day, new Set());
                usersByDay.get(day).add(uid);
            }
        }
        return new Map([...usersByDay].map(([day, uids]) => [day, uids.size]));
    }

    function svgElement(tag, attributes) {
        const node = document.createElementNS(svgNS, tag);
        for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
        return node;
    }

    function init(root, options) {
        const range = root.querySelector('[data-login-range]');
        const series = root.querySelector('[data-account-filter] select');
        const source = root.querySelector('[data-account-source]');
        const description = root.querySelector('[data-account-description]');
        const legacyDescription = description.textContent;
        const dates = root.querySelector('[data-login-dates]');
        const [from, to] = dates.querySelectorAll('input');
        const message = root.querySelector('[data-login-status]');
        const results = root.querySelector('[data-login-results]');
        const legacy = root.querySelector('[data-legacy-summary]');
        const cards = root.querySelector('[data-account-cards]');
        const legend = root.querySelector('[data-account-legend]');
        const plot = root.querySelector('[data-login-plot]');
        const svg = root.querySelector('svg');
        const tooltip = root.querySelector('[data-login-tooltip]');
        const [latest, average, peak] = root.querySelectorAll('dd');
        const custom = range.querySelector('[value="custom"]');
        const listeners = new AbortController();
        const { signal } = listeners;
        const maxCacheEntries = options?.maxEntries ?? MAX_CACHE_ENTRIES;
        const maxCacheBytes = options?.maxBytes ?? MAX_CACHE_BYTES;
        const todayTtlMs = options?.todayTtlMs ?? TODAY_TTL_MS;
        const pastDayTtlMs = options?.pastDayTtlMs ?? PAST_DAY_TTL_MS;
        let counts = new Map();
        let state = 'loading';
        let selectedDay;
        let shownDays = [];
        let activePoint;
        let halo;
        let plottedRange;
        let limits;
        let daily;
        const dailyCache = new Map();
        const inFlightDays = new Map();
        const failedDays = new Set();
        let cachedBytes = 0;
        let dailyEpoch = 0;
        let selection;
        let canAccess = () => true;

        function deleteCachedDay(day) {
            const existing = dailyCache.get(day);
            if (!existing) return;
            cachedBytes -= existing.bytes;
            dailyCache.delete(day);
        }

        function clearDailyState() {
            dailyEpoch++;
            selection = undefined;
            dailyCache.clear();
            inFlightDays.clear();
            failedDays.clear();
            cachedBytes = 0;
        }

        function getCachedDay(day, now) {
            const entry = dailyCache.get(day);
            if (!entry) return null;
            if (now >= entry.expiresAt) {
                deleteCachedDay(day);
                return null;
            }
            dailyCache.delete(day);
            dailyCache.set(day, entry);
            return entry;
        }

        function setCachedDay(day, summary, bytes, fetchedAt, todayAtFetch) {
            deleteCachedDay(day);
            if (bytes > maxCacheBytes) return;
            for (const [oldDay, oldEntry] of dailyCache) {
                if (fetchedAt >= oldEntry.expiresAt) deleteCachedDay(oldDay);
            }
            while (dailyCache.size > 0 && (dailyCache.size >= maxCacheEntries || cachedBytes + bytes > maxCacheBytes)) {
                deleteCachedDay(dailyCache.keys().next().value);
            }
            const ttl = day >= todayAtFetch ? todayTtlMs : pastDayTtlMs;
            dailyCache.set(day, { summary, expiresAt: fetchedAt + ttl, bytes });
            cachedBytes += bytes;
        }

        function revokeAccess() {
            clearDailyState();
            counts.clear();
            daily = undefined;
            canAccess = () => true;
            source.hidden = true;
            description.textContent = legacyDescription;
            source.textContent = '';
            series.value = 'both';
            series.parentElement.hidden = true;
            state = 'error';
            render(false);
        }

        function describe(day, count) {
            return `${displayDay.format(day * dayMs)} · ${count === undefined ? 'Chưa đủ dữ liệu' : `${formatNumber.format(count)} tài khoản`}`;
        }

        function selectDay(point) {
            if (!point || (selectedDay === point.day && !tooltip.hidden)) return;
            selectedDay = point.day;
            activePoint?.classList.remove('is-selected');
            activePoint = point.node;
            activePoint?.classList.add('is-selected');
            if (halo) {
                halo.style.display = point.node ? '' : 'none';
                halo.setAttribute('cx', point.x);
                halo.setAttribute('cy', point.y);
                halo.toggleAttribute('data-login-series', Boolean(point.node?.hasAttribute('data-login-series')));
            }
            if (daily) {
                const date = document.createElement('strong');
                date.textContent = displayDay.format(point.day * dayMs);
                tooltip.replaceChildren(date, `Đăng nhập: ${point.login ?? '—'} · Hoạt động: ${point.active ?? '—'}`);
            } else tooltip.textContent = describe(point.day, point.count);
            tooltip.hidden = false;
            const width = tooltip.offsetWidth;
            const height = tooltip.offsetHeight;
            const x = Math.max(8, Math.min(point.x - width / 2, plot.clientWidth - width - 8));
            const above = point.y - height - 12;
            const y = above >= 8 ? above : point.y + 12;
            tooltip.style.left = `${x}px`;
            tooltip.style.top = `${Math.min(y, plot.clientHeight - height - 8)}px`;
        }

        function metric(container, detail, value, detailFirst = true) {
            const note = document.createElement('span');
            note.textContent = detailFirst ? `${detail} ` : ` ${detail}`;
            const amount = document.createElement('strong');
            amount.textContent = value;
            container.replaceChildren(...(detailFirst ? [note, amount] : [amount, note]));
        }

        function showAccountCards(days, total) {
            for (const kind of ['active', 'login']) {
                const card = cards.querySelector(`[data-account-card="${kind}"]`);
                const items = days.filter(day => day[kind] !== undefined);
                const latest = items.at(-1);
                const peak = items.reduce((best, item) => !best || item[kind] >= best[kind] ? item : best, null);
                const set = (field, value) => { card.querySelector(`[data-account-${field}]`).textContent = value; };
                const date = point => displayDay.format(point.day * dayMs);
                set('value', latest ? formatNumber.format(latest[kind]) : '—');
                set('day', latest ? date(latest) : 'Chưa đủ dữ liệu');
                set('average', `TB quan sát ${items.length ? formatNumber.format(items.reduce((sum, item) => sum + item[kind], 0) / items.length) : '—'}`);
                set('peak', peak ? `Cao nhất ${formatNumber.format(peak[kind])} · ${date(peak)}` : 'Cao nhất —');
                set('coverage', `${items.length}/${total} ngày quan sát`);
                legend.querySelector(`[data-legend="${kind}"]`).hidden = series.value !== 'both' && series.value !== kind;
            }
        }

        function render(fetchMissing = true) {
            if (daily && !canAccess()) {
                revokeAccess();
                return;
            }
            const now = Date.now();
            if (fetchMissing) selection = undefined;
            const today = selection?.today ?? dayForTimestamp(now);
            const observed = [...counts.keys()].sort((a, b) => a - b);
            const hasCustom = observed.length >= 2 || Boolean(daily && today > daily.start);
            custom.disabled = !hasCustom;
            if (!hasCustom && range.value === 'custom') range.value = '7';
            dates.hidden = range.value !== 'custom';
            range.disabled = state !== 'ready';
            results.hidden = true;
            latest.textContent = average.textContent = peak.textContent = tooltip.textContent = '';
            tooltip.hidden = true;
            svg.replaceChildren();
            shownDays = [];
            activePoint = null;
            plottedRange = null;
            if (state !== 'ready') {
                message.textContent = state === 'error' ? 'Không tải được lịch sử đăng nhập.' : 'Đang tải lịch sử đăng nhập…';
                return;
            }

            let end = today;
            let start = today - Number(range.value) + 1;
            if (range.value === 'custom') {
                const first = Math.min(observed[0] ?? today, daily?.start ?? today);
                const last = daily ? today : observed.at(-1);
                const min = new Date(first * dayMs).toISOString().slice(0, 10);
                const max = new Date(last * dayMs).toISOString().slice(0, 10);
                for (const input of [from, to]) { input.min = min; input.max = max; }
                if (!from.value) from.value = new Date(Math.max(first, last - 29) * dayMs).toISOString().slice(0, 10);
                if (!to.value) to.value = max;
                start = from.valueAsNumber / dayMs;
                end = to.valueAsNumber / dayMs;
                if (!from.value || !to.value || !from.validity.valid || !to.validity.valid || end < start || end - start >= 366) {
                    message.textContent = 'Chọn khoảng hợp lệ trong phạm vi dữ liệu, tối đa 366 ngày.';
                    return;
                }
            }

            let hasLoading = false;
            let hasError = false;
            if (daily && end >= daily.start) {
                const first = Math.max(start, daily.start);
                if (fetchMissing) {
                    failedDays.clear();
                    // Pin only counts for this selection. Eviction and TTL affect the next selection.
                    selection = { first, end, today, days: new Map() };
                    const missingDays = [];
                    for (let day = first; day <= end; day++) {
                        const cached = getCachedDay(day, now);
                        if (cached) {
                            selection.days.set(day, cached.summary);
                            continue;
                        }
                        if (inFlightDays.has(day)) {
                            hasLoading = true;
                            continue;
                        }
                        missingDays.push(day);
                    }
                    if (missingDays.length) {
                        hasLoading = true;
                        const runs = [];
                        for (const day of missingDays) {
                            const lastRun = runs.at(-1);
                            if (lastRun && day === lastRun[1] + 1) lastRun[1] = day;
                            else runs.push([day, day]);
                        }
                        const epoch = dailyEpoch;
                        const { read } = daily;
                        for (const [runStart, runEnd] of runs) {
                            const req = { start: runStart, end: runEnd };
                            for (let d = runStart; d <= runEnd; d++) inFlightDays.set(d, req);
                            Promise.resolve().then(() => {
                                if (signal.aborted || epoch !== dailyEpoch || !canAccess()) return null;
                                return read(runStart * dayMs - 25200000, runEnd * dayMs - 25200000);
                            }).then(data => {
                                for (let d = runStart; d <= runEnd; d++) {
                                    if (inFlightDays.get(d) === req) inFlightDays.delete(d);
                                }
                                if (signal.aborted || epoch !== dailyEpoch) return;
                                if (!canAccess()) {
                                    revokeAccess();
                                    return;
                                }
                                const fetchedAt = Date.now();
                                const todayAtFetch = dayForTimestamp(fetchedAt);
                                for (let d = runStart; d <= runEnd; d++) {
                                    failedDays.delete(d);
                                    const bucket = data?.[d * dayMs - 25200000] ?? null;
                                    const summary = countBucket(bucket);
                                    if (selection && d >= selection.first && d <= selection.end) {
                                        selection.days.set(d, summary);
                                    }
                                    setCachedDay(d, summary, estimateBucketBytes(bucket), fetchedAt, todayAtFetch);
                                }
                                render(false);
                            }).catch(error => {
                                for (let d = runStart; d <= runEnd; d++) {
                                    if (inFlightDays.get(d) === req) inFlightDays.delete(d);
                                }
                                if (signal.aborted || epoch !== dailyEpoch) return;
                                if (isPermissionDenied(error) || !canAccess()) {
                                    revokeAccess();
                                    return;
                                }
                                for (let d = runStart; d <= runEnd; d++) failedDays.add(d);
                                render(false);
                            });
                        }
                    }
                } else {
                    for (let day = first; day <= end; day++) {
                        if (selection?.days.has(day)) continue;
                        if (inFlightDays.has(day)) hasLoading = true;
                        else if (failedDays.has(day)) hasError = true;
                    }
                }
            }
            if (daily) {
                const status = hasLoading ? ' · Đang tải dữ liệu mới' :
                    hasError ? ' · Không tải được dữ liệu mới' : '';
                source.textContent = `Trước ${displayDay.format(daily.start * dayMs)}: chỉ có lịch sử đăng nhập cũ. Từ mốc này: dữ liệu ghi nhận mới${status}.`;
            }
            const points = [];
            const days = [];
            for (let day = start; day <= end; day++) {
                const dailyCounts = selection?.days.get(day);
                const login = daily && day >= daily.start ? dailyCounts?.login : counts.get(day);
                const active = dailyCounts?.active;
                days.push({ day, login, active });
                const count = series.value === 'active' ? active : series.value === 'login' ? login : (login ?? active);
                if (count !== undefined) points.push({ day, count, login, active });
            }
            legacy.hidden = Boolean(daily);
            cards.hidden = legend.hidden = !daily;
            if (daily) showAccountCards(days, end - start + 1);
            if (!points.length) {
                message.textContent = daily ? 'Chưa đủ dữ liệu cho chỉ số đang xem.' : 'Chưa có dữ liệu đăng nhập được ghi nhận trong khoảng này.';
                results.hidden = !daily;
                legend.hidden = true;
                plot.hidden = true;
                return;
            }
            plot.hidden = false;
            const maxPoint = points.reduce((best, point) => point.count >= best.count ? point : best);
            const largest = Math.max(...points.map(point => Math.max(
                series.value === 'active' ? 0 : (point.login ?? 0),
                series.value === 'login' ? 0 : (point.active ?? 0))));
            const chartMax = Math.max(2, Math.ceil(largest / 2) * 2);
            const newest = points.at(-1);
            metric(latest, displayDay.format(newest.day * dayMs), `${formatNumber.format(newest.count)} tài khoản`);
            metric(average, `${points.length} ngày có dữ liệu`, `${formatNumber.format(points.reduce((sum, point) => sum + point.count, 0) / points.length)} tài khoản`, false);
            metric(peak, displayDay.format(maxPoint.day * dayMs), `${formatNumber.format(maxPoint.count)} tài khoản`);
            message.textContent = `${points.length}/${end - start + 1} ngày có dữ liệu quan sát.`;
            if (daily) message.textContent = '';
            results.hidden = false;
            plottedRange = { start, end, chartMax, points, days };
            selectedDay = newest.day;
            drawPlot();
        }

        function drawPlot() {
            const width = plot.clientWidth;
            const height = plot.clientHeight;
            if (!plottedRange || !width || !height) return;
            const { start, end, chartMax, points } = plottedRange;
            const focusDay = document.activeElement?.dataset.loginDay;
            limits = { left: Math.max(38, formatNumber.format(chartMax).length * 8 + 12), right: width - 37, top: 54, bottom: height - 40 };
            const { left, right, top, bottom } = limits;
            svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
            svg.replaceChildren();
            tooltip.hidden = true;
            const xFor = day => start === end ? (left + right) / 2 : left + (day - start) / (end - start) * (right - left);
            const yFor = count => bottom - count / chartMax * (bottom - top);

            for (const count of [0, chartMax / 2, chartMax]) {
                const y = yFor(count);
                const tick = svgElement('text', { x: left - 8, y: y + 5, 'text-anchor': 'end' });
                tick.textContent = formatNumber.format(count);
                svg.append(svgElement('line', { x1: left, y1: y, x2: right, y2: y }), tick);
            }
            for (const day of new Set([start, Math.floor((start + end) / 2), end])) {
                const tick = svgElement('text', { x: xFor(day), y: bottom + 26, 'text-anchor': 'middle' });
                tick.textContent = displayDay.format(day * dayMs);
                svg.append(tick);
            }

            for (const kind of ['login', 'active']) {
                if ((kind === 'active' && !daily) || (series.value !== 'both' && series.value !== kind)) continue;
                const visible = points.filter(point => point[kind] !== undefined);
                const path = visible.map(({ day, [kind]: count }, index) => {
                    const contiguous = visible[index - 1]?.day === day - 1 && !(kind === 'login' && day === daily?.start);
                    return `${contiguous ? 'L' : 'M'}${xFor(day)},${yFor(count)}`;
                }).join(' ');
                const line = svgElement('path', { d: path });
                if (kind === 'login' && daily) line.setAttribute('data-login-series', '');
                if (kind === 'active') line.setAttribute('data-active-series', '');
                svg.append(line);
                if (kind === 'active' && series.value === 'both') {
                    for (const point of visible) {
                        if (point.login === undefined) continue;
                        svg.append(svgElement('ellipse', { cx: xFor(point.day), cy: yFor(point.active),
                            rx: 5, ry: 5, fill: 'white', 'data-active-series': '', 'aria-hidden': true }));
                    }
                }
            }
            halo = svgElement('ellipse', { rx: 11, ry: 11, 'data-login-halo': '', 'aria-hidden': true });
            svg.append(halo);
            shownDays = Array.from({ length: end - start + 1 }, (_, index) => {
                const day = start + index;
                const reading = plottedRange.days?.[index];
                return { ...reading, day, x: xFor(day), y: top };
            });
            for (const { day, count, login, active } of points) {
                const node = svgElement('circle', {
                    cx: xFor(day), cy: yFor(count), r: 5, tabindex: 0,
                    'aria-label': describe(day, count), 'data-login-day': day
                });
                if (daily && series.value !== 'active' && login !== undefined) node.setAttribute('data-login-series', '');
                if (daily) node.setAttribute('aria-label', `${displayDay.format(day * dayMs)} · Đăng nhập: ${login ?? 'chưa đủ dữ liệu'} · Hoạt động: ${active ?? 'chưa đủ dữ liệu'}`);
                Object.assign(shownDays[day - start], { node, count, login, active, y: yFor(count) });
                svg.append(node);
            }
            selectDay(shownDays[selectedDay - start]);
            if (focusDay !== undefined) shownDays[Number(focusDay) - start]?.node?.focus({ preventScroll: true });
        }

        function pickPointer(event) {
            if (!shownDays.length) return;
            const matrix = svg.getScreenCTM();
            if (!matrix) return;
            const { x } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
            const ratio = Math.max(0, Math.min(1, (x - limits.left) / (limits.right - limits.left)));
            selectDay(shownDays[Math.round(ratio * (shownDays.length - 1))]);
        }

        svg.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') pickPointer(event); }, { signal });
        svg.addEventListener('click', event => { if (event.detail) pickPointer(event); }, { signal });
        svg.addEventListener('focusin', event => {
            const point = shownDays.find(day => day.node === event.target);
            if (point) selectDay(point);
        }, { signal });
        range.addEventListener('change', () => render(true), { signal });
        series.addEventListener('change', () => render(true), { signal });
        for (const input of [from, to]) input.addEventListener('change', () => render(true), { signal });
        const plotObserver = new ResizeObserver(drawPlot);
        plotObserver.observe(plot);
        render(false);

        return {
            enableDaily(startDay, read, accessCheck) {
                if (signal.aborted) return;
                clearDailyState();
                canAccess = typeof accessCheck === 'function' ? accessCheck : () => true;
                if (!canAccess()) {
                    revokeAccess();
                    return;
                }
                daily = { start: Math.floor((startDay + 25200000) / dayMs), read };
                source.hidden = false;
                description.textContent = 'Tài khoản duy nhất theo ngày Việt Nam. Độ phủ được hiển thị riêng cho từng chỉ số.';
                series.parentElement.hidden = false;
                render(true);
            },
            update(users, nextState) {
                if (signal.aborted) return;
                state = nextState;
                counts = aggregate(users, dayForTimestamp(Date.now()));
                render(true);
            },
            stop() {
                listeners.abort();
                plotObserver.disconnect();
                counts.clear();
                clearDailyState();
                daily = undefined;
                canAccess = () => true;
                source.hidden = true;
                description.textContent = legacyDescription;
                source.textContent = '';
                series.value = 'both';
                series.parentElement.hidden = true;
                state = 'loading';
                range.value = '7';
                from.value = to.value = '';
                render(false);
            }
        };
    }

    return { init };
})();
