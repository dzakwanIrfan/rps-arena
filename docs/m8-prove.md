# M8 Prove · AFT-535: a merged test PR and how I proved it can fail

New Engineer Program, M8 "Quality: tests, QA automation and evals". The Prove asks for a merged test PR with a note on how I proved the test can fail.

## Summary

- **PR:** [justice-play-automation-test #453](https://bitbucket.org/accelbyte/justice-play-automation-test/pull-requests/453), `fix(iam): revoke the captured token in the admin logout test (AFT-535)`.
- **Merged** on 2026-12-04 to `master` as `0d8183b3` (squash), after the ticket owner approved it.
- **Spec:** ABQA-TC-6972, `tests/abqa/foundation/iam/admin_portal_logout_test.go`. It failed on every nightly run, so its result told us nothing. It now passes, and it fails again when token revocation goes missing.

## What was wrong

1. **Logout does not revoke the token.** `TestClient.Logout()` calls `POST /iam/v3/logout` (`api/test_client.go:1252-1255`). In IAM (`justice-iam-service` @ `ea6a1248e`), that handler only clears the session cookies. It adds the token to the revocation list only when `REVOKE_TOKEN_ON_LOGOUT_ENABLED=true` (`pkg/oauth/api/v3handlers.go:10050`), and the default is `false` (`main.go:126`). So the old token kept returning 200, and the spec's 401 expectation could never hold.
2. **Shared Cloud only:** the spec failed even earlier. Its probe sent a studio-namespace admin token to the game subdomain (`testConfig.BaseUrl`). IAM answers that with 404 errorCode 20030 "subdomain mismatch" when `SUBDOMAIN_VALIDATION_ENABLED` is on (`pkg/apicommon/authfilter.go:69-75`).

## The change

One file, 20 insertions and 7 deletions:

- Log in with `api.LoginStudioAdminTestClient`, and probe the host the client logged in to (`logoutClient.ConfigRepository.GetJusticeBaseUrl()`). Off Shared Cloud this is `BaseUrl`, so nothing changes there.
- After the logout, revoke the captured access token explicitly with `logoutClient.RevokeUsersToken` (`POST /iam/v3/oauth/revoke`, Basic auth of the client that issued it). The existing check, `Eventually(..., "10s", "1s")` expecting 401, stays as it was.
- Update the comment and the Step 2 label, and add Step 3.
- Address one AI-review finding in commit `4dad23cd`: the duplicated Shared Cloud URL fallback was replaced by the client's own base URL.

## How I proved the test can fail

All runs were on Shared Cloud internal, in a personal QA namespace (`dzakwan-m8qa`), with `RETRY_COUNT=1`:

```bash
TEST_DIRECTORY=abqa/foundation/iam FOCUS_FILE=admin_portal_logout_test.go \
LABEL_FILTER=ABQA-TC-6972 RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory
```

| Run | Test state | Result |
| --- | --- | --- |
| `make-20261204T015651-f07d00` | master | FAIL before logout: 404 (20030) |
| `make-20261204T021725-6ffa87` | Shared Cloud fix only | FAIL after 10 s: 200 ≠ 401 (the symptom in AFT-535) |
| `make-20261204T022630-95704e` | with explicit revoke | PASS: 401 about 2 s after revoke |
| `make-20261204T023230-ac3519` | **revoke line commented out** | **FAIL after 10 s: 200 ≠ 401** |
| `make-20261204T031059-1a2948` | final code, after the review fix | PASS: 401 about 0.3 s after revoke |

The proof is the fourth row. With only the revoke line removed, the 401 assertion goes red with the same error as the original bug. When the line is put back, the spec goes green again. So the spec fails because revocation is missing, which is the regression it exists to catch.

## What I did not verify

- I did not run it on ab-dev or on other nightly environments. There `StudioBaseUrl` is empty, so the Shared Cloud part has no effect; the revoke part should make the spec pass.
- I could not open the GitLab CI log because I have no access yet. The first build was red; after syncing with master, all three builds passed.

## Bonus: a new test case

- **QMetry:** ABQA-TC-32697 "Revoking a player token with a client that did not issue it is rejected". It is in Foundation/Authentication and Authorization/[04122026] Cross-client token revocation, with Severity P1 and Owner Foundation. I created it through the `ab-qa` plugin's flow.
- **Spec:** `tests/abqa/foundation/iam/cross_client_token_revocation_test.go`, in [PR #454](https://bitbucket.org/accelbyte/justice-play-automation-test/pull-requests/454), which is in review.
- **What it checks:** a revoke sent by the Admin Portal client for a player's token must return 400 `invalid_grant` with the text "unable to revoke token: the token is not issued by the client", and the player's token must still return 200.
- **Can fail:**
  - `make-20261204T035124-b7d136` passed.
  - `make-20261204T035226-70fb05` sent the revoke from the player's own client and failed at line 53: `a revocation by another client should return 400, got <nil>`.

## Links

- PR #453: https://bitbucket.org/accelbyte/justice-play-automation-test/pull-requests/453
- Jira AFT-535: https://accelbyte.atlassian.net/browse/AFT-535
- PR #454: https://bitbucket.org/accelbyte/justice-play-automation-test/pull-requests/454
