"""
PRINT ASTRA - Campus Printing Management System
FastAPI backend (Vercel serverless) + Turso database
"""

import io
import os
import secrets
from datetime import datetime
from typing import Optional

import libsql
from fastapi import FastAPI, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, EmailStr

app = FastAPI(title="PRINT ASTRA API", version="2.0.0")


# ---------- Database helpers ----------
def get_conn():
    return libsql.connect(
        database=os.environ["TURSO_DATABASE_URL"],
        auth_token=os.environ["TURSO_AUTH_TOKEN"],
    )


def rows_to_dicts(cursor):
    cols = [c[0] for c in cursor.description]
    return [dict(zip(cols, row)) for row in cursor.fetchall()]


# ---------- Request models ----------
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


VALID_STATUSES = ["Pending", "Printing", "Ready for Pickup", "Completed", "Canceled"]


def calculate_print_cost(page_count, paper_size, color_mode, is_duplex, copies) -> float:
    rates = {
        ("A4", "BW"): 1.50,
        ("A4", "Color"): 5.00,
        ("A3", "BW"): 3.00,
        ("A3", "Color"): 10.00,
    }
    unit_price = rates.get((paper_size, color_mode), 2.00)
    discount = 0.90 if is_duplex else 1.00
    return round(unit_price * max(1, page_count) * discount * max(1, copies), 2)


# ---------- Endpoints ----------
@app.get("/api/health")
def health_check():
    return {"status": "online", "system": "PRINT ASTRA"}


@app.get("/api/db-check")
def db_check():
    """Quick test that Turso is reachable."""
    conn = get_conn()
    cur = conn.execute("SELECT COUNT(*) FROM users")
    return {"users": cur.fetchone()[0]}


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register_user(user: UserRegister):
    conn = get_conn()
    try:
        cur = conn.execute(
            "INSERT INTO users (username, email, password_hash, role, roll_number, batch) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (user.username, str(user.email), user.password, user.role,
             user.roll_number, user.batch),
        )
        conn.commit()
        return {"message": "User registered successfully",
                "user_id": cur.lastrowid, "username": user.username, "role": user.role}
    except Exception as e:
        if "UNIQUE" in str(e).upper():
            raise HTTPException(status_code=400, detail="Username or Email is already registered.")
        raise HTTPException(status_code=400, detail=f"Registration failed: {e}")


@app.post("/api/auth/login")
def login_user(credentials: UserLogin):
    conn = get_conn()
    cur = conn.execute(
        "SELECT id, username, password_hash, role FROM users WHERE username = ? OR email = ?",
        (credentials.username, credentials.username),
    )
    row = cur.fetchone()
    if not row or row[2] != credentials.password:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    return {
        "message": "Login successful",
        "user_id": row[0],
        "username": row[1],
        "role": row[3],
        "token": f"token-{row[0]}-{secrets.token_hex(8)}",
    }


@app.post("/api/upload")
async def upload_document(user_id: int = Form(1), file: UploadFile = File(...)):
    ext = os.path.splitext(file.filename)[1].lower()
    if ext not in [".pdf", ".docx"]:
        raise HTTPException(status_code=400, detail="Only .pdf and .docx files are allowed.")

    content = await file.read()
    file_size = len(content)
    if file_size > 4 * 1024 * 1024:
        # Vercel serverless functions reject request bodies above ~4.5 MB
        raise HTTPException(status_code=400, detail="File too large (max 4 MB).")

    # Count real pages for PDFs; fall back to a rough estimate otherwise
    page_count = max(1, file_size // 15000)
    if ext == ".pdf":
        try:
            from pypdf import PdfReader
            page_count = len(PdfReader(io.BytesIO(content)).pages)
        except Exception:
            pass

    conn = get_conn()
    cur = conn.execute(
        "INSERT INTO documents (user_id, file_name, file_path, file_size, file_type, page_count) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (user_id, file.filename, "not-stored", file_size, ext, page_count),
    )
    conn.commit()
    return {
        "message": "Document uploaded successfully",
        "document_id": cur.lastrowid,
        "file_name": file.filename,
        "page_count": page_count,
        "file_size_bytes": file_size,
    }


@app.post("/api/calculate-cost")
def calculate_cost(req: CostCalculationRequest):
    total = calculate_print_cost(req.page_count, req.paper_size, req.color_mode,
                                 req.is_duplex, req.copies)
    return {**req.model_dump(), "total_cost_inr": total}


@app.post("/api/requests/submit", status_code=status.HTTP_201_CREATED)
def submit_print_request(req: PrintRequestSubmit):
    conn = get_conn()
    doc = conn.execute("SELECT page_count FROM documents WHERE id = ?",
                       (req.document_id,)).fetchone()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    total_cost = calculate_print_cost(doc[0], req.paper_size, req.color_mode,
                                      req.is_duplex, req.copies)

    opt = conn.execute(
        "INSERT INTO print_options (paper_size, color_mode, orientation, copies, is_duplex) "
        "VALUES (?, ?, ?, ?, ?)",
        (req.paper_size, req.color_mode, req.orientation, req.copies, int(req.is_duplex)),
    )
    option_id = opt.lastrowid

    queue_token = f"PA-{datetime.now().strftime('%d%m')}-{secrets.token_hex(3).upper()}"
    pr = conn.execute(
        "INSERT INTO print_requests (student_id, document_id, option_id, queue_token, status, total_cost) "
        "VALUES (?, ?, ?, ?, 'Pending', ?)",
        (req.student_id, req.document_id, option_id, queue_token, total_cost),
    )
    conn.commit()
    return {
        "message": "Print request placed in queue successfully",
        "request_id": pr.lastrowid,
        "queue_token": queue_token,
        "status": "Pending",
        "total_cost_inr": total_cost,
    }


@app.get("/api/requests/my-orders/{student_id}")
def get_student_orders(student_id: int):
    conn = get_conn()
    cur = conn.execute(
        """SELECT pr.id AS request_id, pr.queue_token, pr.status, pr.total_cost, pr.submitted_at,
                  d.file_name, d.page_count,
                  po.paper_size, po.color_mode, po.copies, po.is_duplex
           FROM print_requests pr
           JOIN documents d ON pr.document_id = d.id
           JOIN print_options po ON pr.option_id = po.id
           WHERE pr.student_id = ?
           ORDER BY pr.submitted_at DESC""",
        (student_id,),
    )
    return {"orders": rows_to_dicts(cur)}


@app.get("/api/admin/queue")
def get_admin_queue():
    conn = get_conn()
    cur = conn.execute(
        """SELECT pr.id AS request_id, pr.queue_token, pr.status, pr.total_cost, pr.submitted_at,
                  u.username AS student_name, u.roll_number,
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
               ELSE 4 END, pr.submitted_at ASC"""
    )
    return {"queue": rows_to_dicts(cur)}


@app.patch("/api/admin/requests/{request_id}/status")
def update_request_status(request_id: int, status_update: StatusUpdate):
    if status_update.status not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid order status")

    conn = get_conn()
    exists = conn.execute("SELECT id FROM print_requests WHERE id = ?", (request_id,)).fetchone()
    if not exists:
        raise HTTPException(status_code=404, detail="Print request not found")

    conn.execute(
        "UPDATE print_requests SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (status_update.status, request_id),
    )
    conn.commit()
    return {"message": "Status updated successfully", "request_id": request_id,
            "new_status": status_update.status}

# Local testing only: on Vercel the public/ folder is served automatically
if not os.environ.get("VERCEL"):
    from fastapi.staticfiles import StaticFiles
    PUBLIC_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public")
    app.mount("/", StaticFiles(directory=PUBLIC_DIR, html=True), name="public")