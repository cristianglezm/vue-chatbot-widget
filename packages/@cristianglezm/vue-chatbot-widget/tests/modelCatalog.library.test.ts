import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { BASE_CHAT_MODELS } from '../src/services/modelCatalog';

// A canary, like the ones of the generation options and of the environment: a model of the list is useless if the installed transformers.js
// does not know its architecture (it fails to load with "unsupported model type"), and a list that is ahead of the library is a menu of
// models that cannot be chosen. Each model says its architecture (the `model_type` of its config), so that adding one makes this test ask.
const ARCHITECTURE: Record<string, string> = {
    'HuggingFaceTB/SmolLM2-135M-Instruct': 'llama',
    'onnx-community/Qwen3-0.6B-ONNX': 'qwen3',
};

const packageDir = (): string => {
    let dir = path.dirname(createRequire(import.meta.url).resolve('@huggingface/transformers'));
    while(!fs.existsSync(path.join(dir, 'package.json')) || JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name !== '@huggingface/transformers'){
        dir = path.dirname(dir);
    }
    return dir;
};

// the source of the installed package: v3 keeps the tables in one file, v4 in several
const source = (): string => {
    const files: string[] = [];
    const walk = (dir: string) => {
        for(const entry of fs.readdirSync(dir, { withFileTypes: true })){
            const full = path.join(dir, entry.name);
            if(entry.isDirectory()){
                walk(full);
            }else if(entry.name.endsWith('.js')){
                files.push(full);
            }
        }
    };
    walk(path.join(packageDir(), 'src'));
    return files.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
};

// `['qwen3', ['Qwen3ForCausalLM', ...` (v3) or `['qwen3', 'Qwen3ForCausalLM']` (v4)
const knowsForChat = (text: string, type: string) => new RegExp(`\\['${type}',\\s*\\[?'\\w*ForCausalLM'`).test(text);

describe('the models of the base selection, against the installed transformers.js', () => {
    it('every model says its architecture', () => {
        for(const entry of BASE_CHAT_MODELS){
            expect(ARCHITECTURE[entry.id], `${entry.id}: say its model_type in ARCHITECTURE`).toBeTruthy();
        }
    });

    it.each(Object.entries(ARCHITECTURE))('%s: the architecture %s is one that the library can run for chat', (_id, type) => {
        expect(knowsForChat(source(), type), `the installed transformers.js does not know ${type}: the model cannot be loaded`).toBe(true);
    });

    it('knowing an architecture for chat is a causal language model: v3 and v4 write the tables differently, a base model is not enough', () => {
        expect(knowsForChat("['foo', ['FooForCausalLM', FooForCausalLM]],", 'foo')).toBe(true);
        expect(knowsForChat("['foo', 'FooForCausalLM'],", 'foo')).toBe(true);
        expect(knowsForChat("['foo', ['FooModel', FooModel]],", 'foo')).toBe(false);
        expect(knowsForChat("['foo', 'FooForSequenceClassification'],", 'foo')).toBe(false);
        expect(knowsForChat("['foobar', ['FoobarForCausalLM', FoobarForCausalLM]],", 'foo')).toBe(false);
    });

    it('the check can tell: an architecture that the installed version does not have is not known', () => {
        expect(knowsForChat(source(), 'not_a_model_type')).toBe(false);
    });

    // Qwen3.5 (onnx-community/Qwen3.5-0.8B-ONNX) is `qwen3_5`, which transformers.js 4 knows and 3.8.1 does not: it goes in the list
    // with the migration (it is also a multimodal model, with a vision encoder that is loaded with the text model)
    it.todo('Qwen3.5 0.8B joins the list when transformers.js 4 is in: onnx-community/Qwen3.5-0.8B-ONNX, architecture qwen3_5');
});
