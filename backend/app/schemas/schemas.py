from datetime import date, datetime
from typing import Any
from pydantic import BaseModel, EmailStr, Field


# ---- Auth & Users ----
class LoginRequest(BaseModel):
    identifier: str = Field(..., description="Roll number or email")
    password: str


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    roll_no: str = Field(..., min_length=3, max_length=40)
    email: EmailStr
    department: str = Field("AI & ML", min_length=2, max_length=60)
    role: str = Field("student", description="student or faculty")
    phone: str | None = Field(default=None, max_length=30)
    password: str = Field(..., min_length=6, max_length=100)


class UserOut(BaseModel):
    id: int
    roll_no: str
    name: str
    email: str
    role: str
    department: str
    phone: str | None = None
    has_avatar: bool = False
    is_active: bool = True
    borrow_limit: int = 3
    loan_days: int = 30

    model_config = {"from_attributes": True}


class UserCreate(BaseModel):
    roll_no: str
    name: str
    email: EmailStr
    role: str = "student"
    department: str = "AI & ML"
    phone: str | None = None
    password: str | None = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=100)
    new_password: str = Field(..., min_length=4, max_length=100)


# ---- Books ----
class BookCopyOut(BaseModel):
    id: int
    book_id: int
    accession_no: str
    status: str

    model_config = {"from_attributes": True}


class BookCreate(BaseModel):
    title: str
    author: str
    subject: str = "General"
    language: str = "English"
    isbn: str | None = None
    publisher: str | None = None
    year: int | None = None
    description: str | None = None
    cover_url: str | None = None
    rack_no: int = Field(1, ge=1, le=20)
    column_no: int = Field(1, ge=1, le=10)
    total_copies: int = Field(1, ge=1, le=50)


class BookUpdate(BaseModel):
    title: str | None = None
    author: str | None = None
    subject: str | None = None
    language: str | None = None
    isbn: str | None = None
    publisher: str | None = None
    year: int | None = None
    description: str | None = None
    cover_url: str | None = None
    rack_no: int | None = Field(None, ge=1, le=20)
    column_no: int | None = Field(None, ge=1, le=10)


class BookOut(BaseModel):
    id: int
    isbn: str | None
    title: str
    author: str
    subject: str
    publisher: str | None
    year: int | None
    description: str | None
    cover_url: str | None
    rack_no: int
    column_no: int
    total_copies: int
    available_copies: int
    issued_copies: int
    copies: list[BookCopyOut] = []


# ---- Circulation ----
class RequestCreate(BaseModel):
    book_id: int


class RequestDecision(BaseModel):
    reason: str | None = None


class BookRequestOut(BaseModel):
    id: int
    book_id: int
    book_title: str
    book_author: str
    rack_no: int
    column_no: int
    available_copies: int
    user_id: int
    user_name: str
    user_roll_no: str
    user_department: str
    user_role: str
    status: str
    requested_at: datetime
    decided_at: datetime | None
    reason: str | None


class LoanOut(BaseModel):
    id: int
    copy_id: int
    accession_no: str
    book_id: int
    book_title: str
    book_author: str
    book_cover_url: str | None
    rack_no: int
    column_no: int
    user_id: int
    user_name: str
    user_roll_no: str
    user_email: str
    user_department: str
    issued_at: datetime
    due_date: date
    returned_at: datetime | None
    renewed_count: int
    status: str  # issued | overdue | returned
    days_overdue: int
    fine_total: int
    fine_paid: int
    fine_waived: int
    fine_outstanding: int


class ReturnByQRRequest(BaseModel):
    accession_no: str


class DirectIssueRequest(BaseModel):
    accession_no: str
    user_identifier: str


class FineSettleRequest(BaseModel):
    amount: int | None = None
    waive: bool = False


# ---- Seats ----
class SeatOut(BaseModel):
    id: int
    floor: str
    block: str
    seat_no: str
    zone: str
    pos_x: int
    pos_y: int
    desk_qr_token: str
    is_active: bool
    current_status: str = "available"  # available | reserved | occupied | maintenance


class SeatAvailabilityQuery(BaseModel):
    seat_ids: list[int]
    slot_start: datetime
    slot_end: datetime


class SeatBookRequest(BaseModel):
    seat_ids: list[int]
    slot_start: datetime
    slot_end: datetime


class SeatCheckInRequest(BaseModel):
    token: str


class SeatBlockCreate(BaseModel):
    floor: str = "Ground Floor"
    block: str
    zone: str = "general"
    rows: int = Field(4, ge=1, le=10)
    cols: int = Field(5, ge=1, le=10)


class SeatBookingOut(BaseModel):
    id: int
    seat_id: int
    seat_label: str
    block: str
    floor: str
    zone: str
    user_id: int
    user_name: str
    user_roll_no: str
    slot_start: datetime
    slot_end: datetime
    status: str
    checkin_token: str
    checked_in_at: datetime | None


# ---- Attendance ----
class AttendanceScanRequest(BaseModel):
    token: str


# ---- EasyPrint ----
class PrintOptionsUpdate(BaseModel):
    sided: str = Field("single", pattern="^(single|double)$")
    color: bool = False
    pages_per_sheet: int = Field(1, ge=1, le=4)
    copies: int = Field(1, ge=1, le=50)
    run_ocr: bool = False
    enhance_contrast: bool = True
    auto_crop: bool = True


class PrintPaymentSubmit(BaseModel):
    payment_ref: str | None = None


# ---- Todos ----
class TodoCreate(BaseModel):
    text: str = Field(..., min_length=1, max_length=250)
    note: str | None = None


class TodoUpdate(BaseModel):
    text: str | None = None
    note: str | None = None
    done: bool | None = None
    position: int | None = None


class TodoOut(BaseModel):
    id: int
    text: str
    note: str | None
    done: bool
    position: int
    created_at: datetime

    model_config = {"from_attributes": True}


# ---- Chat ----
class ChatMessageRequest(BaseModel):
    message: str
    history: list[dict[str, str]] = []


# ---- Settings ----
class SettingsUpdate(BaseModel):
    updates: dict[str, Any]
