from flask import (
    Flask,
    render_template,
    request,
    jsonify,
    redirect,
    url_for,
    session
)

from groq import Groq
from dotenv import load_dotenv

from werkzeug.security import (
    generate_password_hash,
    check_password_hash
)

import sqlite3
import os
load_dotenv()
app = Flask(__name__)
FLASK_SECRET_KEY = os.getenv("FLASK_SECRET_KEY")

if not FLASK_SECRET_KEY:
    raise ValueError(
        "FLASK_SECRET_KEY is missing. "
        "Add it to your .env file locally or Environment Variables on Render."
    )

app.secret_key = FLASK_SECRET_KEY
GROQ_API_KEY = os.getenv("GROQ_API_KEY")

if not GROQ_API_KEY:
    raise ValueError(
        "GROQ_API_KEY is missing. "
        "Add it to your .env file locally or Environment Variables on Render."
    )

client = Groq(
    api_key=GROQ_API_KEY
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

DATABASE = os.path.join(
    BASE_DIR,
    "chatbot.db"
)

def get_db_connection():

    conn = sqlite3.connect(DATABASE)

    # Access columns using column names
    conn.row_factory = sqlite3.Row

    # Enable foreign keys
    conn.execute("PRAGMA foreign_keys = ON")

    return conn

def init_database():

    conn = get_db_connection()

    conn.execute("""
        CREATE TABLE IF NOT EXISTS users (

            id INTEGER PRIMARY KEY AUTOINCREMENT,

            name TEXT NOT NULL,

            email TEXT UNIQUE NOT NULL,

            password TEXT NOT NULL,

            created_at TIMESTAMP
                DEFAULT CURRENT_TIMESTAMP
        )
    """)

    conn.execute("""
        CREATE TABLE IF NOT EXISTS chat_history (

            id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER NOT NULL,

            user_message TEXT NOT NULL,

            bot_response TEXT NOT NULL,

            created_at TIMESTAMP
                DEFAULT CURRENT_TIMESTAMP,

            FOREIGN KEY (user_id)
                REFERENCES users(id)
                ON DELETE CASCADE
        )
    """)


    conn.commit()

    conn.close()

    print("Database initialized successfully.")


init_database()


@app.route("/signup", methods=["GET", "POST"])
def signup():

    if request.method == "GET":

        return render_template(
            "signup.html"
        )

    name = request.form.get(
        "name",
        ""
    ).strip()


    email = request.form.get(
        "email",
        ""
    ).strip().lower()


    password = request.form.get(
        "password",
        ""
    )

    if not name:

        return render_template(
            "signup.html",
            error="Please enter your name."
        )


    if not email:

        return render_template(
            "signup.html",
            error="Please enter your email."
        )


    if not password:

        return render_template(
            "signup.html",
            error="Please enter a password."
        )


    if len(password) < 6:

        return render_template(
            "signup.html",
            error="Password must contain at least 6 characters."
        )

    conn = get_db_connection()

    existing_user = conn.execute(
        """
        SELECT id
        FROM users
        WHERE email = ?
        """,
        (email,)
    ).fetchone()


    if existing_user:

        conn.close()

        return render_template(
            "signup.html",
            error="This email is already registered."
        )

    hashed_password = generate_password_hash(
        password,
        method="pbkdf2:sha256"
    )

    cursor = conn.execute(
        """
        INSERT INTO users
        (
            name,
            email,
            password
        )

        VALUES (?, ?, ?)
        """,
        (
            name,
            email,
            hashed_password
        )
    )


    conn.commit()

    user_id = cursor.lastrowid


    conn.close()

    session["user_id"] = user_id

    session["user_name"] = name

    session["user_email"] = email
    return redirect(
        url_for("home")
    )
@app.route("/login", methods=["GET", "POST"])
def login():

    if request.method == "GET":

        return render_template(
            "login.html"
        )


    try:

        email = request.form.get(
            "email",
            ""
        ).strip().lower()


        password = request.form.get(
            "password",
            ""
        )


        print(
            "LOGIN ATTEMPT:",
            email
        )

        conn = get_db_connection()

        user = conn.execute(
            """
            SELECT *
            FROM users
            WHERE email = ?
            """,
            (email,)
        ).fetchone()


        conn.close()

        if user is None:

            return render_template(
                "login.html",
                error="Invalid email or password"
            )

        if not check_password_hash(
            user["password"],
            password
        ):

            return render_template(
                "login.html",
                error="Invalid email or password"
            )

        session["user_id"] = user["id"]

        session["user_name"] = user["name"]

        session["user_email"] = user["email"]

        return redirect(
            url_for("home")
        )


    except Exception as e:

        app.logger.exception(
            "LOGIN ERROR"
        )

        return (
            f"Login error: {str(e)}",
            500
        )


@app.route("/")
def home():

    if "user_id" not in session:

        return redirect(
            url_for("login")
        )

    return render_template(
        "index.html",
        user_name=session["user_name"]
    )

@app.route("/chat", methods=["POST"])
def chat():

    if "user_id" not in session:

        return jsonify({
            "error": "Please sign in first."
        }), 401

    data = request.get_json()


    if not data:

        return jsonify({
            "error": "Invalid request."
        }), 400

    user_message = data.get(
        "message",
        ""
    ).strip()


    if not user_message:

        return jsonify({
            "error": "Message cannot be empty."
        }), 400


    try:
        conn = get_db_connection()


        previous_chats = conn.execute(
            """
            SELECT
                user_message,
                bot_response

            FROM chat_history

            WHERE user_id = ?

            ORDER BY id DESC

            LIMIT 10
            """,
            (
                session["user_id"],
            )
        ).fetchall()


        conn.close()

        messages = [

            {
                "role": "system",

                "content": """
You are a helpful Student Career Guidance Assistant.

Your purpose is to help college students with:

1. Career guidance
2. Data Science
3. Artificial Intelligence
4. Machine Learning
5. Python
6. SQL
7. Programming
8. Data Structures and Algorithms
9. Projects
10. Internships
11. Resume preparation
12. Interview preparation
13. Technical skills
14. Learning roadmaps

IMPORTANT RESPONSE FORMAT:

- Give clear and simple answers.
- Use numbered points for multiple points.
- Put every numbered point on a separate line.
- Do not mix multiple points into one paragraph.
- Use headings when appropriate.
- Use examples when useful.
- Explain technical concepts in a student-friendly way.
- If the user asks for steps, provide step-by-step instructions.
"""
            }

        ]

        for item in reversed(previous_chats):

            messages.append({

                "role": "user",

                "content":
                    item["user_message"]

            })


            messages.append({

                "role": "assistant",

                "content":
                    item["bot_response"]

            })

        messages.append({

            "role": "user",

            "content": user_message

        })

        response = client.chat.completions.create(

            model="openai/gpt-oss-20b",

            messages=messages,

            temperature=0.4,

            max_completion_tokens=1024
        )

        bot_response = (
            response
            .choices[0]
            .message
            .content
        )

        conn = get_db_connection()


        conn.execute(
            """
            INSERT INTO chat_history
            (
                user_id,
                user_message,
                bot_response
            )

            VALUES (?, ?, ?)
            """,
            (
                session["user_id"],
                user_message,
                bot_response
            )
        )


        conn.commit()

        conn.close()

        return jsonify({

            "response":
                bot_response

        })


    except Exception as e:

        print()
        print("=" * 60)
        print("GROQ ERROR")
        print("=" * 60)
        print(repr(e))
        print("=" * 60)
        print()


        return jsonify({

            "error":
                str(e)

        }), 500

@app.route("/history", methods=["GET"])
def history():
    if "user_id" not in session:

        return jsonify({

            "error":
                "Please sign in first."

        }), 401
    conn = get_db_connection()


    rows = conn.execute(
        """
        SELECT
            id,
            user_message,
            bot_response,
            created_at

        FROM chat_history

        WHERE user_id = ?

        ORDER BY id DESC
        """,
        (
            session["user_id"],
        )
    ).fetchall()


    conn.close()

    history_data = []


    for row in rows:

        history_data.append({

            "id":
                row["id"],

            "user_message":
                row["user_message"],

            "bot_response":
                row["bot_response"],

            "created_at":
                row["created_at"]

        })


    return jsonify(
        history_data
    )
@app.route("/history", methods=["DELETE"])
def delete_history():
    if "user_id" not in session:

        return jsonify({

            "error":
                "Please sign in first."

        }), 401

    conn = get_db_connection()


    conn.execute(
        """
        DELETE FROM chat_history

        WHERE user_id = ?
        """,
        (
            session["user_id"],
        )
    )


    conn.commit()

    conn.close()


    return jsonify({

        "message":
            "Chat history deleted successfully."

    })

@app.route("/logout")
def logout():
    session.clear()
    return redirect(
        url_for("login")
    )

@app.route("/database-test")
def database_test():

    if "user_id" not in session:

        return jsonify({

            "error":
                "Please sign in first."

        }), 401

    conn = get_db_connection()

    user = conn.execute(
        """
        SELECT
            id,
            name,
            email,
            created_at

        FROM users

        WHERE id = ?
        """,
        (
            session["user_id"],
        )
    ).fetchone()

    chat_count = conn.execute(
        """
        SELECT COUNT(*) AS count

        FROM chat_history

        WHERE user_id = ?
        """,
        (
            session["user_id"],
        )
    ).fetchone()


    conn.close()

    return jsonify({

        "user": {

            "id":
                user["id"],

            "name":
                user["name"],

            "email":
                user["email"],

            "created_at":
                user["created_at"]

        },

        "total_chats":
            chat_count["count"]

    })
if __name__ == "__main__":

    print()
    print("=" * 60)
    print("STUDENT CAREER CHATBOT")
    print("=" * 60)
    print(
        "Database:",
        DATABASE
    )
    print(
        "Server: http://127.0.0.1:5001"
    )
    print("=" * 60)
    print()


    # Render provides PORT automatically.
    # Local development uses 5000.

    port = int(
        os.environ.get(
            "PORT",
            5001
        )
    )


    app.run(

        host="0.0.0.0",

        port=port,

        debug=False
    )