# Agent Substrate interactive guide

Interactive notes on how [Agent Substrate](https://github.com/agent-substrate/substrate) runs actors: the runtime boundary between atelet and a worker, the path a request takes to an actor and out to the network, the control plane and the state it keeps, the parts of the microVM worker, how a worker runs its runtime processes, and how components and actors prove their identity.

The pages are in four topic groups: Start here, Follow the traffic, Inside the components, and Across the system. Start with the runtime boundary, then read any group. A page that builds on another links it in a "Read first" line under its title.

This is an unofficial guide. It is not Agent Substrate project documentation. For that, see the [Substrate repository](https://github.com/agent-substrate/substrate) and the [Substrate docs](https://ate.dev/docs/).

Every code link is pinned to commit [`dee4d2c`](https://github.com/agent-substrate/substrate/commit/dee4d2c28529709f9de00ec98f00891c6e652df4) (2026-12-01), and the pages were checked against it. A link to lines ends in `#L<a>` or `#L<a>-L<b>`, matching its `path:<a>-<b>` label, so GitHub highlights them. GitHub renders Markdown and ignores line anchors there, so a line link to a `.md` file also needs `?plain=1`, as in `docs/guides/postgres.md?plain=1#L32-L38`.

## Preview

The site is static files in `docs/`, with no build step. Serve the directory and open it in a browser:

```sh
python3 -m http.server --directory docs 8000
```

Then open the address it prints. Opening `docs/index.html` directly from disk also works, except for search.

## Search

Each page has a search box in its header. `docs/search.js` adds it, so pages read as text, or without JavaScript, have no search UI. There is no index file. On first use the script reads the page list from `docs/llms.txt`, fetches each page, and indexes its titles, tabs, headings, steps, components, glossary terms, captions and table rows. It keeps the index while the page is open, and builds it again on the next page from the browser's HTTP cache. If a fetch fails, the next query tries again. Results link to the page and tab, with a text fragment that scrolls to the match. Browsers block these fetches from `file://`, so search needs the site served over HTTP.

## Page content

Agents often read a page as text, without running its scripts. Keep all page text in the HTML: step lists, component descriptions, glossary terms and code links. Scripts read that markup and draw the interactive views from it. Structured fields the scripts need are `data-*` attributes, such as `data-from`, `data-to` and `data-label` on a step, or `data-ids` for the components a step uses. Each static SVG diagram has a visible `<figcaption>`, and a wide diagram's narrow-screen hint is in its `data-hint` attribute.

[`docs/llms.txt`](docs/llms.txt) lists the pages for agents, following the [llms.txt](https://llmstxt.org) convention. Update it when you add or rename a page. Search reads its page list from it.

Pages have no numbers. To add a page, put its card under one group on `index.html`, name that group in the page's breadcrumb, and list the page under the same group in `docs/llms.txt`.

## Test

`test/smoke.mjs` loads every page in jsdom. It fails on script errors, clicks every tab, step and component, and checks that internal links resolve, code links are pinned, and line links highlight their lines. It also reads each page without running scripts and checks that its content is in the HTML, and that `docs/llms.txt` links every page. It checks that no title, breadcrumb or index card carries a page number, that each page is in exactly one group on the index page and its breadcrumb names that group, and that every "Read first" link resolves. It runs the search index over the pages and checks that known queries rank the right page and tab first, and that every result links to a real page and tab. A result's text fragment must be escaped and lie inside one block of its page. It types in the search box and checks that results list, arrow keys select, Enter opens only results shown for the current text, keys typed in the box don't step a sequence, and Escape returns to where `/` was pressed. It also checks that search recovers after a failed fetch.

Pages link `style.css`, `site.js` and `search.js` with a `?v=` content hash, so browsers that cached an old copy fetch the new one. After you change any of them, run `npm run bump` to update the hash on every page. `npm test` fails if a hash is stale, and the Test workflow runs it on every pull request.

```sh
npm install
npm test
```

## License

Apache-2.0. See [LICENSE](LICENSE).
