# Admin screens for camp deposit cancellation and refund

Pair of #627 (migrations 00212 and 00215). Do not merge before both are applied remotely. Deposits stay OFF.

## Flow

1. Admin opens a camp payment with a deposit and cancels the enrollment. Who withdrew and a reason are required. The server decides where the collected money goes.
2. Organizer withdrew: the whole amount is owed. Admin confirms only after the money was handed back (`confirm_camp_refund`).
3. Participant withdrew: admin reads the terms accepted at enrollment and records the returned amount through `admin-refund-payment`.

## Decisions

- “De restituit” is a separate view, not a status in the existing filter bar: payments load by period, while `get_camp_cancellations()` has no period. A payment from an old month must not hide money that is still owed.
- The view holds owed amounts and cancellations that still need a decision. A partial refund recorded after the cancellation counts as the decision; the remainder is shown as kept by the organizer.
- The old “cancel the enrollment too” checkbox is hidden for deposit payments. It would cancel without recording who withdrew.
- A pending cash refund is labelled “De restituit”, never “Rambursat”.
- Payments stay usable when the cancellations request fails.

## Known limits

- The server has no way to record “nothing is returned”. Such a cancellation stays in “De restituit”.
- The server refuses to cancel after the last camp day, so a deposit-only enrollment cannot be refunded from the app after that day.
- Response deadlines are not shown because the owner has not approved them.
