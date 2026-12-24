import { getREmbeddings } from '../stores/ChatBotStore/ChatBot';
import { getEmbeddings } from '../stores/ChatBotStore/ChatBot';
import { chat } from '../stores/ChatBotStore/ChatBot';
import { rChat } from '../stores/ChatBotStore/ChatBot';
import { ChatBot } from '../stores/ChatBotStore/ChatBot';
import { rStreamingChat } from '../stores/ChatBotStore/ChatBot';
import { streamingChat } from '../stores/ChatBotStore/ChatBot';
import { interrupt } from '../stores/ChatBotStore/ChatBot';
import { errorEvent } from '../services/runtimeAbort';
import type { ChatJob, ChatEvent, LocalChatResult, ModelOptions } from '../protocol';
/**
 * @brief Web Worker that manages tasks related to loading a chatbot model, resetting it, and processing chat interactions.
 * 
 * This Web Worker listens for messages from the main thread, processes various tasks, and sends relevant updates or responses back.
 * The worker handles tasks such as:
 *   - Loading a new chatbot model with specific configuration options.
 *   - Resetting the chatbot instance.
 *   - Handling both streaming and non-streaming chat interactions.
 * 
 * Based on the received message type, the worker either loads a model, resets the model, or processes a chat message using the model.
 * It reports progress and completion events back to the main thread, as well as the chat responses or other results.
 * 
 * The worker uses the `ChatBot` class to manage model loading, resetting, and chatting. It also reports progress via `postMessage` to update the UI.
 * 
 * @param {String} e.data.jobType - The type of job requested by the main thread. Possible values:
 *   - `"loadModel"`: Load the model with new configuration options.
 *   - `"reset"`: Reset the chatbot model and clear its state.
 *   - `"abort"`: End the answer that is being written.
 *   - `"streaming"`: Handle a streaming chat request, process the response and sends the tokens.
 *   - `"rStreaming"`: Handle server(llamacpp server, OpenAI, ...) streaming chat requests, process the response and sends the tokens.
 *   - `"chat"`: Handle a non-streaming chat request and send the response back.
 *   - `"rChat"`: Handle server(llamacpp server, OpenAI, ...) non-streaming chat request and send the response back.
 *   - '"embeddings"': Handle a embeddings request and sends the embeddings back.
 *   - '"rEmbeddings"': Handle server(llamacpp server, OpenAI, ...) embeddings request and sends the embeddings back.
 * 
 * @param {Object} e.data.modelOptions - Configuration options for the model (only for the `"loadModel"` job type).
 *   @property {String} host - The host for the model (e.g., `"huggingface"` or `"localhost"`).
 *   @property {String} model - The model identifier (e.g., `"HuggingFaceTB/SmolLM2-135M-Instruct"`).
 *   @property {String} device - The device for running the model (e.g., `"CPU"`).
 *   @property {String} dtype - The data type for the model (e.g., `"q4"`).
 * 
 * @param {Object} e.data.remoteOptions - Configuration options for the rStreaming and rChat requests:
 *   @property {String} url - The backend URL for the LLM server. Default: `"http://localhost:8080"`.
 *   @property {String} api_key - API key for backend access, if required. Default: `"sk-no-key-required"`.
 *   @property {String} model - The model to be used for generating responses. Default: `"HuggingFaceTB/SmolLM2-135M-Instruct"`.
 *   @property {Number} max_tokens - Limits the maximum number of tokens generated in a single response. Default: `256`.
 *   @property {Number} top_k - Considers the top K most probable choices when generating responses. Default: `40`.
 *   @property {Number} top_p - Considers tokens until their cumulative probability exceeds P. Default: `0.95`.
 *   @property {Number} min_p - Filters out tokens with probabilities below this threshold. Default: `0.05`.
 *   @property {Number} temperature - Controls randomness in responses. Default: `0.8`.
 * 
 * @param {Array<Object>} e.data.messages - An array of chat messages, where each message is an object with `role` and `content` properties 
 *                                           (only for `"streaming"`, `"chat"`, `"rChat"` and `"rStreaming"` job types).
 *   @property {String} role - The role of the sender (e.g., `"user"`, `"assistant"`, `"system"`).
 *   @property {String} content - The content of the message (e.g., the text of the message).
 * 
 * @example
 * e.data.messages = [
 *   { role: "user", content: "Hello, how are you?" },
 *   { role: "assistant", content: "I'm here to help you!" },
 *   { role: "system", content: "Welcome to the chatbot." }
 * ];
 * 
 * @param {Object} e.data.generation - How the model in the browser generates (`max_tokens`, `temperature`, `top_k`, `top_p`, `repeat_penalty`),
 *                                     (only for `"streaming"` and `"chat"` job types).
 * @param {Array} e.data.tools - The list of tools to be used with the model, passed during chat processing (only for `"streaming"`, `"chat"`, `"rChat"` and `"rStreaming"` job types).
 * @param {Array} e.data.documents - A list of documents to provide context to the chat (only for `"streaming"`, `"chat"`, `"rChat"` and `"rStreaming"` job types).
 * @param {String} e.data.chat_template - A template for the chat context (only for `"streaming"`, `"chat"`, `"rChat"` and `"rStreaming"` job types).
 *
 * @example
 * // Send a message to the worker to load a model
 * ChatBotWorker.postMessage({
 *   jobType: "loadModel",
 *   modelOptions: {
 *     host: "huggingface",
 *     model: "HuggingFaceTB/SmolLM2-135M-Instruct",
 *     device: "CPU",
 *     dtype: "q4"
 *   }
 * });
 * 
 * // Send a message to the worker for a chat response
 * ChatBotWorker.postMessage({
 *   jobType: "chat",
 *   messages: [
 *     { role: "user", content: "Hello, chatbot!" }
 *   ],
 *   tools: null,
 *   documents: null,
 *   chat_template: null
 * });
 * // the worker will respond with a jobType of "streaming" for each token and "response" for a completed message.
 *          post({
 *            jobType:"streaming",
 *            response: text
 *          });
 * 
 *          post({
 *            jobType:"response",
 *            response: text
 *          });
 * // in case of error it will respond with this
 *          post({
 *            jobType:"error",
 *            error: error
 *          });
 */

/** the job of that kind, as the main thread sends it */
// (a job that is two kinds at once, `chat` and `streaming`, is the one of both)
type Job<T extends ChatJob['jobType']> = ChatJob extends infer U ? (U extends { jobType: infer K } ? (T extends K ? U : never) : never) : never;
/** what the library says while a model downloads */
type LibraryProgress = { status: string; file?: string; progress?: number };
// `self` is read when it is used, not when this is loaded: a test gives the worker a scope of its own before it imports it
const post = (event: ChatEvent) => (self as unknown as { postMessage(event: ChatEvent): void }).postMessage(event);

/**
 * @brief Compares the provided model options with the current model options to check for changes.
 * @param {Object} modelOptions - The model options to compare.
 * @param {String} modelOptions.host - The host URL or identifier.
 * @param {String} modelOptions.model - The model identifier.
 * @param {String} modelOptions.device - The device where the model will run (e.g., "CPU").
 * @param {String} modelOptions.dtype - The data type used by the model (e.g., "q4").
 * @returns {Boolean} - Returns true if the model options have changed, false otherwise.
 */
const hasModelOptionsChanged = (modelOptions: ModelOptions) => {
    return ((ChatBot.modelOptions.host !== modelOptions.host) ||
            (ChatBot.modelOptions.model !== modelOptions.model) ||
            (ChatBot.modelOptions.device !== modelOptions.device) ||
            (ChatBot.modelOptions.dtype !== modelOptions.dtype));
};
/**
 * @brief Loads the model with the specified options. If the model options have changed, it resets the chatbot instance.
 *        This function also handles progress reporting and communication with the worker thread.
 * @param {Object} modelOptions - The new model options to use.
 * @param {Boolean} [force=false] - Reset the model even if the options did not change, ie: its cache was deleted.
 * @param {String} modelOptions.host - The host URL or identifier.
 * @param {String} modelOptions.model - The model identifier.
 * @param {String} modelOptions.device - The device where the model will run (e.g., "CPU").
 * @param {String} modelOptions.dtype - The data type used by the model (e.g., "q4").
 */
const loadModel = async (modelOptions: ModelOptions, force = false) => {
    if(force || hasModelOptionsChanged(modelOptions)){
        await ChatBot.reset();
    }
    ChatBot.setModelOptions(modelOptions);
    const onProgress = (event: unknown) => {
        const data = event as LibraryProgress;
        switch(data.status){
          case "initiate":{
              let event = {
                status: "init" as const,
                name: data.file as string,
                progress: 0,
                total: 100
              };
              post({
                jobType: "updateProgressBar",
                eventName: "ChatBotWidget#requestMultiProgressBar",
                event: event
              });
          }
            break;
          case "progress":{
              let event = {
                status: "update" as const,
                name: data.file as string,
                progress: data.progress as number
              };
              post({
                jobType: "updateProgressBar",
                eventName: "ChatBotWidget#requestMultiProgressBar",
                event: event
              });
          }
            break;
        }
    };
    try{
        await ChatBot.getInstance(onProgress);
        // transformers.js only reports "ready" while it loads, nothing is reported when the model was already loaded.
        post({
            jobType: "updateBtnTitle",
            eventName: "ChatBotModelOptions#updateBtnTitle",
            event: ""
        });
    }finally{
        // the modal also has to close when the load failed, the error itself is reported by the caller.
        post({
            jobType: "updateProgressBar",
            eventName: "ChatBotWidget#requestMultiProgressBar",
            event: { status: "finish" }
        });
    }
}
const rStreaming = async (job: Job<'rStreaming'>) => {
    const messages = job.messages;
    const tools = job.tools;
    const documents = job.documents;
    const chat_template = job.chat_template;
    const remoteOptions = job.remoteOptions;
    let response = await rStreamingChat(messages, (text) => {
        post({
          jobType:"streaming",
          response: text
        });
    }, remoteOptions, {tools, documents, chat_template});
    post({
        jobType: "response",
        response: response
    });
    post({
      jobType:"done"
    });
};
const streaming = async (job: Job<'streaming'>) => {
    const messages = job.messages;
    const tools = job.tools;
    const documents = job.documents;
    const chat_template = job.chat_template;
    let response = await streamingChat(messages, (text) => {
      post({
        jobType:"streaming",
        response: text
      });
    }, {tools, documents, chat_template, generation: job.generation});
    post({
        jobType: "response",
        // the model gives the conversation back with its answer last: the service does not look inside, the protocol says what it is
        response: response as LocalChatResult
    });
    post({
      jobType:"done"
    });
};
const _rChat = async (job: Job<'rChat'>) => {
    const messages = job.messages;
    const tools = job.tools;
    const documents = job.documents;
    const remoteOptions = job.remoteOptions;
    const chat_template = job.chat_template;
    let response = await rChat(messages, remoteOptions, {tools, documents, chat_template});
    post({
        jobType: "response",
        response: response
    });
    post({
      jobType:"done"
    });
};
const _chat = async (job: Job<'chat'>) => {
    const messages = job.messages;
    const tools = job.tools;
    const documents = job.documents;
    const chat_template = job.chat_template;
    let response = await chat(messages, {tools, documents, chat_template, generation: job.generation});
    post({
        jobType: "response",
        // the model gives the conversation back with its answer last: the service does not look inside, the protocol says what it is
        response: response as LocalChatResult
    });
    post({
      jobType:"done"
    });
};
const _getEmbeddings = async (job: Job<'embeddings'>) => {
    const type = job.type;
    const texts = job.texts;
    for(const text of texts){
        let response = await getEmbeddings(text);
        post({
            jobType: "embeddings",
            type: type,
            text: text,
            embeddings: response
        });
    }
};
const _getREmbeddings = async (job: Job<'rEmbeddings'>) => {
    const type = job.type;
    const texts = job.texts;
    const remoteOptions = job.remoteOptions;
    for(const text of texts){
        let response = await getREmbeddings(text, remoteOptions);
        post({
            jobType: "embeddings",
            type: type,
            text: text,
            embeddings: response
        });
    }
};
(self as unknown as { onmessage: (e: MessageEvent<ChatJob>) => unknown }).onmessage = async (e) => {
    const job = e.data;
    switch(job.jobType){
        // the answer that is being written is still sent, as far as it got
        case "abort":
            interrupt();
            break;
        case "loadModel":{
          try{
            await loadModel(job.modelOptions, job.force);
          }catch(err){
            // a wasm runtime that aborted is dead until the worker is made again: say so, and what was loading
            post(errorEvent(err, job.modelOptions));
          }
        }
            break;
        case "reset":{
            try{
              await ChatBot.reset();
            }catch(e){
              post({
                jobType: "error",
                error: e
              });
            }
        }
            break;
        case "rStreaming":{
            try{
              await rStreaming(job);
            }catch(e){
              post({
                jobType: "error",
                error: e
              });
            }
        }
            break;
        case "streaming":{
            try{
              await streaming(job);
            }catch(err){
              post(errorEvent(err, ChatBot.modelOptions));
            }
        }
            break;
        case "rChat":{
            try{
              await _rChat(job);
            }catch(e){
              post({
                jobType: "error",
                error: e
              });
            }
        }
            break;
        case "chat":{
          try{
            await _chat(job);
          }catch(err){
            post(errorEvent(err, ChatBot.modelOptions));
          }
        }
            break;
        case "embeddings":{
          try{
            await _getEmbeddings(job);
          }catch(err){
            post(errorEvent(err, ChatBot.modelOptions));
          }
        }
            break;
        case "rEmbeddings":{
          try{
            await _getREmbeddings(job);
          }catch(e){
            post({
              jobType: "error",
              error: e
            });
          }
        }
            break;
    }
};
