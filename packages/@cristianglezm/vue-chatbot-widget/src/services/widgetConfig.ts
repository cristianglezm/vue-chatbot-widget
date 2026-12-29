/** The options of the widget that a config can set (the rest of what it says goes to the stores). */
export interface WidgetConfigOptions {
    generateSpeech: boolean;
    useEmbeddings: boolean;
    threshold: number;
    maxToolRounds?: number;
}

export interface WidgetConfig {
    generateSpeech?: boolean;
    useEmbeddings?: boolean;
    threshold?: number;
    maxToolRounds?: number;
    /** `false` takes away the files: no `+` button, and none of those added before is given to the model */
    uploads?: boolean;
    /** the options of the chat model, as the store has them: `{ isLocal, modelOptions: {...}, remoteOptions: {...} }` */
    llm?: Record<string, unknown>;
    /** the options of the voice, the same way */
    tts?: Record<string, unknown>;
}

type Bag = Record<string, unknown>;

/**
 * Sets what the config says over what a store has, one level at a time. A key that the store does not have is left out (a config
 * cannot invent options), a key that the config leaves `undefined` is left alone, and an object is merged into the one of the store
 * and not put in its place, so a config that says one field of the model options does not take away the others. Arrays and
 * values are put as they are.
 */
export function applyConfig(config: Bag | null | undefined, store: Bag): void {
    for(const key in config){
        if(!Object.prototype.hasOwnProperty.call(config, key) || config[key] === undefined){
            continue;
        }
        if(store[key] === undefined){
            continue;
        }
        const value = config[key];
        if(typeof value === 'object' && !Array.isArray(value)){
            applyConfig(value as Bag | null, store[key] as Bag);
        }else{
            store[key] = value;
        }
    }
}

/** What the config of a widget changes: its own options, and what the chat and voice stores have. */
export function applyWidgetConfig(config: WidgetConfig, options: WidgetConfigOptions, llmStore: Bag, ttsStore: Bag): void {
    if(config.generateSpeech !== undefined){
        options.generateSpeech = config.generateSpeech;
    }
    if(config.threshold !== undefined){
        options.threshold = config.threshold;
    }
    if(config.useEmbeddings !== undefined){
        options.useEmbeddings = config.useEmbeddings;
    }
    if(config.maxToolRounds !== undefined){
        options.maxToolRounds = config.maxToolRounds;
    }
    applyConfig(config.llm, llmStore);
    applyConfig(config.tts, ttsStore);
}
