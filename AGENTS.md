# Developing pi-outline

## Roles: lead and workers

These roles apply only when herdr is available (`herdr status server` reports `running`). Otherwise (CI, outside contributors, machines without herdr), skip this section and follow the rest of the file.

Your checkout decides your role, and this rule overrides any memory that suggests otherwise. The **primary checkout** is `$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")`, which resolves the same from the primary checkout and from any worktree. The agent in the primary checkout (where `git rev-parse --git-dir` equals `git rev-parse --git-common-dir`) is the **lead**. An agent in a linked worktree is a **worker**.

- **Lead.** The user (the human who reviews and merges PRs) talks to the lead. The lead does not change repository files itself; it may read, investigate, answer questions and inspect the local tools. It always uses the herdr TUI CLI (`herdr ...`), even inside herdr desktop; desktop (`hc`, `herdr-app`) has no worktree command, so don't use it for this workflow. For each change it follows the [lead procedure](#lead-procedure):
  1. Creates a herdr worktree in herdr's default location. Never pass `--path` or use other worktree tools. Unsets the branch's upstream so a bare `git push` cannot target `main`. Do not link `.pi` into worktrees.
  2. Starts a worker agent there and gives it a task file stating its role, branch, task and delivery.
  3. Relays the user's PR feedback to that worker. Before reporting a PR link to the user, it reviews the diff itself, reads the PR's review comments (including automated ones, since passing checks do not mean there are none) and lists the worker's judgment calls.
  4. When the user says the PR is merged, stops the worker, removes the worktree, deletes the local branch and fast-forwards `main`.

  The lead keeps the primary checkout on a clean `main` tracking `origin/main`. If it has uncommitted changes or has diverged, stop and report rather than discarding work.
- **Worker.** One task, one branch, one PR. Never create worktrees, start or control agents, switch branches or merge. Push only your branch with an explicit destination (`git push origin HEAD:refs/heads/<branch>`), open the PR against `origin` `main`, and report the PR link and verification to the lead. Address review on the same branch and PR. Leave review and merge to the user; never push to `main`, force-push or enable auto-merge.
- **Other projects** have their own lead agents. If this repository needs a change elsewhere, the lead asks that project's lead; never edit another project's code from here.

### Lead procedure

Start a task. Read `WT` (`.result.worktree.path`), `PANE` (`.result.root_pane.pane_id`) and `WS` (`.result.workspace.workspace_id`) from the JSON that `worktree create` prints. Create a fresh private directory with `TASK_DIR="$(mktemp -d)"` and write the task file there, e.g. `$TASK_DIR/task.md`; it states the worker role, branch, task and delivery (push with an explicit destination, open the PR, reply with the link and judgment calls). Pass its exact path to the worker.

```sh
PRIMARY="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
git -C "$PRIMARY" fetch origin
herdr worktree create --cwd "$PRIMARY" --branch <branch> --base origin/main --label <label> --no-focus
git -C "$WT" branch --unset-upstream
herdr agent start <name> --kind pi --pane "$PANE" --timeout 90000
herdr agent prompt <name> "Read $TASK_DIR/task.md and carry it out. It defines your role (worker) and the task."
```

`agent prompt --wait` can report `agent_prompt_stalled` while pi starts up; check `herdr agent get <name>` before resending anything. If the worker stays `idle` with the prompt still in its input box, the Enter was lost during startup; run `herdr agent send-keys <name> enter` rather than resending, which would type a second copy.

Follow up. Run the wait as a background task so the user can keep talking to the lead.

```sh
herdr agent wait <name> --timeout 3600000
herdr agent read <name> --source recent-unwrapped --lines 60
gh pr list --head <branch>
herdr agent prompt <name> "<review feedback>"
```

After the user says the PR is merged, exit pi and clean up:

```sh
herdr agent send-keys <name> ctrl+c
herdr agent send-keys <name> ctrl+c
herdr agent send-keys <name> ctrl+d
herdr worktree remove --workspace "$WS"
git -C "$PRIMARY" fetch origin --prune &&
  git -C "$PRIMARY" merge --ff-only origin/main &&
  git -C "$PRIMARY" branch -D <branch>
```

## Development

- Use test-driven development for features and for bug fixes. Write a focused test, confirm it fails for the expected reason, make the smallest change that passes, then rerun the relevant tests.
- Almost no code comments; names and types should explain the code.
- Unrelated problems go in separate commits or PRs.
- The checks to run before opening a PR are `npm ci`, `npm run typecheck`, `npm run test:coverage`, `npm run test:integration` and `npm pack --dry-run`, and then the PR's own checks including SonarQube.
- Tests use the fake server in `test/integration/fake-outline.ts`, never a real Outline server or a saved token.
- After failing at the same thing twice, stop and report evidence, hypotheses and options.
- Update `CHANGELOG.md` and `README.md` when users notice the change.
- Subagents and workflows are optional. Use them when they make the work simpler or provide a useful independent check; otherwise work directly.

## Releases

See [Releasing](README.md#releasing). Only the user publishes a release.
