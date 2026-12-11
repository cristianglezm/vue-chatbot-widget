<template>
  <div class="remote-options-container settings-box">
    <span>
      <h1 style="text-align: center;">Remote Options</h1>
    </span>
    <TextField
      v-model="data.remoteOptions.url" input-id="tts-url" label="URL: "
      tooltip="the backend url for the tts server (compatible with remsky/Kokoro-FastAPI)" @change="saveRemoteOptions"
    />
    <TextField
      v-model="data.remoteOptions.api_key" input-id="apiKey" label="API Key: " :placeholder="data.remoteOptions.api_key"
      tooltip="api key to access the backend, if it needs one: the default value means none and is not sent (it will be saved to localStorage)"
      @change="saveRemoteOptions"
    />
    <TextField v-model="data.remoteOptions.model" input-id="model" label="Model: " tooltip="model to use" @change="saveRemoteOptions" />
    <DetailsPanel summary="Advanced Options">
      <SelectField
        v-model="data.remoteOptions.voice" class="option-box" input-id="kokoro-voice-select" label=" Voice: "
        tooltip="select which voice the model will use to generate the audio." name="voice-type" :options="voices.map((value) => ({ value }))"
        @change="saveRemoteOptions"
      />
    </DetailsPanel>
  </div>
</template>

<script setup>
  import { reactive } from 'vue';
  import { useKokoroStore } from '../stores/KokoroStore';
  import TextField from './ui/TextField.vue';
  import SelectField from './ui/SelectField.vue';
  import DetailsPanel from './ui/DetailsPanel.vue';

  const voices = [
        'af_heart',
        'af_alloy',
        'af_aoede',
        'af_bella',
        'af_nicole',
        'af_jessica',
        'af_kore',
        'af_nova',
        'af_river',
        'af_sarah',
        'af_sky',
        'am_adam',
        'am_echo',
        'am_eric',
        'am_fenrir',
        'am_liam',
        'am_michael',
        'am_onyx',
        'am_puck',
        'am_santa',
        'bf_emma',
        'bf_isabella',
        'bm_george',
        'bm_lewis',
        'bf_alice',
        'bf_lily',
        'bm_daniel',
        'bm_fable',
  ];
  const KokoroStore = useKokoroStore();
  const data = reactive({
      remoteOptions: KokoroStore.remoteOptions
  });
  const saveRemoteOptions = () => {
      KokoroStore.saveRemoteOptions();
  };
</script>

<style scoped>
  .remote-options-container{
      /* the widths of the rows of the fields in this panel */
      --cw-field-label-width: 8.3rem;
      --cw-field-label-width-narrow: 9.6rem;
      --cw-field-label-width-tiny: 6.8rem;
      margin-top: 0.9em;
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

</style>
