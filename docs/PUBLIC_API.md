# StudoJob public API (v1)

Read-only, no key needed. Returns exactly what a logged-out visitor sees on Find jobs: published listings whose deadline has not passed.

`GET /api/v1/jobs`

| Parameter | Meaning |
|---|---|
| `q` | search words (max 100 characters) |
| `type` | `job`, `internship` or `freelance` |
| `mode` | `remote`, `hybrid` or `onsite` |
| `level` | `internship`, `entry`, `graduate` or `junior` |
| `location` | part of the place name, e.g. `Bengaluru` |
| `paid` | `1` = paid only |
| `limit` | 1-50 (default 20) |
| `offset` | skip this many (default 0) |

Answer: `{ version: 1, total, limit, offset, jobs: [{ id, title, summary, url, type, workMode, employment, level, location, pay: { paid, min, max, period, currency }, company: { name, slug, verified, url }, publishedAt, deadline }] }`.

Rules: 60 requests per minute per address (429 + `Retry-After` above that); answers may be up to 60 seconds old (CDN cache); any website may call it (CORS `*`). Never included: moderation notes, who created a listing, anything about applicants or students.
