# Course and activity enrollment age implementation

1. Share eligibility logic between validate-enrollment and create-enrollment. Read activity bounds from the saved offer in both functions.
2. Exercise both endpoints with ages 25 and 26, a stricter offer, missing birth dates, and no partial writes. Verify that checkout disables ineligible participants.
3. Run app and backend checks and update PR #508. Publish both enrollment functions together once approved. The PR also requires migration 00164 and publication of the MCP function for the organizer tool schemas.
4. Extend the existing enrollment save function under its row locks. In the SQL contract, submit a quote after the maximum changes, verify that a rejected group leaves no enrollment, payment or acceptance, and use a database session whose date differs from Romania to exercise the birthday boundary.
