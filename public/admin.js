// ==================== CONFIG FIREBASE ====================
// THAY ĐỔI: Chỉ thay YOUR_PROJECT_ID, giữ nguyên authDomain theo yêu cầu
const firebaseConfig = {
    apiKey: "AIzaSyAumlNTtA9jjwTTvQzRGEKkPnVbYcsd-TA",    // ← Thay bằng apiKey của bạn
    authDomain: "kienthucsinhvien.id.vn",  // ← BẮT BUỘC giữ định dạng này
    databaseURL: "https://tuananh-6b0a0-default-rtdb.firebaseio.com", // ← Thay nếu cần
    projectId: "tuananh-6b0a0",
    storageBucket: "tuananh-6b0a0.firebasestorage.app",
    messagingSenderId: "935684041177",
    appId: "1:935684041177:web:f2cfe5dbc27275d8c611c8"
};

// Khởi tạo Firebase (compat version)
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const database = firebase.database();

// Owner dùng email Auth đã xác minh, độc lập với danh sách Editor.
const ADMIN_EMAIL = "tuannguyen3847@gmail.com";
let adminSession = null;

// ==================== KIỂM TRA ĐĂNG NHẬP ====================
function hasAdminAccess(role) {
    const user = auth.currentUser;
    return Boolean(adminSession?.role) && user?.emailVerified === true &&
        user.uid === adminSession.uid && user.email === adminSession.email &&
        (!role || adminSession.role === role);
}

function checkAuth() {
    const shell = document.getElementById("adminShell");
    const status = document.getElementById("adminAccessStatus");
    let timeoutEpoch = 0, timeoutUser;

    function resetSession() {
        const previous = adminSession;
        adminSession = null;
        shell.hidden = true;
        status.hidden = false;
        adminNavigation.closeDrawer();
        closeHistoryModal();
        if (previous) {
            previous.cleanups.forEach(stop => stop());
        }
    }

    function rejectAccess(message) {
        resetSession();
        if (message) {
            status.textContent = message;
            alert(message);
        }
        window.location.replace("../index.html");
    }

    auth.onIdTokenChanged(async user => {
        const verified = user?.emailVerified === true;
        if (verified && adminSession && adminSession.uid === user.uid && adminSession.email === user.email) return;
        if (verified && timeoutUser === user && !adminSession) return;
        const epoch = ++timeoutEpoch;
        timeoutUser = user;

        if (!user || !verified || !user.email) {
            rejectAccess(user ? "Tài khoản cần có email đã xác minh để truy cập Admin." : "");
            return;
        }

        resetSession();
        status.textContent = "Đang kiểm tra quyền quản trị…";
        const session = { uid: user.uid, email: user.email, role: null, cleanups: [] };
        adminSession = session;
        let timeout, timeoutModule;
        if (typeof user.getIdTokenResult === 'function') {
            timeoutModule = await import('./session-timeout.js');
            if (epoch !== timeoutEpoch || adminSession !== session) return;
            timeout = await timeoutModule.createSessionTimeout({
                user, auth, database,
                expire: async () => {
                    if (adminSession === session) {
                        session.role = null;
                        shell.hidden = true;
                        status.hidden = false;
                        status.textContent = 'Phiên đăng nhập đã hết hạn.';
                        const cleanups = session.cleanups.splice(0);
                        for (const stop of cleanups) {
                            if (stop === timeout?.stop) session.cleanups.push(stop);
                            else stop();
                        }
                    }
                    await new Promise(resolve => setTimeout(resolve, 350));
                    if (auth.currentUser === user) await auth.signOut();
                }
            });
            if (!timeout || epoch !== timeoutEpoch || adminSession !== session) { timeout?.stop(); return; }
            session.cleanups.push(timeout.stop);
            if (!timeout.check()) return;
        }

        function openFor(role) {
            if (adminSession !== session || timeout?.check() === false) return;
            session.role = role;
            adminNavigation.showRole(role);
            status.hidden = true;
            shell.hidden = false;
            session.cleanups.push(initAnnouncementEditor());
            session.cleanups.push(initPopupEditor());
            session.cleanups.push(initFeedbackManager());
            if (role === "owner") {
                if (timeout) session.cleanups.push(timeoutModule.mountSessionSettings(
                    document.getElementById('adminSessionSettings'), database,
                    () => adminSession === session && hasAdminAccess('owner'), timeout.policy));
                const management = initRoleManager();
                const loginChart = AdminLoginChart.init(document.getElementById('adminLoginChart'));
                const dailyOptions = database.app?.options;
                const canReadDaily = () => adminSession === session && hasAdminAccess('owner');
                if (/^demo-/.test(dailyOptions?.projectId || '') &&
                    /^http:\/\/(?:127\.0\.0\.1|localhost):\d+(?:[/?]|$)/.test(dailyOptions?.databaseURL || '')) {
                    database.ref('dailyAccountsConfig').once('value').then(snapshot => {
                        const config = snapshot.val();
                        if (!canReadDaily() || !Number.isSafeInteger(config?.startDay)) return;
                        loginChart.enableDaily(config.startDay, async (start, end) => {
                            if (!canReadDaily()) {
                                const error = new Error('Admin access revoked');
                                error.code = 'PERMISSION_DENIED';
                                throw error;
                            }
                            const snapshot = await database.ref('dailyAccounts').orderByKey()
                                .startAt(String(start)).endAt(String(end)).once('value');
                            if (!canReadDaily()) {
                                const error = new Error('Admin access revoked');
                                error.code = 'PERMISSION_DENIED';
                                throw error;
                            }
                            return snapshot.val();
                        }, canReadDaily);
                    }).catch(() => {});
                }
                session.cleanups.push(management.stop, loginChart.stop, loadUsers((users, state) => {
                    management.setCandidates(users);
                    loginChart.update(users, state);
                    session.learningUsers = users;
                    session.learning?.refreshUsers();
                }), initOnlineConfig());
            }
        }

        if (session.email === ADMIN_EMAIL) {
            openFor("owner");
            return;
        }

        const ref = database.ref(`roles/${session.uid}`);
        const checkRole = snapshot => {
            if (adminSession !== session) return;
            const role = snapshot.val();
            if (role?.role === "editor" && role.email === session.email) {
                if (!session.role) openFor("editor");
            } else {
                rejectAccess(session.role ? "Quyền Editor đã bị thu hồi." : "Bạn không có quyền truy cập trang Admin.");
            }
        };
        session.cleanups.push(() => ref.off("value", checkRole));
        ref.on("value", checkRole, () => {
            if (adminSession === session) rejectAccess("Không thể xác minh quyền quản trị.");
        });
    });
}

// Hàm hỗ trợ chuyển đổi chuỗi ngày giờ VN sang số để so sánh
function parseVietDate(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return 0;
    try {
        // Dọn sạch dấu phẩy và chuyển mọi khoảng trắng lạ (như \u202f) về khoảng trắng chuẩn
        let cleanStr = dateStr.replace(/,/g, '').replace(/\s+/g, ' ').trim();
        let parts = cleanStr.split(' ');
        if(parts.length !== 2) return 0;
        
        let datePart = '', timePart = '';
        // Tự động kiểm tra xem phần nào chứa dấu '/' thì đó là Ngày
        if (parts[0].includes('/')) {
            datePart = parts[0];
            timePart = parts[1];
        } else {
            datePart = parts[1];
            timePart = parts[0];
        }
        
        let [d, m, y] = datePart.split('/');
        let [h, min, s] = timePart.split(':');
        
        return new Date(y, m - 1, d, h, min, s).getTime();
    } catch (e) {
        console.error("Lỗi parse ngày:", e);
        return 0;
    }
}

function clearElement(element) {
    while (element.firstChild) {
        element.removeChild(element.firstChild);
    }
}

function displayText(value, fallback) {
    if (value === null || value === undefined || value === "") {
        return fallback;
    }

    return String(value);
}

function appendTableMessage(tableBody, message, className, color) {
    clearElement(tableBody);

    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.className = className;
    cell.textContent = message;

    if (color) {
        cell.style.color = color;
    }

    row.appendChild(cell);
    tableBody.appendChild(row);
}

function createTextCell(value, fallback, className) {
    const cell = document.createElement("td");
    cell.textContent = displayText(value, fallback);

    if (className) {
        cell.className = className;
    }

    return cell;
}

function createStatusCell(status) {
    const cell = document.createElement("td");
    const badge = document.createElement("span");
    const isOnline = status === "online";

    badge.style.background = isOnline ? "#ecfdf5" : "#f1f5f9";
    badge.style.color = isOnline ? "#10b981" : "#64748b";
    badge.style.padding = "4px 10px";
    badge.style.borderRadius = "20px";
    badge.style.fontWeight = "600";
    badge.style.fontSize = "0.85rem";
    badge.textContent = isOnline ? "🟢 Đang hoạt động" : "⚪ Offline";

    cell.appendChild(badge);
    return cell;
}

function renderUserRow(data) {
    const uid = displayText(data.uid, "N/A");
    const email = displayText(data.email, "N/A");
    const row = document.createElement("tr");

    const emailCell = document.createElement("td");
    const emailText = document.createElement("strong");
    const uidText = document.createElement("div");
    const uidValue = document.createElement("span");
    emailText.textContent = email;
    uidText.className = "timestamp";
    uidText.textContent = "UID: ";
    uidValue.textContent = uid;
    uidText.appendChild(uidValue);
    emailCell.appendChild(emailText);
    emailCell.appendChild(uidText);
    row.appendChild(emailCell);

    row.appendChild(createTextCell(data.name, "Chưa cập nhật"));
    row.appendChild(createStatusCell(data.status));

    let lastLogin = "Chưa có";
    if (data.last_login_time) {
        if (typeof data.last_login_time === "string") {
            lastLogin = data.last_login_time;
        } else {
            lastLogin = new Date(data.last_login_time).toLocaleString("vi-VN");
        }
    }
    row.appendChild(createTextCell(lastLogin, "Chưa có", "timestamp"));
    row.appendChild(createTextCell(data.device_type, "Unknown"));

    const actionCell = document.createElement("td");
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "delete-btn";
    deleteButton.textContent = "Xóa";
    deleteButton.addEventListener("click", () => deleteUser(uid, email));

    const historyButton = document.createElement("button");
    historyButton.type = "button";
    historyButton.className = "view-btn";
    historyButton.textContent = "Xem Lịch Sử";
    historyButton.addEventListener("click", () => window.viewLoginHistory(uid, email));

    actionCell.appendChild(deleteButton);
    actionCell.appendChild(historyButton);
    row.appendChild(actionCell);

    return row;
}

// ==================== LOAD DANH SÁCH USER ====================
function loadUsers(onUsersChanged) {
    const session = adminSession;
    const userBody = document.getElementById("userBody");
    const search = document.getElementById("userSearch");
    const resultCount = document.getElementById("userResultCount");
    const overviewCount = document.getElementById("overviewUserCount");
    let users = [];
    appendTableMessage(userBody, "Đang tải dữ liệu từ Realtime Database...", "loading");

    function searchKey(value) {
        return displayText(value, "").toLocaleLowerCase("vi-VN")
            .normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
    }

    function renderResults() {
        const term = searchKey(search.value.trim());
        const matches = term
            ? users.filter(user => searchKey(user.name).includes(term) || searchKey(user.email).includes(term))
            : users;

        resultCount.textContent = `${matches.length.toLocaleString("vi-VN")} kết quả`;
        if (!matches.length) {
            const message = term ? "Không tìm thấy kết quả." : "Chưa có người dùng nào.";
            appendTableMessage(userBody, message, "no-data");
            return;
        }

        clearElement(userBody);
        matches.forEach(data => userBody.appendChild(renderUserRow(data)));
    }

    search.oninput = renderResults;
    const usersRef = database.ref("users");

    const onValue = snapshot => {
        if (adminSession !== session || !hasAdminAccess("owner")) return;
        // BƯỚC 1: Rút toàn bộ dữ liệu vào một mảng
        const userArray = [];
        snapshot.forEach((childSnapshot) => {
            userArray.push({
                ...(childSnapshot.val() || {}),
                // Luôn dùng key thật của RTDB, không tin trường uid trong dữ liệu user.
                uid: childSnapshot.key
            });
        });

        // BƯỚC 2: Sắp xếp mảng theo thời gian đăng nhập mới nhất lên đầu
        userArray.sort((a, b) => {
            let timeA = 0;
            let timeB = 0;

            // Xử lý thời gian user A
            if (a.last_login_time) {
                if (typeof a.last_login_time === "string") timeA = parseVietDate(a.last_login_time);
                else timeA = new Date(a.last_login_time).getTime();
            }

            // Xử lý thời gian user B
            if (b.last_login_time) {
                if (typeof b.last_login_time === "string") timeB = parseVietDate(b.last_login_time);
                else timeB = new Date(b.last_login_time).getTime();
            }

            // Sắp xếp giảm dần (mới nhất nổi lên trên)
            return timeB - timeA;
        });

        users = userArray;
        overviewCount.textContent = users.length.toLocaleString("vi-VN");
        search.disabled = false;
        renderResults();
        onUsersChanged(users, 'ready');
    };
    usersRef.on("value", onValue, error => {
        if (adminSession !== session || !hasAdminAccess("owner")) return;
        console.error("Lỗi khi đọc dữ liệu users:", error);
        users = [];
        onUsersChanged(users, 'error');
        search.disabled = true;
        resultCount.textContent = "";
        overviewCount.textContent = "Không tải được";
        appendTableMessage(
            userBody,
            "Lỗi kết nối database. Vui lòng kiểm tra quyền Firebase Rules.",
            "no-data",
            "red"
        );
    });

    return () => {
        usersRef.off("value", onValue);
        search.oninput = null;
        search.value = "";
        search.disabled = true;
        resultCount.textContent = "";
        overviewCount.textContent = "Đang tải…";
        clearElement(userBody);
    };
}

// ==================== XÓA USER ====================
function deleteUser(uid, email) {
    if (!hasAdminAccess("owner")) return;
    if (!confirm(`Bạn có chắc chắn muốn xóa user ${email} (UID: ${uid})?\n\nHành động này không thể hoàn tác!`)) {
        return;
    }

    const userRef = database.ref(`users/${uid}`);

    userRef.remove()
        .then(() => {
            alert(`Đã xóa user ${email} thành công!`);
            // Dữ liệu sẽ tự động cập nhật nhờ listener "value"
        })
        .catch((error) => {
            console.error("Lỗi khi xóa user:", error);
            alert("Xóa thất bại: " + error.message);
        });
}

// ==================== ĐĂNG XUẤT ====================
function logout() {
    if (confirm("Bạn muốn đăng xuất khỏi Admin Panel?")) {
        auth.signOut().then(() => {
            window.location.href = "../index.html"; // Điều hướng về trang chủ
        }).catch((error) => {
            console.error("Lỗi đăng xuất:", error);
        });
    }
}

// ==================== KHỞI ĐỘNG ====================
window.onload = function() {
    checkAuth();
    const closeHistoryButton = document.getElementById("closeHistoryModalBtn");
    closeHistoryButton.addEventListener("click", closeHistoryModal);
    document.addEventListener('keydown', event => {
        if (document.getElementById('historyModal').style.display !== 'flex') return;
        if (event.key === 'Escape') { event.preventDefault(); closeHistoryModal(); }
        if (event.key === 'Tab') { event.preventDefault(); closeHistoryButton.focus(); }
    });
};

// ==================== QUẢN LÝ BỘ ĐẾM ONLINE ====================
function initOnlineConfig() {
    const configRef = database.ref("settings/online_counter");
    
    // Lắng nghe dữ liệu để hiển thị lên nút bấm
    const onValue = snapshot => {
        if (!hasAdminAccess("owner")) return;
        const data = snapshot.val() || { isAutoMode: true, min: 40, max: 50 };
        document.getElementById("autoModeToggle").checked = data.isAutoMode;
        document.getElementById("manualMin").value = data.min;
        document.getElementById("manualMax").value = data.max;
        
        // Làm mờ khu vực nhập tay nếu đang bật auto
        document.getElementById("manualSettings").style.opacity = data.isAutoMode ? "0.4" : "1";
        document.getElementById("manualSettings").style.pointerEvents = data.isAutoMode ? "none" : "auto";
        document.getElementById('manualMin').disabled = Boolean(data.isAutoMode);
        document.getElementById('manualMax').disabled = Boolean(data.isAutoMode);
    };
    configRef.on("value", onValue, () => {
        if (hasAdminAccess("owner")) showConfigStatus('Không thể tải cấu hình.', true);
    });
    return () => configRef.off("value", onValue);
}

let configStatusTimer;
function showConfigStatus(message, failed = false) {
    const status = document.getElementById('saveStatus');
    status.textContent = message;
    status.style.color = failed ? '#dc2626' : '#10b981';
    status.style.opacity = '1';
    clearTimeout(configStatusTimer);
    if (!failed) configStatusTimer = setTimeout(() => status.style.opacity = '0', 2000);
}

// Gửi lệnh lên Firebase mỗi khi Admin gạt công tắc hoặc sửa số
window.updateOnlineConfig = function() {
    if (!hasAdminAccess("owner")) return;
    const isAutoMode = document.getElementById("autoModeToggle").checked;
    const min = parseInt(document.getElementById("manualMin").value) || 0;
    const max = parseInt(document.getElementById("manualMax").value) || 0;

    if (min < 0 || max < min) {
        showConfigStatus('Cần 0 ≤ Min ≤ Max.', true);
        return;
    }

    database.ref("settings/online_counter").set({ isAutoMode, min, max })
        .then(() => {
            showConfigStatus('Đã lưu!');
        }).catch(() => showConfigStatus('Không thể lưu. Vui lòng thử lại.', true));
}

// ==================== XEM LỊCH SỬ ĐĂNG NHẬP ====================
let historyTrigger = null;
let historyRequest = 0;
window.viewLoginHistory = function(uid, email) {
    if (!hasAdminAccess("owner")) return;
    const request = ++historyRequest;
    historyTrigger = document.activeElement;
    const modalTitle = document.getElementById("modalTitle");
    const historyList = document.getElementById("historyList");
    const loadingItem = document.createElement("li");
    const emailText = document.createElement("span");
    modalTitle.textContent = "Lịch sử: ";
    emailText.textContent = displayText(email, "N/A");
    modalTitle.appendChild(emailText);
    clearElement(historyList);
    loadingItem.textContent = "Đang tải dữ liệu...";
    historyList.appendChild(loadingItem);
    document.getElementById("historyModal").style.display = "flex";
    document.getElementById('closeHistoryModalBtn').focus();

    // Rút hồ sơ lịch sử từ Firebase
    database.ref(`users/${uid}/login_history`).once("value").then((snapshot) => {
        if (request !== historyRequest) return;
        clearElement(historyList);

        if (!snapshot.exists()) {
            const emptyItem = document.createElement("li");
            emptyItem.style.color = "#64748b";
            emptyItem.textContent = "Chưa có lịch sử đăng nhập nào được ghi nhận.";
            historyList.appendChild(emptyItem);
            return;
        }

        const historyData = snapshot.val();
        // Lấy các mốc thời gian, đảo ngược mảng để hiện cái mới nhất lên đầu
        const times = Object.values(historyData).reverse();

        times.forEach((time) => {
            const li = document.createElement("li");
            li.textContent = displayText(time, "");
            historyList.appendChild(li);
        });
    }).catch(() => {
        if (request !== historyRequest) return;
        clearElement(historyList);
        const item = document.createElement('li');
        item.textContent = 'Không thể tải lịch sử. Vui lòng thử lại.';
        historyList.appendChild(item);
    });
};

function closeHistoryModal() {
    historyRequest++;
    document.getElementById("historyModal").style.display = "none";
    if (historyTrigger?.isConnected) historyTrigger.focus();
}

function initAnnouncementEditor() {
    const form = document.getElementById("announcementForm");
    const controller = new AbortController();
    const { signal } = controller;

    const fields = form.querySelector("fieldset");
    const enabled = document.getElementById("announcementEnabled");
    const title = document.getElementById("announcementTitle");
    const message = document.getElementById("announcementMessage");
    const status = document.getElementById("announcementStatus");
    const lastUpdated = document.getElementById("announcementLastUpdated");
    const updatedAt = document.getElementById("announcementUpdatedAt");
    const previewBanner = document.getElementById("announcementPreviewBanner");
    const previewTitle = document.getElementById("announcementPreviewTitle");
    const previewMessage = document.getElementById("announcementPreviewMessage");
    const previewState = document.getElementById("announcementPreviewState");
    const ref = database.ref("settings/announcement");
    let saveSequence = 0;

    function showStatus(text, failed = false) {
        status.textContent = text;
        status.toggleAttribute("data-error", failed);
    }

    function showUpdatedAt(timestamp) {
        const date = typeof timestamp === "number" && timestamp > 0 ? new Date(timestamp) : null;
        lastUpdated.hidden = !date || !Number.isFinite(date.getTime());
        if (lastUpdated.hidden) return;

        updatedAt.dateTime = date.toISOString();
        updatedAt.textContent = date.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    }

    function renderPreview() {
        previewTitle.textContent = title.value.trim();
        previewMessage.textContent = message.value.trim();
        previewBanner.hidden = !previewTitle.textContent && !previewMessage.textContent;
        previewState.textContent = enabled.checked ? "Bản nháp đang bật hiển thị." : "Bản nháp đang tắt hiển thị.";
    }

    form.addEventListener("input", () => {
        renderPreview();
        showStatus("Thay đổi chưa lưu.");
    }, { signal });

    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (fields.disabled || !hasAdminAccess()) return;

        const draft = { enabled: enabled.checked, title: title.value.trim(), message: message.value.trim() };
        if (draft.enabled && (!draft.title || !draft.message)) {
            showStatus("Nhập cả tiêu đề và nội dung để bật banner.", true);
            return;
        }
        if (draft.title.length > title.maxLength || draft.message.length > message.maxLength) {
            showStatus("Tiêu đề tối đa 120 ký tự, nội dung tối đa 2.000 ký tự.", true);
            return;
        }

        const sequence = ++saveSequence;
        fields.disabled = true;
        showStatus("Đang lưu thông báo…");
        try {
            await ref.set({ ...draft, updatedAt: firebase.database.ServerValue.TIMESTAMP });
            if (signal.aborted) return;
            showStatus("Đã lưu thông báo.");
            lastUpdated.hidden = true;
            ref.once("value").then(snapshot => {
                if (!signal.aborted && sequence === saveSequence) showUpdatedAt(snapshot.val()?.updatedAt);
            }).catch(() => {
                // Kết quả ghi đã được xác nhận. Chỉ ẩn ngày nếu không đọc lại được.
            });
        } catch {
            if (!signal.aborted) showStatus("Không thể lưu thông báo. Bản nháp vẫn được giữ lại.", true);
        } finally {
            if (!signal.aborted) fields.disabled = false;
        }
    }, { signal });

    ref.once("value").then(snapshot => {
        if (signal.aborted) return;
        const announcement = snapshot.val();
        enabled.checked = announcement?.enabled === true;
        title.value = typeof announcement?.title === "string" ? announcement.title : "";
        message.value = typeof announcement?.message === "string" ? announcement.message : "";
        showUpdatedAt(announcement?.updatedAt);
        renderPreview();
        fields.disabled = false;
        showStatus(announcement == null ? "Trang chủ đang dùng thông báo mặc định." : "");
    }).catch(() => {
        if (!signal.aborted) showStatus("Không thể tải cấu hình thông báo. Vui lòng tải lại trang hoặc kiểm tra quyền Firebase.", true);
    });

    return () => {
        controller.abort();
        fields.disabled = true;
        form.reset();
        renderPreview();
        lastUpdated.hidden = true;
        showStatus("Đang tải thông báo…");
    };
}

function initPopupEditor() {
    const form = document.getElementById("popupForm");
    if (!form) return () => {};

    const fields = document.getElementById("popupFields");
    const enabled = document.getElementById("popupEnabled");
    const title = document.getElementById("popupTitle");
    const message = document.getElementById("popupMessage");
    const ctaText = document.getElementById("popupCtaText");
    const ctaLink = document.getElementById("popupCtaLink");
    const frequency = document.getElementById("popupFrequency");
    const expiresAt = document.getElementById("popupExpiresAt");
    const currentIdText = document.getElementById("popupCurrentIdText");
    const publishNewBtn = document.getElementById("popupPublishNew");
    const saveBtn = document.getElementById("popupSave");
    const status = document.getElementById("popupStatus");
    const lastUpdated = document.getElementById("popupLastUpdated");
    const updatedAt = document.getElementById("popupUpdatedAt");
    const ownerNotice = document.getElementById("popupOwnerNotice");

    const previewBox = document.getElementById("popupPreviewBox");
    const previewTitle = document.getElementById("popupPreviewTitle");
    const previewMessage = document.getElementById("popupPreviewMessage");
    const previewState = document.getElementById("popupPreviewState");
    const previewCtaWrapper = document.getElementById("popupPreviewCtaWrapper");
    const previewCta = document.getElementById("popupPreviewCta");
    const previewFrequencyText = document.getElementById("popupPreviewFrequencyText");
    const previewExpiryWrapper = document.getElementById("popupPreviewExpiryWrapper");
    const previewExpiryText = document.getElementById("popupPreviewExpiryText");

    const ref = database.ref("settings/popup");
    const controller = new AbortController();
    const { signal } = controller;
    const isOwner = hasAdminAccess("owner");

    const vietnamOffsetMs = 7 * 60 * 60 * 1000;
    let currentPopupId = null;
    let currentExpiresAt = null;

    function toVietnamDatetimeString(timestamp) {
        if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
        const local = new Date(timestamp + vietnamOffsetMs);
        return Number.isFinite(local.getTime()) ? local.toISOString().slice(0, 16) : "";
    }

    function readExpiryDraft(value) {
        // Keep the stored precision when the minute-level input was left unchanged.
        if (value === toVietnamDatetimeString(currentExpiresAt)) return currentExpiresAt;
        return Date.parse(value + "+07:00");
    }

    function isSafePopupCtaLink(link) {
        return link === "/" || /^\/[a-zA-Z0-9_\-.~#?&=%]+(\/[a-zA-Z0-9_\-.~#?&=%]*)*$/.test(link);
    }

    function showStatus(text, failed = false) {
        status.textContent = text;
        status.toggleAttribute("data-error", failed);
    }

    function showUpdatedAt(timestamp) {
        const date = typeof timestamp === "number" && timestamp > 0 ? new Date(timestamp) : null;
        lastUpdated.hidden = !date || !Number.isFinite(date.getTime());
        if (lastUpdated.hidden) return;
        updatedAt.dateTime = date.toISOString();
        updatedAt.textContent = date.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    }

    function renderPreview() {
        const titleVal = title.value.trim();
        const msgVal = message.value.trim();
        const ctaVal = ctaText.value.trim();
        const freqVal = frequency ? frequency.value : "daily";
        const expVal = expiresAt ? expiresAt.value : "";

        previewTitle.textContent = titleVal;
        previewMessage.textContent = msgVal;
        previewBox.hidden = !titleVal && !msgVal;

        const freqLabels = {
            daily: "Một lần mỗi ngày (daily)",
            once: "Chỉ hiện một lần (once)",
            session: "Một lần mỗi phiên tab (session)",
            always: "Mỗi lần tải trang (always)"
        };
        if (previewFrequencyText) {
            previewFrequencyText.textContent = freqLabels[freqVal] || freqVal;
        }

        let isExpiredDraft = false;
        if (expVal) {
            const expMs = readExpiryDraft(expVal);
            if (Number.isFinite(expMs) && expMs > 0) {
                isExpiredDraft = Date.now() >= expMs;
                if (previewExpiryWrapper && previewExpiryText) {
                    const vietnamTime = new Date(expMs + vietnamOffsetMs);
                    previewExpiryText.textContent = vietnamTime.toLocaleString("vi-VN", { timeZone: "UTC" }) +
                        (isExpiredDraft ? " (Đã quá hạn!)" : "");
                    previewExpiryText.style.color = isExpiredDraft ? "#dc2626" : "inherit";
                    previewExpiryWrapper.hidden = false;
                }
            } else if (previewExpiryWrapper) {
                previewExpiryWrapper.hidden = true;
            }
        } else if (previewExpiryWrapper) {
            previewExpiryWrapper.hidden = true;
        }

        if (enabled.checked) {
            previewState.textContent = isExpiredDraft
                ? "Bản nháp đang bật hiển thị (Lưu ý: Thời điểm hết hạn đã qua, popup sẽ không hiển thị trên client)."
                : "Bản nháp đang bật hiển thị.";
        } else {
            previewState.textContent = "Bản nháp đang tắt hiển thị.";
        }

        if (ctaVal && isSafePopupCtaLink(ctaLink.value.trim())) {
            previewCta.textContent = ctaVal;
            previewCtaWrapper.hidden = false;
        } else {
            previewCtaWrapper.hidden = true;
        }
    }

    if (!isOwner) {
        fields.disabled = true;
        saveBtn.hidden = true;
        if (publishNewBtn) publishNewBtn.hidden = true;
        ownerNotice.hidden = false;
    } else {
        saveBtn.hidden = false;
        if (publishNewBtn) publishNewBtn.hidden = false;
        ownerNotice.hidden = true;
    }

    form.addEventListener("input", () => {
        renderPreview();
        if (isOwner) showStatus("Thay đổi chưa lưu.");
    }, { signal });

    form.addEventListener("change", () => {
        renderPreview();
        if (isOwner) showStatus("Thay đổi chưa lưu.");
    }, { signal });

    async function savePopup(createNewId) {
        if (!isOwner || fields.disabled) return;

        const draft = {
            enabled: enabled.checked,
            title: title.value.trim(),
            message: message.value.trim(),
            ctaText: ctaText.value.trim(),
            ctaLink: ctaLink.value.trim(),
            frequency: (frequency && frequency.value) ? frequency.value : "daily"
        };

        if (draft.enabled && (!draft.title || !draft.message)) {
            showStatus("Nhập cả tiêu đề và nội dung để bật Popup.", true);
            return;
        }
        if (draft.title.length > 120 || draft.message.length > 2000 || draft.ctaText.length > 50 || draft.ctaLink.length > 200) {
            showStatus("Độ dài vượt quá giới hạn quy định.", true);
            return;
        }
        if (draft.ctaLink && !isSafePopupCtaLink(draft.ctaLink)) {
            showStatus("Đường dẫn CTA phải là link nội bộ hợp lệ (bắt đầu bằng /).", true);
            return;
        }

        const validFrequencies = ["once", "session", "daily", "always"];
        if (!validFrequencies.includes(draft.frequency)) {
            showStatus("Tần suất hiển thị không hợp lệ.", true);
            return;
        }

        let expiresAtMs = null;
        if (expiresAt && expiresAt.value) {
            const parsed = readExpiryDraft(expiresAt.value);
            if (Number.isFinite(parsed) && parsed > 0) {
                expiresAtMs = parsed;
            } else {
                showStatus("Thời điểm hết hạn không hợp lệ.", true);
                return;
            }
        }

        let targetId = currentPopupId;
        if (createNewId || !targetId) {
            targetId = "popup_" + Date.now();
        }

        const payload = {
            enabled: draft.enabled,
            id: targetId,
            title: draft.title,
            message: draft.message,
            ctaText: draft.ctaText,
            ctaLink: draft.ctaLink,
            frequency: draft.frequency,
            updatedAt: firebase.database.ServerValue.TIMESTAMP
        };

        if (expiresAtMs !== null) {
            payload.expiresAt = expiresAtMs;
        }

        fields.disabled = true;
        showStatus(createNewId ? "Đang phát hành phiên bản Popup mới…" : "Đang lưu Popup…");

        try {
            await ref.set(payload);
            if (signal.aborted) return;
            currentPopupId = targetId;
            currentExpiresAt = expiresAtMs;
            if (currentIdText) {
                currentIdText.textContent = targetId;
            }
            showStatus(
                createNewId
                    ? "Đã phát hành phiên bản Popup mới (ID: " + targetId + ")."
                    : "Đã lưu cấu hình Popup (ID: " + targetId + ")."
            );
            lastUpdated.hidden = true;
            ref.once("value").then(snapshot => {
                if (!signal.aborted) showUpdatedAt(snapshot.val()?.updatedAt);
            }).catch(() => {});
        } catch (err) {
            if (!signal.aborted) showStatus("Không thể lưu cấu hình Popup. Vui lòng thử lại.", true);
        } finally {
            if (!signal.aborted && isOwner) fields.disabled = false;
        }
    }

    form.addEventListener("submit", event => {
        event.preventDefault();
        savePopup(false);
    }, { signal });

    if (publishNewBtn) {
        publishNewBtn.addEventListener("click", () => {
            savePopup(true);
        }, { signal });
    }

    ref.once("value").then(snapshot => {
        if (signal.aborted) return;
        const popup = snapshot.val();
        currentPopupId = (popup && typeof popup.id === "string" && popup.id) ? popup.id : null;
        if (currentIdText) {
            currentIdText.textContent = currentPopupId || "(Chưa có - sẽ tạo khi lưu)";
        }
        enabled.checked = popup?.enabled === true;
        title.value = typeof popup?.title === "string" ? popup.title : "";
        message.value = typeof popup?.message === "string" ? popup.message : "";
        ctaText.value = typeof popup?.ctaText === "string" ? popup.ctaText : "";
        ctaLink.value = typeof popup?.ctaLink === "string" ? popup.ctaLink : "";

        // Default for NEW notification is daily. Legacy without frequency operates as once.
        if (popup) {
            frequency.value = (popup.frequency === "session" || popup.frequency === "daily" || popup.frequency === "always" || popup.frequency === "once")
                ? popup.frequency
                : "once";
        } else {
            frequency.value = "daily";
        }

        currentExpiresAt = popup?.expiresAt ?? null;
        expiresAt.value = toVietnamDatetimeString(currentExpiresAt);

        showUpdatedAt(popup?.updatedAt);
        renderPreview();
        if (isOwner) fields.disabled = false;
        showStatus(popup == null ? "Popup chưa được kích hoạt." : "");
    }).catch(() => {
        if (!signal.aborted) showStatus("Không thể tải cấu hình Popup.", true);
    });

    return () => {
        controller.abort();
        fields.disabled = true;
        form.reset();
        currentPopupId = null;
        if (currentIdText) currentIdText.textContent = "(Chưa có)";
        renderPreview();
        lastUpdated.hidden = true;
        showStatus("Đang tải popup…");
    };
}

function initFeedbackManager() {
    const listEl = document.getElementById("feedbackList");
    if (!listEl) return () => {};

    const countBadge = document.getElementById("feedbackCountBadge");
    const detailEmpty = document.getElementById("feedbackDetailEmpty");
    const detailActive = document.getElementById("feedbackDetailActive");
    const activeName = document.getElementById("feedbackActiveName");
    const activeEmail = document.getElementById("feedbackActiveEmail");
    const statusSelect = document.getElementById("feedbackStatusSelect");
    const messagesBody = document.getElementById("feedbackMessagesBody");
    const replyForm = document.getElementById("feedbackReplyForm");
    const replyInput = document.getElementById("feedbackReplyInput");
    const charCount = document.getElementById("feedbackCharCount");
    const replyStatus = document.getElementById("feedbackReplyStatus");
    const sendBtn = document.getElementById("feedbackSendBtn");

    const feedbackRef = database.ref("feedback_meta").orderByChild("updatedAt").limitToLast(50);
    const controller = new AbortController();
    const { signal } = controller;

    let conversations = [];
    let activeUid = null;
    let activeMessagesRef = null;
    let onMessages = null;
    let updatingStatus = false;

    function formatTime(timestamp) {
        if (typeof timestamp !== "number" || timestamp <= 0) return "";
        const date = new Date(timestamp);
        if (!Number.isFinite(date.getTime())) return "";
        return date.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    }

    function renderList() {
        clearElement(listEl);
        if (!conversations.length) {
            const emptyItem = document.createElement("li");
            emptyItem.className = "admin-feedback-item";
            emptyItem.style.cssText = "cursor: default; color: var(--admin-muted); text-align: center; padding: 24px;";
            emptyItem.textContent = "Chưa có góp ý nào từ sinh viên.";
            listEl.appendChild(emptyItem);
            countBadge.textContent = "0 hội thoại";
            return;
        }

        countBadge.textContent = `${conversations.length} hội thoại`;

        conversations.forEach(item => {
            const li = document.createElement("li");
            li.className = "admin-feedback-item";
            li.setAttribute("role", "option");
            li.setAttribute("aria-selected", String(item.uid === activeUid));

            const topRow = document.createElement("div");
            topRow.style.cssText = "display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;";

            const nameSpan = document.createElement("strong");
            nameSpan.style.cssText = "font-size: 0.9rem; color: var(--admin-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
            nameSpan.textContent = displayText(item.studentName, "Sinh Viên");

            const badge = document.createElement("span");
            badge.className = "admin-feedback-badge " + (
                item.status === "closed" ? "badge-closed" :
                item.status === "replied" ? "badge-replied" : "badge-pending"
            );
            badge.textContent = item.status === "closed" ? "Đã đóng" :
                               item.status === "replied" ? "Đã trả lời" : "Chờ xử lý";

            topRow.append(nameSpan, badge);

            const previewP = document.createElement("p");
            previewP.style.cssText = "font-size: 0.8rem; color: var(--admin-muted); margin: 0 0 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
            previewP.textContent = displayText(item.lastMessage, "(Chưa có nội dung)");

            const bottomRow = document.createElement("div");
            bottomRow.style.cssText = "display: flex; justify-content: space-between; align-items: center; font-size: 0.75rem; color: #94a3b8;";

            const timeSpan = document.createElement("span");
            timeSpan.textContent = formatTime(item.updatedAt);

            bottomRow.appendChild(timeSpan);

            if (item.unreadAdmin) {
                const unreadDot = document.createElement("span");
                unreadDot.style.cssText = "width: 8px; height: 8px; border-radius: 50%; background: #0f766e;";
                unreadDot.title = "Có tin mới";
                bottomRow.appendChild(unreadDot);
            }

            li.append(topRow, previewP, bottomRow);

            li.addEventListener("click", () => {
                selectConversation(item.uid);
            });

            listEl.appendChild(li);
        });
    }

    function selectConversation(uid) {
        if (activeUid === uid && detailActive.style.display === "flex") return;

        if (activeMessagesRef && onMessages) {
            activeMessagesRef.off("value", onMessages);
            activeMessagesRef = null;
            onMessages = null;
        }

        activeUid = uid;
        renderList();

        const item = conversations.find(c => c.uid === uid);
        if (!item) return;

        detailEmpty.style.display = "none";
        detailActive.style.display = "flex";

        activeName.textContent = displayText(item.studentName, "Sinh Viên");
        activeEmail.textContent = displayText(item.studentEmail, "Email chưa xác định") + ` (UID: ${item.uid})`;

        updatingStatus = true;
        statusSelect.value = item.status || "pending";
        updatingStatus = false;

        replyInput.value = "";
        charCount.textContent = "0 / 500";
        replyStatus.textContent = "";

        if (item.unreadAdmin) {
            database.ref("feedback_meta/" + uid).update({ unreadAdmin: false }).catch(() => {});
        }

        clearElement(messagesBody);
        const loadingDiv = document.createElement("div");
        loadingDiv.style.cssText = "text-align: center; color: var(--admin-muted); padding: 24px;";
        loadingDiv.textContent = "Đang tải tin nhắn…";
        messagesBody.appendChild(loadingDiv);

        activeMessagesRef = database.ref("feedback_messages/" + uid);
        onMessages = snapshot => {
            clearElement(messagesBody);
            const messages = [];
            snapshot.forEach(child => {
                messages.push({ key: child.key, ...child.val() });
            });

            if (!messages.length) {
                const emptyMsg = document.createElement("div");
                emptyMsg.style.cssText = "text-align: center; color: var(--admin-muted); padding: 24px;";
                emptyMsg.textContent = "Chưa có tin nhắn trong cuộc hội thoại này.";
                messagesBody.appendChild(emptyMsg);
                return;
            }

            messages.forEach(msg => {
                const bubble = document.createElement("div");
                const isAdmin = msg.senderRole === "admin";
                bubble.className = "admin-msg-bubble " + (isAdmin ? "admin-msg-admin" : "admin-msg-student");

                const metaSpan = document.createElement("div");
                metaSpan.style.cssText = "font-size: 0.75rem; margin-bottom: 4px; font-weight: 600; opacity: 0.8;";
                metaSpan.textContent = (isAdmin ? "Admin (" + displayText(msg.senderName, "Ban Quản Lý") + ")" : displayText(msg.senderName, "Sinh viên")) +
                    " • " + formatTime(msg.timestamp);

                const textSpan = document.createElement("div");
                textSpan.style.whiteSpace = "pre-wrap";
                textSpan.textContent = displayText(msg.text, "");

                bubble.append(metaSpan, textSpan);
                messagesBody.appendChild(bubble);
            });

            messagesBody.scrollTop = messagesBody.scrollHeight;
        };

        activeMessagesRef.on("value", onMessages, () => {
            clearElement(messagesBody);
            const errorDiv = document.createElement("div");
            errorDiv.style.cssText = "text-align: center; color: #b91c1c; padding: 24px;";
            errorDiv.textContent = "Không thể tải tin nhắn (Lỗi quyền hoặc kết nối).";
            messagesBody.appendChild(errorDiv);
        });
    }

    statusSelect.addEventListener("change", async () => {
        if (!activeUid || updatingStatus) return;
        const newStatus = statusSelect.value;
        const item = conversations.find(c => c.uid === activeUid);
        if (!item || item.status === newStatus) return;

        try {
            await database.ref("feedback_meta/" + activeUid).update({
                status: newStatus,
                updatedAt: firebase.database.ServerValue.TIMESTAMP
            });
        } catch (err) {
            alert("Không thể cập nhật trạng thái. Vui lòng thử lại.");
            updatingStatus = true;
            statusSelect.value = item.status;
            updatingStatus = false;
        }
    }, { signal });

    replyInput.addEventListener("input", () => {
        charCount.textContent = `${replyInput.value.length} / 500`;
    }, { signal });

    replyForm.addEventListener("submit", async event => {
        event.preventDefault();
        if (!activeUid) return;

        const text = replyInput.value.trim();
        if (!text || text.length > 500) {
            replyStatus.textContent = "Nội dung phản hồi không hợp lệ.";
            replyStatus.style.color = "#b91c1c";
            return;
        }

        replyInput.disabled = true;
        sendBtn.disabled = true;
        replyStatus.textContent = "Đang gửi…";
        replyStatus.style.color = "var(--admin-muted)";

        try {
            const senderRoleName = adminSession?.role === "owner" ? "Ban Quản Lý (Owner)" : "Ban Quản Lý (Editor)";
            // Atomic multi-location write: message + metadata succeed or fail together.
            const newKey = database.ref("feedback_messages/" + activeUid).push().key;
            const updates = {};
            updates["feedback_messages/" + activeUid + "/" + newKey] = {
                senderUid: adminSession.uid,
                senderRole: "admin",
                senderName: senderRoleName,
                text: text,
                timestamp: firebase.database.ServerValue.TIMESTAMP
            };
            updates["feedback_meta/" + activeUid + "/status"] = "replied";
            updates["feedback_meta/" + activeUid + "/unreadStudent"] = true;
            updates["feedback_meta/" + activeUid + "/unreadAdmin"] = false;
            updates["feedback_meta/" + activeUid + "/updatedAt"] = firebase.database.ServerValue.TIMESTAMP;
            updates["feedback_meta/" + activeUid + "/lastMessage"] = text;
            await database.ref().update(updates);

            replyInput.value = "";
            charCount.textContent = "0 / 500";
            replyStatus.textContent = "Đã gửi phản hồi.";
            replyStatus.style.color = "#0f766e";
            setTimeout(() => { replyStatus.textContent = ""; }, 3000);
        } catch (err) {
            replyStatus.textContent = "Gửi phản hồi thất bại. Vui lòng thử lại.";
            replyStatus.style.color = "#b91c1c";
        } finally {
            replyInput.disabled = false;
            sendBtn.disabled = false;
            replyInput.focus();
        }
    }, { signal });

    const onFeedbackMeta = snapshot => {
        if (signal.aborted) return;
        const list = [];
        snapshot.forEach(child => {
            list.push({ uid: child.key, ...child.val() });
        });

        list.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        conversations = list;
        renderList();

        if (activeUid) {
            const activeItem = conversations.find(c => c.uid === activeUid);
            if (activeItem) {
                updatingStatus = true;
                statusSelect.value = activeItem.status || "pending";
                updatingStatus = false;
            }
        }
    };

    feedbackRef.on("value", onFeedbackMeta, () => {
        if (signal.aborted) return;
        clearElement(listEl);
        const errItem = document.createElement("li");
        errItem.className = "admin-feedback-item";
        errItem.style.cssText = "color: #b91c1c; text-align: center; padding: 24px;";
        errItem.textContent = "Không thể tải danh sách góp ý (Lỗi quyền hoặc kết nối).";
        listEl.appendChild(errItem);
        countBadge.textContent = "Lỗi kết nối";
    });

    return () => {
        controller.abort();
        feedbackRef.off("value", onFeedbackMeta);
        if (activeMessagesRef && onMessages) {
            activeMessagesRef.off("value", onMessages);
            activeMessagesRef = null;
            onMessages = null;
        }
        conversations = [];
        activeUid = null;
        clearElement(listEl);
        detailEmpty.style.display = "block";
        detailActive.style.display = "none";
    };
}

function initRoleManager() {
    const form = document.getElementById("adminRoleForm");
    const select = document.getElementById("adminRoleCandidates");
    const grantButton = document.getElementById("adminRoleGrant");
    const status = document.getElementById("adminRoleStatus");
    const listStatus = document.getElementById("adminRoleListStatus");
    const list = document.getElementById("adminEditorList");
    const rolesRef = database.ref("roles");
    const controller = new AbortController();
    const { signal } = controller;
    let candidates = [];
    let roles = null;
    let loadError = false;
    let saving = false;

    function showStatus(message, failed = false) {
        status.textContent = message;
        status.toggleAttribute("data-error", failed);
    }

    function render() {
        const selectedUid = select.value;
        clearElement(select);
        select.add(new Option("Chọn tài khoản", ""));
        if (roles) {
            for (const user of candidates) {
                if (!roles.has(user.uid)) select.add(new Option(`${user.email} · UID ${user.uid}`, user.uid));
            }
        }
        select.value = Array.from(select.options).some(option => option.value === selectedUid) ? selectedUid : "";
        select.disabled = saving || !roles || select.options.length === 1;
        grantButton.disabled = select.disabled || !select.value;

        clearElement(list);
        listStatus.hidden = Boolean(roles?.size);
        listStatus.textContent = loadError
            ? "Không thể tải danh sách Editor."
            : roles ? "Chưa có Editor." : "Đang tải danh sách Editor…";
        if (!roles) return;

        for (const [uid, profile] of roles) {
            const row = document.createElement("li");
            const label = document.createElement("span");
            label.textContent = `${displayText(profile?.email, "Email chưa xác định")} · UID ${uid}`;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "admin-editor-revoke";
            button.textContent = "Thu hồi";
            button.setAttribute("aria-label", `Thu hồi quyền Editor của ${label.textContent}`);
            button.disabled = saving || uid === adminSession?.uid;
            button.addEventListener("click", () => changeRole(uid, label.textContent));
            row.append(label, button);
            list.appendChild(row);
        }
    }

    async function changeRole(uid, label, email) {
        if (saving || !roles || !hasAdminAccess("owner") || uid === adminSession.uid) return;
        if (!confirm(`${email ? "Cấp" : "Thu hồi"} quyền Editor cho ${label}?`)) return;

        saving = true;
        showStatus("Đang lưu phân quyền…");
        render();
        try {
            const target = rolesRef.child(uid);
            if (email) await target.set({ role: "editor", email });
            else await target.remove();
            if (!signal.aborted) showStatus(email ? "Đã cấp quyền Editor." : "Đã thu hồi quyền Editor.");
        } catch {
            if (!signal.aborted) showStatus("Không thể lưu phân quyền. Vui lòng thử lại.", true);
        } finally {
            saving = false;
            if (!signal.aborted) render();
        }
    }

    select.addEventListener("change", () => {
        grantButton.disabled = select.disabled || !select.value;
    }, { signal });
    form.addEventListener("submit", event => {
        event.preventDefault();
        const user = candidates.find(candidate => candidate.uid === select.value);
        if (user && roles && !roles.has(user.uid)) {
            changeRole(user.uid, `${user.email} · UID ${user.uid}`, user.email);
        }
    }, { signal });

    const onValue = snapshot => {
        if (signal.aborted) return;
        roles = new Map();
        snapshot.forEach(child => { roles.set(child.key, child.val()); });
        loadError = false;
        render();
    };
    rolesRef.on("value", onValue, () => {
        if (signal.aborted) return;
        roles = null;
        loadError = true;
        render();
    });

    return {
        setCandidates(users) {
            candidates = users.filter(user => user.uid !== adminSession?.uid &&
                typeof user.email === "string" && user.email.trim() === user.email &&
                user.email.includes("@") && user.email !== ADMIN_EMAIL);
            render();
        },
        stop() {
            controller.abort();
            rolesRef.off("value", onValue);
            roles = null;
            loadError = false;
            candidates = [];
            showStatus("");
            render();
        }
    };
}

async function openAdminLearning() {
    const session = adminSession;
    if (!hasAdminAccess('owner') || session.learningOpening) return;
    session.learningOpening = true;
    const panel = document.getElementById('adminLearning');
    const canManage = () => adminSession === session && hasAdminAccess('owner');
    try {
        const { initAdminLearning } = await import('./admin-learning.js');
        if (!canManage()) return;
        session.learning = initAdminLearning(panel, database, canManage, () => session.learningUsers || []);
        session.cleanups.push(session.learning.stop);
    } catch {
        if (!canManage()) return;
        session.learningOpening = false;
        panel.querySelector('[data-learning-status]').textContent = 'Không mở được Theo dõi học tập.';
    }
}

async function openAdminCourses() {
    const session = adminSession;
    if (!hasAdminAccess('owner') || session.coursesOpening) return;
    session.coursesOpening = true;
    const panel = document.getElementById('adminCourses');
    const canManage = () => adminSession === session && hasAdminAccess('owner');
    try {
        const { initAdminCourses } = await import('./admin-courses.js');
        if (canManage()) {
            session.cleanups.push(initAdminCourses(panel, database, firebase.database.ServerValue.TIMESTAMP, canManage));
        }
    } catch {
        if (canManage()) {
            session.coursesOpening = false;
            panel.querySelector('[data-course-status]').textContent = 'Không mở được Quản lý môn học. Hãy mở lại mục này.';
        }
    }
}

function initAdminNavigation() {
    const menuToggle = document.getElementById("adminMenuToggle");
    const sidebar = document.getElementById("adminSidebar");
    const drawerClose = document.getElementById("adminDrawerClose");
    const backdrop = document.getElementById("adminBackdrop");
    const workspace = document.getElementById("adminWorkspace");
    const sectionTitle = document.getElementById("adminSectionTitle");
    const nav = document.getElementById("adminNav");
    const navButtons = nav.querySelectorAll("[data-admin-section]");
    const panels = document.querySelectorAll(".admin-panel");
    const mobileLayout = window.matchMedia("(max-width: 768px)");

    function setDrawerOpen(open) {
        menuToggle.setAttribute("aria-expanded", String(open));
        sidebar.toggleAttribute("data-open", open);
        sidebar.setAttribute("role", open ? "dialog" : "complementary");
        backdrop.hidden = !open;
        workspace.inert = open;

        if (open) {
            sidebar.setAttribute("aria-modal", "true");
            nav.querySelector('[aria-current="page"]').focus();
        } else {
            sidebar.removeAttribute("aria-modal");
        }
    }

    function dismissDrawer() {
        setDrawerOpen(false);
        menuToggle.focus();
    }

    function switchSection(sectionId, focus = true) {
        const selectedButton = Array.from(navButtons).find(button => button.dataset.adminSection === sectionId);
        if (!selectedButton || selectedButton.hidden) return;
        const selectedPanel = document.getElementById(sectionId);

        panels.forEach(panel => {
            panel.hidden = panel !== selectedPanel;
        });
        navButtons.forEach(button => {
            if (button === selectedButton) {
                button.setAttribute("aria-current", "page");
                sectionTitle.textContent = button.textContent.trim();
            } else {
                button.removeAttribute("aria-current");
            }
        });
        if (sidebar.hasAttribute("data-open")) setDrawerOpen(false);
        if (focus) selectedPanel.focus();
        if (sectionId === 'adminCourses') void openAdminCourses();
        if (sectionId === 'adminLearning') void openAdminLearning();
    }

    document.querySelectorAll("[data-admin-section]").forEach(button => {
        button.addEventListener("click", () => switchSection(button.dataset.adminSection));
    });

    menuToggle.addEventListener("click", () => {
        if (mobileLayout.matches) setDrawerOpen(true);
    });
    drawerClose.addEventListener("click", dismissDrawer);
    backdrop.addEventListener("click", dismissDrawer);

    sidebar.addEventListener("keydown", event => {
        if (!sidebar.hasAttribute("data-open")) return;
        if (event.key === "Escape") {
            event.preventDefault();
            dismissDrawer();
            return;
        }
        if (event.key !== "Tab") return;

        const lastButton = Array.from(navButtons).filter(button => !button.hidden).at(-1);
        if (event.shiftKey && document.activeElement === drawerClose) {
            event.preventDefault();
            lastButton.focus();
        } else if (!event.shiftKey && document.activeElement === lastButton) {
            event.preventDefault();
            drawerClose.focus();
        }
    });

    mobileLayout.addEventListener("change", () => {
        if (!mobileLayout.matches && sidebar.hasAttribute("data-open")) {
            setDrawerOpen(false);
            nav.querySelector('[aria-current="page"]').focus();
        }
    });

    return {
        closeDrawer: () => setDrawerOpen(false),
        showRole(role) {
            const owner = role === "owner";
            navButtons.forEach(button => {
                button.hidden = !owner && button.hasAttribute("data-owner-only");
            });
            document.getElementById("adminRoleLabel").textContent = owner ? "Owner" : "Editor";
            switchSection(owner ? "adminOverview" : "adminNotifications", false);
        }
    };
}

const adminNavigation = initAdminNavigation();
