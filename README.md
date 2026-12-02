# Agent Substrate interactive guide

Interactive notes on how [Agent Substrate](https://github.com/agent-substrate/substrate) runs actors: the runtime boundary between atelet and a worker, the path a request takes to an actor, the parts of the microVM worker, and how a worker runs its runtime processes.

This is an unofficial guide. It is not Agent Substrate project documentation. For that, see the [Substrate repository](https://github.com/agent-substrate/substrate) and the [Substrate docs](https://ate.dev/docs/).

Every code link is pinned to commit [`dee4d2c`](https://github.com/agent-substrate/substrate/commit/dee4d2c28529709f9de00ec98f00891c6e652df4) (2026-12-01), and the pages were checked against it.

## Preview

The site is static files in `docs/`, with no build step. Serve the directory and open it in a browser:

```sh
python3 -m http.server --directory docs 8000
```

Then open the address it prints. Opening `docs/index.html` directly from disk also works.

## Test

`test/smoke.mjs` loads every page in jsdom. It fails on script errors, clicks every tab, step and component, and checks that internal links resolve and code links are pinned.

Pages link `style.css` and `site.js` with a `?v=` content hash, so browsers that cached an old copy fetch the new one. After you change either file, `npm test` prints the hash each page should use.

```sh
npm install
npm test
```

## License

Apache-2.0. See [LICENSE](LICENSE).
