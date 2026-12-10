export interface User {
  id: number
  roll_no: string
  name: string
  email: string
  role: 'student' | 'faculty' | 'admin'
  department: string
  phone?: string | null
  has_avatar?: boolean
  is_active: boolean
  borrow_limit: number
  loan_days: number
}

export interface BookCopy {
  id: number
  book_id: number
  accession_no: string
  status: 'available' | 'issued' | 'lost' | 'repair'
}

export interface Book {
  id: number
  isbn?: string | null
  title: string
  author: string
  subject: string
  language?: string
  publisher?: string | null
  year?: number | null
  description?: string | null
  cover_url?: string | null
  rack_no: number
  column_no: number
  total_copies: number
  available_copies: number
  issued_copies: number
  copies?: BookCopy[]
}

export interface RackHeatmapCell {
  rack_no: number
  column_no: number
  total_titles: number
  titles_count?: number
  total_copies: number
  issued_copies: number
  available_copies: number
  top_subject?: string
}

export type RackCell = RackHeatmapCell

export interface BookRequest {
  id: number
  book_id: number
  book_title: string
  book_author: string
  rack_no: number
  column_no: number
  available_copies: number
  user_id: number
  user_name: string
  user_roll_no: string
  user_department: string
  user_role: string
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  requested_at: string
  decided_at?: string | null
  reason?: string | null
}

export interface Loan {
  id: number
  copy_id: number
  accession_no: string
  book_id: number
  book_title: string
  book_author: string
  book_cover_url?: string | null
  rack_no: number
  column_no: number
  user_id: number
  user_name: string
  user_roll_no: string
  user_email: string
  user_department: string
  issued_at: string
  due_date: string
  returned_at?: string | null
  renewed_count: number
  status: 'issued' | 'overdue' | 'returned'
  days_overdue: number
  fine_total: number
  fine_paid: number
  fine_waived: number
  fine_outstanding: number
  latest_fine_payment?: {
    id: number
    amount: number
    utr_ref: string
    status: 'pending' | 'verified' | 'rejected'
    note?: string | null
    submitted_at: string
  } | null
}

export interface Seat {
  id: number
  floor: string
  block: string
  seat_no: string
  zone: 'quiet' | 'group' | 'general'
  pos_x: number
  pos_y: number
  desk_qr_token: string
  is_active: boolean
  current_status: 'available' | 'reserved' | 'occupied' | 'maintenance'
  is_mine?: boolean
  my_booking_id?: number | null
  booked_by?: string | null
}

export interface SeatBooking {
  id: number
  seat_id: number
  seat_label: string
  block: string
  floor: string
  zone: string
  user_id: number
  user_name: string
  user_roll_no: string
  slot_start: string
  slot_end: string
  status: 'confirmed' | 'checked_in' | 'completed' | 'no_show' | 'cancelled'
  checkin_token: string
  checked_in_at?: string | null
}

export interface PrintJob {
  id: number
  user_id: number
  user_name: string
  user_roll_no: string
  file_name: string
  source_pages: number
  options: {
    sided: 'single' | 'double'
    color: boolean
    pages_per_sheet: number
    copies: number
    run_ocr?: boolean
    enhance_contrast?: boolean
    auto_crop?: boolean
    auto_cropped?: boolean
  }
  sheets: number
  unit_price: number
  cost: number
  cost_formula: string
  status: 'draft' | 'awaiting_payment' | 'paid' | 'printed'
  payment_ref?: string | null
  ocr_text?: string | null
  ocr_available: boolean
  preview_url: string
  download_url: string
  static_upi_qr_url: string
  dynamic_upi_qr: string
  upi_vpa: string
  created_at: string
}

export interface TodoItem {
  id: number
  text: string
  note?: string | null
  done: boolean
  position: number
  created_at: string
}
