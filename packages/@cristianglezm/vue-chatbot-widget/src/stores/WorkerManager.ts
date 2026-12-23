import type { WorkerFactory } from '../plugin';

/** What a worker manager needs of the event emitter (mitt): it emits what the workers say, and is listened to by name. */
export interface Channel {
    emit(type: string, event?: unknown): void;
    on(type: string, handler: (event: any) => void): void;
    off(type: string, handler?: (event: any) => void): void;
}

export default class WorkerManager{
    workers: Map<string, Worker>;
    factories: Map<string, WorkerFactory>;
    channel: Channel;
    /**
     * @brief Constructs a WorkerManager instance.
     * @param channel Emitter(mitt) The event emitter used for managing worker events.
     */
    constructor(channel: Channel){
        this.workers = new Map();
        this.factories = new Map();
        this.channel = channel;
    }
    /**
     * @brief Registers how to build a worker. The worker is created lazily, on the first request sent to it.
     * @param name {String} The unique name used to identify the worker.
     * @param factory {Function} Function that returns a new Worker, ie: () => new MyWorker()
     */
    registerFactory(name: string, factory: WorkerFactory): void{
        if(typeof factory !== 'function'){
            throw new TypeError(`The factory of worker "${name}" must be a function that returns a Worker, ie: () => new MyWorker()`);
        }
        this.factories.set(name, factory);
    }
    /** whether a request to this worker has where to go */
    canRun(name: string): boolean{
        return this.workers.has(name) || this.factories.has(name);
    }
    /**
     * @brief Returns the worker, building it with its factory if it does not exist yet.
     * @param name {String} The name of the worker.
     * @returns {Worker|undefined} The worker, or undefined if it is not added and has no factory.
     */
    ensureWorker(name: string): Worker | undefined{
        if(!this.workers.has(name) && this.factories.has(name)){
            this.addWorker(name, (this.factories.get(name) as WorkerFactory)());
        }
        return this.workers.get(name);
    }
    /**
     * @brief Adds a worker to the manager and sets up message/error handlers.
     * @param name {String} The unique name used to identify the worker.
     * @param worker {Worker} The Web Worker instance to be managed.
     */
    addWorker(name: string, worker: Worker): void{
        this.workers.set(name, worker);
        worker.onmessage = (e: MessageEvent) => {
            const data = e.data;
            this.channel.emit(name + '#onmessage', data);
        };
        worker.onerror = (e: ErrorEvent) => {
            const data = e.message + " at " + e.filename + " at line "+ e.lineno;
            this.channel.emit(name + '#onerror', data);
        }
    }
    /**
     * @brief it checks if worker with given name is added.
     * @param {String} name The name of the worker to check if added.
     * @returns {Boolean} boolean indicating if the worker exists or not.
     */
    has(name: string): boolean{
        return this.workers.has(name);
    }
    /**
     * @brief Removes a worker from the manager and cleans up event listeners.
     * @param name {String} The name of the worker to remove.
     */
    deleteWorker(name: string): void{
        if(!this.has(name)){
            return;
        }
        this.channel.off(name + '#onerror');
        this.channel.off(name + '#onmessage');
        (this.workers.get(name) as Worker).terminate();
        this.workers.delete(name);
    }
    /**
     * @brief Ends a worker and forgets it, keeping the listeners of its channel: the next request builds it again with its factory.
     *        For a worker that cannot go on (a wasm runtime that aborted), `deleteWorker` would take the listeners of the store away.
     * @param name {String} The name of the worker to restart.
     */
    restartWorker(name: string): void{
        const worker = this.workers.get(name);
        if(!worker){
            return;
        }
        worker.terminate();
        this.workers.delete(name);
    }
    /**
     * @brief Sends a request with data to a specific worker.
     * @param name {String} The name of the worker to send the request to.
     * @param data {Object} The data object to send to the worker.
     */
    sendRequest(name: string, data: unknown): void{
        const worker = this.ensureWorker(name);
        if(worker){
            worker.postMessage(data);
        }else{
            const message = `Worker "${name}" is not available, pass it in the plugin options: { workers: { ${name}: () => new MyWorker() } }`;
            console.error(message);
            this.channel.emit(name + '#onerror', message);
        }
    }
    /**
     * @brief Registers an error callback for a specific worker.
     * @param name {String} The name of the worker to listen for errors from.
     * @param callback {Function} The function to call when an error occurs.
     */
    onError(name: string, callback: (error: string) => void): void{
        this.channel.on(name + '#onerror', callback);
    }
    /**
     * @brief Registers a response callback for a specific worker.
     * @param name {String} The name of the worker to listen for responses from.
     * @param callback {Function} The function to call when a response is received.
     */
    onResponse(name: string, callback: (data: any) => void): void{
        this.channel.on(name + '#onmessage', callback);
    }
};
