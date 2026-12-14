# Course and activity enrollment age

New course and activity enrollment checks use the participant's stored birth date and today's date in Romania. The inclusive maximum is the smaller of 25 and the offer's maximum. A blank minimum means zero. A missing or unreadable birth date prevents enrollment.

Both enrollment endpoints use the same rule. Checkout already renders and blocks on the validation result, so it needs no second copy of the age calculation. A parent can enroll themselves through this checkout only for a camp. Renewals add sessions to an existing course enrollment. Camps, competitions, and renewals retain their existing rules.

The transaction repeats the rule after locking the current offer and participant rows. It takes
the Bucharest date at the start of the save statement. Migration 00165 changes only the
age check in the existing save function and preserves its signature and grants.
