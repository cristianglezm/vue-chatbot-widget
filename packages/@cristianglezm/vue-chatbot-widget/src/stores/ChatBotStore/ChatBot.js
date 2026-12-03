import { pipeline } from '@huggingface/transformers';
import { env } from '@huggingface/transformers';
import { TextStreamer } from '@huggingface/transformers';
import { mean_pooling } from '@huggingface/transformers';

import { ModelCache, isGPUAvailable } from '../AIUtils';
import { ModelService } from '../../services/ModelService';
import { LLMService } from '../../services/LLMService';
import { createRemoteClient } from '../../services/remoteClient';

export const CACHE_KEY = 'fe-chatbot-cache';
export { isGPUAvailable };

const TASK = "text-generation";

/**
 * @brief Makes the service that loads the chat model (a pipeline of transformers.js) and holds it.
 * @param {Object} [options]
 * @param {Function} [options.load] - Builds the model from the options and the progress callback, instead of the pipeline of transformers.js.
 * @returns {ModelService} - A service with a state of its own.
 * @default
 * const modelOptions = {
 *      host: "huggingface",
 *      model: "HuggingFaceTB/SmolLM2-135M-Instruct",
 *      device: "CPU",
 *      dtype: "q4"
 * };
 */
export const createChatBot = ({ load = null } = {}) => new ModelService({
    defaults: {
        host: "huggingface",
        model: "HuggingFaceTB/SmolLM2-135M-Instruct",
        device: "CPU",
        dtype: "q4"
    },
    env,
    cache: () => new ModelCache(CACHE_KEY),
    load: load ?? ((options, progress_callback) => pipeline(TASK, options.model, {
        dtype: options.dtype,
        device: options.device === "CPU" ? "wasm" : "webgpu",
        progress_callback
    })),
    dispose: (model) => model.dispose()
});
/**
 * @brief The chat model of this thread: `getInstance`, `hasModelLoaded`, `reset`, `setModelOptions` and `modelOptions`.
 */
export const ChatBot = createChatBot();
/**
 * @brief Chat and embeddings of this thread, from the model in the browser (`ChatBot`) and from a server.
 * This is the one place that gives the pieces of transformers.js that generation uses.
 */
export const llm = new LLMService({
    model: ChatBot,
    library: { TextStreamer, meanPooling: mean_pooling },
    remoteClient: createRemoteClient
});

/**
 * @brief Handles server side streaming chat requests with optional tools, documents, and templates.
 * @param {Array<Object>} messages
 * @param {Function} callback - Is given each piece of text as it is written.
 * @param {Object} remoteOptions - options for remote server.
 * @param {String} remoteOptions.url - url for backend
 * @param {String} remoteOptions.api_key - api key for backend access
 * @param {Number} remoteOptions.max_tokens - max tokens to generate
 * @param {Number} remoteOptions.temperature - temperature higher (1.0) for more randomness and lower(0.1) for less
 * @param {Number} remoteOptions.min_p - Filters out tokens with probabilities below this threshold. Range: 0.0 to 1.0.
 * @param {Number} remoteOptions.top_p - Uses nucleus sampling to consider tokens until cumulative probability exceeds this value. Range: 0.0 to 1.0.
 * @param {Number} remoteOptions.top_k - Limits token selection to the top K most probable tokens.
 * @param {String} [remoteOptions.kind="llamacpp"] - What the server is ("llamacpp" or "openai"): an OpenAI one is not sent the options it does not take.
 * @param {String} remoteOptions.model - model to use if supported.
 * @param {Object} [options] - Additional options.
 * @param {Array<Object>} [options.tools=null] - JSON schema of tools for the model.
 * @param {Array<String>} [options.documents=null] - Documents to reference during chat. (Array of documents titles)
 * @param {String} [options.chat_template=null] - Template string to format the chat. (@huggingface/jinja)
 * @returns {Promise<String>} - response of llm
 */
export const rStreamingChat = (messages, callback, remoteOptions, options) => llm.rStreamingChat(messages, callback, remoteOptions, options);
/**
 * @brief Handles streaming chat requests of the model in the browser, with optional tools, documents, and templates.
 * @param {Array<Object>} messages - Chat history or input messages. (with role and content)
 * @param {Function} callback - Is given each piece of text as it is written.
 * @param {Object} [options] - Additional options.
 * @param {Array<Object>} [options.tools=null] - JSON schema of tools for the model.
 * @param {Array<String>} [options.documents=null] - Documents to reference during chat. (titles of documents)
 * @param {String} [options.chat_template=null] - Template string to format the chat. (@huggingface/jinja)
 * @param {Object} [options.generation] - How it generates (`max_tokens`, `temperature`, `top_k`, `top_p`, `repeat_penalty`): greedy and 256 tokens if not given.
 * @returns {Promise<Array<Object>>} - Formatted response containing role-based text content.
 */
export const streamingChat = (messages, callback, options) => llm.streamingChat(messages, callback, options);
/**
 * @brief Handles server side chat requests with optional tools, documents, and templates.
 * @param {Array<Object>} messages
 * @param {Object} remoteOptions - options for remote server (as in `rStreamingChat`).
 * @param {Object} [options] - Additional options (`tools`, `documents`, `chat_template`, as in `rStreamingChat`).
 * @returns {Promise<String>} - response of llm
 */
export const rChat = (messages, remoteOptions, options) => llm.rChat(messages, remoteOptions, options);
/**
 * @brief Handles regular (non-streaming) chat requests of the model in the browser, with optional tools, documents, and templates.
 * @param {Array<Object>} messages - Chat history or input messages. (with role and content)
 * @param {Object} [options] - Additional options (`tools`, `documents`, `chat_template` and `generation`, as in `streamingChat`).
 * @returns {Promise<Array<Object>>} - Formatted response containing role-based text content.
 */
export const chat = (messages, options) => llm.chat(messages, options);
/**
 * @brief Extracts sentence embeddings from input text.
 * @param {String} text - text to convert to embeddings
 * @returns {Promise<Array<Number>>}
 */
export const getEmbeddings = (text) => llm.embeddings(text);
/**
 * @brief Extracts sentence embeddings from input text, from a server.
 * @param {String} text - text to convert to embeddings
 * @param {Object} remoteOptions - options for remote server.
 * @param {String} remoteOptions.url - url for backend
 * @param {String} remoteOptions.api_key - api key for backend access
 * @param {String} remoteOptions.model - model to use if supported.
 * @returns {Promise<Array<Number>>}
 */
export const getREmbeddings = (text, remoteOptions) => llm.rEmbeddings(text, remoteOptions);
