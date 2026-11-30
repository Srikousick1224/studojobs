#!/usr/bin/env bash
# Protects the `main` branch of your GitHub repository and turns on GitHub's own security scanners.
#
#   Preview (changes nothing):   bash scripts/github/protect-main.sh OWNER/REPO
#   Do it:                       bash scripts/github/protect-main.sh OWNER/REPO --apply
#   Working alone?               REVIEWS=0 bash scripts/github/protect-main.sh OWNER/REPO --apply
#
# What "protected" means after --apply:
#   - nobody pushes to main directly: every change comes through a pull request;
#   - the three automatic checks from .github/workflows/ci.yml must pass, on the latest main, before a merge;
#   - REVIEWS approving reviews are required (default 1; GitHub never lets you approve your own pull request, so when you
#     work alone use REVIEWS=0 and the pull request plus passing checks are still required);
#   - old approvals are dropped when new commits arrive, and open review comments must be resolved;
#   - force-pushing to main and deleting main are blocked;
#   - repository admins (you) can still override in an emergency: "enforce admins" is off on purpose.
# It also switches on Dependabot alerts, Dependabot security updates, secret scanning and push protection. GitHub only offers the
# last two on public repositories or paid plans; if yours cannot have them the script says so and carries on.
#
# You need: the GitHub CLI (https://cli.github.com), signed in as an ADMIN of the repository (run `gh auth login` once).
# This script was tested against a stand-in for `gh` (tests/protect-main.test.ts). It has NOT been run against a real repository:
# the first --apply is the real test, so read the preview first.
set -euo pipefail

REPO="${1:-}"
APPLY="no"
for arg in "$@"; do [ "$arg" = "--apply" ] && APPLY="yes"; done
[ "$REPO" = "--apply" ] && REPO=""
BRANCH="${BRANCH:-main}"
REVIEWS="${REVIEWS:-1}"

command -v gh >/dev/null 2>&1 || { echo "The GitHub CLI (gh) is not installed. Get it from https://cli.github.com and run: gh auth login" >&2; exit 2; }
case "$REVIEWS" in 0|1|2|3|4|5|6) ;; *) echo "REVIEWS must be a number from 0 to 6 (you gave: $REVIEWS)" >&2; exit 2;; esac
if [ -z "$REPO" ]; then
  REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null || true)"
  [ -n "$REPO" ] || { echo "Say which repository: bash scripts/github/protect-main.sh OWNER/REPO" >&2; exit 2; }
fi
[[ "$REPO" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || { echo "The repository must look like OWNER/REPO, with letters, digits, dots, dashes or underscores only (you gave: $REPO)" >&2; exit 2; }
gh auth status >/dev/null 2>&1 || { echo "You are not signed in to GitHub. Run: gh auth login" >&2; exit 2; }

# These names MUST equal the `name:` of each job in .github/workflows/ci.yml, or GitHub waits forever for a check that never appears.
# tests/protect-main.test.ts fails the build if they ever drift apart.
read -r -d '' PROTECTION <<JSON || true
{
  "required_status_checks": {
    "strict": true,
    "contexts": [
      "Types, lint, unit + SQL tests",
      "Secret scan",
      "Browser journeys + accessibility scan (local stand-in)"
    ]
  },
  "enforce_admins": false,
  "required_pull_request_reviews": {
    "required_approving_review_count": ${REVIEWS},
    "dismiss_stale_reviews": true,
    "require_code_owner_reviews": false
  },
  "restrictions": null,
  "required_conversation_resolution": true,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON

echo "Repository: $REPO    Branch: $BRANCH    Required approving reviews: $REVIEWS"
if [ "$APPLY" != "yes" ]; then
  echo
  echo "PREVIEW ONLY. Nothing was changed. --apply would send this to GitHub:"
  echo "  PUT   repos/$REPO/branches/$BRANCH/protection"
  echo "$PROTECTION" | sed 's/^/        /'
  echo "  PUT   repos/$REPO/vulnerability-alerts            (Dependabot alerts)"
  echo "  PUT   repos/$REPO/automated-security-fixes        (Dependabot security updates)"
  echo "  PATCH repos/$REPO                                 (secret scanning + push protection, if your plan has them)"
  echo
  echo "To do it for real:  bash scripts/github/protect-main.sh $REPO --apply"
  exit 0
fi

echo "Applying branch protection..."
printf '%s' "$PROTECTION" | gh api -X PUT "repos/$REPO/branches/$BRANCH/protection" --input - >/dev/null
echo "  done"

for call in "vulnerability-alerts:Dependabot alerts" "automated-security-fixes:Dependabot security updates"; do
  path="${call%%:*}"; label="${call#*:}"
  if gh api -X PUT "repos/$REPO/$path" >/dev/null 2>&1; then echo "  $label: on"; else echo "  $label: could not be switched on (needs admin rights; switch it on in Settings > Code security)"; fi
done
if gh api -X PATCH "repos/$REPO" \
     -f "security_and_analysis[secret_scanning][status]=enabled" \
     -f "security_and_analysis[secret_scanning_push_protection][status]=enabled" >/dev/null 2>&1; then
  echo "  secret scanning and push protection: on"
else
  echo "  secret scanning and push protection: not available for this repository on its current plan (skipped)"
fi

echo "Checking what GitHub now has..."
got_checks="$(gh api "repos/$REPO/branches/$BRANCH/protection" --jq '.required_status_checks.contexts | sort | join(" | ")' 2>/dev/null || true)"
got_reviews="$(gh api "repos/$REPO/branches/$BRANCH/protection" --jq '.required_pull_request_reviews.required_approving_review_count' 2>/dev/null || true)"
got_force="$(gh api "repos/$REPO/branches/$BRANCH/protection" --jq '.allow_force_pushes.enabled' 2>/dev/null || true)"
got_delete="$(gh api "repos/$REPO/branches/$BRANCH/protection" --jq '.allow_deletions.enabled' 2>/dev/null || true)"
want_checks="Browser journeys + accessibility scan (local stand-in) | Secret scan | Types, lint, unit + SQL tests"
problems=0
[ "$got_checks" = "$want_checks" ] && echo "  required checks: OK" || { echo "  required checks: NOT as expected -> $got_checks"; problems=1; }
[ "$got_reviews" = "$REVIEWS" ] && echo "  required approving reviews: OK ($got_reviews)" || { echo "  required approving reviews: NOT as expected -> $got_reviews"; problems=1; }
[ "$got_force" = "false" ] && echo "  force-push blocked: OK" || { echo "  force-push blocked: NOT as expected -> $got_force"; problems=1; }
[ "$got_delete" = "false" ] && echo "  deleting the branch blocked: OK" || { echo "  deleting the branch blocked: NOT as expected -> $got_delete"; problems=1; }
if [ "$problems" = "0" ]; then echo "All set. Try opening a pull request: it should now wait for the three checks."; else echo "Some settings are not what was asked for. Open Settings > Branches on GitHub and compare." >&2; exit 1; fi
