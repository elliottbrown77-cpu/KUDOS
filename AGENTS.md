# Repository guidance

## Working efficiently

- Define the observable result and check the relevant part of docs/STATUS.md. Verify any stale detail against current code. Start with the affected entry point and its callers, expanding the search only as needed.
- Reuse existing helpers and tests. Group related edits, keep unrelated improvements out of scope and avoid repeating completed checks unless their inputs change. Flag unbounded work or new spend before proceeding.
- Use synthetic fixtures. Keep personal records, secrets, private research and billing details out of commits, logs and examples. Keep project data, credentials and deployment targets separate.
- Run the narrowest useful regression check first. Widen coverage for shared logic, access controls, data integrity and higher-risk changes. Report what ran, failures and remaining uncertainty. Never infer a live deployment from a commit.
- When work changes the next starting point, replace stale handover lines with the result, checks and next unresolved step. Avoid session transcripts. Stop once the requested outcome is verified.

## KUDOS

Trace the affected module from index.html. For changes to cached assets check versioned imports and service-worker.js. Run node --check on changed JavaScript files and exercise the affected journey with synthetic accounts. For reporting, reconcile the same fixture across entry, moderation and totals, including date boundaries and status filters.

For evidence-backed changes, look up the approved PSF definition and evidence record first. Reuse the same reviewed claim across outputs within its scope. Record source, population, limitations, review date and affected outputs privately. Recheck when evidence, audience or claim changes. Keep pilot and publication work separate.
