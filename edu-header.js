/*
 * Edu Connect subject header platform.
 *
 * Load contract:
 *   1. Define window.EDU_PAGE_CONFIG.
 *   2. Load this file with defer.
 *   3. Load auth.js with defer after this file.
 *
 * The component owns header rendering and configured subject-tab state only.
 * Firebase authentication state remains owned by auth.js.
 */
(function initializeEduHeader() {
    'use strict';

    const config = window.EDU_PAGE_CONFIG;
    const mount = document.getElementById('edu-header');

    function fail(message) {
        console.error(`[EduHeader] ${message}`);
    }

    if (!mount) {
        fail('Missing #edu-header mount element.');
        return;
    }
    if (!config || typeof config !== 'object') {
        fail('window.EDU_PAGE_CONFIG must be defined before edu-header.js loads.');
        return;
    }

    const subject = String(config.subject || '').trim();
    const shortName = String(config.shortName || subject).trim();
    const icon = String(config.icon || '📚').trim();
    const route = String(config.route || window.location.pathname).trim();
    const chapters = Array.isArray(config.chapters)
        ? config.chapters.map(chapter => ({
            id: String(chapter?.id || '').trim(),
            shortLabel: String(chapter?.shortLabel || '').trim(),
            mobileLabel: String(chapter?.mobileLabel || chapter?.shortLabel || '').trim()
        }))
        : [];
    const chapterIds = chapters.map(chapter => chapter.id);
    const defaultTab = String(config.defaultTab || chapterIds[0] || '').trim();

    if (!subject || !shortName || !route) {
        fail('subject, shortName, and route must be non-empty strings.');
        return;
    }
    if (!chapters.length || chapters.some(chapter => !chapter.id || !chapter.shortLabel || !chapter.mobileLabel)) {
        fail('chapters must contain id, shortLabel, and mobileLabel.');
        return;
    }
    if (new Set(chapterIds).size !== chapterIds.length) {
        fail('Chapter IDs must be unique.');
        return;
    }
    if (!chapterIds.includes(defaultTab)) {
        fail('defaultTab must match a configured chapter ID.');
        return;
    }

    function element(tagName, className, text) {
        const node = document.createElement(tagName);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    const nav = element('nav', 'edu-subject-header glass-panel border-b border-stone-200 shadow-sm');
    nav.dataset.route = route;
    const container = element('div', 'relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8');
    const headerRow = element('div', 'site-header-row flex justify-between items-center h-16');

    const homeLink = element('a', 'edu-header-brand flex items-center gap-1 sm:gap-1.5 hover:opacity-80 transition-opacity group min-w-0');
    homeLink.href = '/';
    homeLink.setAttribute('aria-label', 'Về trang chủ Edu Connect');
    const logo = element('img', 'h-8 w-8 sm:h-10 sm:w-10 object-contain rounded-full shadow-sm border border-stone-200 group-hover:scale-105 transition-transform shrink-0');
    logo.src = '/android-chrome-192x192.png';
    logo.alt = 'Edu Connect';
    const brandCopy = element('div', 'edu-header-brand-copy flex flex-col justify-center min-w-0');
    brandCopy.appendChild(element('span', 'edu-header-name font-extrabold tracking-tight leading-none', 'EDU CONNECT'));
    const subjectLine = element('span', 'edu-header-subject text-[10px] sm:text-xs text-teal-700 font-bold uppercase tracking-wider mt-1');
    subjectLine.title = subject;
    subjectLine.appendChild(element('span', 'edu-header-subject-icon', icon));
    subjectLine.appendChild(document.createTextNode(` ${shortName}`));
    brandCopy.appendChild(subjectLine);
    homeLink.append(logo, brandCopy);

    const controls = element('div', 'edu-header-controls flex items-center shrink-0');
    const onlineBadge = element('div', 'flex px-2 sm:px-3 py-1 bg-green-50 text-green-600 rounded-full text-xs sm:text-sm font-bold border border-green-200 items-center mr-2 sm:mr-4');
    onlineBadge.setAttribute('aria-label', 'Số người đang học trực tuyến');
    onlineBadge.appendChild(element('span', 'w-1.5 h-1.5 sm:w-2 sm:h-2 bg-green-500 rounded-full mr-1.5 sm:mr-2 animate-pulse'));
    const onlineCount = element('span', 'mr-1', '...');
    onlineCount.id = 'online-count';
    onlineBadge.appendChild(onlineCount);
    onlineBadge.appendChild(element('span', 'hidden sm:inline', 'online'));

    const authArea = element('div', 'border-l border-stone-300 pl-3 sm:pl-4');
    const loginButton = element('button', 'hidden text-sm font-bold text-teal-700 bg-teal-50 hover:bg-teal-100 px-3 py-1.5 rounded-lg border border-teal-200 transition-colors', 'Đăng nhập');
    loginButton.id = 'nav-login-btn';
    loginButton.type = 'button';
    loginButton.hidden = true;
    loginButton.addEventListener('click', () => {
        if (typeof window.requestLogin === 'function') window.requestLogin();
        else if (typeof window.loginGoogleReal === 'function') window.loginGoogleReal();
    });

    const profileWrapper = element('div');
    profileWrapper.hidden = true;
    profileWrapper.id = 'nav-account-wrapper';

    const profile = element('button', 'flex items-center gap-2 cursor-pointer group bg-white px-3 py-1.5 rounded-full border border-stone-200 shadow-sm hover:border-teal-300 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600');
    profile.id = 'nav-user-profile';
    profile.type = 'button';
    profile.setAttribute('aria-expanded', 'false');
    profile.setAttribute('aria-controls', 'nav-account-menu');
    profile.setAttribute('aria-label', 'Tài khoản');

    const avatar = element('img', 'w-8 h-8 rounded-full shadow-sm border border-teal-200 object-cover shrink-0');
    avatar.id = 'user-avatar';
    avatar.src = '/android-chrome-192x192.png';
    avatar.alt = 'Avatar';
    const userName = element('span', 'text-sm font-bold text-slate-800 hidden sm:block whitespace-nowrap', 'Sinh Viên');
    userName.id = 'user-name';
    const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevron.setAttribute('class', 'w-3.5 h-3.5 text-stone-400 hidden sm:block');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.setAttribute('fill', 'none');
    chevron.setAttribute('viewBox', '0 0 24 24');
    chevron.setAttribute('stroke', 'currentColor');
    chevron.setAttribute('stroke-width', '2.5');
    const chevronPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    chevronPath.setAttribute('stroke-linecap', 'round');
    chevronPath.setAttribute('stroke-linejoin', 'round');
    chevronPath.setAttribute('d', 'M19 9l-7 7-7-7');
    chevron.appendChild(chevronPath);
    profile.append(avatar, userName, chevron);

    const accountMenu = element('div', 'absolute top-full right-4 sm:right-6 lg:right-8 mt-2 w-[180px] bg-white border border-stone-200 rounded-xl shadow-lg py-1 z-50');
    accountMenu.id = 'nav-account-menu';
    accountMenu.hidden = true;

    const menuNameRow = element('div', 'px-4 py-2.5 border-b border-stone-100');
    const menuName = element('span', 'block text-sm font-semibold text-slate-800 truncate', 'Sinh Viên');
    menuName.id = 'nav-menu-name';
    menuNameRow.appendChild(menuName);

    const logoutBtn = element('button', 'w-full text-left px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 rounded-b-xl', 'Đăng xuất');
    logoutBtn.id = 'nav-logout-btn';
    logoutBtn.type = 'button';
    accountMenu.append(menuNameRow, logoutBtn);

    profileWrapper.append(profile, accountMenu);
    authArea.append(loginButton, profileWrapper);
    controls.append(onlineBadge, authArea);
    headerRow.append(homeLink, controls);

    const desktopNav = element('div', 'chapter-nav');
    desktopNav.id = 'nav-menu';
    desktopNav.setAttribute('role', 'navigation');
    desktopNav.setAttribute('aria-label', `Điều hướng chương: ${subject}`);

    chapters.forEach(chapter => {
        const button = element('button', 'nav-btn px-3 py-2 text-xs 2xl:text-sm font-medium text-stone-500 transition-colors hover:text-teal-600', chapter.shortLabel);
        button.type = 'button';
        button.dataset.eduTab = chapter.id;
        button.setAttribute('aria-controls', chapter.id);
        button.addEventListener('click', () => switchTab(chapter.id));
        desktopNav.appendChild(button);

        button.title = chapter.mobileLabel;
    });
    const chapterNavigation = element('div', 'edu-chapter-navigation');
    const previousArrow = element('button', 'edu-chapter-arrow', '‹');
    const nextArrow = element('button', 'edu-chapter-arrow', '›');
    previousArrow.type = nextArrow.type = 'button';
    previousArrow.setAttribute('aria-label', 'Cuộn tới các chương trước');
    nextArrow.setAttribute('aria-label', 'Cuộn tới các chương sau');
    previousArrow.setAttribute('aria-controls', 'nav-menu');
    nextArrow.setAttribute('aria-controls', 'nav-menu');
    function syncArrows() {
        previousArrow.disabled = desktopNav.scrollLeft <= 1;
        nextArrow.disabled = desktopNav.scrollLeft + desktopNav.clientWidth >= desktopNav.scrollWidth - 1;
    }
    function scrollChapters(direction) {
        desktopNav.scrollBy({left:direction * desktopNav.clientWidth * .75, behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    }
    previousArrow.addEventListener('click', () => scrollChapters(-1));
    nextArrow.addEventListener('click', () => scrollChapters(1));
    desktopNav.addEventListener('scroll', syncArrows, {passive:true});
    chapterNavigation.append(previousArrow, desktopNav, nextArrow);
    const pickerRow = element('div', 'edu-theory-picker');
    const pickerLabel = element('label', 'edu-visually-hidden', 'Chọn chương');
    const picker = element('select', 'edu-chapter-picker');
    picker.id = 'edu-chapter-picker';
    pickerLabel.htmlFor = picker.id;
    chapters.forEach(chapter => {
        const option = element('option', '', chapter.mobileLabel);
        option.value = chapter.id;
        picker.appendChild(option);
    });
    picker.addEventListener('change', () => switchTab(picker.value));
    pickerRow.append(pickerLabel, picker);
    container.append(headerRow, chapterNavigation, pickerRow);
    nav.appendChild(container);
    mount.replaceChildren(nav);
    mount.dataset.eduRoute = route;

    // The sticky mount moves up by exactly the brand-row height. This keeps
    // document geometry stable while the chapter strip settles at the top.
    let scrollFrame = 0;
    function syncScrollState() {
        scrollFrame = 0;
        const compact = window.scrollY >= headerRow.offsetHeight;
        mount.classList.toggle('edu-header-compact', compact);
        headerRow.inert = compact;
    }
    window.addEventListener('scroll', () => {
        if (!scrollFrame) scrollFrame = requestAnimationFrame(syncScrollState);
    }, { passive: true });
    syncScrollState();
    window.addEventListener('resize', () => {
        if (activeTab) revealActiveTab();
        syncArrows();
    });
    document.fonts?.ready.then(syncArrows);
    requestAnimationFrame(syncArrows);

    let activeTab = null;
    function revealActiveTab() {
        const selectedButton = desktopNav.querySelector(`[data-edu-tab="${CSS.escape(activeTab)}"]`);
        if (!selectedButton) return;
        const stripRect = desktopNav.getBoundingClientRect();
        const buttonRect = selectedButton.getBoundingClientRect();
        if (buttonRect.left < stripRect.left || buttonRect.right > stripRect.right) {
            desktopNav.scrollTo({
                left: desktopNav.scrollLeft + buttonRect.left - stripRect.left - (stripRect.width - buttonRect.width) / 2,
                behavior: 'instant'
            });
        }
    }
    function switchTab(tabId, options = {}) {
        if (!chapterIds.includes(tabId)) return false;
        const target = document.getElementById(tabId);
        if (!target) return false;

        chapters.forEach(chapter => {
            const section = document.getElementById(chapter.id);
            if (!section) return;
            const isActive = chapter.id === tabId;
            section.classList.remove('animate-fade-in');
            section.classList.toggle('hidden', !isActive);
            section.classList.toggle('block', isActive);
        });
        if (options.animate !== false) {
            // Removing the class above and forcing layout lets repeated selections
            // restart the CSS animation instead of reusing its completed state.
            void target.offsetWidth;
            target.classList.add('animate-fade-in');
        }
        desktopNav.querySelectorAll('[data-edu-tab]').forEach(button => {
            const isActive = button.dataset.eduTab === tabId;
            button.classList.toggle('tab-active', isActive);
            button.classList.toggle('text-stone-500', !isActive);
            if (isActive) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        });
        activeTab = tabId;
        picker.value = tabId;
        revealActiveTab();
        syncArrows();

        if (options.scroll !== false) {
            const offset = Math.max(0, nav.getBoundingClientRect().bottom) + 24;
            const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - offset);
            const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            window.scrollTo({ top, behavior: options.behavior || (reducedMotion ? 'instant' : 'smooth') });
        }
        if (options.notify !== false) {
            if (typeof window.onEduTabChanged === 'function') window.onEduTabChanged(tabId);
            window.dispatchEvent(new CustomEvent('edu:tabchange', { detail: { tabId, route } }));
        }
        return true;
    }

    window.attemptSwitchTab = tabId => switchTab(tabId);
    window.EduHeader = Object.freeze({
        config: Object.freeze({ subject, shortName, icon, route, defaultTab, chapters: Object.freeze(chapters) }),
        get activeTab() { return activeTab; },
        switchTab
    });
    switchTab(defaultTab, { scroll: false, notify: false, animate: false });
    window.dispatchEvent(new CustomEvent('edu:headerready', { detail: { route, defaultTab } }));
    const startAnalytics = () => {
        const options = window.firebase?.apps?.[0]?.options;
        if (!/^demo-/.test(options?.projectId || '')) return;
        void import('./learning-tracker.js').then(module => module.startLearningTheory(route, window.EduHeader.activeTab)).catch(() => {});
    };
    if (document.readyState === 'complete') startAnalytics();
    else window.addEventListener('DOMContentLoaded', startAnalytics, { once: true });

    // Nạp popup thông báo (P3) — chỉ 1 lần, không nạp trong Admin
    if (!window.__eduPopupInit &&
        window.location.pathname !== '/admin.html' &&
        !window.location.pathname.startsWith('/admin') &&
        !document.querySelector('script[src*="popup-notification"]')) {
        var _ps = document.createElement('script');
        _ps.src = '/popup-notification.js?v=1';
        _ps.defer = true;
        document.head.appendChild(_ps);
    }

    // Nạp Hộp thư góp ý (P4) — chỉ 1 lần, không nạp trong Admin
    if (!window.__eduFeedbackInit &&
        window.location.pathname !== '/admin.html' &&
        !window.location.pathname.startsWith('/admin') &&
        !document.querySelector('script[src*="feedback-widget"]')) {
        var _fw = document.createElement('script');
        _fw.src = '/feedback-widget.js?v=1';
        _fw.defer = true;
        document.head.appendChild(_fw);
    }
})();
