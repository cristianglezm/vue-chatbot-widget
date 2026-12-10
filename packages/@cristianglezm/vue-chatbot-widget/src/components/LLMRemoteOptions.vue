<template>
  <div class="remote-options-container settings-box">
    <span>
      <h1 style="text-align: center;">Remote Options</h1>
    </span>
    <TextField
      v-model="data.remoteOptions.url" input-id="llm-url" label="URL: "
      tooltip="the backend url for the llm server(llama.cpp, openAI, huggingface)" @change="saveRemoteOptions"
    />
    <TextField
      v-model="data.remoteOptions.api_key" input-id="apiKey" label="API Key: " :placeholder="data.remoteOptions.api_key"
      tooltip="api key to access the backend, if it needs one: the default value means none and is not sent (it will be saved to localStorage)"
      @change="saveRemoteOptions"
    />
    <TextField v-model="data.remoteOptions.model" input-id="model" label="Model: " tooltip="model to use" @change="saveRemoteOptions" />
    <div class="labelInputArea">
      <ToolTip :info="'every server here speaks the OpenAI API. llama.cpp (and others) also take extra sampling options (top k, min p, repeat penalty); a strict server, OpenAI itself, rejects the options it does not know: pick standard only for it'" />
      <label for="server-kind">Sampling options: </label>
      <select id="server-kind" v-model="data.remoteOptions.kind" @change="saveRemoteOptions">
        <option value="llamacpp">All: llama.cpp and servers that take extra options</option>
        <option value="openai">Standard only: OpenAI</option>
      </select>
    </div>
    <details style="margin: 10px;">
      <summary class="bubble-btn">Advanced Options</summary>
      <NumberField
        v-model="data.remoteOptions.max_tokens" input-id="max-tokens" label="max tokens: " tooltip="Limits the maximum number of tokens generated in one response."
        @change="saveRemoteOptions"
      />
      <NumberField
        v-model="data.remoteOptions.temperature" input-id="temperature" label="temperature: " tooltip="Controls randomness. Higher values (e.g., 1.0) are more random; lower values (e.g., 0.2) are more deterministic."
        @change="saveRemoteOptions"
      />
      <NumberField
        v-model="data.remoteOptions.top_k" input-id="top_k" label=" top k: " tooltip="Selects the next word from the top K most probable choices" :disabled="!takes('top_k')" :title="reason('top_k')"
        @change="saveRemoteOptions"
      />
      <NumberField
        v-model="data.remoteOptions.min_p" input-id="min_p" label="min p: " tooltip="Filters out tokens with probabilities below this threshold" :disabled="!takes('min_p')" :title="reason('min_p')"
        @change="saveRemoteOptions"
      />
      <NumberField
        v-model="data.remoteOptions.top_p" input-id="top_p" label="top p: " tooltip="Considers tokens until their cumulative probability exceeds P."
        @change="saveRemoteOptions"
      />
    </details>
  </div>
</template>

<script setup>
  import { reactive } from 'vue';
  import { useChatBotStore } from '../stores/ChatBotStore';
  import ToolTip from './ToolTip.vue';
  import NumberField from './ui/NumberField.vue';
  import TextField from './ui/TextField.vue';
  import { supportedOptions, toServerKind } from '../protocol/generation';

  const ChatBotStore = useChatBotStore();
  const data = reactive({
      remoteOptions: ChatBotStore.remoteOptions
  });
  // an option that the server does not take is shown and cannot be changed, with the reason, so that it is not a setting that does nothing
  const takes = (key) => supportedOptions(toServerKind(data.remoteOptions.kind)).includes(key);
  const reason = (key) => takes(key) ? '' : 'a server of standard options only does not take this option';
  const saveRemoteOptions = () => {
      ChatBotStore.saveRemoteOptions();
  };
</script>

<style scoped>
  .remote-options-container{
    margin-top: 0.9em;
    background-color: var(--cw-green);
    color: var(--cw-lightgreen);
    /* the widths of the rows of the fields in this panel: its labels are narrower than the settings of an application */
    --cw-field-label-width: 8.3rem;
    --cw-field-label-width-narrow: 9.6rem;
    --cw-field-label-width-tiny: 7.5rem;
    --cw-field-control-width-tiny: 15%;
  }
  .bubble-btn{
    font-size: x-large;
    border: solid 1px var(--cw-lightgreen);
    border-radius: 25px;
    padding: 2px 5px 2px 5px;
    box-shadow: inset 1px 1px 10px 2px var(--cw-lightgreen);
    cursor: pointer;
    margin-bottom: 20px;
    margin-top: 20px;
  }
  .bubble-btn:hover{
    background-color: var(--cw-lightgreen);
    color: var(--cw-green);
    border: solid 1px var(--cw-green);
    box-shadow: inset 1px 1px 10px 2px var(--cw-black);
  }
  .bubble-btn:disabled{
      opacity: 0.5;
      cursor: not-allowed !important;
  }
  .labelInputArea{
      display: block;
      padding-top: 0.31rem;
  }
  .labelInputArea label{
      width: 8.3rem;
      display: inline-block;
      margin: 0rem 0rem 0rem 0.93rem;
  }
  .settings-box {
      border: 0.25rem solid var(--cw-lightgreen);
      padding: 0.6rem;
      margin-bottom: 1.25rem;
      border-radius: 2rem;
  }
  .settings-box h2{
      text-align: center;
  }
  @media only screen and (max-width: 1280px){
      .labelInputArea label{
          width: 9.6rem;
          display: inline-block;
          margin: 0rem 0rem 0rem 0.93rem;
      }
  }
  @media only screen and (max-width: 448px){
      .labelInputArea label{
          width: 7.5rem;
          display: inline-block;
          margin: 0rem 0rem 0rem 0.93rem;
      }
  }

</style>
