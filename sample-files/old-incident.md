# Incident 2026-03: checkout database pool exhaustion
Checkout returned HTTP 500 after a release. Postgres pool had idle=0 and a growing waiting queue.
Root cause: a new write inside the checkout transaction held connections too long.
Fix: rolled back the release and raised pool size temporarily.
