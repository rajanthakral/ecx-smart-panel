# Empirical ConceptX (ECX) — SmartPanel Studio

Interactive classroom Smart Panel & Teacher Mobile Prep system with:
- **Student-Proof Coaching Lock Screen** + **Unique Single-Use 6-Digit Unlock Codes**
- **Teacher Mobile Prep Portal** (`/?mode=mobile`) — prepare lessons at home, customize per-teacher interfaces (colors, dark/light theme, layout, canvas pattern)
- **PDF Book & Question Studio** — upload PDFs, drag-snip questions, and **2-Column Book Auto-Slicing**
- **Interactive Whiteboard** — stylus/touch drawing (`Split Solve`, `Draw Over Q`, `Focus Q`, `Whiteboard`), countdown pressure timer, answer check & live score
- **Isolated Cloud Persistence** — Dedicated Google Sheet database + Cloudinary online photo storage (completely separated from other apps)

---

## Local Development

```bash
npm install
node server.mjs   # Auth, Google Sheet sync & photo storage API on port 5180
npm run dev       # Vite UI on port 5179
```

- Smart Panel: `http://localhost:5179`
- Teacher Mobile Portal: `http://localhost:5179/?mode=mobile`

---

## Cloud Setup (Fresh Gmail — Completely Isolated From Previous Servers)

> **Important:** Use a **new/separate Gmail account** for your new Google Sheet, Cloudinary, and Render deployment so no data mixes with any previous software.

### 1. Dedicated Google Sheet Setup
1. Sign into your **new Gmail** and open [https://sheets.new](https://sheets.new) to create a brand-new blank spreadsheet (name it `ECX SmartPanel Studio Database`).
2. Note the Spreadsheet ID from the URL (`https://docs.google.com/spreadsheets/d/<THIS_IS_YOUR_SHEET_ID>/edit`).
3. Click **Extensions → Apps Script**.
4. Paste the entire contents of [`google-apps-script/Code.gs`](./google-apps-script/Code.gs).
5. (Optional) Set a secret string in `ECX_SECRET` inside `Code.gs` (and match it in `ECX_GSHEET_SECRET`).
6. Click **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
7. Authorize and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).
8. Set `ECX_GSHEET_WEBHOOK_URL` (and optionally `ECX_GOOGLE_SHEET_ID` & `ECX_GSHEET_SECRET`) in `.env` or Render Environment Variables.
   - Creates 4 dedicated tabs automatically: `ECX_Teachers`, `ECX_Decks`, `ECX_Questions`, `ECX_UnlockLogs`.

### 2. Online Photo Storage (Cloudinary)
1. Create a free Cloudinary account using your **new Gmail**.
2. Copy your **API Environment variable** (`cloudinary://API_KEY:API_SECRET@CLOUD_NAME`).
3. Set `ECX_CLOUDINARY_URL` in `.env` or Render Environment Variables.
4. All cropped PDF questions and uploaded photos automatically upload into the isolated `ecx_smartpanel_photos` folder and store clean `https://res.cloudinary.com/...` URLs inside the Google Sheet.

### 3. Deploy on Render (using `render.yaml`)
1. Push this repo to your **public GitHub repository**.
2. Sign into Render (with your **new Gmail** / separate server account), click **New → Blueprint** (or **Web Service**), and connect the GitHub repo.
3. Add the environment variables (`ECX_GSHEET_WEBHOOK_URL`, `ECX_CLOUDINARY_URL`, etc.) and deploy!
