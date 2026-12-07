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

Then open the address it prints. Opening `docs/index.html` directly from disk also works.

## Page content

Agents often read a page as text, without running its scripts. Keep all page text in the HTML: step lists, component descriptions, glossary terms and code links. Scripts read that markup and draw the interactive views from it. Structured fields the scripts need are `data-*` attributes, such as `data-from`, `data-to` and `data-label` on a step, or `data-ids` for the components a step uses. Each static SVG diagram has a visible `<figcaption>`, and a wide diagram's narrow-screen hint is in its `data-hint` attribute.

[`docs/llms.txt`](docs/llms.txt) lists the pages for agents, following the [llms.txt](https://llmstxt.org) convention. Update it when you add or rename a page.

On a sequence page, `setupSequenceList` and `setupSequenceSet` in `docs/site.js` lay out the diagram and its step list. When the diagram fits beside the list, the list sits beside it, and the diagram stays in view while the list scrolls. To fit the screen's height, its rows close up and then it shrinks, so only the page scrolls. It sits beside the list only if its text keeps `SEQ_MIN_SCALE` (80%) of its size. Otherwise they stack, and a panel under the diagram shows a copy of the current step until the list comes on screen. The diagram closes up its lanes to fit its column, but keeps every label inside the diagram.

Pages have no numbers. To add a page, put its card under one group on `index.html`, name that group in the page's breadcrumb, and list the page under the same group in `docs/llms.txt`.

## Test

`test/smoke.mjs` loads every page in jsdom. It fails on script errors, clicks every tab, step and component, and checks that internal links resolve, code links are pinned, and line links highlight their lines. It checks that the panel under a sequence diagram shows the current step. jsdom has no layout, so with stubbed widths and text sizes it checks that a diagram closes up its lanes to fit its column, but not below `MIN_GAP` or so far that a label runs out of the diagram. It also checks that a resize draws the diagram again and leaves focus on a link in the panel, and that Tab skips the panel's copied links. It checks that the layout stacks when the diagram column is too narrow or the screen too short, and that the rows close up on a short screen. Scrolling the current step into view needs a real browser and is not tested. The test also reads each page without running scripts and checks that its content is in the HTML, and that `docs/llms.txt` links every page. It checks that no title, breadcrumb or index card carries a page number, that each page is in exactly one group on the index page and its breadcrumb names that group, and that every "Read first" link resolves.

Pages link `style.css` and `site.js` with a `?v=` content hash, so browsers that cached an old copy fetch the new one. After you change either file, run `npm run bump` to update the hash on every page. `npm test` fails if a hash is stale, and the Test workflow runs it on every pull request.

```sh
npm install
npm test
```

## License

Apache-2.0. See [LICENSE](LICENSE).
