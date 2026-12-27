# Moti prepares an offer form

A coach or a club describes a course, an activity or a camp in the Moti panel. Moti returns a short draft, and the existing create form opens with the known fields filled in. The person completes the rest and saves with the form's own button.

## Boundaries

- `src/api/moti-offer.ts` calls only the `moti-offer` function and accepts only the agreed fields: kind, name, description, place, weekday.
- Moti never writes an offer. Price, places, hours, ages, currency, sport and coach are always entered by the person.
- A place is selected only on one exact match in the list the form already loads; a weekday is used only by courses.
- Moti fills empty fields and replaces or clears only the values it filled itself. A field the person changed is kept and named in the note. The usual unsaved-changes question still applies when another form is open.
- A prepared offer is applied once. Going back and forward does not apply it again, and a successful save forgets it.
- The draft in an answer replaces the previous one whole. A request stops after 12 seconds.
- Messages and drafts live in page memory, bound to the account and the coach/club view. Navigation carries an opaque id.
- With the offer entry on, help questions are answered from the local guides only.

## Switches

`VITE_MOTI_OFFER=1` shows the entry at build time; `MOTI_OFFER_ENABLED=true` turns the function on. Both are off by default.

## Trade-off

The draft is lost on reload. Keeping it would mean storing free text in the browser.
