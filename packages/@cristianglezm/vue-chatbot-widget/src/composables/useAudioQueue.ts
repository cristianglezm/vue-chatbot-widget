import { ref } from 'vue';
import type { useChatBotStore } from '../stores/ChatBotStore';
import type { useErrorStore } from '../stores/ErrorStore';
import type { useKokoroStore } from '../stores/KokoroStore';

/** What the queue reads of the options of the widget. */
export interface AudioQueueOptions {
    generateSpeech: boolean;
}

export interface AudioQueueDeps {
    /** the one `<audio>` of the widget; it is not there until the widget is mounted */
    player: () => HTMLAudioElement | null | undefined;
    options: AudioQueueOptions;
    kokoroStore: ReturnType<typeof useKokoroStore>;
    chatBotStore: ReturnType<typeof useChatBotStore>;
    errorStore: ReturnType<typeof useErrorStore>;
}

type Chunk = { audio: string; text?: string };

/**
 * The speech of the widget: asking for it, and playing what comes back through the one audio element, a chunk after another.
 *
 * The speech of an answer comes in chunks that are generated faster than they play, so the ones that arrive while one plays wait
 * and `ended` moves the queue. `processing` is true from the moment speech is asked for until the last chunk has arrived (not until
 * it has played), and it is what keeps the chat and the play buttons from asking for a second speech meanwhile.
 *
 * It does not listen to the channels: the widget says what happened (`onChunk`, `onChunkDone`, `onResponse`, `speakAnswer`).
 */
export function useAudioQueue({ player, options, kokoroStore, chatBotStore, errorStore }: AudioQueueDeps) {
    /** a speech is being generated or is being asked for */
    const processing = ref(false);
    const waiting: Chunk[] = [];

    const playNext = () => {
        const el = player();
        const next = waiting.shift();
        if(el && next){
            el.src = next.audio;
            el.play();
        }
    };

    /** the queue is moved once for the life of the widget, and it does nothing when it is empty */
    const attach = () => player()?.addEventListener('ended', playNext);
    const detach = () => player()?.removeEventListener('ended', playNext);

    /** the play button of a message: one speech at a time, the buttons are disabled meanwhile */
    const requestAudio = (text: string) => {
        if(!kokoroStore.hasModelLoaded){
            errorStore.push('The Speech generation model is not loaded, please load it first.');
            return;
        }
        if(processing.value){
            return;
        }
        processing.value = true;
        kokoroStore.requestAudioGen(text);
    };

    /** a whole speech arrived (the player of the message plays it) */
    const onResponse = () => {
        processing.value = false;
    };

    const onChunk = (chunk: Chunk) => {
        processing.value = true;
        const el = player();
        if(!el){
            return;
        }
        // not paused is playing from the moment play() is called, the time does not move until it starts
        if(!el.paused){
            waiting.push(chunk);
        }else{
            el.src = chunk.audio;
            el.play();
        }
    };

    /** the chunks that still wait keep playing: `ended` moves the queue until it is empty */
    const onChunkDone = () => {
        processing.value = false;
    };

    /** the answer is done: it is spoken when the person asked for speech, from the cache when it was spoken before */
    const speakAnswer = async () => {
        if(!(kokoroStore.hasModelLoaded && options.generateSpeech && !processing.value)){
            return;
        }
        processing.value = true;
        const message = chatBotStore.getLastMessage();
        const audio = await kokoroStore.getAudio(message.content);
        // speech for an assistant message and an info one, not for the person's own
        if(message.role === 'user'){
            processing.value = false;
        }else if(audio){
            // the player of the message plays it
            kokoroStore.channel.emit('ChatBotWidget#audioResp', { audio, text: message.content });
            processing.value = false;
        }else{
            kokoroStore.requestStreamingAudioGen(message.content);
        }
    };

    return { processing, requestAudio, onResponse, onChunk, onChunkDone, speakAnswer, attach, detach };
}
