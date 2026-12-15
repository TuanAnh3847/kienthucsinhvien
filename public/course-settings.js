import { courses, defaultCourseEntries } from './course-catalog.js';

export const courseSettingsPath = 'settings/courses';
const practiceCount = courses.filter(course => course.practiceUrl).length;
let publicSettings;

export function validCourseSettings(value) {
    if (!value || Object.keys(value).length !== 3 || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
        !Number.isSafeInteger(value.updatedAt) || value.updatedAt < 1 ||
        !value.entries || Object.keys(value.entries).length !== courses.length) return false;

    const theoryRanks = new Set();
    const practiceRanks = new Set();
    return courses.every(({ code, practiceUrl }) => {
        const entry = value.entries[code];
        if (!entry || Object.keys(entry).length !== 4 || typeof entry.theoryVisible !== 'boolean' ||
            typeof entry.practiceVisible !== 'boolean' || !Number.isInteger(entry.theoryRank) ||
            entry.theoryRank < 1 || entry.theoryRank > courses.length || theoryRanks.has(entry.theoryRank)) return false;
        theoryRanks.add(entry.theoryRank);

        if (!practiceUrl) return entry.practiceVisible === false && entry.practiceRank === 0;
        if (!Number.isInteger(entry.practiceRank) || entry.practiceRank < 1 ||
            entry.practiceRank > practiceCount || practiceRanks.has(entry.practiceRank)) return false;
        practiceRanks.add(entry.practiceRank);
        return true;
    });
}

export async function readCourseSettings(ref) {
    let timer;
    try {
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Course settings timed out')), 4000);
        });
        const snapshot = await Promise.race([ref.get(), timeout]);
        const value = snapshot.val();
        if (value === null) return { revision: 0, entries: defaultCourseEntries() };
        if (!validCourseSettings(value)) throw new Error('Invalid course settings');
        return value;
    } finally {
        clearTimeout(timer);
    }
}

export function loadPublicCourseEntries() {
    publicSettings ??= Promise.resolve().then(async () => {
        const ref = window.firebase.database().ref(courseSettingsPath);
        return (await readCourseSettings(ref)).entries;
    }).catch(() => defaultCourseEntries());
    return publicSettings;
}

export async function applyHomeCourseSettings() {
    const entries = await loadPublicCourseEntries();
    for (const [container, rank, visible] of [
        ['theoryCourseList', 'theoryRank', 'theoryVisible'],
        ['practiceCourseList', 'practiceRank', 'practiceVisible']
    ]) {
        const grid = document.getElementById(container);
        if (!grid) continue;
        const cards = [...grid.querySelectorAll(':scope > [data-course-code]')];
        if (cards.some(card => !entries[card.dataset.courseCode])) continue;
        const sorted = cards.slice().sort((a, b) => entries[a.dataset.courseCode][rank] - entries[b.dataset.courseCode][rank]);
        for (const card of sorted) card.hidden = !entries[card.dataset.courseCode][visible];
        if (sorted.some((card, index) => card !== cards[index])) {
            const focused = grid.contains(document.activeElement) ? document.activeElement : null;
            const tail = cards.at(-1).nextElementSibling;
            for (const card of sorted) grid.insertBefore(card, tail);
            if (focused && !focused.closest('[hidden]')) focused.focus({ preventScroll: true });
        }
    }
}
