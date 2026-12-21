# Finance and sales management

Open **Payments** in NestCRM. Only directors can record transactions or set targets. Representatives can read their own bookings within existing unit and lead permissions. Their performance report contains only their own numbers.

## Accounts

- Choose **View account** on a new booking. A confirmed booking token reduces the balance immediately. A token covering the entire price closes the balance without a schedule. Existing installment plans retain their original credit decisions.
- **Create plan** starts with equal monthly installments. Month-end dates clamp to the last valid day of each month. The final installment absorbs any rounding difference. Customize the dates and amounts for up to 120 payments. Optionally designate the first one as a down payment. The down payment is due until receipted.
- Verify the schedule before saving. There is one plan per booking. **Record payment** accepts partial payments and requires a unique receipt reference. **Refund** records an external refund against net receipts for one installment. This restores the corresponding outstanding balance.
- **Cancel booking** records the return of the entire credited balance, releases the unit and voids any unpaid commission. Recheck the amount and record the external refund reference. The cancellation remains visible in **Cancellations**. The last cancelled booking returns an active booked lead to Interested. A paid commission blocks cancellation.
- Use **Statement PDF** for a booking, **Invoice PDF** for an installment, and **Receipt PDF** for a transaction. The statement is per booking. Attachments are generated on demand in the browser.
- **Forecast** groups unpaid scheduled amounts by due month and currency. Past due amounts appear separately. A forecast does not include bookings awaiting a schedule.

## Sales & targets

The booking agent earns the commission. A director enters the percentage of the reserved price, approves the pending amount, and records the external payout reference. Commission calculations use PostgreSQL decimal arithmetic. No rate applies until explicitly set. Estimated historical prices cannot be used for a new commission.

Choose a month and currency to compare confirmed sales against targets. Team and individual targets are independent, and saving again replaces the selected target. The leaderboard shows active team members visible to the director. Approved amounts include amounts already paid. Sales and commissions follow the booking month, even when paid later.

Lead conversion uses the current stage and owner of unarchived leads created in the selected month, across currencies. Average first contact counts leads with a recorded call attempt or a message marked sent. It measures time to the first logged outreach, not a customer's reply.

## Installation and checks

New Node databases include the finance schema. Existing standalone PostgreSQL installations with 002 applied need `server/sql/003_finance.sql` once, in one transaction. Rebuild the server and frontend. All changes record external transactions. The CRM never initiates a bank transfer.

Run `npm --prefix server run test:postgres` for the isolated accounting suite. For browser coverage use the setup in [Lead operations](lead-operations.md). Set `FINANCE_PDF_DIR` to an absolute scratch directory to retain synthetic PDFs for review.
