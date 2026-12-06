# Zen Tidy

A **Tidy** button for [Zen Browser](https://zen-browser.app), right next to **Clear** on the line between pinned and unpinned tabs. One click sends the titles and addresses of your loose tabs to an LLM and sorts them into tab groups by subject: one group per Jira ticket, per GitHub pull request, per trip, per thing you are researching.

> Status: early. Checked on Zen 1.25.1b: the button, the running animation and lock, group creation, joining an existing group, the memory, the settings page and the `.xpi` install work, and a real tidy through OpenRouter with Claude Haiku took under three seconds. The Sine install is not tested yet.

![Loose tabs, the button while the model thinks, and the groups it made](docs/tidy.png)

Before, while tidying, after.

## What it does

You have these unpinned tabs:

```
PROJ-142 Fix login redirect - Jira
Fix login redirect · Pull Request #88 · acme/app
Lisbon flights - Kayak
Hotels in Lisbon - Booking.com
Gmail
```

You click **Tidy**. The mod asks the model and creates:

```
PROJ-142 login redirect    the Jira ticket, the pull request
Lisbon                     Kayak, Booking.com
Gmail                      (fits nowhere, stays loose)
```

- Only loose tabs of the current space are touched: never pinned tabs, essentials, or tabs already in a group or folder.
- Select several tabs first to tidy only those.
- A tab that fits an existing group joins it.
- While the model thinks, the button reads **Tidying**, a highlight sweeps across it and the tabs being sorted pulse; the button cannot be pressed again until the tidy ends. Then it says what happened ("Tidied 4", "Nothing to tidy", "Tidy failed") for a moment.

## Settings

| Setting | What it does |
|---|---|
| Provider | Claude (default), OpenRouter, OpenAI, or any OpenAI-compatible API such as a local Ollama. |
| API key | Your own key. Stored in your browser profile's settings, sent only to the provider you chose. This repository contains no key. |
| Model | The settings page asks the provider for its models, offers them as you type, and warns when the name you entered is not among them. Empty means `claude-haiku-5-5` with Claude and `anthropic/claude-haiku-5.5` with OpenRouter. |
| Test connection | Sends one tiny real request with the settings as they are and says what came back: it works, the key was rejected, the model is unknown, the account is out of credits, the address does not answer. |
| Effort | `low` by default. |
| How to tidy | Your own instructions, in your own words: "group by ticket", "keep everything about one client together". |
| What to send | Title with site and path, title with site, or title only. Query strings and fragments are never sent. |
| Remember past groupings | Keeps the last 10 groups of each space, with up to 6 of their tabs, in `zen-tidy-memory.json` in your profile folder, and shows them to the model next time. If you rename a group or drag a tab into it after a tidy, the next tidy notices and treats that group as a correction that outweighs the rest. You can look at the memory and clear it in the settings. |

![The settings page with the memory of past groups](docs/settings.png)

## Install

Zen Tidy is privileged browser code, not an ordinary WebExtension: it has full access to the browser. Read the source before you install it. There are two ways to load it, from the same code.

### As an extension (.xpi)

1. Run `pnpm build`; it writes `dist/zen-tidy.xpi`.
2. In `about:config` set `xpinstall.signatures.required` to `false` and `extensions.experiments.enabled` to `true`. The first switch lets this profile install any unsigned extension, so only do it if you accept that.
3. In `about:addons` choose "Install Add-on From File" and pick the `.xpi`.
4. Open the extension's preferences and paste your API key.

### As a Sine mod

1. Install [Sine](https://github.com/CosmoCreeper/Sine) in Zen and allow JavaScript mods from unofficial sources.
2. Add this repository in Sine and restart Zen.
3. Open the mod's settings and paste your API key.

Not tested yet.

## Development

```bash
pnpm install
```

```bash
pnpm check
```

`pnpm check` runs the type check, the tests and the build. The build writes `zen-tidy.uc.js` and `preferences.json` for Sine and `dist/zen-tidy.xpi`; both generated files are committed because Sine installs straight from the repository.

| Path | What lives there |
|---|---|
| `src/core/domain.ts` | The vocabulary: tabs, groups, memory, settings, `Result`. |
| `src/core/settings.ts` | One table of every setting. The preference names, the Sine `preferences.json` and the extension's settings page are all derived from it. |
| `src/core/tidy.ts` | The whole tidy as one function over ports (`TidyPorts`), with every outcome and failure as a union. Knows nothing about the browser. |
| `src/core/share.ts`, `prompt.ts`, `plan.ts`, `memory.ts`, `provider.ts` | Pure steps: what leaves the browser, the prompt, reading the model's reply, the memory, the two wire formats. |
| `src/browser/` | The only code that touches Zen: the ports (`zen.ts`), the button as a state machine (`button.ts`), the styles. |
| `src/extension/` | The `.xpi` wrapper: the experiment API and the settings page. |
| `test/` | The core, and the tidy pipeline run against a sidebar faked in memory. |

## License

MIT
