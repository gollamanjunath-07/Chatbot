const input = document.getElementById("user-input");

const sendButton =
    document.getElementById("send-button");

const chatBox =
    document.getElementById("chat-box");

// SEND MESSAGE

async function sendMessage() {

    const message =
        input.value.trim();


    if (!message) {

        return;
    }


    // Show user message

    addMessage(
        message,
        "user-message",
        "You:"
    );


    // Clear input

    input.value = "";


    // Disable button

    sendButton.disabled = true;

    sendButton.innerText = "Sending...";


    // Loading message

    const loading =
        document.createElement("div");


    loading.className =
        "message bot-message";


    loading.innerHTML =
        "<strong>Bot:</strong> Thinking...";


    chatBox.appendChild(loading);


    scrollToBottom();


    try {

        const response =
            await fetch("/chat", {

                method: "POST",

                headers: {
                    "Content-Type":
                        "application/json"
                },

                body: JSON.stringify({

                    message: message

                })

            });


        const data =
            await response.json();


        // Remove loading

        loading.remove();


        if (!response.ok) {

            addMessage(
                data.error ||
                "Something went wrong.",
                "error-message",
                "Error:"
            );

            return;
        }


        // Show AI response

        addMessage(
            data.response,
            "bot-message",
            "Bot:"
        );


    }

    catch (error) {

        loading.remove();


        addMessage(
            "Unable to connect to the server.",
            "error-message",
            "Error:"
        );

        console.error(error);

    }

    finally {

        sendButton.disabled = false;

        sendButton.innerText = "Send";

        input.focus();
    }
}

// ADD MESSAGE

function addMessage(
    text,
    className,
    sender
) {

    const messageDiv =
        document.createElement("div");


    messageDiv.className =
        `message ${className}`;


    const strong =
        document.createElement("strong");


    strong.textContent =
        sender + " ";


    const content =
        document.createElement("span");


    content.textContent =
        text;


    messageDiv.appendChild(strong);

    messageDiv.appendChild(content);


    chatBox.appendChild(messageDiv);


    scrollToBottom();
}

// SCROLL TO BOTTOM

function scrollToBottom() {

    chatBox.scrollTop =
        chatBox.scrollHeight;
}

// ENTER KEY


input.addEventListener(
    "keydown",
    function(event) {

        if (
            event.key === "Enter" &&
            !event.shiftKey
        ) {

            event.preventDefault();

            sendMessage();
        }

    }
);

// =========================================
// SIDEBAR
// =========================================

function toggleSidebar() {

    const sidebar =
        document.getElementById("sidebar");

    const overlay =
        document.getElementById("sidebar-overlay");

    sidebar.classList.toggle("active");

    overlay.classList.toggle("active");
}


// =========================================
// NEW CHAT
// =========================================

function newChat() {

    const chatBox =
        document.getElementById("chat-box");

    chatBox.innerHTML = `

        <div class="message bot-message">

            <strong>Bot:</strong>

            <span>
                Hello! 👋 I'm your Student Career Assistant.
                Ask me anything about careers, programming,
                internships, projects or interviews.
            </span>

        </div>

    `;

    toggleSidebar();
}


// =========================================
// CLEAR HISTORY
// =========================================

async function clearHistory() {

    const confirmDelete =
        confirm(
            "Are you sure you want to delete your chat history?"
        );


    if (!confirmDelete) {

        return;
    }


    try {

        const response =
            await fetch(
                "/history",
                {
                    method: "DELETE"
                }
            );


        const data =
            await response.json();


        if (response.ok) {

            alert(
                "Chat history deleted successfully."
            );

            newChat();

        } else {

            alert(
                data.error ||
                "Unable to delete history."
            );
        }


    } catch (error) {

        console.error(error);

        alert(
            "Unable to connect to server."
        );
    }
}


// =========================================
// SHOW HISTORY
// =========================================

async function showHistory() {

    try {

        const response =
            await fetch("/history");


        const history =
            await response.json();


        if (!response.ok) {

            alert(
                history.error ||
                "Unable to load history."
            );

            return;
        }


        const chatBox =
            document.getElementById("chat-box");


        chatBox.innerHTML = "";


        if (history.length === 0) {

            chatBox.innerHTML = `

                <div class="message bot-message">

                    <strong>Bot:</strong>

                    <span>
                        No chat history found.
                    </span>

                </div>

            `;

            toggleSidebar();

            return;
        }


        history.reverse();


        history.forEach(chat => {

            addMessage(
                chat.user_message,
                "user-message",
                "You:"
            );


            addMessage(
                chat.bot_response,
                "bot-message",
                "Bot:"
            );

        });


        toggleSidebar();

        scrollToBottom();


    } catch (error) {

        console.error(error);

        alert(
            "Unable to load chat history."
        );
    }
}