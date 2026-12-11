const MODE_NAMES = {
    career: "🎯 Career Guidance",
    resume: "📄 Resume & LinkedIn",
    coding: "💻 DSA & Coding",
    projects: "🛠️ Project Builder",
    interview: "🎤 Mock Interview",
};

let adminState = {
    currentUserId: null,
    users: [],
    chats: [],
    modeBreakdown: [],
};

let statusTimer = null;
const statusBanner = document.getElementById("status-banner");
const userSearchInput = document.getElementById("user-search");
const userRoleFilter = document.getElementById("user-role-filter");
const chatSearchInput = document.getElementById("chat-search");
const chatModeFilter = document.getElementById("chat-mode-filter");
const chatUserFilter = document.getElementById("chat-user-filter");

function showStatus(message, isError = false) {
    if (!statusBanner) {
        return;
    }
    if (statusTimer) {
        clearTimeout(statusTimer);
    }
    statusBanner.textContent = message;
    statusBanner.classList.remove("hidden", "error");
    if (isError) {
        statusBanner.classList.add("error");
    }
    statusTimer = setTimeout(() => {
        statusBanner.classList.add("hidden");
    }, 3500);
}

function switchTab(tabName) {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
        panel.classList.toggle("active", panel.id === `tab-${tabName}`);
    });
}

function toggleCreateForm() {
    const form = document.getElementById("create-user-form");
    if (form) {
        form.classList.toggle("hidden");
    }
}

async function parseJsonSafely(response) {
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
        return null;
    }
    try {
        return await response.json();
    } catch {
        return null;
    }
}

function handleAuthRedirect(response) {
    if (response.status === 401) {
        window.location.href = "/login";
        return true;
    }
    if (response.status === 403) {
        window.location.href = "/";
        return true;
    }
    return false;
}

async function loadAdminData() {
    try {
        const response = await fetch("/admin/data");
        if (handleAuthRedirect(response)) {
            return;
        }

        const data = await parseJsonSafely(response);
        if (!response.ok || !data || !data.stats) {
            showStatus("Unable to load admin dashboard data.", true);
            return;
        }

        adminState.currentUserId = data.current_user_id;
        adminState.users = data.users || [];
        adminState.chats = data.chats || [];
        adminState.modeBreakdown = data.mode_breakdown || [];

        document.getElementById("stat-users").textContent = data.stats.total_users ?? 0;
        document.getElementById("stat-admins-sub").textContent = `${data.stats.total_admins ?? 0} admin accounts`;
        document.getElementById("stat-chats").textContent = data.stats.total_chats ?? 0;
        document.getElementById("stat-avg-sub").textContent = `${data.stats.avg_chats_per_user ?? 0} avg per user`;
        document.getElementById("stat-sessions").textContent = data.stats.total_sessions ?? 0;
        document.getElementById("stat-profiles").textContent = data.stats.profiles_completed ?? 0;

        populateUserDropdown();
        renderOverview();
        renderUsers();
        renderChats();
    } catch (error) {
        console.error(error);
        showStatus("Failed to connect to server.", true);
    }
}

function populateUserDropdown() {
    if (!chatUserFilter) {
        return;
    }
    const previous = chatUserFilter.value;
    chatUserFilter.innerHTML = "";

    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = "All Users";
    chatUserFilter.appendChild(allOpt);

    adminState.users.forEach((user) => {
        const opt = document.createElement("option");
        opt.value = String(user.id);
        opt.textContent = `${user.name} (${user.email})`;
        chatUserFilter.appendChild(opt);
    });

    if ([...chatUserFilter.options].some((o) => o.value === previous)) {
        chatUserFilter.value = previous;
    }
}

function renderOverview() {
    const modeContainer = document.getElementById("mode-breakdown");
    if (modeContainer) {
        modeContainer.innerHTML = "";
        const total = adminState.modeBreakdown.reduce((sum, item) => sum + item.count, 0);

        if (total === 0) {
            const empty = document.createElement("div");
            empty.className = "empty-cell";
            empty.textContent = "No chat activity recorded yet.";
            modeContainer.appendChild(empty);
        } else {
            adminState.modeBreakdown.forEach((item) => {
                const pct = Math.round((item.count / total) * 100);
                const row = document.createElement("div");
                row.className = "mode-bar-row";

                const top = document.createElement("div");
                top.className = "mode-bar-top";
                const label = document.createElement("span");
                label.textContent = MODE_NAMES[item.mode] || item.mode;
                const count = document.createElement("span");
                count.textContent = `${item.count} (${pct}%)`;
                top.appendChild(label);
                top.appendChild(count);

                const track = document.createElement("div");
                track.className = "mode-bar-track";
                const fill = document.createElement("div");
                fill.className = "mode-bar-fill";
                fill.style.width = `${pct}%`;
                track.appendChild(fill);

                row.appendChild(top);
                row.appendChild(track);
                modeContainer.appendChild(row);
            });
        }
    }

    const topContainer = document.getElementById("top-students");
    if (topContainer) {
        topContainer.innerHTML = "";
        const ranked = [...adminState.users]
            .sort((a, b) => (b.chat_count || 0) - (a.chat_count || 0))
            .slice(0, 5);

        if (ranked.length === 0) {
            const empty = document.createElement("div");
            empty.className = "empty-cell";
            empty.textContent = "No registered users yet.";
            topContainer.appendChild(empty);
        } else {
            ranked.forEach((user) => {
                const row = document.createElement("div");
                row.className = "top-student-row";

                const info = document.createElement("div");
                info.className = "top-student-info";
                const nameEl = document.createElement("strong");
                nameEl.textContent = user.name || user.email;
                const subEl = document.createElement("span");
                subEl.textContent = user.target_role
                    ? `Goal: ${user.target_role}`
                    : user.email;
                info.appendChild(nameEl);
                info.appendChild(subEl);

                const badge = document.createElement("span");
                badge.className = "top-student-count";
                badge.textContent = `${user.chat_count ?? 0} chats`;

                row.appendChild(info);
                row.appendChild(badge);
                topContainer.appendChild(row);
            });
        }
    }
}

function renderUsers() {
    const tbody = document.getElementById("users-tbody");
    if (!tbody) {
        return;
    }
    const query = userSearchInput ? userSearchInput.value.trim().toLowerCase() : "";
    const roleFilter = userRoleFilter ? userRoleFilter.value : "all";

    const filtered = adminState.users.filter((u) => {
        if (roleFilter === "admin" && !u.is_admin) {
            return false;
        }
        if (roleFilter === "student" && u.is_admin) {
            return false;
        }
        if (!query) {
            return true;
        }
        return (
            String(u.name || "").toLowerCase().includes(query) ||
            String(u.email || "").toLowerCase().includes(query) ||
            String(u.target_role || "").toLowerCase().includes(query)
        );
    });

    tbody.innerHTML = "";
    if (filtered.length === 0) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 8;
        td.className = "empty-cell";
        td.textContent = "No matching users found.";
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
    }

    filtered.forEach((user) => {
        const tr = document.createElement("tr");

        const tdId = document.createElement("td");
        tdId.textContent = `#${user.id}`;

        const tdName = document.createElement("td");
        tdName.textContent = user.name || "";

        const tdEmail = document.createElement("td");
        tdEmail.textContent = user.email || "";

        const tdGoal = document.createElement("td");
        tdGoal.textContent = user.target_role || "—";

        const tdRole = document.createElement("td");
        const badge = document.createElement("span");
        badge.className = `role-badge ${user.is_admin ? "role-admin" : "role-user"}`;
        badge.textContent = user.is_admin ? "Admin" : "Student";
        tdRole.appendChild(badge);

        const tdChats = document.createElement("td");
        tdChats.textContent = String(user.chat_count ?? 0);

        const tdDate = document.createElement("td");
        tdDate.textContent = user.created_at || "-";

        const tdActions = document.createElement("td");
        const group = document.createElement("div");
        group.className = "action-group";

        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "btn-sm btn-reset";
        resetBtn.textContent = "Reset PW";
        resetBtn.addEventListener("click", () => resetPassword(user.id, user.email));
        group.appendChild(resetBtn);

        if (user.id === adminState.currentUserId) {
            const selfTag = document.createElement("span");
            selfTag.className = "self-tag";
            selfTag.textContent = "Current Admin (You)";
            group.appendChild(selfTag);
        } else {
            const roleBtn = document.createElement("button");
            roleBtn.type = "button";
            roleBtn.className = "btn-sm btn-role";
            roleBtn.textContent = user.is_admin ? "Revoke Admin" : "Make Admin";
            roleBtn.addEventListener("click", () => toggleAdminRole(user.id));

            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "btn-sm btn-delete";
            delBtn.textContent = "Delete";
            delBtn.addEventListener("click", () => deleteUser(user.id, user.name));

            group.appendChild(roleBtn);
            group.appendChild(delBtn);
        }
        tdActions.appendChild(group);

        tr.appendChild(tdId);
        tr.appendChild(tdName);
        tr.appendChild(tdEmail);
        tr.appendChild(tdGoal);
        tr.appendChild(tdRole);
        tr.appendChild(tdChats);
        tr.appendChild(tdDate);
        tr.appendChild(tdActions);
        tbody.appendChild(tr);
    });
}

function appendInlineFormatted(container, line) {
    const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(line)) !== null) {
        if (match.index > lastIndex) {
            container.appendChild(document.createTextNode(line.slice(lastIndex, match.index)));
        }
        const token = match[0];
        if (token.startsWith("**") && token.endsWith("**")) {
            const strong = document.createElement("strong");
            strong.textContent = token.slice(2, -2);
            container.appendChild(strong);
        } else if (token.startsWith("`") && token.endsWith("`")) {
            const code = document.createElement("code");
            code.textContent = token.slice(1, -1);
            container.appendChild(code);
        }
        lastIndex = match.index + token.length;
    }

    if (lastIndex < line.length) {
        container.appendChild(document.createTextNode(line.slice(lastIndex)));
    }
}

function renderFormattedAnswer(container, text) {
    const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
    lines.forEach((rawLine) => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
            return;
        }
        const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
        if (headingMatch) {
            const heading = document.createElement("div");
            heading.className = "chat-a-heading";
            appendInlineFormatted(heading, headingMatch[1]);
            container.appendChild(heading);
            return;
        }
        const lineDiv = document.createElement("div");
        lineDiv.className = "chat-a-line";
        appendInlineFormatted(lineDiv, rawLine);
        container.appendChild(lineDiv);
    });
}

function getFilteredChats() {
    const query = chatSearchInput ? chatSearchInput.value.trim().toLowerCase() : "";
    const modeFilter = chatModeFilter ? chatModeFilter.value : "all";
    const userFilter = chatUserFilter ? chatUserFilter.value : "all";

    return adminState.chats.filter((c) => {
        if (modeFilter !== "all" && (c.mode || "career") !== modeFilter) {
            return false;
        }
        if (userFilter !== "all" && String(c.user_id) !== userFilter) {
            return false;
        }
        if (!query) {
            return true;
        }
        return (
            String(c.user_name || "").toLowerCase().includes(query) ||
            String(c.user_email || "").toLowerCase().includes(query) ||
            String(c.user_message || "").toLowerCase().includes(query) ||
            String(c.bot_response || "").toLowerCase().includes(query)
        );
    });
}

function renderChats() {
    const container = document.getElementById("chats-list");
    if (!container) {
        return;
    }
    const filtered = getFilteredChats();

    container.innerHTML = "";
    if (filtered.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-cell";
        empty.textContent = "No chat logs match your filter.";
        container.appendChild(empty);
        return;
    }

    filtered.forEach((chat) => {
        const card = document.createElement("div");
        card.className = "chat-log-card";

        const top = document.createElement("div");
        top.className = "chat-log-top";

        const meta = document.createElement("div");
        meta.className = "chat-user-meta";
        meta.textContent = `${chat.user_name || ""} `;
        const emailSpan = document.createElement("span");
        emailSpan.textContent = `(${chat.user_email || ""})`;
        const modeSpan = document.createElement("span");
        modeSpan.className = "mode-tag";
        modeSpan.textContent = MODE_NAMES[chat.mode || "career"] || chat.mode || "career";
        meta.appendChild(emailSpan);
        meta.appendChild(modeSpan);

        const rightControls = document.createElement("div");
        rightControls.className = "action-group";

        const timeSpan = document.createElement("span");
        timeSpan.className = "chat-time";
        timeSpan.textContent = chat.created_at || "";

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn-sm btn-delete";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", () => deleteChat(chat.id));

        rightControls.appendChild(timeSpan);
        rightControls.appendChild(delBtn);

        top.appendChild(meta);
        top.appendChild(rightControls);

        const qBox = document.createElement("div");
        qBox.className = "chat-q";
        const qStrong = document.createElement("strong");
        qStrong.textContent = "Question: ";
        qBox.appendChild(qStrong);
        qBox.appendChild(document.createTextNode(chat.user_message || ""));

        const aBox = document.createElement("div");
        aBox.className = "chat-a";
        renderFormattedAnswer(aBox, chat.bot_response || "");

        card.appendChild(top);
        card.appendChild(qBox);
        card.appendChild(aBox);
        container.appendChild(card);
    });
}

function exportChatsCsv() {
    const rows = getFilteredChats();
    if (rows.length === 0) {
        showStatus("No chat logs to export.", true);
        return;
    }
    const escapeCsv = (val) => `"${String(val || "").replace(/"/g, '""')}"`;
    const headers = ["ID", "User Name", "Email", "Mode", "Question", "Answer", "Timestamp"];
    const lines = [
        headers.join(","),
        ...rows.map((r) =>
            [
                r.id,
                escapeCsv(r.user_name),
                escapeCsv(r.user_email),
                escapeCsv(r.mode || "career"),
                escapeCsv(r.user_message),
                escapeCsv(r.bot_response),
                escapeCsv(r.created_at),
            ].join(",")
        ),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "career_chatbot_logs.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showStatus(`Exported ${rows.length} chat logs to CSV.`);
}

async function toggleAdminRole(userId) {
    try {
        const response = await fetch(`/admin/users/${userId}/toggle-admin`, {
            method: "POST",
        });
        if (handleAuthRedirect(response)) {
            return;
        }
        const data = await parseJsonSafely(response);
        if (!response.ok) {
            showStatus((data && data.error) || "Failed to update role.", true);
            return;
        }
        showStatus((data && data.message) || "User role updated.");
        await loadAdminData();
    } catch (error) {
        console.error(error);
        showStatus("Unable to update role.", true);
    }
}

async function deleteUser(userId, userName) {
    if (!confirm(`Delete user "${userName}" and all their chat history?`)) {
        return;
    }
    try {
        const response = await fetch(`/admin/users/${userId}`, {
            method: "DELETE",
        });
        if (handleAuthRedirect(response)) {
            return;
        }
        const data = await parseJsonSafely(response);
        if (!response.ok) {
            showStatus((data && data.error) || "Failed to delete user.", true);
            return;
        }
        showStatus((data && data.message) || "User deleted.");
        await loadAdminData();
    } catch (error) {
        console.error(error);
        showStatus("Unable to delete user.", true);
    }
}

async function deleteChat(chatId) {
    if (!confirm("Delete this chat log entry?")) {
        return;
    }
    try {
        const response = await fetch(`/admin/chats/${chatId}`, {
            method: "DELETE",
        });
        if (handleAuthRedirect(response)) {
            return;
        }
        const data = await parseJsonSafely(response);
        if (!response.ok) {
            showStatus((data && data.error) || "Failed to delete chat.", true);
            return;
        }
        showStatus((data && data.message) || "Chat deleted.");
        await loadAdminData();
    } catch (error) {
        console.error(error);
        showStatus("Unable to delete chat.", true);
    }
}

async function resetPassword(userId, email) {
    const newPassword = prompt(`Enter a new password (min 6 chars) for ${email}:`);
    if (newPassword === null) {
        return;
    }
    if (newPassword.length < 6) {
        showStatus("Password must be at least 6 characters.", true);
        return;
    }
    try {
        const response = await fetch(`/admin/users/${userId}/reset-password`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: newPassword }),
        });
        if (handleAuthRedirect(response)) {
            return;
        }
        const data = await parseJsonSafely(response);
        if (!response.ok) {
            showStatus((data && data.error) || "Failed to reset password.", true);
            return;
        }
        showStatus((data && data.message) || "Password reset successfully.");
    } catch (error) {
        console.error(error);
        showStatus("Unable to reset password.", true);
    }
}

const createUserForm = document.getElementById("create-user-form");
if (createUserForm) {
    createUserForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = document.getElementById("new-user-name").value.trim();
        const email = document.getElementById("new-user-email").value.trim();
        const password = document.getElementById("new-user-password").value;
        const isAdmin = document.getElementById("new-user-admin").checked;

        try {
            const response = await fetch("/admin/users", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name, email, password, is_admin: isAdmin }),
            });
            if (handleAuthRedirect(response)) {
                return;
            }
            const data = await parseJsonSafely(response);
            if (!response.ok) {
                showStatus((data && data.error) || "Failed to create account.", true);
                return;
            }
            e.target.reset();
            showStatus((data && data.message) || "User created.");
            await loadAdminData();
        } catch (error) {
            console.error(error);
            showStatus("Unable to create user.", true);
        }
    });
}

if (userSearchInput) {
    userSearchInput.addEventListener("input", renderUsers);
}
if (userRoleFilter) {
    userRoleFilter.addEventListener("change", renderUsers);
}
if (chatSearchInput) {
    chatSearchInput.addEventListener("input", renderChats);
}
if (chatModeFilter) {
    chatModeFilter.addEventListener("change", renderChats);
}
if (chatUserFilter) {
    chatUserFilter.addEventListener("change", renderChats);
}

loadAdminData();
