# CSC Self-Service Printing Kiosk

A mobile-first, bilingual (Hindi & English) **Self-Service Printing Kiosk** web application built for CSC centers.

## Features
- **Bilingual UI (`हिन्दी / English`)**: Instant language toggle for customers and operators.
- **Customer Print Flow**:
  - Upload **PDF, JPG, or PNG** documents with file-type and size validation.
  - Document preview with file name, page count, and file size.
  - Print options: **Black & White / Color**, **A4 / A3**, **Single / Double-sided**, and **Copies** with live price & print-time calculation.
  - Payment options: **Pay Online (UPI Demo)** or **Cash at Counter** (generates unique Order Number & QR token).
  - Live order tracking (`Uploaded`, `Awaiting payment`, `Pending cash confirmation`, `Paid`, `Printing`, `Ready`, `Failed`, `Cancelled`).
- **Operator / Admin Dashboard** (`/admin`):
  - Pending cash order confirmation queue.
  - Order filtering by status, payment method, kiosk, and date.
  - Reprint & Cancel/Refund actions, printer status management (`online`, `offline`, `paper_jam`, `error`), Kiosk QR generator, and Audit Log.
- **Frontend Preview Mode**: Works standalone in the browser using `localStorage` when the backend server is not running.

## Project Structure
- `frontend/` — React + Vite + Tailwind CSS v4 application
- `backend/` — Node.js + Express + SQLite (`node:sqlite`) services & configuration

## Getting Started

### 1. Run Frontend
```powershell
npm --prefix frontend install
npm --prefix frontend run dev
```
Open `http://localhost:5173` in your browser.

### 2. Build Frontend for Production
```powershell
npm --prefix frontend run build
```

### 3. Environment Variables (Backend)
Copy `backend/.env.example` to `backend/.env` and update secrets before running in production. **Never commit `.env` files to GitHub.**
