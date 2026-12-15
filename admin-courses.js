import { courses, defaultCourseEntries } from './course-catalog.js';
import { courseSettingsPath, readCourseSettings, validCourseSettings } from './course-settings.js';

const practiceCount = courses.filter(course => course.practiceUrl).length;
const entriesEqual = (a, b) => courses.every(({ code }) =>
    Object.keys(a[code]).every(key => a[code][key] === b[code][key]));
const searchKey = text => text.toLocaleLowerCase('vi-VN').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

function element(tag, text, attributes = {}) {
    const node = document.createElement(tag);
    node.textContent = text;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
}

export function initAdminCourses(root, database, serverTimestamp, canManage) {
    const ref = database.ref(courseSettingsPath);
    const form = root.querySelector('form');
    const [search, filter] = form.querySelectorAll('[data-course-filter]');
    const list = form.querySelector('[data-course-list]');
    const status = root.querySelector('[data-course-status]');
    const saveButton = form.querySelector('[type=submit]');
    const cancelButton = form.querySelector('[data-course-cancel]');
    const defaultsButton = form.querySelector('[data-course-defaults]');
    const reloadButton = root.querySelector('[data-course-reload]');
    const listeners = new AbortController();
    const { signal } = listeners;
    const active = () => !signal.aborted && canManage();
    let revision = 0;
    let baseline = defaultCourseEntries();
    let draft = defaultCourseEntries();
    let busy = false;
    let loaded = false;
    let conflict = false;

    function showStatus(message, state = 'ready') {
        status.textContent = message;
        status.dataset.state = state;
        status.classList.toggle('is-error', state === 'error');
    }

    function buttons() {
        const dirty = !entriesEqual(draft, baseline);
        saveButton.disabled = busy || !loaded || !dirty || conflict;
        cancelButton.disabled = busy || !loaded || !dirty;
        defaultsButton.disabled = busy || !loaded || conflict;
        reloadButton.hidden = busy || (loaded && !conflict);
    }

    function makeControls(course, kind) {
        const { code, name } = course;
        const practice = kind === 'practice';
        const title = practice ? 'Luyện đề' : 'Lý thuyết';
        const cell = element('div', '', { role: 'cell' });
        const controls = element('div', '', { class: 'admin-course-controls' });
        cell.append(element('span', title, { 'data-course-mobile-label': '', 'aria-hidden': 'true' }), controls);
        if (practice && !course.practiceUrl) {
            controls.append(element('span', 'Chưa có bộ đề', { class: 'admin-course-unavailable' }));
            return cell;
        }
        const toggle = element('input', '', { type: 'checkbox', role: 'switch', 'data-field': `${kind}Visible`, 'aria-label': `Hiển thị ${title.toLowerCase()} · ${name}` });
        toggle.checked = draft[code][`${kind}Visible`];
        toggle.disabled = busy || !loaded;
        const label = element('label', '', { class: 'admin-course-switch' });
        label.append(toggle, element('span', '', { class: 'admin-course-switch-track', 'aria-hidden': 'true' }),
            element('span', toggle.checked ? 'Hiện' : 'Ẩn', { 'aria-hidden': 'true' }));
        controls.append(label);
        const ranks = element('select', '', { 'data-field': `${kind}Rank`, 'aria-label': `Thứ tự ${title.toLowerCase()} · ${name}` });
        const maximum = practice ? practiceCount : courses.length;
        for (let rank = 1; rank <= maximum; rank++) ranks.append(element('option', String(rank), { value: rank }));
        ranks.value = draft[code][`${kind}Rank`];
        ranks.disabled = busy || !loaded;
        const order = element('label', 'Thứ tự');
        order.append(ranks);
        controls.append(order);
        return cell;
    }

    function render() {
        const term = searchKey(search.value.trim());
        const show = {
            all: () => true,
            'theory-on': entry => entry.theoryVisible,
            'theory-off': entry => !entry.theoryVisible,
            'practice-on': entry => entry.practiceVisible,
            'practice-off': (entry, course) => course.practiceUrl && !entry.practiceVisible,
            'no-practice': (_, course) => !course.practiceUrl
        }[filter.value];
        const matches = courses.filter(course => searchKey(`${course.name} ${course.code}`).includes(term) && show(draft[course.code], course))
            .sort((a, b) => draft[a.code].theoryRank - draft[b.code].theoryRank);
        const focused = document.activeElement;
        const focusCode = focused.closest('[data-course-row]')?.dataset.courseRow;
        const focusField = focused.dataset.field;
        list.replaceChildren();
        for (const course of matches) {
            const row = element('div', '', { role: 'row', 'data-course-row': course.code });
            const heading = element('div', '', { role: 'rowheader' });
            heading.append(element('strong', course.name), element('small', course.code));
            row.append(heading, makeControls(course, 'theory'), makeControls(course, 'practice'));
            list.append(row);
        }
        if (!matches.length) {
            const row = element('div', '', { role: 'row' });
            row.append(element('div', 'Không có môn phù hợp.', { role: 'cell', 'aria-colspan': 3, 'data-course-empty': '' }));
            list.append(row);
        }
        buttons();
        if (focusCode && focusField) {
            const replacement = list.querySelector(`[data-course-row="${focusCode}"] [data-field="${focusField}"]`);
            (replacement && !replacement.disabled ? replacement : search).focus({ preventScroll: true });
        }
    }

    async function load() {
        if (!active() || busy) return;
        busy = true;
        showStatus('Đang tải cấu hình môn học…', 'loading');
        render();
        try {
            const current = await readCourseSettings(ref);
            if (!active()) return;
            revision = current.revision;
            baseline = current.entries;
            draft = structuredClone(baseline);
            loaded = true;
            conflict = false;
            showStatus(revision ? 'Đã tải cấu hình môn học.' : 'Đang sử dụng danh mục mặc định.');
        } catch {
            if (active()) showStatus('Không tải được cấu hình hợp lệ. Hãy thử tải lại.', 'error');
        } finally {
            if (active()) { busy = false; render(); }
        }
    }

    async function save(event) {
        event.preventDefault();
        if (!active() || saveButton.disabled || busy) return;
        const next = { revision: revision + 1, updatedAt: serverTimestamp, entries: structuredClone(draft) };
        if (!validCourseSettings({ ...next, updatedAt: 1 })) {
            showStatus('Cấu hình thiếu dữ liệu hoặc có thứ tự không hợp lệ.', 'error');
            return;
        }
        busy = true;
        showStatus('Đang lưu cấu hình…', 'saving');
        render();
        try {
            // Rules compare revision atomically against the version already stored on the server.
            await ref.set(next);
            if (!active()) return;
            revision = next.revision;
            baseline = next.entries;
            showStatus('Đã lưu cấu hình môn học.', 'saved');
        } catch {
            if (!active()) return;
            try {
                conflict = (await readCourseSettings(ref)).revision !== revision;
            } catch {
                // Keep the draft when the server version cannot be checked.
            }
            if (!active()) return;
            showStatus(conflict ? 'Cấu hình đã được cập nhật ở nơi khác. Hãy tải bản mới trước khi lưu.' : 'Chưa lưu được cấu hình. Bản nháp vẫn được giữ lại.', 'error');
        } finally {
            if (active()) { busy = false; render(); }
        }
    }

    list.addEventListener('change', event => {
        if (!active() || busy || !loaded) return;
        const input = event.target;
        const code = input.closest('[data-course-row]')?.dataset.courseRow;
        const field = input.dataset.field;
        if (!code || !field) return;
        if (input.type === 'checkbox') {
            draft[code][field] = input.checked;
        } else {
            const targetRank = Number(input.value);
            const oldRank = draft[code][field];
            for (const [otherCode, entry] of Object.entries(draft)) {
                if (otherCode === code) continue;
                if (oldRank < entry[field] && entry[field] <= targetRank) entry[field]--;
                if (targetRank <= entry[field] && entry[field] < oldRank) entry[field]++;
            }
            draft[code][field] = targetRank;
        }
        if (!conflict) {
            if (entriesEqual(draft, baseline)) showStatus('Không có thay đổi chưa lưu.');
            else showStatus('Có thay đổi chưa lưu.', 'dirty');
        }
        render();
    }, { signal });
    search.addEventListener('input', render, { signal });
    filter.addEventListener('change', render, { signal });
    form.addEventListener('submit', save, { signal });
    cancelButton.addEventListener('click', () => {
        draft = structuredClone(baseline);
        if (!conflict) showStatus('Đã hủy thay đổi chưa lưu.');
        render();
    }, { signal });
    defaultsButton.addEventListener('click', () => {
        if (!window.confirm('Khôi phục thứ tự và hiển thị mặc định vào bản nháp?')) return;
        draft = defaultCourseEntries();
        if (entriesEqual(draft, baseline)) showStatus('Danh mục đã ở cấu hình mặc định.');
        else showStatus('Đã nạp mặc định. Bấm Lưu cấu hình để áp dụng.', 'dirty');
        render();
    }, { signal });
    reloadButton.addEventListener('click', () => {
        if (!entriesEqual(draft, baseline) && !window.confirm('Tải cấu hình mới và bỏ thay đổi chưa lưu?')) return;
        void load();
    }, { signal });

    void load();
    return () => {
        listeners.abort();
        form.reset();
        list.replaceChildren();
        showStatus('Đang tải cấu hình môn học…', 'loading');
        reloadButton.hidden = true;
        saveButton.disabled = cancelButton.disabled = defaultsButton.disabled = true;
    };
}
