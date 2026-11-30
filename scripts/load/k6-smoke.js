// k6 smoke/load test for PUBLIC pages only (plan s.6). Never point it at production without telling people.
//   k6 run -e BASE_URL=https://staging.example.com scripts/load/k6-smoke.js
// Budget: 95% of answers under 800 ms and under 1% errors, with 20 virtual users for 2 minutes.
import http from "k6/http";
import { check, sleep } from "k6";

const BASE = (__ENV.BASE_URL || "").replace(/\/+$/, "");
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^https:\/\/[a-z0-9.-]*(staging|preview|test|dev)[a-z0-9.-]*$/i.test(BASE)) {
  throw new Error("BASE_URL must be localhost or a staging/preview/test/dev https address (refusing anything that looks like production)");
}

export const options = {
  stages: [{ duration: "30s", target: 20 }, { duration: "1m", target: 20 }, { duration: "30s", target: 0 }],
  thresholds: { http_req_failed: ["rate<0.01"], http_req_duration: ["p(95)<800"] },
};

const PAGES = ["/", "/jobs", "/jobs?q=react", "/internships", "/companies", "/api/v1/jobs?limit=10", "/api/health"];

export default function smoke() {
  for (const p of PAGES) {
    const r = http.get(`${BASE}${p}`, { tags: { page: p } });
    check(r, { [`${p} is 200`]: (res) => res.status === 200 });
    sleep(Math.random() * 1.5 + 0.5);
  }
}
