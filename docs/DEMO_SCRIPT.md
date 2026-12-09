# Live Hackathon Demo Script (5 Minutes)

Before judges arrive, reset to crisp seeded state if needed:
```bash
make reset-seed
```

1. **Catalogue, Typo/Voice Search & 3D Locator (60s)**
   - Log in as **Student** (`22501A0501` / `student123` — one-click demo button).
   - Search `"operating systm"` (typo-tolerant) or tap the mic icon.
   - Open *Operating System Concepts* → point out **Rack 1 → Column 2** → click **View in 3D** and orbit the glowing bookshelf cell.
   - Click **Request This Book**.
2. **EasyPrint Studio (60s)**
   - Open **EasyPrint** → upload a photo of notebook pages or a PDF.
   - Show the OpenCV auto-cropped/enhanced preview.
   - Toggle **"Print on BOTH sides"** → show flat **₹2 per physical A4 sheet** cost estimator.
   - Proceed to **UPI QR** → download the print-ready A4 PDF and open it in a new tab.
3. **Admin Approval, Live Fines & Automated Email Trigger (60s)**
   - Log in as **Admin** (`ADMIN01` / `admin123`) on laptop.
   - Open **Requests & Fines** → click **Accept & Issue** on the student's request (auto-assigns accession # & +30d due date).
   - Search `Aarav` → show the seeded overdue CLRS loan (`₹4` fine) and the loan due in 3 days → click **Send Due Reminder Now** → open **Sent Emails** to show the audit log (and live Gmail inbox if SMTP configured).
4. **Seat Reservation & QR Attendance (60s)**
   - Open **Kiosk QR Mode** (`/kiosk/attendance`) on the laptop showing the 30s rotating QR and live occupancy count.
   - On a phone (via Cloudflare HTTPS tunnel), scan the kiosk QR → live count increments immediately!
   - On **Seat Reserve**, multi-select 2 seats → pick a time slot → **Check Availability** → **Confirm** → show check-in QR.
5. **3D Admin Analytics & AI Concierge (60s)**
   - Open **Admin → Analytics & 3D** → rotate the 3D Subject×Month bar chart and inspect the 3D Rack Heat-Map.
   - Ask **AI Concierge**: *"Where is Let Us C?"* or *"Show my borrowed books and fines"*.
