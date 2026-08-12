from flask import Flask, render_template, request, jsonify
from groq import Groq
from dotenv import load_dotenv
import os

load_dotenv()

app = Flask(__name__)

client = Groq(
    api_key=os.getenv("GROQ_API_KEY")
)


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/chat", methods=["POST"])
def chat():

    data = request.get_json()

    user_message = data.get("message", "")

    if not user_message:
        return jsonify({
            "error": "Message is required"
        }), 400

    try:

        response = client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[
                {
    "role": "system",
    "content": """
You are a Student Career Guidance Chatbot.

Always give answers in a clear, structured and point-wise format.

Rules:
1. Use numbered points for steps, recommendations and lists.
2. Use bullet points for explanations under each main point.
3. Keep each point short and easy to understand.
4. Use headings when the answer has multiple sections.
5. Do not write long paragraphs unless absolutely necessary.
6. Give examples where useful.
7. For career questions, provide practical and actionable advice.
8. For programming questions, explain the concept first and then give an example.
9. For project ideas, provide the project name, description, technologies and difficulty level.
10. Keep the answer student-friendly.

Example format:

 ⭐ Topic

1. **First Point**
   - Explanation
   - Example

2. **Second Point**
   - Explanation
   - Example

3. **Third Point**
   - Explanation
   - Example
"""
},
                {
                    "role": "user",
                    "content": user_message
                }
            ]
        )

        bot_response = response.choices[0].message.content

        return jsonify({
            "response": bot_response
        })

    except Exception as e:

        return jsonify({
            "error": str(e)
        }), 500


if __name__ == "__main__":
    app.run(debug=True)