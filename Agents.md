# vue-chatbot-widget - General Overview and Agent Context

This repository contains **@cristianglezm/vue-chatbot-widget**, a Vue 3 chat widget that runs small LLMs in the browser with
[transformers.js](https://github.com/huggingface/transformers.js) (or talks to an OpenAI-style server), with tool calls,
document titles, embeddings and text to speech. The repository is an npm workspace: the library and a demo that consumes it.

1. Ask, don't assume. If something is unclear, ask before writing a single line. Never make silent assumptions about intent, architecture, or requirements. When running unattended, pick the most reasonable interpretation, proceed, and record the assumption rather than blocking.
2. Implement the simplest solution for simple problems, better solutions for harder problems. Do not over-engineer or add flexibility that isn't needed yet.
3. Don't touch unrelated code but please do surface bad code or design smells you discover with me so we can address them as a separate issue.
4. Flag uncertainty explicitly. If you're unsure about something, see point 1 above. If it makes sense to do so, conduct a small, localised and low-risk experiment and bring the hypothesis and results to me to discuss. Confidence without certainty causes more damage than admitting a gap.
5. I'm always open to ideas on better ways to do things. Please don't hesitate to suggest a better way, or one that has long lasting impact over a tactical change.
6. When writing comments, write why, not what, if the code is complex it's ok to explain what it does too, but most code doesn't need a comment at all. Don't overshare context I already gave you by repeating it in the comment (e.g. "this is for project X to do Y and Z"). Example: given context that a function computes a checksum for a network protocol -- don't write "// computes the checksum for project X's protocol" (that just restates what I told you); do write "// XOR-fold, not CRC: protocol only needs error *detection*, and this runs on every packet" (that explains a non-obvious why). Default to no comment at all unless there's a real why worth capturing.

When generating code or answering questions about this repository, use the following overview as context:

## Core Features and Architecture
- **Models live in workers**: `src/workers/` has one for chat, speech (Kokoro) and embeddings. The library does not build them: the app passes them to the plugin (`workers`), built by its own bundler.
- **The protocol is the contract**: `src/protocol/` types every job and event of each worker. `tests/protocol.test.ts` runs the real workers against it, so a new job or field goes there too.
- **Layers**: `services/` (logic, with the libraries injected) <- `stores/` (Pinia: state and the way to a worker) <- `composables/` <- `components/`. A service does not import from a store, and only the loaders and workers import transformers.js.
- **Tools and documents**: the app gives `tools`, `documents`, a `chat_template` and an `executor`. The widget renders the template; the executor reads the model's answer and says what to show (`ExecutorResult`). An `observation` asks the model again.
- **Embeddings**: `useRetrieval` picks the tools and documents close to a message with two `VectorCollection`s; vectors are cached in IndexedDB. When anything fails, everything is given to the model.
- **The public API** is what `src/main.ts` and `plugin.ts` export, the props of `ChatBotWidget`, its emitter events and the storage keys. Apps depend on it: say so before changing it.

## Directory Structure
- **`packages/@cristianglezm/vue-chatbot-widget/src/`**: the library.
- **`packages/@cristianglezm/vue-chatbot-widget/tests/`**: vitest unit and component tests; `helpers/` has a fake worker, fresh stores and the widget harness.
- **`src/`**: the demo. `src/e2e/fakeWorkers.ts` are scripted workers, used with `?fakeWorkers` in the URL.
- **`e2e/`**: Playwright specs; selectors only in `e2e/controllers/`.

## Development Guidelines
- **Node** >= 24. TypeScript in the library; a component becomes TypeScript when it is worked on.
- **Checks**, from the package: `npx vue-tsc -b`, `npm run test`, `npm run test:shuffle`, `npx eslint src`, `npm run build` twice (a second build has failed before). From the root: `npx eslint .`, `npm run build`, `npm run test:e2e` (needs a browser).
- **Tests**: a bug gets a test that fails first. Break new code on purpose to see the test catch it. A passing vitest run does not type-check the tests, `vue-tsc` does.
- **Shared test environment** (`isolate: false`): one jsdom and module registry for every file. A test that mocks a module calls `vi.resetModules()` and imports what it tests dynamically.
- **The libraries are mocked** in unit tests: a green run does not say that a model loads or generates. Say what was not tried.
- **Messages of a worker** are not read while wasm computes: something long that must be interrupted has to yield.
- **Listeners**: `off(type)` without the handler removes everybody's. Remove only your own (`useListeners`).
- **UI**: use `components/ui/` and the `--cw-*` variables of `styles/palette.css`, no colours written out.
- **Commits**: `type(scope): summary` of at most 72 characters, a `*` list in the body, behaviour changes said. Do not push: hand over the incremental diff (`git format-patch`).
