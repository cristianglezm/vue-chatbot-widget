
# vue ChatBot Widget

[![cd](https://github.com/cristianglezm/vue-chatbot-widget/actions/workflows/cd.yml/badge.svg?branch=master)](https://github.com/cristianglezm/vue-chatbot-widget/actions/workflows/cd.yml)
[![pkg](https://github.com/cristianglezm/vue-chatbot-widget/actions/workflows/pkg.yml/badge.svg?branch=master)](https://github.com/cristianglezm/vue-chatbot-widget/actions/workflows/pkg.yml)
[![NPM Version](https://img.shields.io/npm/v/%40cristianglezm%2Fvue-chatbot-widget?logo=npm)](https://www.npmjs.com/package/@cristianglezm/vue-chatbot-widget)
[![GitHub package.json version (branch)](https://img.shields.io/github/package-json/v/cristianglezm/vue-chatbot-widget/master?logo=github&filename=packages%2F%40cristianglezm%2Fvue-chatbot-widget%2Fpackage.json)](https://github.com/cristianglezm/vue-chatbot-widget/pkgs/npm/vue-chatbot-widget)

The ChatBotWidget is designed to enhance your web application. It empowers users to specify actions, retrieve information from documents using a basic Retrieval-Augmented Generation (RAG) system, and access text-to-audio features for an improved and inclusive user experience. 

> ⚠️ **Important**
>
> **Warning**: The default chatbot model has not yet been trained for production use.
> Some features may be limited or not function as expected.
> For best results, consider using a custom model or adapting the configuration to meet your needs.

## Features

1. **Agent Capabilities** Leverages agent functionality to interpret and perform user-specified actions effectively.
2. **Simple RAG (Retrieval-Augmented Generation) System** Integrates a basic RAG system, allowing the chatbot to consult external documents to enhance responses.
3. **Local / Remote** it lets you use a local or remote server compatible with OpenAI API.
4. **Text-to-Audio Conversion** Generates audio for text responses, providing an accessible and interactive user experience. Includes options for manual playback or automatic audio generation after responses.

## Installation

You can install the package from npm.

```bash
npm i @cristianglezm/vue-chatbot-widget
```
### Workers

The chat (and the text to speech) run in Web Workers. The library does **not** bundle them: they pull in
onnxruntime (~20 MB of wasm), and a library build would inline all of it into every worker. Your bundler builds
them instead, you only have to import them with `?worker` (vite) and hand over a function that creates each one:

```javascript
import ChatBotWorker from '@cristianglezm/vue-chatbot-widget/workers/chatbot.worker?worker';
import KokoroWorker from '@cristianglezm/vue-chatbot-widget/workers/kokoro.worker?worker';
import EmbeddingsWorker from '@cristianglezm/vue-chatbot-widget/workers/embeddings.worker?worker';

const workers = {
    chatbot: () => new ChatBotWorker(), // needed to chat, local or remote models
    kokoro: () => new KokoroWorker(),   // only needed for text to speech
    embeddings: () => new EmbeddingsWorker(), // only needed for "Use Embeddings"
};
```

A worker is created the first time something is sent to it, so a worker you never use is never started.
If something needs a worker that was not provided you get an error in the `ErrorModal` telling you which one.

### Embeddings

With "Use Embeddings" checked (the default) only the tools and documents that are close to a message are given to the model.
They are found with a small model of their own (`Xenova/multilingual-e5-small`, or a server's `/v1/embeddings`). The
model in the browser is only downloaded when the person asks: with the red dot (with the chat model), or from its options.
A message sent without it gets every tool and document. The vectors are cached in the browser, so a text is embedded once.

Mark with `always: true` a tool or a document that the model must be told about whatever the message is, ie: the tool that
reads a document. It does not count in the max results, and the model does not see the mark.

```js
const tools = [{ name: 'getDocument', description: 'reads a document by its title', always: true }];
```

Without `workers.embeddings` every tool and document is given to the model, and a warning is written to the console.

> **Upgrading:** the chat model no longer makes the embeddings. Add the `embeddings` worker to keep the search.

### Setup

If you plan to use all the components you will need to initizalize the pinia store and add ChatBotPlugin into the app.

```javascript
// app main.ts
import { createApp } from 'vue'
import { createPinia } from 'pinia';
// import the plugin
import ChatBotPlugin from '@cristianglezm/vue-chatbot-widget';
import ChatBotWorker from '@cristianglezm/vue-chatbot-widget/workers/chatbot.worker?worker';
import KokoroWorker from '@cristianglezm/vue-chatbot-widget/workers/kokoro.worker?worker';
import EmbeddingsWorker from '@cristianglezm/vue-chatbot-widget/workers/embeddings.worker?worker';
import './style.css'

import App from './App.vue'

const app = createApp(App);
const pinia = createPinia();
// registers the pinia store
app.use(pinia);
// and the ChatBot components
app.use(ChatBotPlugin, {
    pinia,
    workers: {
        chatbot: () => new ChatBotWorker(),
        kokoro: () => new KokoroWorker(),
        embeddings: () => new EmbeddingsWorker(),
    },
});
app.mount('#app')
```

If you plan to only use a component you can just call ``initStores({ pinia, workers })`` instead.

```javascript
// app main.ts
import { createApp } from 'vue'
import { createPinia } from 'pinia';
import { initStores } from '@cristianglezm/vue-chatbot-widget';
import ChatBotWorker from '@cristianglezm/vue-chatbot-widget/workers/chatbot.worker?worker';
import './style.css'

import App from './App.vue'

const app = createApp(App);
const pinia = createPinia();
// registers the pinia store
app.use(pinia);
// init stores for the chatbot components.
initStores({ pinia, workers: { chatbot: () => new ChatBotWorker() } });
app.mount('#app')
```

> **Upgrading from 0.0.9 or older:** `ChatBotWorker` and `KokoroWorker` are no longer exported by the package,
> import them from `@cristianglezm/vue-chatbot-widget/workers/*` as shown above and pass them in `workers`.

### Where the settings are saved

The widget keeps what the person chooses (models, servers, generation options, the options of the widget) in `localStorage`, under keys that begin with `FlowerEvolver` (the widget's own options are under `chatbotWidget#Options`). If your app has its own settings, or two apps share a page, pick a prefix of your own:

```javascript
app.use(ChatBotPlugin, { pinia, workers, storagePrefix: 'MyApp' });
// or: initStores({ pinia, workers, storagePrefix: 'MyApp' });
```

The keys become `MyAppChatBotModelOptions`, `MyAppKokoroIsLocal`, ... and `MyAppWidgetOptions`. Without `storagePrefix` nothing changes, and what was saved before is still read. The prefix is read when the stores are made, so give it with the plugin options, not afterwards. A storage that is full or blocked is not an error: the settings are used for the session and not saved.

### Which models the person can choose

On the Hugging Face host the chat model is one of a list that your app gives, in a select. Without a list the widget offers a base selection of small models for the web (`BASE_CHAT_MODELS`: SmolLM2 135M, which is the one it always started with, and Qwen3 0.6B). On the local host the model is typed.

```javascript
import { BASE_CHAT_MODELS } from '@cristianglezm/vue-chatbot-widget';

app.use(ChatBotPlugin, {
    pinia, workers,
    models: [
        { id: 'my-org/my-agent-ONNX', label: 'My agent', dtype: 'q4' },        // the first is the one it starts with
        ...BASE_CHAT_MODELS,
        { id: 'onnx-community/Qwen3-0.6B-ONNX', label: 'Qwen3 with more room', dtype: 'q4',
          generation: { max_tokens: 4096, temperature: 0.6, top_p: 0.95, top_k: 20 } },   // a model listed twice is there once, the first
    ],
});
```

Choosing a model applies its `dtype` and its `generation` (how the model in the browser generates: `max_tokens`, `temperature`, `top_k`, `top_p`, `repeat_penalty`); without `generation` it is greedy decoding with 256 tokens, which is what it always did. **A model that thinks needs both**: room for the thought before the answer begins, and sampling instead of greedy decoding, which makes it repeat. An empty list (`models: []`) keeps the model fixed to the default, as before there were lists. A saved model that is not in the list is the first of it. The ids are the ones of Hugging Face, and the model needs ONNX files that transformers.js can load, in the `dtype` you give.

## Usage

1. Using System Only

This method configures the chatbot with a system message.

```vue
<script setup>
import { onMounted } from 'vue';
import { ChatBotWidget } from '@cristianglezm/vue-chatbot-widget';
import mitt from 'mitt';
// emitter to be able to load models from outside the chatbot.
const emitter = mitt();
// onMounted(() => {
//    emitter.emit('ChatBotWidget#loadChatBotModel'); // load the llm
//    emitter.emit('ChatBotWidget#loadKokoroModel'); // load the tts
// });
// no need to pass emitter if not needed.
</script>
<template>
  <ChatBotWidget
    :emitter="emitter"
    :system="'You are a helpful assistant to assist the user.'"
    :greetings="'Hello! How can I assist you today?'"
  />
</template>
```

2. Using Chat Template Only

If you want to use a custom chat template (from @huggingface/jinja), specify it using the :chat-template prop.

When tools and documents are provided, they will be injected into the chat template, to be able to use tools you will need to provide your own executor function.
the chat template should have a ``tools|tojson`` and a ``for doc in documents``, review the chat_template in [main.ts](https://github.com/cristianglezm/vue-chatbot-widget/blob/master/src/main.ts)

```vue
<script setup>
import { ChatBotWidget, chat_template } from '@cristianglezm/vue-chatbot-widget';

const tools = [
    {
        "name": "makeFlower",
        "description": "Makes a flower",
        "parameters": {}
    },
    {
        "name": "mutate",
        "description": "Mutates a flower given the ID",
        "parameters": {
            "id": {
                "description": "Flower ID",
                "type": "int",
                "required": true
            }
        }
    }
];
const documents = [
    {
        "title":"title to use as embeddings and key to get the content with a tool",
        "content":"information for the user"
    },
];
</script>
<template>
  <ChatBotWidget
    :greetings="'Hello! How can I assist you today?'"
    :chat-template="chat_template"
    :tools="tools"
    :documents="documents"
    :executor="parseAndExecCommand"
  />
</template>
```

### Voices

The voice in the browser is Kokoro (English) or Supertonic (English, Spanish, French, Portuguese, Korean), chosen in the
options. Supertonic is loaded with transformers.js; its model has its own licence (OpenRAIL-M), read it before you ship it.

### Tools and documents per page

`tools` and `documents` are read at each message, so give the widget the ones that matter where the person is:

```js
const route = useRoute();
const tools = computed(() => [...commonTools, ...(toolsOfRoute[route.name] ?? [])]);
```

### Files

With the `+` button next to Send the person can add text and Markdown files (up to 1 MB each). They are kept in the browser,
and the pieces close to a message are given to the model with it. With a server, those pieces are sent to it.

An app can take this away: `:config="{ uploads: false }"` for the widget, or `uploads: false` on a model of the `models`
list of the plugin, while that model runs in the browser.

### The executor

It gets what the model answered and says what to show: `textForUser`, `infoForUser` and `commandsToConfirm`. It may return a
promise of that, and the answer is done when it resolves. For work that takes long, answer at once and give a `done` promise:

```js
const parseAndExecCommand = (answer) => ({
    infoForUser: ['Training started.'],
    // told to the person when it is over, the model never sees it
    done: train().then(() => ({ infoForUser: ['Training finished.'] })),
});
```

Give an `observation` to tell the model what a tool came to: it is asked again with it, so it can call another tool or answer.
The observation is wrapped in `<tool_response>`, is not shown, and is not kept for later messages; the model sees only the
last one. Keep it short, ie: `selectSpecies: ok, species (2, 3)`. It stops when the model answers without one, asks for the
same thing again, or after "Max tool steps" (10 by default, an option of the person). While
it goes on the chat says which step it is, with a button to stop it, which also ends the
answer that is being written.

With one command to confirm the loop waits: after a yes, an `observation` returned by its `onConfirm` takes it up again,
unless something else was written meanwhile.

The `onConfirm` of a command in `commandsToConfirm` can return a result, or a promise of one, the same way. What arrives after
the chat was cleared is not shown.
## Props

| Prop           | Type       | Description                                                         |
|----------------|------------|---------------------------------------------------------------------|
| `emitter`      | Object     | Mitt event bus to be able to load the model from outside the ChatBotWidget. |
| `system`       | String     | Predefined system message for chatbot behavior.                     |
| `greetings`    | String     | Initial message displayed to the user.                              |
| `chat-template`| String     | Custom `@huggingface/jinja` template for chatbot interaction.       |
| `tools`        | Array      | Array of tools available for chatbot execution.                     |
| `documents`    | Array      | Array of documents injected into the chat template.                 |
| `executor`     | Function   | Function responsible for parsing and executing commands.            |
| `editable`     | Boolean    | Enables or disables the editable mode.                              |
| `config`       | Object     | Custom configuration object for additional settings.                |



```javascript
emitter.emit('ChatBotWidget#loadChatBotModel'); // load the llm
emitter.emit('ChatBotWidget#loadKokoroModel'); // load the tts
```

refer to [src/component/chatbotwidget.vue](https://github.com/cristianglezm/vue-chatbot-widget/blob/master/src/components/ChatBotWidget.vue)


## Constributing

Contributions are welcome! Feel free to open an issue or submit a pull request.

## License

This library is distributed under the ``Apache 2.0``. See [License](https://github.com/cristianglezm/vue-chatbot-widget/blob/master/LICENSE.md) for more information.

The Monaspace font is distributed under the STL Open Font License. See [License](https://github.com/cristianglezm/vue-chatbot-widget/blob/master/LICENSE-monaspace-font.md) for more information.

