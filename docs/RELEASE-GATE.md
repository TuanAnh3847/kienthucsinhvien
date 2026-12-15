# EDU CONNECT · Release gate

## Targets to confirm

- Local branch `codex/edu-connect-reading-polish`, reference `26b26c2`. GitHub remote `TuanAnh3847/kienthucsinhvien`, default branch `main`. [Public repository](https://github.com/TuanAnh3847/kienthucsinhvien)
- Firebase candidate from local `.firebaserc` and original P1 manifest is project and Hosting site `tuananh-6b0a0`. RTDB candidate from client configuration is `tuananh-6b0a0-default-rtdb`. The P1 manifest identifies `kienthucsinhvien.id.vn`. The GitHub repository advertises a Vercel URL. Confirm the serving origin, pipeline and production Rules version before any production write.
- Production Daily Account Analytics and Learning Analytics writes remain gated to demo/loopback in source. No production tracking configuration was enabled. Retention has separate GitHub and server-side switches.

## Deployment order after Owner confirms

1. Record the current Hosting release and export the current project Rules through authorized read-only operations. This is the rollback source. P1 RC is historical evidence, so verify the currently deployed version before choosing a rollback artifact. Verify the new RC checksums.
2. Apply RTDB and Firestore Rules with retention disabled. P2 config is optional, defaults to 24 hours idle, unlimited maximum age and 5-minute warning. Existing analytics paths and shapes retain their permissions for ordinary users. The reserved retention UID has narrower access. Existing course codes and ranks are unchanged.
3. Deploy the manifest-pinned Hosting files to the confirmed site. Smoke-check login, a draft and Admin as permitted by Owner, without seeding production analytics. New timeout values take effect on the next page or tab bootstrap. Any automatic sign-out is client-side only.
4. Land the reviewed workflow, supporting script and code on the approved GitHub target, initially with execution and deletion unset. Decide provider setup for the reserved Auth UID before enabling anything. Use an authorized admin identity to provision the fixed UID `edu-retention-v1` without exporting a long-lived service-account key. Give the account neither Owner nor Editor. Confirm Email/Password provider policy.
5. Set GitHub variables `RETENTION_FIRST_DATE` (on or before the earliest real bucket, Vietnamese calendar), `RETENTION_PROJECT`, `RETENTION_NAMESPACE` and `RETENTION_DATABASE_URL`. Set secrets `RETENTION_EMAIL`, `RETENTION_PASSWORD` and `RETENTION_API_KEY`. Set `RETENTION_WORKFLOW=enabled` and run with apply false to review counts. The dry-run computes candidate days and uses zero Firebase requests. It does not count existing records.
6. Only after approval of the deletion scope, set `RETENTION_EXECUTE=enabled` and `/retentionEnabled=true` using Owner's administrative access. Verify the first approved run and confirm only the intended prefixes and days were targeted.

## Retention operations

The schedule is 02:23 Vietnam time. Each run enumerates from the configured first day through day 90 inclusive and repeats prior eligible buckets safely. Root deletion is denied. A batch requests up to 64 null writes scoped to day buckets using one root PATCH. An existing bucket must disappear entirely for the retention grant to apply. Rules use server time and lexically compare the fixed-width timestamp keys that the application creates. The executable logs only candidate day/path counts. One timestamp batch can be retried without recreating records.

The public repository qualifies for free standard GitHub-hosted runners. GitHub runs schedules from the default branch, can delay or drop runs, and disables schedules in public repositories after 60 days of inactivity. Catch-up runs when scheduling resumes. Owner should expect a gap if GitHub pauses the workflow. Continuous unattended deletion during an indefinite workflow suspension is unavailable with this scheduler. [Billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) · [Schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

For emergency stop, clear `/retentionEnabled` first, then disable `RETENTION_EXECUTE` or the workflow. Deployment rollback does not restore deleted data. Detailed reports outside the eligible 90 days disappear after their buckets are removed. Legacy login history and submitted quiz results are separate and are outside the retention job.

## Rollback

Disable retention at the server and GitHub before reverting anything. Restore the known previous Hosting release. Restore the captured previous Rules after old client behavior is confirmed. Keep production analytics disabled during investigation. If only P2 settings need relief, restore the default policy via authorized Owner setup and reopen the affected client. Do not use retention as a rollback tool.

## Quota impact

P2 reads one small RTDB setting per authenticated page/tab bootstrap; there is no network heartbeat or periodic force refresh. An Owner save is one write. Retention does one Auth sign-in per execution and sends a bounded batch per 32 candidate days without downloading student data. Retries may add attempts. Account summaries and learning views keep their previous cache budgets and concurrency. The public-runner terms do not alter Firebase Spark limits.
