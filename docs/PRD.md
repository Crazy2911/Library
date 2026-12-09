# Smart Library Hub — Product Requirements Document (PRD)

## Purpose
Consolidate all PVPSIT Central Library workflows into one mobile-responsive Progressive Web App (PWA) for **Students**, **Faculty**, and **Library Admins** with zero hardware dependencies.

## Functional Scope
- **Role-Based Dashboards**: Student (3-book / 30-day limit), Faculty (5-book / 45-day limit + department request visibility), Admin (full operations, analytics, settings, kiosk mode).
- **Catalogue & 3D Book Locator**: Text + Web Speech API voice search, typo tolerance, rack/column resolution, interactive 3D bookshelf grid, similar-book recommendations, ISBN Open Library auto-fill, printable QR accession labels.
- **Circulation, Fines & Email Automation**: Request → Admin Approve/Reject → QR Issue/Return → Renew → Live ₹1/day overdue fines → Daily 3-days-before-due Gmail SMTP job + Admin "Send Due Reminder Now" button + in-app Sent Emails log.
- **Seat Reservation**: Multi-select block/zone grid → time-slot chips & custom range → Check Availability → Confirm with check-in QR → Desk QR check-in → 10-min no-show auto-release.
- **QR Attendance**: Rotating kiosk QR screen + multi-phone camera scan toggle (Entry/Exit) + live occupancy & time-spent charts.
- **EasyPrint**: Photo/PDF upload → OpenCV auto-crop/enhance → optional Tesseract OCR → plain-language options → flat ₹2/A4 sheet B/W & configurable colour pricing → dynamic + static UPI QR → downloadable print-ready A4 PDF.
- **Admin Analytics & AI Concierge**: 2D Recharts + 3D Subject×Month bar chart + 3D Rack Heat-Map, multi-agent DB-backed chatbot, OpenAlex Research Paper Finder, and private To-Do & Sticky Notes.
