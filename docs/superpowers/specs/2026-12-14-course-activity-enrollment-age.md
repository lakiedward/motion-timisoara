# Course and activity enrollment age

New course and activity enrollment checks use the participant's stored birth date and today's date in Romania. The inclusive maximum is the smaller of 25 and the offer's maximum. A blank minimum means zero. A missing or unreadable birth date prevents enrollment.

Both enrollment endpoints use the same rule. Checkout already renders and blocks on the validation result, so it needs no second copy of the age calculation. A parent can enroll themselves through this checkout only for a camp. Renewals add sessions to an existing course enrollment. Camps, competitions, and renewals retain their existing rules.
