async function sendMessage() {

    const input = document.getElementById("user-input");
    const chatBox = document.getElementById("chat-box");

    const message = input.value.trim();

    if (!message) {
        return;
    }

    // Display user message
    const userMessage = document.createElement("div");

    userMessage.className = "message user";

    userMessage.innerHTML =
        "<strong>You:</strong> " + message;

    chatBox.appendChild(userMessage);

    input.value = "";

    // Display loading message
    const loadingMessage = document.createElement("div");

    loadingMessage.className = "message bot";

    loadingMessage.innerHTML =
        "<strong>Bot:</strong> Thinking...";

    chatBox.appendChild(loadingMessage);

    chatBox.scrollTop = chatBox.scrollHeight;

    try {

        const response = await fetch("/chat", {

            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                message: message
            })
        });

        const data = await response.json();

        if (data.response) {

            loadingMessage.innerHTML =
                "<strong>Bot:</strong> " + data.response;

        } else {

            loadingMessage.innerHTML =
                "<strong>Error:</strong> " + data.error;

        }

    } catch (error) {

        loadingMessage.innerHTML =
            "<strong>Error:</strong> Unable to connect to server.";

        console.error(error);
    }

    chatBox.scrollTop = chatBox.scrollHeight;
}


// Press Enter to send
document.getElementById("user-input")
    .addEventListener("keydown", function(event) {

        if (event.key === "Enter") {
            sendMessage();
        }

    });