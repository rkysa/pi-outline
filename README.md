# pi-outline

Connects the [pi](https://pi.dev) coding agent to an [Outline](https://www.getoutline.com) wiki. The agent reads and writes documents in the collections you choose, with the tools of Outline's own MCP server. Mentions and comments can arrive in [pi-inbox](https://github.com/rkysa/pi-inbox), which wakes the agent when it is idle.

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
- an Outline account for the agent, with access to the project's collections, and an API key created from that account. With your own key, the agent would write as you
- if a login proxy such as Cloudflare Access protects the server: a rule that lets `/mcp` through. Outline still asks for the API key there

Then start pi in the project and run `/outline setup`. It asks for:

1. **Outline address**, such as `https://outline.example.com`.
2. **API key.** Enter the key, or `!command` to read it from a password manager, for example `!op read op://dev/outline/key`. It is hidden while you type.
3. **Collections.** Choose a collection to switch it between no access, read, and read and write. Then choose **Done**.
4. **Notifications**, on or off.

The key is checked before anything is saved. Run setup again to change something; an empty answer keeps the saved value.

The settings are in `~/.pi/agent/outline/<project>-<hash>/account.json`, outside the repository and readable only by you. Linked worktrees use the settings of their primary checkout.

Do not also add the server to `mcp.json`: that entry would not be limited to the chosen collections.

## Limits on the agent

Outline cannot limit an API key to collections, so pi-outline checks every call before it is sent:

- Listing and searching need one of the chosen collections.
- Documents, templates and comments are looked up first, and refused if they are somewhere else.
- Read-only collections cannot be changed, and that includes comments.
- Collections cannot be created, changed or deleted.
- From the trash, the agent can restore only documents it deleted itself in the same session. Outline does not say where the others came from.
- Attachments cannot be opened, because Outline does not say which collection they belong to.
- Tools that a later Outline version adds are refused until pi-outline knows them.

The agent can see the names of the workspace's members, which it needs for mentions.

**This is a guardrail, not a security barrier.** The key itself opens everything the agent's account can see, and an agent with shell access could read the key. Give the account access only to collections it may see.

## Commands

| Command | What it does |
|---|---|
| `/outline` | Show the connection and the collections |
| `/outline setup` | Set the address, API key, collections and notifications |
| `/outline connect` | Connect again with the saved settings |
| `/outline disconnect` | Take the Outline tools away in this session |
| `/outline forget` | Delete this project's settings and API key from this computer |

## Notifications

- **What arrives:** mentions of the agent or its group, comments, and documents that are shared with it or that it is made an owner of. Ordinary edits do not arrive.
- **Only from the chosen collections**, and only what Outline notifies the agent's account about.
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
