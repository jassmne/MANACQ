# CHMSU Laboratory Inventory and Borrowing Management System — System Documentation

## 1. System Overview
The **CHMSU Laboratory Inventory and Borrowing Management System** is a web-based, multi-laboratory inventory, equipment borrowing, and consumable issuance platform designed for **Carlos Hilado Memorial State University (CHMSU)**.

- **Visual Theme**: Light academic palette (Alabaster `#F5F7FB`, Crisp White `#FFFFFF`, CHMSU Royal Cobalt Blue `#1D4ED8`, Deep Academic Navy `#1E3A8A`, Indigo `#4F46E5`, Warm Gold `#D97706`, and Crimson Rose `#DC2626`) — **strictly non-green**.
- **Student ID Format**: Standardized 8-digit institutional Student ID format (`YYYYNNNN`, e.g., `20240321`), enforced during registration and verified physically at pickup.
- **Database & Backend**: Shared relational SQLite database (`server/data/chmsu_lab.db`) served by a Node.js + Express REST API with atomic transactions, scrypt password hashing, JWT authentication, and 30-minute idle session timeout.

---

## 2. Two-Role Architecture (No In-App Admin or Custodian)
To keep laboratory operations self-managed and decentralized, the system operates strictly with **two user roles**:

1. **Student**
   - Self-registers using an **8-digit Student ID** (e.g., `20240321`) and **CHMSU email (`@chmsu.edu.ph`)** with 6-digit Email OTP verification.
   - Browses only available items across laboratories, submits Equipment Borrow Requests or Consumable Supply Requests (with optional Group Request section/subject), tracks statuses, cancels pending requests, and monitors personal borrowing history and **school-wide** warnings.
   - **Data Visibility**: Strictly sees only their own requests, borrowing history, notifications, and warnings.
   - **Identity Verification**: Instead of waiting for admin account approval, the Lab In-charge physically inspects the student's CHMSU Student ID card when releasing approved equipment or issuing consumables.

2. **Instructor (Lab In-charge)**
   - Self-registers using a **CHMSU email (`@chmsu.edu.ph`)** and **Employee ID** (e.g., `EMP-2024-001`) with 6-digit Email OTP verification. Students cannot register as instructors (8-digit student ID patterns are rejected on instructor signup).
   - **Laboratory Ownership & Governance**:
     - Any verified instructor can create a laboratory and automatically becomes its **Primary In-charge**.
     - Other instructors can submit **Join Requests** to co-manage a laboratory; the **Primary In-charge** approves or rejects join requests, removes co-in-charges, or transfers the Primary role.
     - One instructor can manage multiple laboratories simultaneously.
   - **Data Visibility**: Strictly scoped to their **assigned laboratories** for inventory, request queues, returns, breakage/repair records, audit trails, and per-lab reports.

---

## 3. Core Business Rules & Automated Behaviors

### 3.1 Schedule-Based Equipment & Schedule-Free Consumable Lifecycles
- **No Fixed 5:00 PM Return / No Borrowing Cutoff / No Same-Day Rule**:
  - Each laboratory configures its own **Operating Hours** (supporting both daytime and evening/night classes, e.g., `7:00 AM – 9:30 PM`), **Return Buffer** (e.g., `+15 minutes` after session end), **Pickup Window Before Session**, and **Pickup Grace Period**.
  - Instructors create **Lab Sessions** (Subject, Section, Day, Start Time, End Time — e.g., `Physics 101 • Monday 6:00 PM – 9:00 PM`).
  - Students attach equipment borrow requests to a **Lab Session** (or pick a custom **Practice / Individual Time Window** within operating hours).
  - **Time-Based Overlapping Availability (Real Database Rule)**: Equipment availability is calculated dynamically per requested `[window_start, window_end]` slot against overlapping `Approved`, `Released`, and `Overdue` reservations in SQLite (e.g., if 10 Microscopes exist and 8 are reserved for 6:00 PM – 9:00 PM, only 2 show available for that evening slot while all 10 remain available in the morning).
  - **Overdue**: Automatically triggered when borrowed equipment passes `session_end + return_buffer_minutes`, issuing a school-wide warning.
- **Consumables**: No schedule and no return required. Stock is issued and permanently deducted upon approval, with optional linking to a Lab Session for reporting.

### 3.2 First-Come, First-Served (FCFS) & Concurrency Safety
- Pending requests are ordered chronologically (`created_at ASC`). If an instructor attempts to approve a newer request when an earlier pending request exists for the same item, the system displays an explicit **FCFS Alert**.
- Optimistic version locking inside atomic SQLite transactions ensures that if two co-in-charges act on the same request simultaneously, **the first action succeeds** and the second receives a conflict message showing **"Handled by [Instructor Name]"**.

### 3.3 Returns, Breakage, Maintenance & Printable Reports
- Returns support **Good**, **Damaged**, **Missing**, and **Partial Returns**.
- Damaged/Missing returns automatically create a **Breakage/Damage Record** (who, what, when, condition, remarks).
- Creating a **Repair Record** automatically marks the item as **Unavailable** while undergoing repair; completing repair restores condition to `Good` and returns stock to the available pool.
- Instructors can generate a formal **Printable CHMSU Damage / Repair Report** ready for submission to the **CHMSU Property Office or Department Head** (administrative accountability/replacement decisions occur outside the system).

### 3.4 School-Wide Warning & Eligibility Policy
As decided in the final system specification, **student warnings are enforced SCHOOL-WIDE** across all CHMSU laboratories so students cannot bypass restrictions by borrowing from another laboratory:
- **0–2 Active Warnings**: `Eligible` — may borrow from any CHMSU laboratory.
- **3–4 Active Warnings**: `Temporarily Restricted` (default 7 days) — blocked from submitting new requests across all labs.
- **5+ Active Warnings**: `Banned` — blocked across all labs until warnings are formally settled and cleared.
- **Auto-Issuance**: Equipment not returned by a lab's configured return deadline is automatically transitioned to `Overdue` and triggers an automatic school-wide warning plus notifications.
- **Warning Clearance Scope**: Instructors can view any student's school-wide standing and warning breakdown across campus, but can only **clear or adjust warnings issued by their own assigned laboratories** (logged in the audit trail).

---

## 4. System Limitation: No In-App Admin Role & Developer Emergency Database Access

> **IMPORTANT ARCHITECTURAL LIMITATION (Limitation of the System)**
>
> Because the **Administrator** and **Custodian** roles were intentionally removed from the application to eliminate bureaucratic bottlenecks and allow self-managed laboratories, **there is no in-app Super Admin interface** for global user deletion, account recovery, or forced role overrides.
>
> Consequently, **the System Developer / IT Maintainer must retain direct backend/database access (`server/data/chmsu_lab.db`) for emergency interventions**, including but not limited to:
> 1. **Fraudulent or Erroneous Instructor Accounts**: Deactivating or correcting an account if someone registers with an incorrect Employee ID or leaves the university without transferring a lab's Primary In-charge role.
> 2. **Orphaned Laboratories**: Reassigning a laboratory's **Primary In-charge** if the sole Primary In-charge becomes permanently unavailable or separated from CHMSU.
> 3. **Emergency Account Recovery / Forced Audit Investigation**: Resolving locked accounts, resetting corrupted records, or performing university-wide backups and data exports.
>
> **Recommended Operational Safeguard**:
> Every laboratory should maintain at least one **Co-in-charge** alongside the Primary In-charge, and the IT/Developer team should perform scheduled backups of `server/data/chmsu_lab.db` and document any direct database intervention in a separate change log.

---

## 5. Phase 2 Optional Enhancements (Future Roadmap)
- Barcode / QR code scanning for instant pickup and return processing
- Laboratory room schedule / time-slot reservation integration
- Direct CHMSU Student Information System (SIS) & HRIS roster validation
- External SMTP / SMS gateway notifications for overdue reminders
- Dedicated mobile companion application
