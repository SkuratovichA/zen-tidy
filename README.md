# Zen Tidy

Tidy tabs. Automated tab grouping with LLMs. Inspired by Arc's Tidy Tabs (RIP Arc).

![Before, while tidying, after](docs/tidy.png)

## Install

Zen Tidy is privileged browser code with full access to the browser, so read the source first. You bring your own API key: Claude, OpenRouter, OpenAI or any OpenAI-compatible API.

### As an extension

1. In `about:config` set `xpinstall.signatures.required` to `false` and `extensions.experiments.enabled` to `true`.
2. Run `pnpm install && pnpm build`.
3. In `about:addons` choose "Install Add-on From File" and pick `dist/zen-tidy.xpi`.

### As a Sine mod

In [Sine](https://github.com/CosmoCreeper/Sine)'s settings enable "Enable installing JS from unofficial sources", add this repository and restart Zen.

## Development

```bash
pnpm check
```

## License

MIT
