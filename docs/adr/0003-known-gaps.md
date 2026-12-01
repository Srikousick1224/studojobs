# ADR 0003 — Known gaps we are choosing to live with for now

Status: accepted until the stage named. Date: 2026-11-17.

| Gap | Today | Planned fix |
|---|---|---|
| Rate limits are counted in each server's memory | A determined script can exceed them across servers | Shared store: see ADR 0004 (proposed) |
| CSP still allows inline scripts | Weaker protection against script injection | Per-request nonces (needs care with the motion system), Stage 2-4 |
| Notices are in the app only | A student can miss an interview invite | Email: see ADR 0005 (proposed, needs decision E) |
| Search uses database filters and text search | Fine for hundreds of listings | Search service only if slow, Stage 4-5 |
| Account deletion | Built (proposed migration 015, student self-service); **not applied to any real database yet** | Apply with your approval; see docs/IMPLEMENTATION_STATUS.md |
| Metric 6 is a proxy | Created-to-published time | Needs a "submitted for review" record |

Each row is revisited at the start of its stage. No row is a secret: they are listed so nobody assumes they are fixed.
