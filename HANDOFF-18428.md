# HANDOFF: AutoGPT #18428 (fix/18289-offline-github-guidance)

Status: NOT finished. Nothing was pushed to the PR head. PR head is untouched at be9512941a.
This branch (`wip/pr-18428`) is a WIP commit on top of upstream `dev` 0181655900 holding a
squash-merge of the PR (17 commits) with UNRESOLVED conflict markers in 3 files.

## Why it stopped
- Upstream `dev` rewrote the same code the PR rewrites. Since merge base 888144aa5b, these dev PRs touched
  `integration_creds.py` / `tools/bash_exec.py`: #18703, #18695, #18529, #18592, #18491, #18512, #17663, #18427.
  dev added: `_FoundToken` + `_find_token`, `_still_allowed` (team expert re-checks), `turn_connections`,
  `acting_team_expert()` cache bypass, `leased_integration_env_vars` + `CredentialLease`, `box_pinned`,
  `connections_kept_from_the_shell`, scope-keyed `_IdentityKey (user, scope, cred, allowed)`, and an
  `access_token=` arg on `get_github_user_git_identity`.
- The PR adds identity epochs, `_read_provider_token` retry loop, token-digest profile caches
  (`_gh_identity_accounts`, `_grant_profiles`, `_direct_profiles`), `github_git_identity_for_token`,
  `grant_scoped_github_to_box`, per-command scoped account pinning in bash_exec.
- These overlap semantically, not just textually. Resolving needs a design merge, not picking sides.
- A plain `git rebase upstream/dev` conflicts at commit 6/17 (cee18c6153) and would keep conflicting on the
  following commits, so this WIP uses one squash merge instead (one resolution).
- The sandbox could not run backend tests: root disk /dev/vda was full (poetry install died with ENOSPC, then
  the sandbox restarted). Only ruff/black/isort ran (for 18432).

## Conflicted files (markers left in place)
- autogpt_platform/backend/backend/copilot/integration_creds.py: 7 hunks (imports, identity cache decls,
  get_provider_token body vs epoch loop, _find_token vs _read_provider_token signature, pass1/pass2 returns,
  get_github_user_git_identity)
- autogpt_platform/backend/backend/copilot/integration_creds_test.py: 1 hunk (imports)
- autogpt_platform/backend/backend/copilot/tools/bash_exec.py: 5 hunks (imports, env/lease block, git identity block)
All other PR files merged cleanly (baseline/service.py, credential_selection.py, prompting.py,
connect_integration.py and their tests).

## Suggested resolution approach
1. Keep dev's structure: `_FoundToken`/`_find_token` returning (token, credential_id), `_still_allowed`,
   `turn_connections(_manager)`, the `acting_team_expert()` cache bypass, leases and `box_pinned`.
2. Re-apply the PR's intent on top:
   - epoch guard around the token/negative cache publish in `get_provider_token` (wrap dev's `_find_token`
     call in the PR's 3-try epoch loop; keep `strict` semantics, keep the team-expert no-cache path).
   - do not cache a transient read failure as "no git identity" (dev already raises `ProviderTokenUnavailable`;
     make the identity path catch it and return None without writing `_gh_identity_null_cache`).
   - token-digest profile cache: keep dev's scope in the selection key (`_IdentityKey` with `_scope()`), and
     let it point at the PR's digest-keyed profile entry; honor dev's `access_token=` (route it through
     `github_git_identity_for_token`).
   - bash_exec: inside dev's `AsyncExitStack` + lease block, use the PR's scoped account pin for the
     git identity (grant id when proxied, `get_provider_credential_id` otherwise), and keep dev's
     `connections_kept_from_the_shell` gate.
3. Check every resolved CodeRabbit finding still holds (list in /workspace/work/agpt-wt/18428-report.md).

## Exact next commands
```bash
cd /workspace/work/autogpt
git -c http.sslCAInfo="$SSL_CERT_FILE" fetch origin wip/pr-18428 fix/18289-offline-github-guidance
git -c http.sslCAInfo="$SSL_CERT_FILE" fetch upstream dev
git worktree add /workspace/work/agpt-wt/18428b -B pr-18428 origin/wip/pr-18428
cd /workspace/work/agpt-wt/18428b
git sparse-checkout set autogpt_platform/backend autogpt_platform/autogpt_libs   # keeps juicefs churn small
grep -rn '^<<<<<<<\|^>>>>>>>' autogpt_platform/backend/backend/copilot/
# resolve, then:
git rm -q --cached HANDOFF-18428.md && rm HANDOFF-18428.md
git reset --soft upstream/dev      # if dev moved: git rebase upstream/dev first
git commit -m "fix(backend): explain GitHub access limits before prompting for sign-in"  # body: list of squashed commits
cd autogpt_platform/backend && poetry install && poetry run prisma generate   # needs ~3 GB free disk
poetry run pytest backend/copilot/integration_creds_test.py backend/copilot/tools/bash_exec_test.py \
  backend/copilot/tools/connect_integration_test.py backend/copilot/prompting_test.py \
  backend/copilot/baseline/service_unit_test.py -q
poetry run ruff check <touched> && poetry run black --check <touched> && poetry run isort --check-only <touched>
git diff upstream/dev --stat   # must be the 11 PR files only
git push --force-with-lease=fix/18289-offline-github-guidance:be9512941a3dfd674658dea45653be23db3c3cc3 \
  origin HEAD:fix/18289-offline-github-guidance
```
Skip the ClamAV docker tests (virus_scanner_clamd_test) if Docker is missing: the earlier util-1 CI failure
was a ClamAV image pull error, not this code.

## Open drafts
See /workspace/work/agpt-wt/18428-report.md (not posted anywhere).
Note: `/review` comments on upstream are refused for this GitHub connection (HTTP 403, the Hark GitHub App is
installed only on MuhammadFaizan-prog, not Significant-Gravitas). Post `/review` by hand after the push.
