export const courses = Object.freeze([
    ['KTQT', 'Kinh tế quốc tế', '/KTQT-LuyenDe', 4],
    ['KTTC', 'Kế toán tài chính'],
    ['NMLH', 'Nhập môn luật học', '/NhapMonLuatHoc-LuyenDe', 3],
    ['NLKT', 'Nguyên lý kế toán', '/NguyenLyKeToan-LuyenDe', 2],
    ['VHDDTKD', 'Văn hóa và đạo đức trong kinh doanh quốc tế'],
    ['KTCTMLN', 'Kinh tế chính trị Mác–Lênin'],
    ['LTMQT', 'Luật thương mại quốc tế', '/LTMQT-LuyenDe', 5],
    ['TCCN', 'Tài chính cá nhân', '/TCCN-LuyenDe', 1],
    ['NLTTTC', 'Nguyên lý thị trường tài chính', '/NLTTTC-LuyenDe', 6],
    ['PTBV', 'Phát triển bền vững'],
    ['STKN', 'Sáng tạo khởi nghiệp'],
    ['TLUD', 'Tâm lý ứng dụng']
].map(([code, name, practiceUrl = null, practiceRank = 0], index) => Object.freeze({
    code, name, theoryUrl: `/${code}`, practiceUrl, theoryRank: index + 1, practiceRank
})));

export function defaultCourseEntries() {
    return Object.fromEntries(courses.map(({ code, theoryRank, practiceRank, practiceUrl }) => [code, {
        theoryVisible: true, practiceVisible: Boolean(practiceUrl), theoryRank, practiceRank
    }]));
}
