"""
PRINT ASTRA - Automated Campus Printing Management System
FastAPI Backend + SQLite Database + Frontend Integration
"""

import os
import secrets
import shutil
import sqlite3
from datetime import datetime
from typing import List, Optional
from fastapi import FastAPI, File, UploadFile, Form, HTTPException, Depends, status
from fastapi.responses import HTMLResponse, JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr

# Base directory for absolute path resolution
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Vercel serverless environment ke liye /tmp path aur seed DB copy logic
if os.environ.get("VERCEL"):
    DB_FILE = "/tmp/print_astra.db"
    UPLOAD_DIR = "/tmp/uploads"
    SEED_DB = os.path.join(BASE_DIR, "print_astra.db")
    if os.path.exists(SEED_DB) and not os.path.exists(DB_FILE):
        shutil.copy2(SEED_DB, DB_FILE)
else:
    DB_FILE = os.path.join(BASE_DIR, "print_astra.db")
    UPLOAD_DIR = os.path.join(BASE_DIR, "uploads")

os.makedirs(UPLOAD_DIR, exist_ok=True)

# ==========================================
# DATABASE INITIALIZATION
# ==========================================
def init_db():
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.executescript("""
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('student', 'admin')),
        roll_number TEXT,
        batch TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        file_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        file_type TEXT NOT NULL,
        page_count INTEGER DEFAULT 1,
        uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS print_options (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        paper_size TEXT NOT NULL CHECK(paper_size IN ('A4', 'A3')),
        color_mode TEXT NOT NULL CHECK(color_mode IN ('BW', 'Color')),
        orientation TEXT NOT NULL CHECK(orientation IN ('Portrait', 'Landscape')),
        copies INTEGER NOT NULL DEFAULT 1,
        is_duplex BOOLEAN NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS print_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL,
        document_id INTEGER NOT NULL,
        option_id INTEGER NOT NULL,
        queue_token TEXT UNIQUE NOT NULL,
        status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Printing', 'Ready for Pickup', 'Completed', 'Canceled')),
        total_cost REAL NOT NULL,
        submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(student_id) REFERENCES users(id),
        FOREIGN KEY(document_id) REFERENCES documents(id),
        FOREIGN KEY(option_id) REFERENCES print_options(id)
    );
    """)

    cursor.execute("SELECT id FROM users WHERE id = 1")
    if not cursor.fetchone():
        cursor.execute(
            "INSERT OR IGNORE INTO users (id, username, email, password_hash, role, roll_number, batch) VALUES (1, 'default_student', 'student@astra.edu', 'pass123', 'student', 'CS-2026-01', '2022-2026')"
        )
    conn.commit()
    conn.close()

init_db()

# ==========================================
# FASTAPI APP & FRONTEND MOUNTING
# ==========================================
app = FastAPI(
    title="PRINT ASTRA API",
    description="Automated Campus Printing Management System RESTful API",
    version="1.1.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static files folder correctly
app.mount("/static", StaticFiles(directory=BASE_DIR), name="static")


# ==========================================
# FRONTEND HTML ROUTES (Fixed & Complete)
# ==========================================
@app.get("/", response_class=FileResponse)
def serve_root():
    return os.path.join(BASE_DIR, "index.html")

@app.get("/index.html", response_class=FileResponse)
def serve_index():
    return os.path.join(BASE_DIR, "index.html")

@app.get("/order.html", response_class=FileResponse)
def serve_order():
    return os.path.join(BASE_DIR, "order.html")

@app.get("/new_order.html", response_class=FileResponse)
def serve_new_order():
    return os.path.join(BASE_DIR, "new_order.html")

@app.get("/staff.html", response_class=FileResponse)
def serve_staff():
    return os.path.join(BASE_DIR, "staff.html")

@app.get("/login.html", response_class=FileResponse)
def serve_login():
    return os.path.join(BASE_DIR, "login.html")

@app.get("/register.html", response_class=FileResponse)
def serve_register():
    return os.path.join(BASE_DIR, "register.html")

@app.get("/profile.html", response_class=FileResponse)
def serve_profile():
    return os.path.join(BASE_DIR, "profile.html")


@app.on_event("startup")
def on_startup():
    init_db()


class UserRegister(BaseModel):
    username: str
    email: EmailStr
    password: str
    role: str = "student"
    roll_number: Optional[str] = None
    batch: Optional[str] = None

class UserLogin(BaseModel):
    username: str
    password: str

class CostCalculationRequest(BaseModel):
    page_count: int
    paper_size: str
    color_mode: str
    is_duplex: bool
    copies: int

class PrintRequestSubmit(BaseModel):
    student_id: int = 1
    document_id: int
    paper_size: str
    color_mode: str
    orientation: str = "Portrait"
    copies: int = 1
    is_duplex: bool = False

class StatusUpdate(BaseModel):
    status: str


def calculate_print_cost(page_count: int, paper_size: str, color_mode: str, is_duplex: bool, copies: int) -> float:
    rates = {
        ("A4", "BW"): 1.50,
        ("A4", "Color"): 5.00,
        ("A3", "BW"): 3.00,
        ("A3", "Color"): 10.00,
    }
    unit_price = rates.get((paper_size, color_mode), 2.00)
    discount = 0.90 if is_duplex else 1.00
    total = (unit_price * max(1, page_count) * discount) * max(1, copies)
    return round(total, 2)


# ==========================================
# API ENDPOINTS
# ==========================================

@app.get("/api/health")
def health_check():
    return {"status": "online", "system": "PRINT ASTRA Automated Printing System"}

@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register_user(user: UserRegister):
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    try:
        cursor.execute(
            "INSERT INTO users (username, email, password_hash, role, roll_number, batch) VALUES (?, ?, ?, ?, ?, ?)",
            (user.username, str(user.email), user.password, user.role, user.roll_number, user.batch)
        )
        conn.commit()
        user_id = cursor.lastrowid
        return {"message": "User registered successfully", "user_id": user_id, "username": user.username, "role": user.role}
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=400, detail="Username or Email is already registered in PRINT ASTRA.")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Registration failed: {str(e)}")
    finally:
        conn.close()

@app.post("/api/auth/login")
def login_user(credentials: UserLogin):
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE username = ?", (credentials.username,))
    user = cursor.fetchone()
    conn.close()

    if not user or user["password_hash"] != credentials.password:
        raise HTTPException(status_code=401, detail="Invalid username or password")

    return {
        "message": "Login successful",
        "user_id": user["id"],
        "username": user["username"],
        "role": user["role"],
        "token": f"token-{user['id']}-{secrets.token_hex(8)}"
    }

@app.post("/api/upload")
async def upload_document(
    user_id: int = Form(1),
    file: UploadFile = File(...)
):
    ext = os.path.splitext(file.filename)[1].lower()
    if ext not in ['.pdf', '.docx']:
        raise HTTPException(status_code=400, detail="Unsupported file format. Only .pdf and .docx are allowed.")

    filename = f"{datetime.now().strftime('%Y%m%d%H%M%S')}_{secrets.token_hex(4)}{ext}"
    file_path = os.path.join(UPLOAD_DIR, filename)

    content = await file.read()
    file_size = len(content)
    if file_size > 50 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File size exceeds 50MB limit.")

    with open(file_path, "wb") as f:
        f.write(content)

    page_count = max(1, file_size // 15000)

    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO documents (user_id, file_name, file_path, file_size, file_type, page_count) VALUES (?, ?, ?, ?, ?, ?)",
        (user_id, file.filename, file_path, file_size, ext, page_count)
    )
    conn.commit()
    doc_id = cursor.lastrowid
    conn.close()

    return {
        "message": "Document uploaded successfully",
        "document_id": doc_id,
        "file_name": file.filename,
        "page_count": page_count,
        "file_size_bytes": file_size
    }

@app.post("/api/calculate-cost")
def calculate_cost(req: CostCalculationRequest):
    total_cost = calculate_print_cost(
        page_count=req.page_count,
        paper_size=req.paper_size,
        color_mode=req.color_mode,
        is_duplex=req.is_duplex,
        copies=req.copies
    )
    return {
        "page_count": req.page_count,
        "paper_size": req.paper_size,
        "color_mode": req.color_mode,
        "is_duplex": req.is_duplex,
        "copies": req.copies,
        "total_cost_inr": total_cost
    }

@app.post("/api/requests/submit", status_code=status.HTTP_201_CREATED)
def submit_print_request(req: PrintRequestSubmit):
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()

    cursor.execute("SELECT * FROM documents WHERE id = ?", (req.document_id,))
    doc = cursor.fetchone()
    if not doc:
        conn.close()
        raise HTTPException(status_code=404, detail="Document not found")

    total_cost = calculate_print_cost(
        page_count=doc["page_count"],
        paper_size=req.paper_size,
        color_mode=req.color_mode,
        is_duplex=req.is_duplex,
        copies=req.copies
    )

    cursor.execute(
        "INSERT INTO print_options (paper_size, color_mode, orientation, copies, is_duplex) VALUES (?, ?, ?, ?, ?)",
        (req.paper_size, req.color_mode, req.orientation, req.copies, req.is_duplex)
    )
    option_id = cursor.lastrowid

    queue_token = f"PA-{datetime.now().strftime('%d%m')}-{secrets.token_hex(3).upper()}"

    cursor.execute(
        "INSERT INTO print_requests (student_id, document_id, option_id, queue_token, status, total_cost) VALUES (?, ?, ?, ?, ?, ?)",
        (req.student_id, req.document_id, option_id, queue_token, "Pending", total_cost)
    )
    conn.commit()
    request_id = cursor.lastrowid
    conn.close()

    return {
        "message": "Print request placed in queue successfully",
        "request_id": request_id,
        "queue_token": queue_token,
        "status": "Pending",
        "total_cost_inr": total_cost
    }

@app.get("/api/requests/my-orders/{student_id}")
def get_student_orders(student_id: int):
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("""
        SELECT pr.id as request_id, pr.queue_token, pr.status, pr.total_cost, pr.submitted_at,
               d.file_name, d.page_count,
               po.paper_size, po.color_mode, po.copies, po.is_duplex
        FROM print_requests pr
        JOIN documents d ON pr.document_id = d.id
        JOIN print_options po ON pr.option_id = po.id
        WHERE pr.student_id = ?
        ORDER BY pr.submitted_at DESC
    """, (student_id,))
    orders = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return {"orders": orders}

@app.get("/api/admin/queue")
def get_admin_queue():
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("""
        SELECT pr.id as request_id, pr.queue_token, pr.status, pr.total_cost, pr.submitted_at,
               u.username as student_name, u.roll_number,
               d.file_name, d.page_count,
               po.paper_size, po.color_mode, po.copies, po.is_duplex
        FROM print_requests pr
        JOIN users u ON pr.student_id = u.id
        JOIN documents d ON pr.document_id = d.id
        JOIN print_options po ON pr.option_id = po.id
        ORDER BY CASE pr.status 
            WHEN 'Pending' THEN 1
            WHEN 'Printing' THEN 2
            WHEN 'Ready for Pickup' THEN 3
            ELSE 4 END, pr.submitted_at ASC
    """)
    queue = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return {"queue": queue}

@app.patch("/api/admin/requests/{request_id}/status")
def update_request_status(request_id: int, status_update: StatusUpdate):
    if status_update.status not in ['Pending', 'Printing', 'Ready for Pickup', 'Completed', 'Canceled']:
        raise HTTPException(status_code=400, detail="Invalid order status")

    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute(
        "UPDATE print_requests SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (status_update.status, request_id)
    )
    conn.commit()
    if cursor.rowcount == 0:
        conn.close()
        raise HTTPException(status_code=404, detail="Print request not found")
    conn.close()
    return {"message": "Status updated successfully", "request_id": request_id, "new_status": status_update.status}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)