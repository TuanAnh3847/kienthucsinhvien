import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { courses } from '../course-catalog.js';

export function syncCourseRules(original, catalog) {
    const all = catalog.map(course => course.code), practice = catalog.filter(course => course.practiceUrl).map(course => course.code);
    if (!all.length || !practice.length || new Set(all).size !== all.length || all.some(code => !/^[A-Z][A-Z0-9]{1,19}$/.test(code))) {
        throw Error('Invalid or duplicate course code');
    }
    const rules = structuredClone(original);
    const entry = rules.rules.settings.courses.entries;
    const row = entry.$code;
    const event = rules.rules.learningActivity.$day.$uid.$kind.$slot;
    const pattern = codes => '/^(' + codes.join('|') + ')$/';
    const matches = (key, codes) => key + '.matches(' + pattern(codes) + ')';
    const priority = ' && newData.getPriority() === null';
    const unique = (codes, key) => codes.map(code =>
        "($code === '" + code + "' || newData.val() !== newData.parent().parent().child('" + code + '/' + key + "').val())").join(' && ');
    const rank = count => 'newData.val() % 1 === 0 && newData.val() >= 1 && newData.val() <= ' + count;
    entry['.validate'] = 'newData.hasChildren([' + all.map(code => "'" + code + "'").join(', ') + '])' + priority;
    row['.validate'] = matches('$code', all) + " && newData.hasChildren(['theoryVisible', 'practiceVisible', 'theoryRank', 'practiceRank'])" + priority;
    row.practiceVisible['.validate'] = 'newData.isBoolean() && (newData.val() === false || ' + matches('$code', practice) + ')' + priority;
    row.theoryRank['.validate'] = 'newData.isNumber() && ' + rank(all.length) + priority + ' && ' + unique(all, 'theoryRank');
    row.practiceRank['.validate'] = 'newData.isNumber()' + priority + ' && (' + matches('$code', practice) +
        ' ? (' + rank(practice.length) + ' && ' + unique(practice, 'practiceRank') + ') : newData.val() === 0)';
    event.course['.validate'] = '(newData.isString() && ' + matches('newData.val()', all) + ')' + priority;
    event.mode['.validate'] = "(newData.val() === 'theory' || (newData.val() === 'practice' && " +
        matches("newData.parent().child('course').val()", practice) + '))' + priority;
    return rules;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const file = new URL('../database.rules.json', import.meta.url);
    const original = JSON.parse(await readFile(file, 'utf8'));
    const generated = syncCourseRules(original, courses);
    if (process.argv[2] === '--write') await writeFile(file, JSON.stringify(generated, null, 2) + '\n');
    else if (JSON.stringify(original) !== JSON.stringify(generated)) {
        console.error('Course Rules differ from the catalog. Run with --write and review the diff.');
        process.exitCode = 1;
    }
}
