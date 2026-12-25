# Kira — AI-Assisted Accounting & Financial Management System

Full-stack web application built with **React + TypeScript + Vite + Tailwind CSS** (frontend) and **FastAPI + GraphQL + SQLite** (backend).

## Core Modules
- **Dashboard & Living Financials**: Profit & Loss, Balance Sheet, Cash Flow, AR/AP Aging
- **Bills & Invoices**: Bill creation, upload, approval workflow, and invoice management
- **Custom Reports**: Interactive report builder (cover customization, executive summary, KPI/charts, statement options, draft/final publishing, PDF export)
- **Accounting**: General Ledger, Categories, Reconciliations, Period Locking, Audit Log
- **Vault**: Centralized financial document storage and organization

## Running Locally

### 1. Install Dependencies
```powershell
pip install -r backend/requirements.txt
cd frontend
npm install
cd ..
```
*(Optional for PDF export: `pip install playwright && playwright install chromium`)*

### 2. Start Backend & Frontend
- **Backend** (from project root):
  ```powershell
  python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload
  ```
- **Frontend** (from `frontend/`):
  ```powershell
  npm run dev
  ```
Or run `start.ps1` from the project root.

### 3. Sign In
Open `http://localhost:5173`, enter `koryee.heng@graduate.utm.my`, click **Continue with Email**, and open the local sign-in link preview to sign in as manager.
