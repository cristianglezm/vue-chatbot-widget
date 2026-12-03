import { describe, it, expect, vi } from 'vitest';
import { ModelService } from '../src/services/ModelService';
import type { ProgressCallback } from '../src/services/ModelService';
import type { ModelEnv } from '../src/services/modelEnv';
import type { ModelOptions } from '../src/protocol';

const defaults: ModelOptions = { host: 'huggingface', model: 'org/model', device: 'CPU', dtype: 'q4' };
interface Model { name: string; dispose: () => void }

// a model that is loaded by a function that the test holds: it can be made to wait, to fail, to end
const make = (extra: Partial<ConstructorParameters<typeof ModelService<Model>>[0]> = {}) => {
    const env: Partial<ModelEnv> = {};
    const cache = { key: 'cache' };
    const load = vi.fn<(options: ModelOptions, progress: ProgressCallback | null) => Promise<Model>>(
        async (options) => ({ name: options.model, dispose: vi.fn() }));
    const service = new ModelService<Model>({
        defaults, env, cache: () => cache, load, dispose: (m) => m.dispose(), ...extra,
    });
    return { service, env, cache, load };
};
const deferred = <T>() => {
    let resolve!: (v: T) => void, reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
};

describe('ModelService: loading', () => {
    it('loads nothing until it is asked', () => {
        const { service, load } = make();
        expect(service.hasModelLoaded()).toBe(false);
        expect(load).not.toHaveBeenCalled();
    });

    it('loads the model once and shares it, also with a second call while it loads', async () => {
        const { service, load } = make();
        const [a, b] = await Promise.all([service.getInstance(), service.getInstance()]);
        expect(a).toBe(b);
        expect(await service.getInstance()).toBe(a);
        expect(load).toHaveBeenCalledOnce();
        expect(service.hasModelLoaded()).toBe(true);
    });

    it('loads with the options that are set, and the progress callback', async () => {
        const { service, load } = make();
        const progress = vi.fn();
        service.setModelOptions({ ...defaults, dtype: 'fp16', device: 'GPU' });
        await service.getInstance(progress);
        expect(load).toHaveBeenCalledWith({ ...defaults, dtype: 'fp16', device: 'GPU' }, progress);
    });

    it('without a progress callback it is given null', async () => {
        const { service, load } = make();
        await service.getInstance();
        expect(load.mock.calls[0][1]).toBeNull();
    });

    it('sets the environment before it loads: the host of the options and the cache of the service', async () => {
        const { service, env, cache, load } = make();
        let seen: Partial<ModelEnv> = {};
        load.mockImplementation(async () => { seen = { ...env }; return { name: 'm', dispose: vi.fn() }; });
        service.setModelOptions({ ...defaults, host: 'localhost' });
        await service.getInstance();
        expect(seen).toMatchObject({ customCache: cache, allowLocalModels: true, allowRemoteModels: false, localModelPath: 'http://localhost/' });
    });

    it('makes the cache again for each load, and sets the environment again with the host that is then', async () => {
        const caches: object[] = [];
        const { service, env, load } = make({ cache: () => { const c = {}; caches.push(c); return c; } });
        await service.getInstance();
        service.setModelOptions({ ...defaults, host: 'localhost' });
        service.instance = null;
        await service.getInstance();
        expect(load).toHaveBeenCalledTimes(2);
        expect(caches).toHaveLength(2);
        expect(env.customCache).toBe(caches[1]);
        expect(env.allowLocalModels).toBe(true);
    });

    it('starts with a copy of the defaults: changing the options of one service is not seen by another', () => {
        const a = make().service;
        const b = make().service;
        a.modelOptions.model = 'changed';
        expect(b.modelOptions.model).toBe('org/model');
        expect(defaults.model).toBe('org/model');
    });

    it('two services share nothing: each loads and holds its own model', async () => {
        const a = make().service;
        const b = make().service;
        await a.getInstance();
        expect(b.hasModelLoaded()).toBe(false);
    });
});

describe('ModelService: a load that fails', () => {
    it('is told to the caller, and is not kept: the next call loads again', async () => {
        const { service, load } = make();
        load.mockRejectedValueOnce(new Error('network down'));
        await expect(service.getInstance()).rejects.toThrow('network down');
        expect(service.hasModelLoaded()).toBe(false);
        await expect(service.getInstance()).resolves.toMatchObject({ name: 'org/model' });
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('that ends after a newer load began does not take the newer one away', async () => {
        const { service, load } = make();
        const first = deferred<Model>();
        load.mockImplementationOnce(() => first.promise);
        const old = service.getInstance();
        old.catch(() => {});
        service.instance = null; // forgotten (a reset would wait for this load), and a newer load begins
        const second = service.getInstance();
        first.reject(new Error('late'));
        await expect(old).rejects.toThrow('late');
        expect(service.hasModelLoaded()).toBe(true);
        expect(await service.getInstance()).toBe(await second);
        expect(load).toHaveBeenCalledTimes(2);
    });
});

describe('ModelService: reset', () => {
    it('disposes the model and forgets it, so that the next call loads again', async () => {
        const { service, load } = make();
        const model = await service.getInstance();
        await service.reset();
        expect(model.dispose).toHaveBeenCalledOnce();
        expect(service.hasModelLoaded()).toBe(false);
        await service.getInstance();
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('that is asked while the model loads waits for it, and disposes it', async () => {
        const { service, load } = make();
        const pending = deferred<Model>();
        load.mockImplementationOnce(() => pending.promise);
        service.getInstance();
        let done = false;
        const reset = service.reset().then(() => { done = true; });
        await Promise.resolve();
        expect(done).toBe(false);
        const model = { name: 'm', dispose: vi.fn() };
        pending.resolve(model);
        await reset;
        expect(model.dispose).toHaveBeenCalledOnce();
        expect(service.hasModelLoaded()).toBe(false);
    });

    it('on something that was never loaded does nothing, and has nothing to dispose', async () => {
        const dispose = vi.fn();
        const { service } = make({ dispose });
        await expect(service.reset()).resolves.toBeUndefined();
        expect(dispose).not.toHaveBeenCalled();
    });

    it('after a load that failed has nothing to dispose and does not throw', async () => {
        const { service, load } = make();
        load.mockRejectedValueOnce(new Error('x'));
        service.getInstance().catch(() => {});
        await expect(service.reset()).resolves.toBeUndefined();
        expect(service.hasModelLoaded()).toBe(false);
    });

    it('forgets the model also when disposing it throws', async () => {
        const { service } = make({ dispose: () => { throw new Error('cannot'); } });
        await service.getInstance();
        await expect(service.reset()).resolves.toBeUndefined();
        expect(service.hasModelLoaded()).toBe(false);
    });

    it('of a model that cannot be disposed only forgets it, without waiting for it', async () => {
        const { service, load } = make({ dispose: undefined });
        const pending = deferred<Model>();
        load.mockImplementationOnce(() => pending.promise);
        service.getInstance();
        await service.reset();
        expect(service.hasModelLoaded()).toBe(false);
    });
});
