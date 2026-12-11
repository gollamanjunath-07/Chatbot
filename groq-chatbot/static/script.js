const input = document.getElementById("user-input");
const sendButton = document.getElementById("send-button");
const chatBox = document.getElementById("chat-box");
const sidebar = document.getElementById("sidebar");
const overlay = document.getElementById("sidebar-overlay");
const sessionsList = document.getElementById("sessions-list");
const modeSubtitle = document.getElementById("active-mode-subtitle");
const profileModal = document.getElementById("profile-modal");

const MODE_LABELS = {
    career: "🎯 Career Guidance",
    resume: "📄 Resume & LinkedIn",
    coding: "💻 DSA & Coding Tutor",
    projects: "🛠️ Project Builder",
    interview: "🎤 Mock Interview",
};

let activeMode = "career";
let activeSessionId = null;
let isSending = false;
let currentProfile = window.INITIAL_PROFILE || {
    degree_year: "",
    target_role: "",
    skills: "",
};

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

function setMode(mode) {
    if (!MODE_LABELS[mode]) {
        mode = "career";
    }
    activeMode = mode;

    document.querySelectorAll(".mode-pill").forEach((pill) => {
        pill.classList.toggle("active", pill.dataset.mode === mode);
    });

    if (modeSubtitle) {
        modeSubtitle.textContent = `Mode: ${MODE_LABELS[mode]}`;
    }
}

async function loadSessions() {
    try {
        const response = await fetch("/sessions");
        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }
        const sessions = await parseJsonSafely(response);
        if (!response.ok || !Array.isArray(sessions)) {
            sessionsList.innerHTML = "";
            const err = document.createElement("div");
            err.className = "sessions-empty";
            err.textContent = "Unable to load saved chats.";
            sessionsList.appendChild(err);
            return;
        }

        sessionsList.innerHTML = "";
        if (sessions.length === 0) {
            const empty = document.createElement("div");
            empty.className = "sessions-empty";
            empty.textContent = "No conversations yet. Ask your first career question!";
            sessionsList.appendChild(empty);
            return;
        }

        sessions.forEach((sess) => {
            const row = document.createElement("div");
            row.className = `session-row ${sess.id === activeSessionId ? "active" : ""}`;

            const openBtn = document.createElement("button");
            openBtn.type = "button";
            openBtn.className = "session-open-btn";
            openBtn.title = sess.title;
            openBtn.textContent = sess.title;
            openBtn.addEventListener("click", () => openSession(sess.id));

            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "session-del-btn";
            delBtn.title = "Delete conversation";
            delBtn.textContent = "✕";
            delBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                deleteSession(sess.id);
            });

            row.appendChild(openBtn);
            row.appendChild(delBtn);
            sessionsList.appendChild(row);
        });
    } catch (error) {
        console.error(error);
    }
}

async function openSession(sessionId) {
    try {
        const response = await fetch(`/sessions/${sessionId}`);
        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }
        const data = await parseJsonSafely(response);
        if (!response.ok || !data) {
            return;
        }

        activeSessionId = data.session.id;
        setMode(data.session.mode || "career");
        chatBox.innerHTML = "";

        if (!data.messages || data.messages.length === 0) {
            renderWelcomeMessage();
        } else {
            data.messages.forEach((msg) => {
                addMessage(msg.user_message, "user-message", "You:");
                addMessage(msg.bot_response, "bot-message", "Bot:", msg.mode || activeMode);
            });
        }

        closeSidebar();
        await loadSessions();
        scrollToBottom();
    } catch (error) {
        console.error(error);
    }
}

async function deleteSession(sessionId) {
    try {
        const response = await fetch(`/sessions/${sessionId}`, { method: "DELETE" });
        if (!response.ok) {
            return;
        }
        if (activeSessionId === sessionId) {
            activeSessionId = null;
            renderWelcomeMessage();
        }
        await loadSessions();
    } catch (error) {
        console.error(error);
    }
}

async function sendMessage(presetText = null, forcedMode = null) {
    if (isSending) {
        return;
    }

    if (forcedMode) {
        setMode(forcedMode);
    }

    const message = (presetText !== null ? presetText : input.value).trim();
    if (!message) {
        return;
    }

    isSending = true;
    addMessage(message, "user-message", "You:");

    if (presetText === null) {
        input.value = "";
    }

    sendButton.disabled = true;
    sendButton.innerText = "Sending...";

    const loading = document.createElement("div");
    loading.className = "message bot-message loading-message";
    const loadingHeader = document.createElement("div");
    loadingHeader.className = "answer-header";
    const loadingBadge = document.createElement("span");
    loadingBadge.className = "answer-badge";
    loadingBadge.textContent = MODE_LABELS[activeMode] || "🎓 Career Guide";
    loadingHeader.appendChild(loadingBadge);

    const loadingBody = document.createElement("div");
    loadingBody.className = "answer-body";
    const loadingParagraph = document.createElement("p");
    loadingParagraph.className = "answer-paragraph thinking-dots";
    loadingParagraph.textContent = "Preparing your answer...";
    loadingBody.appendChild(loadingParagraph);

    loading.appendChild(loadingHeader);
    loading.appendChild(loadingBody);
    chatBox.appendChild(loading);
    scrollToBottom();

    try {
        const response = await fetch("/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                message,
                mode: activeMode,
                session_id: activeSessionId,
            }),
        });

        const data = await parseJsonSafely(response);
        loading.remove();

        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }

        if (!response.ok || !data || !data.response) {
            addMessage(
                (data && data.error) || "Something went wrong. Please try again.",
                "error-message",
                "Error:"
            );
            return;
        }

        const isNewSession = activeSessionId !== data.session_id;
        activeSessionId = data.session_id;
        addMessage(data.response, "bot-message", "Bot:", data.mode || activeMode);
        if (isNewSession) {
            await loadSessions();
        }
    } catch (error) {
        loading.remove();
        addMessage("Unable to connect to the server.", "error-message", "Error:");
        console.error(error);
    } finally {
        isSending = false;
        sendButton.disabled = false;
        sendButton.innerText = "Send ➤";
        input.focus();
    }
}

function appendInlineTokens(container, line) {
    const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(line)) !== null) {
        if (match.index > lastIndex) {
            container.appendChild(
                document.createTextNode(line.slice(lastIndex, match.index))
            );
        }

        const token = match[0];
        if (token.startsWith("**") && token.endsWith("**")) {
            const b = document.createElement("strong");
            b.textContent = token.slice(2, -2);
            container.appendChild(b);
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

function renderTable(container, tableRows) {
    if (tableRows.length === 0) {
        return;
    }
    const wrap = document.createElement("div");
    wrap.className = "answer-table-wrap";
    const table = document.createElement("table");
    table.className = "answer-table";

    let bodyStart = 0;
    const isSeparatorRow = (cells) => cells.every((c) => /^:?-{2,}:?$/.test(c));

    if (tableRows.length >= 2 && isSeparatorRow(tableRows[1])) {
        const thead = document.createElement("thead");
        const tr = document.createElement("tr");
        tableRows[0].forEach((cell) => {
            const th = document.createElement("th");
            appendInlineTokens(th, cell);
            tr.appendChild(th);
        });
        thead.appendChild(tr);
        table.appendChild(thead);
        bodyStart = 2;
    }

    const tbody = document.createElement("tbody");
    for (let i = bodyStart; i < tableRows.length; i++) {
        if (isSeparatorRow(tableRows[i])) {
            continue;
        }
        const tr = document.createElement("tr");
        tableRows[i].forEach((cell) => {
            const td = document.createElement("td");
            appendInlineTokens(td, cell);
            tr.appendChild(td);
        });
        tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    container.appendChild(wrap);
}

function renderPointwiseAnswer(container, text) {
    const lines = String(text).replace(/\r\n/g, "\n").split("\n");
    let currentOrderedList = null;
    let currentSubList = null;
    let currentBulletList = null;
    let inCodeBlock = false;
    let codeLines = [];
    let tableRows = [];

    function flushLists() {
        currentOrderedList = null;
        currentSubList = null;
        currentBulletList = null;
    }

    function flushTable() {
        if (tableRows.length > 0) {
            renderTable(container, tableRows);
            tableRows = [];
        }
    }

    function flushCodeBlock() {
        if (codeLines.length === 0) {
            return;
        }
        const pre = document.createElement("pre");
        pre.className = "answer-code";
        const code = document.createElement("code");
        code.textContent = codeLines.join("\n");
        pre.appendChild(code);
        container.appendChild(pre);
        codeLines = [];
    }

    lines.forEach((rawLine) => {
        const leadingSpaces = (rawLine.match(/^(\s*)/) || ["", ""])[1]
            .replace(/\t/g, "  ").length;
        const trimmed = rawLine.trim();

        if (trimmed.startsWith("```")) {
            flushTable();
            flushLists();
            if (inCodeBlock) {
                flushCodeBlock();
                inCodeBlock = false;
            } else {
                inCodeBlock = true;
            }
            return;
        }

        if (inCodeBlock) {
            codeLines.push(rawLine);
            return;
        }

        if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
            flushLists();
            const cells = trimmed
                .slice(1, -1)
                .split("|")
                .map((c) => c.trim());
            tableRows.push(cells);
            return;
        } else {
            flushTable();
        }

        if (!trimmed) {
            return;
        }

        if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
            flushLists();
            const hr = document.createElement("hr");
            hr.className = "answer-divider";
            container.appendChild(hr);
            return;
        }

        const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
        if (headingMatch) {
            flushLists();
            const heading = document.createElement("div");
            heading.className = "answer-heading";
            appendInlineTokens(heading, headingMatch[1]);
            container.appendChild(heading);
            return;
        }

        const orderedMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
        if (orderedMatch) {
            if (leadingSpaces >= 2 && currentOrderedList && currentOrderedList.lastElementChild) {
                if (!currentSubList) {
                    currentSubList = document.createElement("ul");
                    currentSubList.className = "answer-bullets";
                    currentOrderedList.lastElementChild.appendChild(currentSubList);
                }
                const li = document.createElement("li");
                appendInlineTokens(li, orderedMatch[1]);
                currentSubList.appendChild(li);
                return;
            }

            currentSubList = null;
            currentBulletList = null;
            if (!currentOrderedList) {
                currentOrderedList = document.createElement("ol");
                currentOrderedList.className = "answer-list";
                container.appendChild(currentOrderedList);
            }
            const li = document.createElement("li");
            appendInlineTokens(li, orderedMatch[1]);
            currentOrderedList.appendChild(li);
            return;
        }

        const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
        if (bulletMatch) {
            if (currentOrderedList && currentOrderedList.lastElementChild) {
                if (!currentSubList) {
                    currentSubList = document.createElement("ul");
                    currentSubList.className = "answer-bullets";
                    currentOrderedList.lastElementChild.appendChild(currentSubList);
                }
                const li = document.createElement("li");
                appendInlineTokens(li, bulletMatch[1]);
                currentSubList.appendChild(li);
                return;
            }

            if (!currentBulletList) {
                currentBulletList = document.createElement("ul");
                currentBulletList.className = "answer-bullets";
                container.appendChild(currentBulletList);
            }
            const li = document.createElement("li");
            appendInlineTokens(li, bulletMatch[1]);
            currentBulletList.appendChild(li);
            return;
        }

        flushLists();
        const p = document.createElement("p");
        p.className = "answer-paragraph";
        appendInlineTokens(p, trimmed);
        container.appendChild(p);
    });

    flushTable();
    if (inCodeBlock) {
        flushCodeBlock();
    }
}

function addMessage(text, className, sender, mode = activeMode) {
    const messageDiv = document.createElement("div");
    messageDiv.className = `message ${className}`;

    if (className === "bot-message") {
        const header = document.createElement("div");
        header.className = "answer-header";

        const badge = document.createElement("span");
        badge.className = "answer-badge";
        badge.textContent = MODE_LABELS[mode] || "🎓 Career Guide";
        header.appendChild(badge);

        const actions = document.createElement("div");
        actions.className = "answer-actions";

        const body = document.createElement("div");
        body.className = "answer-body";
        renderPointwiseAnswer(body, text);

        const scrollToggleBtn = document.createElement("button");
        scrollToggleBtn.type = "button";
        scrollToggleBtn.className = "expand-answer-btn";
        scrollToggleBtn.textContent = "Expand";
        scrollToggleBtn.title = "Switch between scrollable box and full view";
        scrollToggleBtn.addEventListener("click", () => {
            const isExpanded = body.classList.toggle("expanded");
            scrollToggleBtn.textContent = isExpanded ? "Scroll Box" : "Expand";
        });

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "copy-answer-btn";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", async () => {
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(text);
                } else {
                    const helper = document.createElement("textarea");
                    helper.value = text;
                    helper.style.position = "fixed";
                    helper.style.opacity = "0";
                    document.body.appendChild(helper);
                    helper.select();
                    document.execCommand("copy");
                    helper.remove();
                }
                copyBtn.textContent = "Copied!";
                setTimeout(() => {
                    copyBtn.textContent = "Copy";
                }, 1500);
            } catch {
                copyBtn.textContent = "Copy";
            }
        });

        actions.appendChild(scrollToggleBtn);
        actions.appendChild(copyBtn);
        header.appendChild(actions);

        messageDiv.appendChild(header);
        messageDiv.appendChild(body);
    } else {
        const strong = document.createElement("strong");
        strong.className = "sender-label";
        strong.textContent = sender + " ";

        const content = document.createElement("span");
        content.className = "message-content";
        content.textContent = text;

        messageDiv.appendChild(strong);
        messageDiv.appendChild(content);
    }

    chatBox.appendChild(messageDiv);
    scrollToBottom();
}

function scrollToBottom() {
    chatBox.scrollTop = chatBox.scrollHeight;
}

if (input) {
    input.addEventListener("keydown", function (event) {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            sendMessage();
        }
    });
}

document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
        closeSidebar();
        closeProfileModal();
    }
});

function toggleSidebar() {
    if (!sidebar || !overlay) {
        return;
    }
    sidebar.classList.toggle("active");
    overlay.classList.toggle("active");
}

function closeSidebar() {
    if (!sidebar || !overlay) {
        return;
    }
    sidebar.classList.remove("active");
    overlay.classList.remove("active");
}

function openProfileModal() {
    document.getElementById("profile-degree").value = currentProfile.degree_year || "";
    document.getElementById("profile-role").value = currentProfile.target_role || "";
    document.getElementById("profile-skills").value = currentProfile.skills || "";
    profileModal.classList.remove("hidden");
    closeSidebar();
}

function closeProfileModal() {
    profileModal.classList.add("hidden");
}

const profileForm = document.getElementById("profile-form");
if (profileForm) {
    profileForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const degree_year = document.getElementById("profile-degree").value.trim();
        const target_role = document.getElementById("profile-role").value.trim();
        const skills = document.getElementById("profile-skills").value.trim();

        try {
            const response = await fetch("/profile", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ degree_year, target_role, skills }),
            });
            if (response.status === 401) {
                window.location.href = "/login";
                return;
            }
            const data = await parseJsonSafely(response);
            if (!response.ok || !data) {
                addMessage(
                    (data && data.error) || "Unable to save career profile.",
                    "error-message",
                    "Error:"
                );
                return;
            }
            currentProfile = data.profile;
            const goalEl = document.getElementById("sidebar-goal");
            if (goalEl) {
                goalEl.textContent = target_role
                    ? `Goal: ${target_role}`
                    : "Set your career goal →";
            }
            closeProfileModal();
            if (activeSessionId === null) {
                renderWelcomeMessage();
            }
        } catch (error) {
            console.error(error);
            addMessage("Unable to connect to server.", "error-message", "Error:");
        }
    });
}

function renderWelcomeMessage(customText = null) {
    chatBox.innerHTML = "";

    if (customText) {
        addMessage(customText, "bot-message", "Bot:", activeMode);
        return;
    }

    const hub = document.createElement("section");
    hub.className = "welcome-hub";

    const hero = document.createElement("div");
    hero.className = "welcome-hero";

    const pill = document.createElement("span");
    pill.className = "welcome-pill";
    pill.textContent = currentProfile.target_role
        ? `🎓 Personalized for ${currentProfile.target_role}`
        : "🎓 Student Career Studio";

    const title = document.createElement("h2");
    title.className = "welcome-title";
    title.textContent = "What would you like to work on today?";

    const subtitle = document.createElement("p");
    subtitle.className = "welcome-subtitle";
    subtitle.textContent =
        "Pick a starter card below or type your own question to get clear, step-by-step career guidance.";

    hero.appendChild(pill);
    hero.appendChild(title);
    hero.appendChild(subtitle);
    hub.appendChild(hero);

    const grid = document.createElement("div");
    grid.className = "prompt-cards-grid";

    const presets = [
        {
            icon: "🎯",
            title: "Internship Roadmap",
            desc: "3-month Python, DSA & project timeline",
            prompt: "Give me a 3-month roadmap for landing a tech internship.",
            mode: "career",
        },
        {
            icon: "📄",
            title: "Resume Bullet Boost",
            desc: "Write strong ATS-friendly project bullets",
            prompt: "How do I write impactful project bullets on a student resume?",
            mode: "resume",
        },
        {
            icon: "💻",
            title: "DSA Study Plan",
            desc: "Topic-by-topic coding practice sequence",
            prompt: "Give me a beginner-friendly DSA practice order with Python.",
            mode: "coding",
        },
        {
            icon: "🛠️",
            title: "Portfolio Projects",
            desc: "Standout projects with tech stack ideas",
            prompt: "Suggest 3 standout portfolio projects for students.",
            mode: "projects",
        },
        {
            icon: "🎤",
            title: "Mock Interview",
            desc: "Practice technical & behavioral Q&A",
            prompt: "Ask me 3 technical + behavioral interview questions with tips.",
            mode: "interview",
        },
        {
            icon: "📊",
            title: "SQL & Data Prep",
            desc: "Core SQL queries & analytics skills",
            prompt: "What SQL concepts and practice topics should I master for data roles?",
            mode: "coding",
        },
    ];

    presets.forEach((item) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "prompt-card";
        card.addEventListener("click", () => sendMessage(item.prompt, item.mode));

        const iconBox = document.createElement("span");
        iconBox.className = "prompt-card-icon";
        iconBox.textContent = item.icon;

        const textBox = document.createElement("span");
        textBox.className = "prompt-card-text";

        const cardTitle = document.createElement("strong");
        cardTitle.textContent = item.title;

        const cardDesc = document.createElement("small");
        cardDesc.textContent = item.desc;

        textBox.appendChild(cardTitle);
        textBox.appendChild(cardDesc);

        const arrow = document.createElement("span");
        arrow.className = "prompt-card-arrow";
        arrow.textContent = "→";

        card.appendChild(iconBox);
        card.appendChild(textBox);
        card.appendChild(arrow);
        grid.appendChild(card);
    });

    hub.appendChild(grid);
    chatBox.appendChild(hub);
}

function newChat() {
    activeSessionId = null;
    renderWelcomeMessage();
    closeSidebar();
    loadSessions();
}

async function clearHistory() {
    const confirmDelete = confirm(
        "Are you sure you want to delete all saved conversations?"
    );
    if (!confirmDelete) {
        return;
    }

    try {
        const response = await fetch("/history", { method: "DELETE" });
        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }
        const data = await parseJsonSafely(response);
        if (response.ok) {
            activeSessionId = null;
            renderWelcomeMessage(
                "1. **All Conversations Cleared:** Your history has been removed.\n2. **Start Fresh:** Pick a career mode above and ask your next question."
            );
            closeSidebar();
            await loadSessions();
        } else {
            addMessage(
                (data && data.error) || "Unable to clear history.",
                "error-message",
                "Error:"
            );
        }
    } catch (error) {
        console.error(error);
        addMessage("Unable to connect to server.", "error-message", "Error:");
    }
}

renderWelcomeMessage();
loadSessions();
