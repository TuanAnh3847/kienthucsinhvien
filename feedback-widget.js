/**
 * feedback-widget.js — Edu Connect Student Feedback & Bug Report (P4)
 * Two-way feedback conversation between Student and Admin.
 * Safe: textContent for all user-generated content, no innerHTML injections.
 * Clean lifecycle: subscribes messages only when drawer is open, unsubs on close/logout.
 */
(function () {
    'use strict';

    if (window.__eduFeedbackInit) return;
    if (window.location.pathname === '/admin.html' ||
        window.location.pathname.startsWith('/admin')) return;

    window.__eduFeedbackInit = true;

    // Cooldown duration in milliseconds between sends
    var SEND_COOLDOWN_MS = 3000;
    var lastSendTime = 0;

    // State
    var isOpen = false;
    var currentUser = null;
    var activeMessagesRef = null;
    var activeMetaRef = null;
    var onMessagesCallback = null;
    var onMetaCallback = null;
    var cachedMeta = null;
    var isSending = false;
    var priorFocus = null;

    // DOM Elements
    var triggerBtn = null;
    var unreadBadge = null;
    var overlay = null;
    var drawer = null;
    var messagesList = null;
    var statusBadge = null;
    var authPrompt = null;
    var chatContent = null;
    var textarea = null;
    var charCount = null;
    var sendBtn = null;
    var errorBanner = null;

    // Inject styles
    function injectStyles() {
        if (document.getElementById('edu-feedback-styles')) return;
        var style = document.createElement('style');
        style.id = 'edu-feedback-styles';
        style.textContent = [
            '#edu-fb-trigger {',
            '  position: fixed;',
            '  bottom: 24px;',
            '  right: 24px;',
            '  z-index: 9990;',
            '  display: inline-flex;',
            '  align-items: center;',
            '  gap: 8px;',
            '  background: #0f766e;',
            '  color: #ffffff;',
            '  font-size: 14px;',
            '  font-weight: 600;',
            '  padding: 10px 18px;',
            '  border-radius: 9999px;',
            '  border: none;',
            '  box-shadow: 0 4px 14px rgba(15, 118, 110, 0.35);',
            '  cursor: pointer;',
            '  transition: transform 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;',
            '  font-family: inherit;',
            '}',
            '#edu-fb-trigger:hover {',
            '  background: #0d6b64;',
            '  transform: translateY(-2px);',
            '  box-shadow: 0 6px 20px rgba(15, 118, 110, 0.45);',
            '}',
            '#edu-fb-trigger:focus-visible {',
            '  outline: 2px solid #14b8a6;',
            '  outline-offset: 2px;',
            '}',
            '#edu-fb-unread-dot {',
            '  position: absolute;',
            '  top: -2px;',
            '  right: -2px;',
            '  width: 12px;',
            '  height: 12px;',
            '  background: #ef4444;',
            '  border: 2px solid #ffffff;',
            '  border-radius: 50%;',
            '  display: none;',
            '}',
            '#edu-fb-overlay {',
            '  position: fixed;',
            '  inset: 0;',
            '  z-index: 9995;',
            '  background: rgba(15, 23, 42, 0.45);',
            '  display: none;',
            '  align-items: flex-end;',
            '  justify-content: flex-end;',
            '  padding: 24px;',
            '  box-sizing: border-box;',
            '}',
            '#edu-fb-drawer {',
            '  background: #ffffff;',
            '  width: 380px;',
            '  max-width: 100%;',
            '  height: 560px;',
            '  max-height: calc(100dvh - 48px);',
            '  border-radius: 16px;',
            '  box-shadow: 0 20px 40px -10px rgba(0, 0, 0, 0.25);',
            '  display: flex;',
            '  flex-direction: column;',
            '  overflow: hidden;',
            '  box-sizing: border-box;',
            '  font-family: inherit;',
            '}',
            '#edu-fb-header {',
            '  background: #0f766e;',
            '  color: #ffffff;',
            '  padding: 14px 18px;',
            '  display: flex;',
            '  align-items: center;',
            '  justify-content: space-between;',
            '  flex-shrink: 0;',
            '}',
            '#edu-fb-close-btn {',
            '  background: transparent;',
            '  border: none;',
            '  color: #ffffff;',
            '  font-size: 22px;',
            '  cursor: pointer;',
            '  line-height: 1;',
            '  padding: 4px;',
            '  border-radius: 6px;',
            '  opacity: 0.85;',
            '}',
            '#edu-fb-close-btn:hover { opacity: 1; background: rgba(255,255,255,0.15); }',
            '#edu-fb-messages {',
            '  flex: 1;',
            '  overflow-y: auto;',
            '  padding: 16px;',
            '  display: flex;',
            '  flex-direction: column;',
            '  gap: 12px;',
            '  background: #f8fafc;',
            '}',
            '.edu-fb-msg {',
            '  max-width: 82%;',
            '  padding: 10px 14px;',
            '  border-radius: 14px;',
            '  font-size: 13.5px;',
            '  line-height: 1.5;',
            '  word-break: break-word;',
            '  white-space: pre-wrap;',
            '}',
            '.edu-fb-msg-student {',
            '  align-self: flex-end;',
            '  background: #0f766e;',
            '  color: #ffffff;',
            '  border-bottom-right-radius: 4px;',
            '}',
            '.edu-fb-msg-admin {',
            '  align-self: flex-start;',
            '  background: #ffffff;',
            '  color: #1e293b;',
            '  border: 1px solid #e2e8f0;',
            '  border-bottom-left-radius: 4px;',
            '  box-shadow: 0 1px 3px rgba(0,0,0,0.05);',
            '}',
            '.edu-fb-msg-meta {',
            '  font-size: 11px;',
            '  margin-top: 4px;',
            '  opacity: 0.75;',
            '}',
            '.edu-fb-msg-student .edu-fb-msg-meta { text-align: right; color: rgba(255,255,255,0.85); }',
            '.edu-fb-msg-admin .edu-fb-msg-meta { color: #64748b; }',
            '.edu-fb-badge {',
            '  display: inline-block;',
            '  font-size: 11px;',
            '  font-weight: 600;',
            '  padding: 2px 8px;',
            '  border-radius: 9999px;',
            '}',
            '.edu-fb-badge-pending { background: #fef3c7; color: #92400e; }',
            '.edu-fb-badge-replied { background: #dcfce7; color: #166534; }',
            '.edu-fb-badge-closed { background: #f1f5f9; color: #64748b; }',
            '#edu-fb-composer {',
            '  padding: 12px;',
            '  border-top: 1px solid #e2e8f0;',
            '  background: #ffffff;',
            '  flex-shrink: 0;',
            '}',
            '#edu-fb-textarea {',
            '  width: 100%;',
            '  box-sizing: border-box;',
            '  border: 1px solid #cbd5e1;',
            '  border-radius: 10px;',
            '  padding: 10px 12px;',
            '  font-size: 13.5px;',
            '  font-family: inherit;',
            '  resize: none;',
            '  outline: none;',
            '  height: 72px;',
            '}',
            '#edu-fb-textarea:focus { border-color: #0f766e; box-shadow: 0 0 0 2px rgba(15,118,110,0.15); }',
            '#edu-fb-attach-page {',
            '  font-size: 11.5px;',
            '  color: #0f766e;',
            '  background: transparent;',
            '  border: none;',
            '  padding: 4px 0;',
            '  cursor: pointer;',
            '  text-align: left;',
            '  display: inline-block;',
            '  margin-bottom: 6px;',
            '  text-decoration: underline;',
            '}',
            '#edu-fb-attach-page:hover { color: #0d6b64; }',
            '#edu-fb-send-btn {',
            '  background: #0f766e;',
            '  color: #ffffff;',
            '  border: none;',
            '  padding: 8px 16px;',
            '  border-radius: 8px;',
            '  font-size: 13px;',
            '  font-weight: 600;',
            '  cursor: pointer;',
            '  transition: background 0.15s;',
            '}',
            '#edu-fb-send-btn:hover:not(:disabled) { background: #0d6b64; }',
            '#edu-fb-send-btn:disabled { background: #94a3b8; cursor: not-allowed; }',
            '@media (max-width: 480px) {',
            '  #edu-fb-trigger {',
            '    bottom: 16px;',
            '    right: 16px;',
            '    padding: 8px 14px;',
            '    font-size: 13px;',
            '  }',
            '  #edu-fb-overlay {',
            '    padding: 0;',
            '    align-items: flex-end;',
            '  }',
            '  #edu-fb-drawer {',
            '    width: 100%;',
            '    height: 85dvh;',
            '    max-height: 85dvh;',
            '    border-bottom-left-radius: 0;',
            '    border-bottom-right-radius: 0;',
            '  }',
            '}'
        ].join('\n');
        document.head.appendChild(style);
    }

    function formatTime(timestamp) {
        if (!timestamp) return '';
        var d = new Date(timestamp);
        if (isNaN(d.getTime())) return '';
        var h = String(d.getHours()).padStart(2, '0');
        var m = String(d.getMinutes()).padStart(2, '0');
        var day = String(d.getDate()).padStart(2, '0');
        var mo = String(d.getMonth() + 1).padStart(2, '0');
        return h + ':' + m + ' - ' + day + '/' + mo;
    }

    function buildDOM() {
        injectStyles();

        // 1. Floating Trigger
        triggerBtn = document.createElement('button');
        triggerBtn.id = 'edu-fb-trigger';
        triggerBtn.type = 'button';
        triggerBtn.setAttribute('aria-label', 'Mở Hộp thư góp ý');

        // Message Icon SVG
        var icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        icon.setAttribute('width', '18');
        icon.setAttribute('height', '18');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('fill', 'none');
        icon.setAttribute('stroke', 'currentColor');
        icon.setAttribute('stroke-width', '2');
        icon.setAttribute('stroke-linecap', 'round');
        icon.setAttribute('stroke-linejoin', 'round');
        var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z');
        icon.appendChild(path);

        var label = document.createElement('span');
        label.textContent = 'Góp ý';

        unreadBadge = document.createElement('span');
        unreadBadge.id = 'edu-fb-unread-dot';

        triggerBtn.appendChild(icon);
        triggerBtn.appendChild(label);
        triggerBtn.appendChild(unreadBadge);
        triggerBtn.addEventListener('click', toggleDrawer);

        // 2. Overlay / Dialog
        overlay = document.createElement('div');
        overlay.id = 'edu-fb-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'edu-fb-title');

        drawer = document.createElement('div');
        drawer.id = 'edu-fb-drawer';
        drawer.setAttribute('tabindex', '-1');

        // Header
        var header = document.createElement('div');
        header.id = 'edu-fb-header';

        var titleBox = document.createElement('div');
        titleBox.style.cssText = 'display:flex;align-items:center;gap:8px;';

        var title = document.createElement('h3');
        title.id = 'edu-fb-title';
        title.style.cssText = 'font-size:15px;font-weight:700;margin:0;line-height:1.2;';
        title.textContent = 'Hộp thư góp ý & Báo lỗi';

        statusBadge = document.createElement('span');
        statusBadge.className = 'edu-fb-badge';
        statusBadge.style.display = 'none';

        titleBox.appendChild(title);
        titleBox.appendChild(statusBadge);

        var closeBtn = document.createElement('button');
        closeBtn.id = 'edu-fb-close-btn';
        closeBtn.type = 'button';
        closeBtn.setAttribute('aria-label', 'Đóng hộp thư');
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', closeDrawer);

        header.appendChild(titleBox);
        header.appendChild(closeBtn);
        drawer.appendChild(header);

        // Intro note
        var intro = document.createElement('div');
        intro.style.cssText = 'padding:10px 16px;background:#f1f5f9;border-bottom:1px solid #e2e8f0;font-size:12px;color:#475569;flex-shrink:0;';
        intro.textContent = 'Phản ánh lỗi hoặc đóng góp ý kiến để hoàn thiện Edu Connect. Ban Quản Lý sẽ đọc và phản hồi trực tiếp.';
        drawer.appendChild(intro);

        // Auth Prompt (when not logged in)
        authPrompt = document.createElement('div');
        authPrompt.style.cssText = 'flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;gap:12px;';
        var authText = document.createElement('p');
        authText.style.cssText = 'color:#64748b;font-size:13.5px;line-height:1.5;margin:0;';
        authText.textContent = 'Vui lòng đăng nhập Google để gửi góp ý và nhận phản hồi từ Ban Quản Lý.';
        var loginBtn = document.createElement('button');
        loginBtn.type = 'button';
        loginBtn.style.cssText = 'background:#0f766e;color:#ffffff;border:none;padding:9px 18px;border-radius:8px;font-weight:600;font-size:13.5px;cursor:pointer;';
        loginBtn.textContent = 'Đăng nhập với Google';
        loginBtn.addEventListener('click', function () {
            if (typeof window.requestLogin === 'function') {
                window.requestLogin();
            } else if (typeof window.loginGoogleReal === 'function') {
                window.loginGoogleReal();
            }
        });
        authPrompt.appendChild(authText);
        authPrompt.appendChild(loginBtn);
        drawer.appendChild(authPrompt);

        // Chat Content (when logged in)
        chatContent = document.createElement('div');
        chatContent.style.cssText = 'flex:1;display:none;flex-direction:column;overflow:hidden;';

        // Messages list
        messagesList = document.createElement('div');
        messagesList.id = 'edu-fb-messages';
        chatContent.appendChild(messagesList);

        // Error banner
        errorBanner = document.createElement('div');
        errorBanner.style.cssText = 'padding:6px 12px;background:#fee2e2;color:#991b1b;font-size:12px;display:none;border-top:1px solid #fecaca;';
        chatContent.appendChild(errorBanner);

        // Composer
        var composer = document.createElement('div');
        composer.id = 'edu-fb-composer';

        // Attach current page link button
        var attachPageBtn = document.createElement('button');
        attachPageBtn.id = 'edu-fb-attach-page';
        attachPageBtn.type = 'button';
        var currentPath = window.location.pathname || '/';
        attachPageBtn.textContent = '📍 Đính kèm trang hiện tại (' + currentPath + ')';
        attachPageBtn.addEventListener('click', function () {
            var tag = '\n[Trang: ' + currentPath + ']';
            if (textarea.value.indexOf(tag) === -1) {
                if (textarea.value.length + tag.length <= 500) {
                    textarea.value = (textarea.value.trim() ? textarea.value.trim() + tag : tag);
                    updateCharCount();
                    textarea.focus();
                }
            }
        });
        composer.appendChild(attachPageBtn);

        textarea = document.createElement('textarea');
        textarea.id = 'edu-fb-textarea';
        textarea.placeholder = 'Nhập nội dung góp ý hoặc báo lỗi... (tối đa 500 ký tự)';
        textarea.maxLength = 500;
        textarea.addEventListener('input', updateCharCount);
        textarea.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
            }
        });
        composer.appendChild(textarea);

        // Composer action row
        var actionRow = document.createElement('div');
        actionRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-top:8px;';

        charCount = document.createElement('span');
        charCount.style.cssText = 'font-size:11.5px;color:#94a3b8;';
        charCount.textContent = '0 / 500';

        sendBtn = document.createElement('button');
        sendBtn.id = 'edu-fb-send-btn';
        sendBtn.type = 'button';
        sendBtn.textContent = 'Gửi góp ý';
        sendBtn.addEventListener('click', sendMessage);

        actionRow.appendChild(charCount);
        actionRow.appendChild(sendBtn);
        composer.appendChild(actionRow);

        chatContent.appendChild(composer);
        drawer.appendChild(chatContent);

        overlay.appendChild(drawer);

        // Event listeners for close/escape/trap
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay) closeDrawer();
        });

        overlay.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeDrawer();
                return;
            }
            if (e.key === 'Tab') {
                var focusable = Array.prototype.slice.call(
                    drawer.querySelectorAll('button:not(:disabled), textarea, input, [tabindex="0"]')
                );
                if (!focusable.length) return;
                var first = focusable[0];
                var last = focusable[focusable.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        });

        document.body.appendChild(triggerBtn);
        document.body.appendChild(overlay);
    }

    function updateCharCount() {
        var len = textarea.value.length;
        charCount.textContent = len + ' / 500';
    }

    function showError(msg) {
        if (!errorBanner) return;
        if (msg) {
            errorBanner.textContent = msg;
            errorBanner.style.display = 'block';
        } else {
            errorBanner.style.display = 'none';
        }
    }

    function updateStatusBadge(status) {
        if (!statusBadge) return;
        if (!status) {
            statusBadge.style.display = 'none';
            return;
        }
        statusBadge.style.display = 'inline-block';
        if (status === 'pending') {
            statusBadge.className = 'edu-fb-badge edu-fb-badge-pending';
            statusBadge.textContent = 'Chờ xử lý';
        } else if (status === 'replied') {
            statusBadge.className = 'edu-fb-badge edu-fb-badge-replied';
            statusBadge.textContent = 'Đã phản hồi';
        } else if (status === 'closed') {
            statusBadge.className = 'edu-fb-badge edu-fb-badge-closed';
            statusBadge.textContent = 'Đã đóng';
        }
    }

    function toggleDrawer() {
        if (isOpen) {
            closeDrawer();
        } else {
            openDrawer();
        }
    }

    function openDrawer() {
        if (isOpen) return;
        isOpen = true;
        priorFocus = document.activeElement;
        overlay.style.display = 'flex';

        updateAuthState();

        if (currentUser) {
            subscribeFeedback(currentUser.uid);
            textarea.focus();
        } else {
            drawer.focus();
        }
    }

    function closeDrawer() {
        if (!isOpen) return;
        isOpen = false;
        overlay.style.display = 'none';
        unsubscribeFeedback();
        showError('');
        if (priorFocus && typeof priorFocus.focus === 'function') {
            priorFocus.focus();
        }
        priorFocus = null;
    }

    function updateAuthState() {
        if (!currentUser) {
            authPrompt.style.display = 'flex';
            chatContent.style.display = 'none';
            statusBadge.style.display = 'none';
        } else {
            authPrompt.style.display = 'none';
            chatContent.style.display = 'flex';
        }
    }

    // --- Firebase Subscription ---
    function subscribeFeedback(uid) {
        if (!window.firebase || !window.firebase.apps || !window.firebase.apps.length) return;
        var db = firebase.database();

        // 1. Meta listener
        activeMetaRef = db.ref('feedback_meta/' + uid);
        onMetaCallback = function (snap) {
            cachedMeta = snap.val();
            if (cachedMeta) {
                updateStatusBadge(cachedMeta.status);
                // Mark unreadStudent = false if currently marked unread
                if (cachedMeta.unreadStudent === true && isOpen) {
                    activeMetaRef.update({ unreadStudent: false }).catch(function () {});
                }
            } else {
                updateStatusBadge(null);
            }
        };
        activeMetaRef.on('value', onMetaCallback, function (err) {
            console.warn('[EduFeedback] Meta error:', err);
        });

        // 2. Messages listener
        activeMessagesRef = db.ref('feedback_messages/' + uid);
        renderLoading();
        onMessagesCallback = function (snap) {
            var msgs = [];
            snap.forEach(function (child) {
                msgs.push(child.val());
            });
            renderMessages(msgs);
        };
        activeMessagesRef.on('value', onMessagesCallback, function (err) {
            console.warn('[EduFeedback] Messages error:', err);
            showError('Không thể tải tin nhắn. Vui lòng kiểm tra kết nối mạng.');
        });
    }

    function unsubscribeFeedback() {
        if (activeMessagesRef && onMessagesCallback) {
            activeMessagesRef.off('value', onMessagesCallback);
            activeMessagesRef = null;
            onMessagesCallback = null;
        }
        if (activeMetaRef && onMetaCallback) {
            activeMetaRef.off('value', onMetaCallback);
            activeMetaRef = null;
            onMetaCallback = null;
        }
    }

    function renderLoading() {
        messagesList.replaceChildren();
        var loading = document.createElement('div');
        loading.style.cssText = 'text-align:center;color:#94a3b8;font-size:13px;padding:24px;';
        loading.textContent = 'Đang tải tin nhắn...';
        messagesList.appendChild(loading);
    }

    function renderMessages(msgs) {
        messagesList.replaceChildren();

        if (!msgs || !msgs.length) {
            var empty = document.createElement('div');
            empty.style.cssText = 'text-align:center;color:#94a3b8;font-size:13px;padding:32px 16px;';
            var emptyIcon = document.createElement('div');
            emptyIcon.style.cssText = 'font-size:28px;margin-bottom:8px;';
            emptyIcon.textContent = '📬';
            var emptyText = document.createElement('div');
            emptyText.textContent = 'Chưa có tin nhắn nào.';
            var emptySub = document.createElement('div');
            emptySub.style.cssText = 'font-size:12px;margin-top:4px;';
            emptySub.textContent = 'Hãy gửi góp ý hoặc báo lỗi đầu tiên của bạn!';
            empty.appendChild(emptyIcon);
            empty.appendChild(emptyText);
            empty.appendChild(emptySub);
            messagesList.appendChild(empty);
            return;
        }

        msgs.forEach(function (msg) {
            var bubble = document.createElement('div');
            bubble.className = 'edu-fb-msg ' + (msg.senderRole === 'admin' ? 'edu-fb-msg-admin' : 'edu-fb-msg-student');

            // Sender name (only for admin)
            if (msg.senderRole === 'admin') {
                var sender = document.createElement('div');
                sender.style.cssText = 'font-size:11px;font-weight:700;color:#0f766e;margin-bottom:2px;';
                sender.textContent = msg.senderName || 'Ban Quản Lý';
                bubble.appendChild(sender);
            }

            // Message text — STRICTLY via textContent
            var text = document.createElement('div');
            text.textContent = msg.text || '';
            bubble.appendChild(text);

            // Timestamp
            if (msg.timestamp) {
                var time = document.createElement('div');
                time.className = 'edu-fb-msg-meta';
                time.textContent = formatTime(msg.timestamp);
                bubble.appendChild(time);
            }

            messagesList.appendChild(bubble);
        });

        // Auto-scroll to bottom
        messagesList.scrollTop = messagesList.scrollHeight;
    }

    // --- Send Message ---
    async function sendMessage() {
        if (isSending) return;
        if (!currentUser) {
            showError('Vui lòng đăng nhập trước khi gửi.');
            return;
        }

        var text = (textarea.value || '').trim();
        if (!text) return;
        if (text.length > 500) {
            showError('Nội dung quá dài (tối đa 500 ký tự).');
            return;
        }

        // Client-side rate-limit cooldown
        var now = Date.now();
        if (now - lastSendTime < SEND_COOLDOWN_MS) {
            showError('Vui lòng chờ giây lát trước khi gửi tin tiếp theo.');
            return;
        }

        isSending = true;
        showError('');
        sendBtn.disabled = true;
        sendBtn.textContent = 'Đang gửi...';

        var db = firebase.database();
        var uid = currentUser.uid;
        var studentName = (currentUser.displayName || currentUser.email.split('@')[0] || 'Sinh viên').slice(0, 100);
        // Generate push key BEFORE try — same key reused if caller ever retries, prevents duplicates
        var newKey = db.ref('feedback_messages/' + uid).push().key;

        try {
            // Atomic multi-location write: message + metadata succeed or fail together.
            // Firebase RTDB evaluates each path against its own Rules independently;
            // if any path is rejected, the entire update is rolled back server-side.
            var updates = {};
            updates['feedback_messages/' + uid + '/' + newKey] = {
                senderUid: uid,
                senderRole: 'student',
                senderName: studentName,
                text: text,
                timestamp: firebase.database.ServerValue.TIMESTAMP
            };

            if (!cachedMeta) {
                // First message — create full meta node atomically
                updates['feedback_meta/' + uid] = {
                    uid: uid,
                    studentEmail: currentUser.email,
                    studentName: studentName,
                    status: 'pending',
                    updatedAt: firebase.database.ServerValue.TIMESTAMP,
                    lastMessage: text,
                    unreadAdmin: true,
                    unreadStudent: false
                };
            } else {
                // Subsequent — update only allowed child fields; status is NOT touched, preserved server-side
                updates['feedback_meta/' + uid + '/lastMessage'] = text;
                updates['feedback_meta/' + uid + '/updatedAt'] = firebase.database.ServerValue.TIMESTAMP;
                updates['feedback_meta/' + uid + '/unreadAdmin'] = true;
                updates['feedback_meta/' + uid + '/unreadStudent'] = false;
            }

            await db.ref().update(updates);

            lastSendTime = Date.now();
            textarea.value = '';   // Clear textarea only after server confirms success
            updateCharCount();
        } catch (err) {
            console.error('[EduFeedback] Send error:', err);
            showError('Không thể gửi tin nhắn. Vui lòng thử lại sau.');
        } finally {
            isSending = false;
            sendBtn.disabled = false;
            sendBtn.textContent = 'Gửi góp ý';
        }
    }

    // --- Init & Auth State Listener ---
    function init() {
        buildDOM();

        // Check Firebase Auth
        if (window.firebase && window.firebase.auth) {
            firebase.auth().onAuthStateChanged(function (user) {
                var prevUid = currentUser ? currentUser.uid : null;
                currentUser = user;

                // If user logged out or changed account
                if (!user || (prevUid && user.uid !== prevUid)) {
                    cachedMeta = null;
                    unsubscribeFeedback();
                    if (unreadBadge) unreadBadge.style.display = 'none';
                    if (messagesList) messagesList.replaceChildren();
                }

                updateAuthState();

                // If drawer is open and user just logged in, start listening
                if (user && isOpen && (!prevUid || user.uid !== prevUid)) {
                    subscribeFeedback(user.uid);
                }
            });
        }
    }

    // Bootstrap
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
