# 08. A Merged Test PR and Its Break Run

For M8, the Prove is a merged test PR plus a note on how I proved the test can fail.

## Summary

My PR [justice-play-automation-test #453](https://bitbucket.org/accelbyte/justice-play-automation-test/pull-requests/453) fixes ABQA-TC-6972 (`tests/abqa/foundation/iam/admin_portal_logout_test.go`) for [AFT-535](https://accelbyte.atlassian.net/browse/AFT-535). Faiz approved it, and I merged it on 2026-12-04 into `master` as `0d8183b3` (squash).

I picked AFT-535 because the test was red on every nightly run, so its result didn't tell us anything. Now it passes, and it still goes red if the token stops being revoked.

![PR #453 checks before merge](m8-prove/pr-453-checks.png)

*PR #453 right before merge: all builds and checks green, approved by the ticket owner.*

## What was wrong

1. Logout doesn't revoke the token. The test logs out with `POST /iam/v3/logout`. In IAM, that call only clears the session cookies. The token only gets revoked when `REVOKE_TOKEN_ON_LOGOUT_ENABLED=true`, and that flag is `false` by default. So the old token kept getting 200, and the test's 401 check could never pass.
2. On Shared Cloud it failed even earlier. The probe sent a studio admin token to the game subdomain, and IAM answers that with 404 errorCode 20030 "subdomain mismatch".

Source: `justice-iam-service` @ `ea6a1248e`, `pkg/oauth/api/v3handlers.go:10050`, `main.go:126`, `pkg/apicommon/authfilter.go:69-75`.

## The change

One file, +20/-7:

```diff
-	logoutClient, err := api.LoginAdminTestClient(testConfig)
+	logoutClient, err := api.LoginStudioAdminTestClient(testConfig)
 ...
+	probeBaseURL := logoutClient.ConfigRepository.GetJusticeBaseUrl()
 ...
+	By("Step 3 - Revoking the captured access token explicitly")
+	Expect(logoutClient.RevokeUsersToken(capturedAccessToken)).To(Succeed(), "token revocation should succeed")
```

The 401 check after logout (`Eventually(..., "10s", "1s")`) is the same as before. I didn't make it easier to pass.

## How I proved the test can fail

I ran the test after each change against my own QA namespace on Shared Cloud internal:

```bash
TEST_DIRECTORY=abqa/foundation/iam FOCUS_FILE=admin_portal_logout_test.go \
LABEL_FILTER=ABQA-TC-6972 RETRY_COUNT=1 RUNNER_COUNT=1 make test-by-directory
```

![One run per change](m8-prove/run-timeline.png)

*One run per change. The 4th run is the proof.*

For the 4th run I commented out only the revoke line, and the test went red with the same error as the original bug (200 instead of 401). When I put the line back, it went green again. So the test fails because the token isn't revoked, which is what it should catch.

What the break run printed (`make-20261204T023230-ac3519`):

```text
[FAILED] Timed out after 10.000s.
the token used before logout should be revoked and rejected after logout
Expected
    <int>: 200
to equal
    <int>: 401
In [It] at: tests/abqa/foundation/iam/admin_portal_logout_test.go:80
```

## What I didn't verify

- I didn't run it on ab-dev or the other nightly environments. On those, `StudioBaseUrl` is empty, so the Shared Cloud part does nothing and only the revoke part matters.
- I can't open the GitLab CI logs yet. The first build was red; after syncing with master, all three builds passed.

## Bonus

I also added a new test case, ABQA-TC-32697: "Revoking a player token with a client that did not issue it is rejected". It's in [PR #454](https://bitbucket.org/accelbyte/justice-play-automation-test/pull-requests/454). Faiz approved it, and I merged it on 2026-12-07 into `master` as `21287a2d` (squash). One new file, +66.

![PR #454 after merge](m8-prove/pr-454-merged.png)

*PR #454 after merge: 3 of 3 builds and 7 of 7 checks green, approved by Faiz.*

The test logs a player in on the game client, then asks the Admin Portal client to revoke that player's token. IAM must answer 400 `invalid_grant`, and the player's token must keep working. Until now this rule only lived in a code comment (`api/test_client.go`).

![The spec in PR #454](m8-prove/pr-454-diff.png)

*The spec in PR #454, lines 33 to 66: step 2 revokes with the wrong client, the next step expects 400 invalid_grant, step 3 checks the token still works.*

How I proved it can fail: it passed in `make-20261204T035124-b7d136`. When I sent the revoke from the player's own client (`player.RevokeUsersToken`), it failed at line 53 in `make-20261204T035226-70fb05` with `a revocation by another client should return 400, got <nil>`.

In QMetry the test case is now marked Automated, and its description points at the spec file.

![ABQA-TC-32697 in QMetry](m8-prove/qmetry-tc-32697.png)

*ABQA-TC-32697 in QMetry: Automation Status Automated, owner Foundation, severity P1.*

It isn't in any QMetry test cycle yet, so the nightly runs don't pick it up until a QA maintainer adds it to one.
