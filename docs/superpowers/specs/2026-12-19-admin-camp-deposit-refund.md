# Admin screens for camp deposit cancellation and refund

Pair of #627 (migrations 00212 and 00215). Do not merge before both are applied remotely. Deposits stay OFF.

## Flow

1. Admin opens a camp payment with a deposit and cancels the enrollment. Who withdrew and a reason are required. The server decides where the collected money goes.
2. Organizer withdrew: the whole amount is owed. Admin confirms only after the money was handed back (`confirm_camp_refund`).
3. Participant withdrew: admin reads the terms accepted at enrollment records any returned amount through `admin-refund-payment`, then closes the rest with `retain_camp_deposit`. The server accepts only the exact undecided amount.

## Decisions

- “De restituit” is a separate view, not a status in the existing filter bar: payments load by period, while `get_camp_cancellations()` has no period. A payment from an old month must not hide money that is still owed.
- The view holds owed amounts and cancellations that still need a decision. A partial refund is not a decision about the rest: the cancellation stays open until the remainder is retained or returned.
- The old “cancel the enrollment too” checkbox is hidden for deposit payments. It would cancel without recording who withdrew.
- A pending cash refund is labelled “De restituit”, never “Rambursat”.
- Payments stay usable when the cancellations request fails. The list then says “Înscriere anulată” instead of guessing whether the amount was decided.
- The participant sees the cancellation reason, the retained amount and its reason, so those fields say it. Every reason field asks not to write names or medical data.
- If the organizer cancels after an amount was retained, the server reopens the decision. The history keeps both decisions.
- An administrator can cancel after the last camp day; the server has no date limit for this role.

## Known limits

- Response deadlines are not shown because the owner has not approved them.
