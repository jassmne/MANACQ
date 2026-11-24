# CHMSU Laboratory Inventory & Borrowing Management System

Web-based multi-laboratory inventory, equipment borrowing, and consumable issuance platform for **Carlos Hilado Memorial State University (CHMSU)** with a light, non-green academic interface.

## Features Implemented
- **Two Roles Only**: Student (8-digit Student ID e.g. `20240321`) & Instructor (Employee ID + CHMSU email + OTP verification).
- **Immediate Department-Based Lab Access**: Instructors automatically gain access to all laboratories under their registered College / Department upon email verification (no Primary In-charge hierarchy or Join Requests needed) and can create/configure labs for their department.
- **Complete Inventory Management**: Equipment & Consumables, automatic Stock Status (`In Stock`, `Low Stock`, `Out of Stock`), CSV/Excel bulk import, Stock Adjustments (Receiving/Disposal/Write-off), Physical Count & Reconciliation, Manual/SDS file attachments, and Item History & Maintenance Log.
- **FCFS Request Queue & Concurrency Locking**: First-come, first-served alerts, automatic stock reservation on approval, physical Student ID verification on pickup/release, consumable permanent deduction on issuance, unrelease, automatic expiry after pickup grace period, and atomic `"Handled by [Name]"` concurrency protection.
- **Returns, Breakage, Maintenance & Printable Reports**: Full & partial returns (Good/Damaged/Missing), Breakage/Damage records, Repair records (marks items `Unavailable` while under repair), and CHMSU Printable Damage/Repair Reports for the Property Office / Department Head.
- **Department-Scoped Laboratory Access (Students & Instructors)**: Both Students (via their registered course/program) and Instructors (via their registered College / Department) can only view, join, and manage laboratories under their own College / Department (e.g., CCS instructors & students only access CCS laboratories, not Engineering or Science labs).
- **8 Per-Lab Reports**: Inventory Summary, Borrowing Activity, Overdue Equipment, Equipment Conditions, Low Stock/Reorder, Expiring Items, Breakage, and Stock Movement with date range filters and **PDF, Excel (.xlsx), and CSV** export.
- **In-App Notifications, Audit Trail, Hashed Passwords & 30-Minute Session Timeout**.

See [SYSTEM_DOCUMENTATION.md](./SYSTEM_DOCUMENTATION.md) for architecture details and the documented **No In-App Admin / Developer Emergency DB Access** limitation.

## Running the System
```powershell
# 1. Build the frontend
npm run build

# 2. Start the server (serves both API & built frontend on http://localhost:4000)
npm start
```
Or run frontend and backend in development mode in two terminals:
```powershell
npm run dev:server   # Backend API on http://localhost:4000
npm run dev:client   # Vite Dev Server on http://localhost:5173
```
