# CHMSU Laboratory Inventory & Borrowing Management System

Web-based multi-laboratory inventory, equipment borrowing, and consumable issuance platform for **Carlos Hilado Memorial State University (CHMSU)** with a light, non-green academic interface.

## Features Implemented
- **Two Roles Only**: Student (8-digit Student ID e.g. `20240321`) & Instructor (Employee ID + CHMSU email + OTP verification).
- **Self-Managed Multi-Lab Ownership**: Instructor creates lab (becomes Primary In-charge), approves/rejects Join Requests, removes co-in-charges, transfers Primary role, and configures per-lab borrowing rules.
- **Complete Inventory Management**: Equipment & Consumables, automatic Stock Status (`In Stock`, `Low Stock`, `Out of Stock`), CSV/Excel bulk import, Stock Adjustments (Receiving/Disposal/Write-off), Physical Count & Reconciliation, Manual/SDS file attachments, and Item History & Maintenance Log.
- **FCFS Request Queue & Concurrency Locking**: First-come, first-served alerts, automatic stock reservation on approval, physical Student ID verification on pickup/release, consumable permanent deduction on issuance, unrelease, automatic expiry after pickup grace period, and atomic `"Handled by [Name]"` concurrency protection.
- **Returns, Breakage, Maintenance & Printable Reports**: Full & partial returns (Good/Damaged/Missing), Breakage/Damage records, Repair records (marks items `Unavailable` while under repair), and CHMSU Printable Damage/Repair Reports for the Property Office / Department Head.
- **School-Wide Warnings**: Warning counts and eligibility (`Eligible`, `Temporarily Restricted`, `Banned`) enforced school-wide across all CHMSU laboratories.
- **8 Per-Lab Reports**: Inventory Summary, Borrowing Activity, Overdue Equipment, Equipment Conditions, Low Stock/Reorder, Expiring Items, Breakage, and Stock Movement with date range filters and **PDF, Excel (.xlsx), and CSV** export.
- **In-App Notifications, Audit Trail, Hashed Passwords & 30-Minute Session Timeout**.

See [SYSTEM_DOCUMENTATION.md](./SYSTEM_DOCUMENTATION.md) for architecture details and the documented **No In-App Admin / Developer Emergency DB Access** limitation.

## Sample Demo Accounts (Password: `Chmsu@2026`)
*(All names below are strictly fictional sample placeholders, not real CHMSU faculty or students.)*

| Role | Sample Name | Login ID / Email | Notes |
| --- | --- | --- | --- |
| Student | Sample Student A (Demo) | `20240321` / `student.sample1@chmsu.edu.ph` | Eligible (1 active warning, 1 released Laptop) |
| Student | Sample Student B (Demo) | `20240118` / `student.sample2@chmsu.edu.ph` | Eligible (0 warnings) |
| Student | Sample Student C (Demo) | `20230452` / `student.sample3@chmsu.edu.ph` | Temporarily Restricted (3 school-wide warnings across 3 labs) |
| Instructor | Sample Instructor A (Demo) | `EMP-2021-014` / `instructor.sample1@chmsu.edu.ph` | Primary: Chemistry, Biology, Food/TLE Labs |
| Instructor | Sample Instructor B (Demo) | `EMP-2022-039` / `instructor.sample2@chmsu.edu.ph` | Primary: Computer, Physics, Civil Eng, Electronics Labs |
| Instructor | Sample Instructor C (Demo) | `EMP-2023-088` / `instructor.sample3@chmsu.edu.ph` | Co-in-charge: Chemistry, Biology, Food/TLE; Pending Join on Physics Lab |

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
