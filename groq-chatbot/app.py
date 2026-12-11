import os
import re
import sqlite3
from functools import wraps

from dotenv import load_dotenv
from flask import (
    Flask,
    jsonify,
    redirect,
    render_template,
    request,
    session,
    url_for,
)
from groq import Groq
from werkzeug.security import check_password_hash, generate_password_hash

load_dotenv()

app = Flask(__name__)

FLASK_SECRET_KEY = os.getenv("FLASK_SECRET_KEY")
if not FLASK_SECRET_KEY:
    raise ValueError(
        "FLASK_SECRET_KEY is missing. "
        "Add it to your .env file locally or Environment Variables on Render."
    )

app.secret_key = FLASK_SECRET_KEY
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0
app.config["TEMPLATES_AUTO_RELOAD"] = True

GROQ_API_KEY = os.getenv("GROQ_API_KEY")
if not GROQ_API_KEY:
    raise ValueError(
        "GROQ_API_KEY is missing. "
        "Add it to your .env file locally or Environment Variables on Render."
    )

GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@gmail.com").strip().lower()
ADMIN_DEFAULT_PASSWORD = os.getenv("ADMIN_DEFAULT_PASSWORD", "Admin@123")
client = Groq(api_key=GROQ_API_KEY)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATABASE = os.path.join(BASE_DIR, "chatbot.db")

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

CAREER_MODES = {
    "career": {
        "label": "Career Guidance",
        "instruction": (
            "Focus on career paths, role comparisons, learning roadmaps, "
            "skill-gap analysis, and actionable next steps for students."
        ),
    },
    "resume": {
        "label": "Resume & LinkedIn",
        "instruction": (
            "Focus on ATS-friendly resume structure, quantified impact bullets, "
            "project descriptions, and LinkedIn profile optimization for students."
        ),
    },
    "coding": {
        "label": "DSA & Coding Tutor",
        "instruction": (
            "Focus on Python, SQL, Data Structures, Algorithms, time/space complexity, "
            "and clear annotated code examples."
        ),
    },
    "projects": {
        "label": "Project Builder",
        "instruction": (
            "Focus on practical portfolio project ideas, tech stacks, folder architecture, "
            "milestones, and deployment tips that impress recruiters."
        ),
    },
    "interview": {
        "label": "Mock Interview",
        "instruction": (
            "Focus on technical and behavioral interview questions, structured answer frameworks "
            "(like STAR), common pitfalls, and practice drills."
        ),
    },
}

BASE_SYSTEM_PROMPT = """
You are an expert Student Career Guidance Chatbot helping college students succeed in tech and analytics careers.

STRICT POINTWISE RESPONSE FORMAT:
- Format your entire answer strictly in clean, structured points (never write long paragraphs).
- Start with a concise heading using `### Heading`.
- Put every main point on its own numbered line (`1. **Point Title**: Clear, actionable explanation.`).
- Use indented bullet sub-points (`  - Sub-point or concrete example`) beneath numbered points for details, steps, or examples (avoid nested numbered lists).
- Highlight key terms in **bold** and tools/commands/code in `backticks`.
- When sharing code, include a concise fenced code block (```python ... ```) followed by pointwise takeaways.
""".strip()


def get_db_connection():
    """Create a SQLite connection configured with Row access and foreign keys."""
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_database():
    """Initialize required database tables, migrate legacy rows, and seed admin account."""
    conn = get_db_connection()
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password TEXT NOT NULL,
                is_admin INTEGER NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )

        user_cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(users)").fetchall()
        }
        if "is_admin" not in user_cols:
            conn.execute(
                "ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0"
            )

        if ADMIN_EMAIL:
            existing_admin = conn.execute(
                "SELECT id FROM users WHERE LOWER(email) = ?",
                (ADMIN_EMAIL,),
            ).fetchone()
            if existing_admin:
                conn.execute(
                    "UPDATE users SET is_admin = 1 WHERE id = ?",
                    (existing_admin["id"],),
                )
            elif ADMIN_DEFAULT_PASSWORD:
                conn.execute(
                    "INSERT INTO users (name, email, password, is_admin) VALUES (?, ?, ?, 1)",
                    (
                        "Admin",
                        ADMIN_EMAIL,
                        generate_password_hash(
                            ADMIN_DEFAULT_PASSWORD, method="pbkdf2:sha256"
                        ),
                    ),
                )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS student_profiles (
                user_id INTEGER PRIMARY KEY,
                degree_year TEXT NOT NULL DEFAULT '',
                target_role TEXT NOT NULL DEFAULT '',
                skills TEXT NOT NULL DEFAULT '',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS chat_sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'career',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS chat_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                session_id INTEGER,
                mode TEXT NOT NULL DEFAULT 'career',
                user_message TEXT NOT NULL,
                bot_response TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )

        chat_cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(chat_history)").fetchall()
        }
        if "session_id" not in chat_cols:
            conn.execute("ALTER TABLE chat_history ADD COLUMN session_id INTEGER")
        if "mode" not in chat_cols:
            conn.execute(
                "ALTER TABLE chat_history ADD COLUMN mode TEXT NOT NULL DEFAULT 'career'"
            )

        # Group any legacy un-sessioned chats into a default session per user.
        orphan_users = conn.execute(
            "SELECT DISTINCT user_id FROM chat_history WHERE session_id IS NULL"
        ).fetchall()
        for row in orphan_users:
            uid = row["user_id"]
            first_msg = conn.execute(
                "SELECT user_message FROM chat_history WHERE user_id = ? AND session_id IS NULL ORDER BY id ASC LIMIT 1",
                (uid,),
            ).fetchone()
            title = (
                (first_msg["user_message"][:42] + "...")
                if first_msg and len(first_msg["user_message"]) > 42
                else (first_msg["user_message"] if first_msg else "Previous Chats")
            )
            cursor = conn.execute(
                "INSERT INTO chat_sessions (user_id, title, mode) VALUES (?, ?, 'career')",
                (uid, title),
            )
            conn.execute(
                "UPDATE chat_history SET session_id = ? WHERE user_id = ? AND session_id IS NULL",
                (cursor.lastrowid, uid),
            )

        conn.commit()
    finally:
        conn.close()
    print("Database initialized successfully.")


init_database()


def get_current_user():
    """Fetch the logged-in user row from SQLite, or None if missing/logged out."""
    user_id = session.get("user_id")
    if not user_id:
        return None
    conn = get_db_connection()
    try:
        return conn.execute(
            "SELECT id, name, email, is_admin, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
    finally:
        conn.close()


def get_student_profile(conn, user_id):
    """Fetch student career profile dict for personalization."""
    row = conn.execute(
        "SELECT degree_year, target_role, skills FROM student_profiles WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    if row is None:
        return {"degree_year": "", "target_role": "", "skills": ""}
    return {
        "degree_year": row["degree_year"],
        "target_role": row["target_role"],
        "skills": row["skills"],
    }


def build_system_prompt(mode, profile):
    """Build mode-aware, profile-personalized system prompt."""
    mode_info = CAREER_MODES.get(mode, CAREER_MODES["career"])
    parts = [
        BASE_SYSTEM_PROMPT,
        f"ACTIVE ADVISOR MODE: {mode_info['label']}\n{mode_info['instruction']}",
    ]

    profile_lines = []
    if profile.get("degree_year"):
        profile_lines.append(f"- Education / Year: {profile['degree_year']}")
    if profile.get("target_role"):
        profile_lines.append(f"- Target Career Role: {profile['target_role']}")
    if profile.get("skills"):
        profile_lines.append(f"- Current Skills: {profile['skills']}")

    if profile_lines:
        parts.append(
            "STUDENT PROFILE (tailor your guidance to this background):\n"
            + "\n".join(profile_lines)
        )
    return "\n\n".join(parts)


def admin_required(api=False):
    """Decorator enforcing authenticated admin access verified against SQLite."""
    def decorator(view_func):
        @wraps(view_func)
        def wrapped(*args, **kwargs):
            user = get_current_user()
            if user is None:
                session.clear()
                if api:
                    return jsonify({"error": "Please sign in first."}), 401
                return redirect(url_for("login"))

            if not user["is_admin"]:
                if api:
                    return jsonify({"error": "Admin access required."}), 403
                return redirect(url_for("home"))

            session["is_admin"] = True
            return view_func(*args, **kwargs)

        return wrapped

    return decorator


@app.route("/signup", methods=["GET", "POST"])
def signup():
    if request.method == "GET":
        if "user_id" in session:
            return redirect(url_for("home"))
        return render_template("signup.html")

    name = request.form.get("name", "").strip()
    email = request.form.get("email", "").strip().lower()
    password = request.form.get("password", "")
    target_role = request.form.get("target_role", "").strip()[:100]

    if not name:
        return render_template("signup.html", error="Please enter your name.")
    if len(name) > 100:
        return render_template(
            "signup.html", error="Name must be 100 characters or fewer."
        )
    if not email or not EMAIL_REGEX.match(email):
        return render_template(
            "signup.html", error="Please enter a valid email address."
        )
    if not password:
        return render_template("signup.html", error="Please enter a password.")
    if len(password) < 6:
        return render_template(
            "signup.html", error="Password must contain at least 6 characters."
        )

    hashed_password = generate_password_hash(password, method="pbkdf2:sha256")
    conn = get_db_connection()
    try:
        existing_user = conn.execute(
            "SELECT id FROM users WHERE email = ?",
            (email,),
        ).fetchone()
        if existing_user:
            return render_template(
                "signup.html", error="This email is already registered."
            )

        is_admin = 1 if (ADMIN_EMAIL and email == ADMIN_EMAIL) else 0
        cursor = conn.execute(
            "INSERT INTO users (name, email, password, is_admin) VALUES (?, ?, ?, ?)",
            (name, email, hashed_password, is_admin),
        )
        user_id = cursor.lastrowid

        if target_role:
            conn.execute(
                "INSERT INTO student_profiles (user_id, target_role) VALUES (?, ?)",
                (user_id, target_role),
            )
        conn.commit()
    except sqlite3.IntegrityError:
        return render_template(
            "signup.html", error="This email is already registered."
        )
    except Exception:
        app.logger.exception("SIGNUP ERROR")
        return (
            render_template(
                "signup.html",
                error="Unable to create account right now. Please try again.",
            ),
            500,
        )
    finally:
        conn.close()

    session["user_id"] = user_id
    session["user_name"] = name
    session["user_email"] = email
    session["is_admin"] = bool(is_admin)
    return redirect(url_for("home"))


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "GET":
        if "user_id" in session:
            return redirect(url_for("home"))
        return render_template("login.html")

    email = request.form.get("email", "").strip().lower()
    password = request.form.get("password", "")

    if not email or not password:
        return render_template(
            "login.html", error="Please enter both email and password."
        )

    conn = get_db_connection()
    try:
        user = conn.execute(
            "SELECT * FROM users WHERE email = ?",
            (email,),
        ).fetchone()
    except Exception:
        app.logger.exception("LOGIN ERROR")
        return (
            render_template(
                "login.html",
                error="Unable to sign in right now. Please try again.",
            ),
            500,
        )
    finally:
        conn.close()

    if user is None or not check_password_hash(user["password"], password):
        return render_template("login.html", error="Invalid email or password.")

    session["user_id"] = user["id"]
    session["user_name"] = user["name"]
    session["user_email"] = user["email"]
    session["is_admin"] = bool(user["is_admin"])
    if user["is_admin"]:
        return redirect(url_for("admin_dashboard"))
    return redirect(url_for("home"))


@app.route("/")
def home():
    user = get_current_user()
    if user is None:
        session.clear()
        return redirect(url_for("login"))

    session["is_admin"] = bool(user["is_admin"])
    conn = get_db_connection()
    try:
        profile = get_student_profile(conn, user["id"])
    finally:
        conn.close()

    return render_template(
        "index.html",
        user_name=user["name"],
        is_admin=bool(user["is_admin"]),
        profile=profile,
    )


@app.route("/profile", methods=["GET", "POST"])
def student_profile():
    if "user_id" not in session:
        return jsonify({"error": "Please sign in first."}), 401

    conn = get_db_connection()
    try:
        if request.method == "GET":
            return jsonify(get_student_profile(conn, session["user_id"]))

        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"error": "Invalid JSON request."}), 400

        degree_year = str(data.get("degree_year", "")).strip()[:100]
        target_role = str(data.get("target_role", "")).strip()[:100]
        skills = str(data.get("skills", "")).strip()[:250]

        conn.execute(
            """
            INSERT INTO student_profiles (user_id, degree_year, target_role, skills, updated_at)
            VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET
                degree_year = excluded.degree_year,
                target_role = excluded.target_role,
                skills = excluded.skills,
                updated_at = CURRENT_TIMESTAMP
            """,
            (session["user_id"], degree_year, target_role, skills),
        )
        conn.commit()
        return jsonify(
            {
                "message": "Career profile saved.",
                "profile": {
                    "degree_year": degree_year,
                    "target_role": target_role,
                    "skills": skills,
                },
            }
        )
    finally:
        conn.close()


@app.route("/sessions", methods=["GET"])
def list_sessions():
    if "user_id" not in session:
        return jsonify({"error": "Please sign in first."}), 401

    conn = get_db_connection()
    try:
        rows = conn.execute(
            """
            SELECT s.id, s.title, s.mode, s.updated_at, COUNT(c.id) AS message_count
            FROM chat_sessions s
            LEFT JOIN chat_history c ON s.id = c.session_id
            WHERE s.user_id = ?
            GROUP BY s.id
            ORDER BY s.updated_at DESC, s.id DESC
            """,
            (session["user_id"],),
        ).fetchall()
    finally:
        conn.close()

    return jsonify(
        [
            {
                "id": r["id"],
                "title": r["title"],
                "mode": r["mode"],
                "updated_at": r["updated_at"],
                "message_count": r["message_count"],
            }
            for r in rows
        ]
    )


@app.route("/sessions/<int:session_id>", methods=["GET", "DELETE"])
def session_detail(session_id):
    if "user_id" not in session:
        return jsonify({"error": "Please sign in first."}), 401

    conn = get_db_connection()
    try:
        chat_sess = conn.execute(
            "SELECT id, title, mode FROM chat_sessions WHERE id = ? AND user_id = ?",
            (session_id, session["user_id"]),
        ).fetchone()
        if chat_sess is None:
            return jsonify({"error": "Conversation not found."}), 404

        if request.method == "DELETE":
            conn.execute(
                "DELETE FROM chat_history WHERE session_id = ? AND user_id = ?",
                (session_id, session["user_id"]),
            )
            conn.execute(
                "DELETE FROM chat_sessions WHERE id = ? AND user_id = ?",
                (session_id, session["user_id"]),
            )
            conn.commit()
            return jsonify({"message": "Conversation deleted."})

        messages = conn.execute(
            """
            SELECT id, mode, user_message, bot_response, created_at
            FROM chat_history
            WHERE session_id = ? AND user_id = ?
            ORDER BY id ASC
            """,
            (session_id, session["user_id"]),
        ).fetchall()
        return jsonify(
            {
                "session": {
                    "id": chat_sess["id"],
                    "title": chat_sess["title"],
                    "mode": chat_sess["mode"],
                },
                "messages": [
                    {
                        "id": m["id"],
                        "mode": m["mode"],
                        "user_message": m["user_message"],
                        "bot_response": m["bot_response"],
                        "created_at": m["created_at"],
                    }
                    for m in messages
                ],
            }
        )
    finally:
        conn.close()


@app.route("/chat", methods=["POST"])
def chat():
    if "user_id" not in session:
        return jsonify({"error": "Please sign in first."}), 401

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request."}), 400

    user_message = str(data.get("message", "")).strip()
    if not user_message:
        return jsonify({"error": "Message cannot be empty."}), 400

    mode = str(data.get("mode", "career")).strip().lower()
    if mode not in CAREER_MODES:
        mode = "career"

    req_session_id = data.get("session_id")
    session_id = None
    if req_session_id is not None:
        try:
            session_id = int(req_session_id)
        except (TypeError, ValueError):
            return jsonify({"error": "Invalid session_id."}), 400

    conn = get_db_connection()
    try:
        profile = get_student_profile(conn, session["user_id"])

        if session_id is not None:
            owned = conn.execute(
                "SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?",
                (session_id, session["user_id"]),
            ).fetchone()
            if owned is None:
                session_id = None

        if session_id is not None:
            previous_chats = conn.execute(
                """
                SELECT user_message, bot_response
                FROM chat_history
                WHERE user_id = ? AND session_id = ?
                ORDER BY id DESC
                LIMIT 10
                """,
                (session["user_id"], session_id),
            ).fetchall()
        else:
            previous_chats = []
    finally:
        conn.close()

    system_prompt = build_system_prompt(mode, profile)
    messages = [{"role": "system", "content": system_prompt}]
    for item in reversed(previous_chats):
        messages.append({"role": "user", "content": item["user_message"]})
        messages.append({"role": "assistant", "content": item["bot_response"]})
    messages.append({"role": "user", "content": user_message})

    try:
        completion_kwargs = {
            "model": GROQ_MODEL,
            "messages": messages,
            "temperature": 0.4,
            "max_completion_tokens": 2048,
        }
        if GROQ_MODEL.startswith("openai/gpt-oss"):
            completion_kwargs["reasoning_effort"] = "low"

        response = client.chat.completions.create(**completion_kwargs)
        bot_response = (
            (response.choices[0].message.content or "").strip()
            if response.choices
            else ""
        )
    except Exception:
        app.logger.exception("GROQ API ERROR")
        return (
            jsonify(
                {
                    "error": (
                        "Failed to get a response from the AI service. "
                        "Please try again."
                    )
                }
            ),
            502,
        )

    if not bot_response:
        return (
            jsonify({"error": "The AI returned an empty response. Please try again."}),
            502,
        )

    conn = get_db_connection()
    try:
        if session_id is None:
            title = (
                user_message[:44] + "..." if len(user_message) > 44 else user_message
            )
            sess_cursor = conn.execute(
                "INSERT INTO chat_sessions (user_id, title, mode) VALUES (?, ?, ?)",
                (session["user_id"], title, mode),
            )
            session_id = sess_cursor.lastrowid
        else:
            conn.execute(
                "UPDATE chat_sessions SET mode = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (mode, session_id),
            )

        conn.execute(
            """
            INSERT INTO chat_history (user_id, session_id, mode, user_message, bot_response)
            VALUES (?, ?, ?, ?, ?)
            """,
            (session["user_id"], session_id, mode, user_message, bot_response),
        )
        conn.commit()
    except Exception:
        app.logger.exception("DATABASE INSERT ERROR")
        return jsonify({"error": "Failed to save chat history."}), 500
    finally:
        conn.close()

    return jsonify(
        {
            "response": bot_response,
            "session_id": session_id,
            "mode": mode,
        }
    )


@app.route("/history", methods=["GET"])
def history():
    if "user_id" not in session:
        return jsonify({"error": "Please sign in first."}), 401

    conn = get_db_connection()
    try:
        rows = conn.execute(
            """
            SELECT id, session_id, mode, user_message, bot_response, created_at
            FROM chat_history
            WHERE user_id = ?
            ORDER BY id DESC
            """,
            (session["user_id"],),
        ).fetchall()
    finally:
        conn.close()

    return jsonify(
        [
            {
                "id": row["id"],
                "session_id": row["session_id"],
                "mode": row["mode"],
                "user_message": row["user_message"],
                "bot_response": row["bot_response"],
                "created_at": row["created_at"],
            }
            for row in rows
        ]
    )


@app.route("/history", methods=["DELETE"])
def delete_history():
    if "user_id" not in session:
        return jsonify({"error": "Please sign in first."}), 401

    conn = get_db_connection()
    try:
        conn.execute(
            "DELETE FROM chat_history WHERE user_id = ?",
            (session["user_id"],),
        )
        conn.execute(
            "DELETE FROM chat_sessions WHERE user_id = ?",
            (session["user_id"],),
        )
        conn.commit()
    finally:
        conn.close()

    return jsonify({"message": "Chat history deleted successfully."})


@app.route("/admin")
@admin_required(api=False)
def admin_dashboard():
    user = get_current_user()
    return render_template("admin.html", user_name=user["name"])


@app.route("/admin/data", methods=["GET"])
@admin_required(api=True)
def admin_data():
    conn = get_db_connection()
    try:
        total_users = conn.execute(
            "SELECT COUNT(*) AS count FROM users"
        ).fetchone()["count"]
        total_chats = conn.execute(
            "SELECT COUNT(*) AS count FROM chat_history"
        ).fetchone()["count"]
        total_admins = conn.execute(
            "SELECT COUNT(*) AS count FROM users WHERE is_admin = 1"
        ).fetchone()["count"]
        total_sessions = conn.execute(
            "SELECT COUNT(*) AS count FROM chat_sessions"
        ).fetchone()["count"]
        profiles_completed = conn.execute(
            "SELECT COUNT(*) AS count FROM student_profiles WHERE TRIM(target_role) != ''"
        ).fetchone()["count"]
        mode_rows = conn.execute(
            """
            SELECT COALESCE(mode, 'career') AS mode, COUNT(*) AS count
            FROM chat_history
            GROUP BY COALESCE(mode, 'career')
            ORDER BY count DESC
            """
        ).fetchall()

        users = conn.execute(
            """
            SELECT
                u.id,
                u.name,
                u.email,
                u.is_admin,
                u.created_at,
                COALESCE(sp.target_role, '') AS target_role,
                COUNT(c.id) AS chat_count
            FROM users u
            LEFT JOIN student_profiles sp ON u.id = sp.user_id
            LEFT JOIN chat_history c ON u.id = c.user_id
            GROUP BY u.id
            ORDER BY u.id ASC
            """
        ).fetchall()

        chats = conn.execute(
            """
            SELECT
                c.id,
                c.user_id,
                c.mode,
                u.name AS user_name,
                u.email AS user_email,
                c.user_message,
                c.bot_response,
                c.created_at
            FROM chat_history c
            JOIN users u ON c.user_id = u.id
            ORDER BY c.id DESC
            LIMIT 100
            """
        ).fetchall()
    finally:
        conn.close()

    avg_chats = round(total_chats / total_users, 1) if total_users > 0 else 0

    return jsonify(
        {
            "current_user_id": session["user_id"],
            "stats": {
                "total_users": total_users,
                "total_chats": total_chats,
                "total_admins": total_admins,
                "total_sessions": total_sessions,
                "profiles_completed": profiles_completed,
                "avg_chats_per_user": avg_chats,
            },
            "mode_breakdown": [
                {"mode": m["mode"], "count": m["count"]}
                for m in mode_rows
            ],
            "users": [
                {
                    "id": u["id"],
                    "name": u["name"],
                    "email": u["email"],
                    "is_admin": bool(u["is_admin"]),
                    "target_role": u["target_role"],
                    "created_at": u["created_at"],
                    "chat_count": u["chat_count"],
                }
                for u in users
            ],
            "chats": [
                {
                    "id": c["id"],
                    "user_id": c["user_id"],
                    "mode": c["mode"],
                    "user_name": c["user_name"],
                    "user_email": c["user_email"],
                    "user_message": c["user_message"],
                    "bot_response": c["bot_response"],
                    "created_at": c["created_at"],
                }
                for c in chats
            ],
        }
    )


@app.route("/admin/users", methods=["POST"])
@admin_required(api=True)
def admin_create_user():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request."}), 400

    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    is_admin = 1 if data.get("is_admin") else 0

    if not name or len(name) > 100:
        return jsonify({"error": "Name must be between 1 and 100 characters."}), 400
    if not email or not EMAIL_REGEX.match(email):
        return jsonify({"error": "Please provide a valid email address."}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters."}), 400

    hashed = generate_password_hash(password, method="pbkdf2:sha256")
    conn = get_db_connection()
    try:
        conn.execute(
            "INSERT INTO users (name, email, password, is_admin) VALUES (?, ?, ?, ?)",
            (name, email, hashed, is_admin),
        )
        conn.commit()
    except sqlite3.IntegrityError:
        return jsonify({"error": "This email is already registered."}), 409
    finally:
        conn.close()

    return jsonify({"message": f"Account created for {email}."}), 201


@app.route("/admin/users/<int:user_id>/toggle-admin", methods=["POST"])
@admin_required(api=True)
def admin_toggle_role(user_id):
    if user_id == session["user_id"]:
        return jsonify({"error": "You cannot change your own admin role."}), 400

    conn = get_db_connection()
    try:
        target = conn.execute(
            "SELECT id, is_admin FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        if target is None:
            return jsonify({"error": "User not found."}), 404

        new_role = 0 if target["is_admin"] else 1
        conn.execute(
            "UPDATE users SET is_admin = ? WHERE id = ?",
            (new_role, user_id),
        )
        conn.commit()
    finally:
        conn.close()

    return jsonify({"message": "User role updated.", "is_admin": bool(new_role)})


@app.route("/admin/users/<int:user_id>/reset-password", methods=["POST"])
@admin_required(api=True)
def admin_reset_password(user_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request."}), 400

    new_password = str(data.get("password", ""))
    if len(new_password) < 6:
        return jsonify({"error": "Password must be at least 6 characters."}), 400

    hashed = generate_password_hash(new_password, method="pbkdf2:sha256")
    conn = get_db_connection()
    try:
        cursor = conn.execute(
            "UPDATE users SET password = ? WHERE id = ?",
            (hashed, user_id),
        )
        conn.commit()
        if cursor.rowcount == 0:
            return jsonify({"error": "User not found."}), 404
    finally:
        conn.close()

    return jsonify({"message": "Password reset successfully."})


@app.route("/admin/users/<int:user_id>", methods=["DELETE"])
@admin_required(api=True)
def admin_delete_user(user_id):
    if user_id == session["user_id"]:
        return jsonify({"error": "You cannot delete your own account."}), 400

    conn = get_db_connection()
    try:
        conn.execute("DELETE FROM chat_history WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM chat_sessions WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM student_profiles WHERE user_id = ?", (user_id,))
        cursor = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        conn.commit()
        if cursor.rowcount == 0:
            return jsonify({"error": "User not found."}), 404
    finally:
        conn.close()

    return jsonify({"message": "User deleted successfully."})


@app.route("/admin/chats/<int:chat_id>", methods=["DELETE"])
@admin_required(api=True)
def admin_delete_chat(chat_id):
    conn = get_db_connection()
    try:
        cursor = conn.execute("DELETE FROM chat_history WHERE id = ?", (chat_id,))
        conn.commit()
        if cursor.rowcount == 0:
            return jsonify({"error": "Chat entry not found."}), 404
    finally:
        conn.close()

    return jsonify({"message": "Chat entry deleted successfully."})


@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("login"))


@app.route("/database-test")
def database_test():
    if "user_id" not in session:
        return jsonify({"error": "Please sign in first."}), 401

    conn = get_db_connection()
    try:
        user = conn.execute(
            "SELECT id, name, email, is_admin, created_at FROM users WHERE id = ?",
            (session["user_id"],),
        ).fetchone()

        if user is None:
            session.clear()
            return jsonify({"error": "User not found."}), 404

        chat_count = conn.execute(
            "SELECT COUNT(*) AS count FROM chat_history WHERE user_id = ?",
            (session["user_id"],),
        ).fetchone()
    finally:
        conn.close()

    return jsonify(
        {
            "user": {
                "id": user["id"],
                "name": user["name"],
                "email": user["email"],
                "is_admin": bool(user["is_admin"]),
                "created_at": user["created_at"],
            },
            "total_chats": chat_count["count"],
        }
    )


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5001))

    print()
    print("=" * 60)
    print("STUDENT CAREER CHATBOT")
    print("=" * 60)
    print("Database:", DATABASE)
    print(f"Server: http://127.0.0.1:{port}")
    print("=" * 60)
    print()

    app.run(host="0.0.0.0", port=port, debug=False)
