# Rock View Beach Resort: Roadmap

Last updated: 30 November 2026

This page lists what the system does not do yet, receipt details that still need fixing, and a suggested order for the work. It is written for the owner and managers. What already works is described in [What the System Does](../FEATURES.md).

No dates are set. The resort decides the order, and the order below is a suggestion. Each item was checked against how the system is built on 30 November 2026.

## Not built yet

| Item | What is missing today |
| :--- | :--- |
| Phone wallet passes | A pass that a guest can add to the wallet on their phone. The digital pass works only inside the resort's own website. |
| Door lock connection | Key codes that open electronic door locks. The codes are generated, but they are not connected to any lock. |
| Second sign-in step | Staff and administrators sign in with a password only. An extra step, such as an authenticator app or a code sent by text message, is not available. |
| Review approval and replies | A guest's review appears on the website right away. The resort has no approval step and cannot post a public reply. |
| Guided room switch | Staff can edit a booking and pick another room, but nothing walks them through moving a guest who is already staying. |
| Key card replacement record | Staff can issue a key at check-in. The system keeps no record of key cards that were lost or replaced. |
| Discounts on receipts | The discounts line on the printed receipt is fixed at ₱0.00. The system does not work out discounts, such as those for senior citizens and PWD guests. |
| Low-stock warnings | Each supply has a reorder level, but nothing warns staff when stock falls below it. |
| List of physical rooms | Rooms are kept by type. When a type has several units, the booking gets a unit number. There is no list of individual rooms with floors or door numbers. |
| Room cleaning steps | A room shows as clean and ready, or as having an open cleaning task. Steps such as cleaning in progress and inspected are not shown on the room. |
| Restore for reservations, rooms, and accounts | The owner's area can save and restore the accounting records only, and that tool is hidden from the menu. Reservations, rooms, and accounts have no restore tool there. |

## Needs fixing

| Item | What happens today |
| :--- | :--- |
| Stand-in details on the printed receipt | When a booking has no guest name, phone number, email, or room name, the printed receipt fills in made-up ones: "Registered Resort Guest", "+63 917 000 0000", "guest@rockviewresort.ph", and "Beachfront Villa Room". |
| Ledger line on a fully paid receipt | The receipt always says "Balanced & Reconciled" for a fully paid booking. It does not check the accounting books before saying so. |
| Guest voucher labels | The guest voucher always shows "50% Downpayment (Verified)" and "70% Balance Due Upon Arrival", whatever the booking's payment status. |

The receipt's biggest problem, showing every booking as paid in full, was fixed on 30 November 2026. It now shows the amount paid, the balance due, and a note when a booking has no total.

## Suggested order

### Phase 1: Switch on what is already built

These features exist. They need a setup step or a decision, not new building. The state of each one is listed under Still being finalized in [What the System Does](../FEATURES.md).

- Email on the live website (on hold). Creating a new account waits on it, because the account is made only after the guest enters the emailed code.
- Real online payments (on hold).
- Enter the resort's tax registration details so real receipts can be issued.
- Finish the receipt details listed under Needs fixing.
- Switch on the extra protection for records, which is prepared.
- Review the staff and administrator screens on the live website.
- Decide whether to show price approvals and the backup tools in the administrator menu.

### Phase 2: Front desk and housekeeping

- Guided room switch.
- Key card replacement record.
- Room cleaning steps.
- Low-stock warnings.
- List of physical rooms.

### Phase 3: Reviews, discounts, and restore

- Review approval and replies.
- Discounts on receipts.
- Restore for reservations, rooms, and accounts.

### Phase 4: Extra sign-in security and phone passes

- Second sign-in step for staff and administrators.
- Phone wallet passes.
- Door lock connection, which depends on the lock system the resort chooses.
