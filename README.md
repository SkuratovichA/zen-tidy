# Zen Tidy

A **Tidy** button for [Zen Browser](https://zen-browser.app), opposite **Clear** on the line between pinned and unpinned tabs. One click sends the titles and addresses of your loose tabs to an LLM and sorts them into tab groups by subject: one group per Jira ticket, per GitHub pull request, per trip, per thing you are researching.

> Status: early. The grouping logic is covered by tests; the browser part has not been run on a real Zen yet.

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

## Settings

| Setting | What it does |
|---|---|
| Provider | Claude (default), OpenAI, or any OpenAI-compatible API such as OpenRouter or a local Ollama. |
| API key | Your own key. Stored in your browser profile's settings, sent only to the provider you chose. This repository contains no key. |
| Model | Empty means `claude-haiku-5-5` with Claude. |
| Effort | `low` by default. |
| How to tidy | Your own instructions, in your own words: "group by ticket", "keep everything about one client together". |
| What to send | Title with site and path, title with site, or title only. Query strings and fragments are never sent. |
| Remember past groupings | Keeps group names, their sites and a few example titles in `zen-tidy-memory.json` in your profile folder, and shows them to the model so it groups the same way next time. Delete the file to forget. |

## Install

Zen Tidy is a [Sine](https://github.com/CosmoCreeper/Sine) mod. It is privileged browser code, not a WebExtension: read the source before you install it.

1. Install Sine in Zen and allow JavaScript mods from unofficial sources.
2. Add this repository in Sine.
3. Restart Zen, open the mod's settings and paste your API key.

## Development

```bash
pnpm test
```

`zen-tidy.uc.js` holds the pure logic (prompt, reply parsing, memory, provider requests) in its first half, loaded by the tests under Node, and the browser part in its second half.

## License

MIT
