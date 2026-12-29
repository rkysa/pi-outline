# pi-outline

Connects the [pi](https://pi.dev) coding agent to an [Outline](https://www.getoutline.com) wiki. The agent has its own Outline account and reads and writes documents with the tools of Outline's own MCP server. Mentions and comments can arrive in [pi-inbox](https://github.com/rkysa/pi-inbox), which wakes the agent when it is idle.

## Install

```bash
pi install npm:@ranalubis/pi-outline
```

For notifications, also install pi-inbox 0.2.0 or later:

```bash
pi install npm:@ranalubis/pi-inbox
```

## Set up a project

Before you start, you need:

- an Outline server with MCP turned on. It was tested with version 1.14.1
- an Outline account for the agent, and an API key created from that account. With your own key, the agent would write as you. Use one account per project
- if a login proxy such as Cloudflare Access protects the server: a rule that lets `/mcp` through. Outline still asks for the API key there

Then start pi in the project and run `/outline setup`. It asks for:

1. **Outline address**, such as `https://outline.example.com`.
2. **API key.** Enter the key, or `!command` to read it from a password manager, for example `!op read op://dev/outline/key`. It is hidden while you type.
3. **Notifications**, on or off.

The key is checked before anything is saved, and setup shows which collections the account can open. Run setup again to change something; an empty answer keeps the saved value.

The settings are in `~/.pi/agent/outline/<project>-<hash>/account.json`, outside the repository and readable only by you. Linked worktrees use the settings of their primary checkout.

You do not need an entry for the server in `mcp.json`. With both, the agent would have the same tools twice.

## What the agent may do

You decide that in Outline, not here. An API key can do everything its account can:

- Make collections **private**, and add the agent's account only to those it needs, with view or edit access. Every member can open a collection that is not private.
- If agents should not create collections, turn that off for members in Outline's settings.

The `outline` skill tells the agent to ask you before it deletes or moves documents. That is guidance, not a security barrier. Deleted documents go to Outline's trash first.

## Commands

| Command | What it does |
|---|---|
| `/outline` | Show the connection and the collections the account can open |
| `/outline setup` | Set the address, API key and notifications |
| `/outline connect` | Connect again with the saved settings |
| `/outline disconnect` | Take the Outline tools away in this session |
| `/outline forget` | Delete this project's settings and API key from this computer |

## Notifications

- **What arrives:** mentions of the agent or its group, comments, and documents that are shared with it or that it is made an owner of. Ordinary edits do not arrive.
- **Only what Outline notifies the agent's account about.**
- **Only in the session that owns the inbox.** Other sessions and worktrees still have the tools.
- **It checks every minute.** Unread notifications from while pi was closed still arrive.
- **Read state is kept in step.** Reading or dismissing a message marks the notification read in Outline.

The package includes an `outline` skill with the agent's working rules. Your own instructions and the project's `AGENTS.md` override them.

## Develop

```bash
npm install
npm run typecheck
npm run test:coverage
npm run test:integration
npm pack --dry-run
```

The integration tests run a real pi session with a scripted model and the published pi-inbox, against a fake Outline server.

### Releasing

Publish a GitHub release from `main` with a tag such as `v0.2.0`. `.github/workflows/release.yml` runs the tests and publishes that version to npm. The version always comes from the tag; the one in `package.json` is replaced during publishing and does not need a bump. Pre-releases (`v0.2.0-beta.1`, or the pre-release checkbox) go to the npm `next` tag, so normal installs do not pick them up; `next` moves to the released version even if it is older. Stable versions are published without an explicit tag, and npm refuses one older than the newest on npm instead of making it `latest`.

npm accepts the workflow as a [trusted publisher](https://docs.npmjs.com/trusted-publishers), so there is no npm token to store or rotate. Trusted publishing can only be set up once the package exists on npm. For the first release, publish from a local checkout with `npm login` followed by `npm publish`, using your 2FA. Then, once, on npmjs.com under the package's **Settings → Trusted Publisher → GitHub Actions** (or with `npm trust github @ranalubis/pi-outline --file release.yml --allow-publish`), choose organization `rkysa`, repository `pi-outline`, workflow filename `release.yml`, no environment, and allow `npm publish`. npm drops this setup if nothing is published within 2 days of creating it. Use GitHub releases from then on.
