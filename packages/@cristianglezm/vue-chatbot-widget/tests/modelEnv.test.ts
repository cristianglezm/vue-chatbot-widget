import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { configureModelEnv, LOCAL_HOST, type ModelEnv } from '../src/services/modelEnv';

const blank = (): ModelEnv => ({
    useBrowserCache: true, useCustomCache: false, customCache: null,
    localModelPath: '/somewhere/', allowLocalModels: true, allowRemoteModels: false,
});
const cache = { match: () => undefined, put: () => undefined };

describe('configureModelEnv', () => {
    it('downloads the models of the hub and keeps them in the cache that it is given, not the one of the browser', () => {
        const env = blank();
        configureModelEnv(env, 'huggingface', cache);
        expect(env).toEqual({
            useBrowserCache: false, useCustomCache: true, customCache: cache,
            localModelPath: '/models/', allowLocalModels: false, allowRemoteModels: true,
        });
    });

    it('reads the models of the host that is local and never downloads one', () => {
        const env = blank();
        configureModelEnv(env, LOCAL_HOST, cache);
        expect(env).toMatchObject({
            useBrowserCache: false, useCustomCache: true, customCache: cache,
            localModelPath: 'http://localhost/', allowLocalModels: true, allowRemoteModels: false,
        });
    });

    it.each(['', 'somewhere else', 'HUGGINGFACE', undefined, null])('a host that is %j is the hub, as it was', (host) => {
        const env = blank();
        configureModelEnv(env, host as string, cache);
        expect(env).toMatchObject({ allowLocalModels: false, allowRemoteModels: true, localModelPath: '/models/' });
    });

    it('goes back to the hub after a local host, with nothing of the local one left', () => {
        const env = blank();
        configureModelEnv(env, LOCAL_HOST, cache);
        configureModelEnv(env, 'huggingface', cache);
        expect(env).toMatchObject({ localModelPath: '/models/', allowLocalModels: false, allowRemoteModels: true });
    });

    it('touches the environment that it is given and nothing else, so that each copy of a library can be set', () => {
        const first = { ...blank(), other: 'kept' };
        const second = blank();
        configureModelEnv(first, 'huggingface', cache);
        expect(first.other).toBe('kept');
        expect(second).toEqual(blank());
    });
});

// A canary: the function sets these fields because transformers.js has them. A version that renames or drops one would
// make the widget download in the cache of the browser, or from the wrong place, without a word.
describe('the environment of transformers.js, against what the function sets', () => {
    const root = () => {
        let dir = path.dirname(createRequire(import.meta.url).resolve('@huggingface/transformers'));
        while(!fs.existsSync(path.join(dir, 'package.json')) || JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name !== '@huggingface/transformers') {
            dir = path.dirname(dir);
        }
        return dir;
    };

    it.each(Object.keys(blank()))('has %s', (field) => {
        const source = fs.readFileSync(path.join(root(), 'src', 'env.js'), 'utf8');
        expect(source, 'a version without it: read how the models are found and cached again').toMatch(new RegExp(`\\b${field}\\b`));
    });
});
