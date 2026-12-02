// A canary. The table of src/protocol/generation.ts says which options a model in the browser takes, and that was read in the
// source of transformers.js 3.8.1. A new version can take more (a min_p, a seed, stop strings): this test fails then, so that the
// table, the defaults and the panel are read again before the widget goes on saying that the browser cannot do it.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { supportedOptions } from '../src/protocol';

const packageRoot = () => {
    let dir = path.dirname(createRequire(import.meta.url).resolve('@huggingface/transformers'));
    while(!fs.existsSync(path.join(dir, 'package.json')) || JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name !== '@huggingface/transformers') {
        dir = path.dirname(dir);
    }
    return dir;
};
const read = (...parts: string[]) => fs.readFileSync(path.join(packageRoot(), ...parts), 'utf8');

describe('what transformers.js takes for generation, against what src/protocol says', () => {
    it('is the version that the table was read in', () => {
        const { version } = JSON.parse(read('package.json'));
        expect(version, 'a new version: read src/generation again and update GENERATION_OPTIONS').toMatch(/^3\.8\./);
    });

    it('has the warpers and the processor for the options that the table gives to local', () => {
        const processors = read('src', 'generation', 'logits_process.js');
        for(const name of ['TemperatureLogitsWarper', 'TopKLogitsWarper', 'TopPLogitsWarper', 'RepetitionPenaltyLogitsProcessor']) {
            expect(processors, name).toContain(`export class ${name}`);
        }
        expect(supportedOptions('local')).toEqual(['max_tokens', 'temperature', 'top_k', 'top_p', 'repeat_penalty']);
    });

    it.each(['MinP', 'TypicalP', 'EpsilonWarper', 'EtaWarper', 'Mirostat', 'Dry', 'Xtc'])(
        'still has no %s: if it has, local can take the option and the table has to say so', (name) => {
            expect(read('src', 'generation', 'logits_process.js')).not.toContain(name);
        });

    it('has no seed, stop strings or presence and frequency penalties in its generation', () => {
        const source = ['configuration_utils.js', 'logits_sampler.js', 'stopping_criteria.js', 'logits_process.js']
            .map((file) => read('src', 'generation', file)).join('\n');
        for(const word of ['seed', 'stop_strings', 'presence_penalty', 'frequency_penalty']) {
            expect(source, word).not.toContain(word);
        }
    });
});
