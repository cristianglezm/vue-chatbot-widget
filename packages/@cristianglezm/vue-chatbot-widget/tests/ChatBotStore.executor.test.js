// An executor that takes time: a promise, a second message when the work is over, and confirmations that report.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshStores } from './helpers/freshStores';
import { FakeWorker } from './helpers/FakeWorker';

const gate = () => {
    let open, fail;
    const promise = new Promise((resolve, reject) => { open = resolve; fail = reject; });
    return { promise, open, fail };
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

vi.mock('@huggingface/transformers', () => ({ RawAudio: class RawAudio{} }));

describe('an executor that takes time', () => {
    let store, errors, worker, done, confirms;

    beforeEach(async () => {
        const m = await freshStores();
        store = m.useChatBotStore();
        store.isLocal = false;
        errors = m.useErrorStore();
        worker = new FakeWorker();
        store.registerWorker(() => worker);
        store.wm.ensureWorker('chatbot');
        done = vi.fn();
        confirms = [];
        localStorage.clear();
        store.channel.on('ChatBotWidget#done', done);
        store.channel.on('ChatBotWidget#ConfirmModal', (c) => confirms.push(c));
    });

    const answer = (text = 'call') => {
        worker.reply({ jobType: 'response', response: text });
        worker.reply({ jobType: 'done' });
    };
    const shown = () => store.chatHistory.map((m) => [m.role, m.content]);

    it('a promise is waited for, and the turn is done only after what it says', async () => {
        const work = gate();
        store.executor = () => work.promise;
        answer();
        await flush();
        expect(shown()).toEqual([]);
        expect(done).not.toHaveBeenCalled();

        work.open({ textForUser: ['found it'], infoForUser: ['ran'], commandsToConfirm: [{ title: 't' }] });
        await flush();
        expect(shown()).toEqual([['assistant', 'found it'], ['info', 'ran']]);
        expect(confirms).toEqual([{ title: 't' }]);
        expect(done).toHaveBeenCalledOnce();
    });

    it('a result that is there is shown at once, and so is the end of the turn', () => {
        store.executor = () => ({ textForUser: ['now'] });
        answer();
        expect(shown()).toEqual([['assistant', 'now']]);
        expect(done).toHaveBeenCalledOnce();
    });

    it('`done` says a second message to the person only, and nothing waits for it', async () => {
        const long = gate();
        const longer = gate();
        store.executor = () => ({ infoForUser: ['started'], done: long.promise });
        answer();
        expect(done).toHaveBeenCalledOnce();

        long.open({ textForUser: ['half way'], done: longer.promise });
        await flush();
        longer.open({ infoForUser: ['finished'] });
        await flush();
        expect(shown()).toEqual([['info', 'started'], ['info', 'half way'], ['info', 'finished']]);
        expect(store.__filterInfo()).toEqual([]);
    });

    it('a confirmation says what its work came to', async () => {
        const work = gate();
        const onConfirm = vi.fn(() => work.promise);
        store.executor = () => ({ commandsToConfirm: [{ title: 'delete?', onConfirm }] });
        answer();
        expect(onConfirm).not.toHaveBeenCalled();
        expect(confirms[0].title).toBe('delete?');

        confirms[0].onConfirm();
        expect(onConfirm).toHaveBeenCalledOnce();
        work.open({ textForUser: ['deleted'] });
        await flush();
        expect(shown()).toEqual([['info', 'deleted']]);
    });

    it.each([['nothing', undefined], ['a number', 3], ['a promise of nothing', Promise.resolve()]])('a confirmation that returns %s says nothing', async (_what, value) => {
        store.executor = () => ({ commandsToConfirm: [{ onConfirm: () => value }] });
        answer();
        confirms[0].onConfirm();
        await flush();
        expect(shown()).toEqual([]);
        expect(errors.getErrors).toEqual([]);
    });

    it.each([
        ['it throws', () => { throw new Error('boom'); }],
        ['its promise fails', () => Promise.reject(new Error('boom'))],
        ['its second message fails', () => ({ done: Promise.reject(new Error('boom')) })],
        ['a confirmation throws', () => ({ commandsToConfirm: [{ onConfirm: () => { throw new Error('boom'); } }] })],
    ])('says so when %s, and the turn still ends', async (_when, executor) => {
        store.executor = executor;
        answer();
        await flush();
        expect(() => confirms[0]?.onConfirm()).not.toThrow();
        await flush();
        expect(errors.getErrors).toEqual(['The command could not be run: boom']);
        expect(done).toHaveBeenCalledOnce();
    });

    it('what arrives after the chat was cleared is dropped, but the turn ends', async () => {
        const work = gate();
        const later = gate();
        store.executor = () => work.promise;
        answer();
        await store.clearMessages();
        work.open({ textForUser: ['old'], infoForUser: ['old'], commandsToConfirm: [{}], done: later.promise });
        later.open({ textForUser: ['older'] });
        await flush();
        expect(shown()).toEqual([]);
        expect(confirms).toEqual([]);
        expect(done).toHaveBeenCalledOnce();
    });

    it('a confirmation of a chat that was cleared still does its work, and says nothing', async () => {
        const onConfirm = vi.fn(() => ({ textForUser: ['deleted'] }));
        store.executor = () => ({ commandsToConfirm: [{ onConfirm }] });
        answer();
        await store.clearMessages();
        confirms[0].onConfirm();
        await flush();
        expect(onConfirm).toHaveBeenCalledOnce();
        expect(shown()).toEqual([]);
    });
});

describe('an executor that has something to tell the model', () => {
    let store, worker, done, rounds;
    const tools = [{ name: 'select', description: 'd' }];

    beforeEach(async () => {
        localStorage.clear();
        const m = await freshStores();
        store = m.useChatBotStore();
        worker = new FakeWorker();
        store.registerWorker(() => worker);
        store.wm.ensureWorker('chatbot');
        done = vi.fn();
        rounds = vi.fn();
        store.channel.on('ChatBotWidget#done', done);
        store.channel.on('ChatBotWidget#round', rounds);
        store.isLocal = false;
        await store.addMessage('user', 'breed them');
    });

    const reply = (text) => {
        worker.reply({ jobType: 'response', response: text });
        worker.reply({ jobType: 'done' });
    };
    const asked = () => worker.posted.filter((job) => /streaming|chat/i.test(job.jobType));
    const messages = (job) => job.messages.map((m) => [m.role, m.content]);
    const shown = () => store.chatHistory.map((m) => [m.role, m.content]);
    const observe = (answers) => (call) => answers[call] ?? { textForUser: [call] };

    it.each([
        ['requestStreamingChat', 'rStreaming'], ['requestChat', 'rChat'], ['requestRegenerate', 'rStreaming'],
    ])('%s: it is asked again with the call and what came of it, until it just answers', async (request, jobType) => {
        store.executor = observe({ first: { observation: 'select: ok' }, second: { observation: 'breed: ok', infoForUser: ['bred'] } });
        const options = { chat_template: 't', tools, documents: ['d'] };
        if(request === 'requestRegenerate'){
            await store[request](store.chatHistory[0].id + 1, options);
        }else{
            await store[request](options);
        }

        reply('first');
        expect(done).not.toHaveBeenCalled();
        expect(rounds).toHaveBeenCalledOnce();
        expect(asked()).toHaveLength(2);
        expect(asked()[1]).toMatchObject({ jobType, ...options });
        expect(messages(asked()[1])).toEqual([['user', 'breed them'], ['assistant', 'first'], ['user', '<tool_response>\nselect: ok\n</tool_response>']]);

        reply('second');
        // only the last round is told: a small model repeats what it sees
        expect(messages(asked()[2])).toEqual([['user', 'breed them'], ['assistant', 'second'], ['user', '<tool_response>\nbreed: ok\n</tool_response>']]);
        reply('done, you have a child');

        expect(asked()).toHaveLength(3);
        expect(done).toHaveBeenCalledOnce();
        expect(shown()).toEqual([['user', 'breed them'], ['info', 'bred'], ['assistant', 'done, you have a child']]);
    });

    it('waits for a promise before asking again', async () => {
        const work = gate();
        store.executor = (call) => (call === 'first' ? work.promise : {});
        await store.requestStreamingChat({ tools });
        reply('first');
        await flush();
        expect(asked()).toHaveLength(1);
        work.open({ observation: 'ok' });
        await flush();
        expect(asked()).toHaveLength(2);
        expect(done).not.toHaveBeenCalled();
    });

    it('stops when the model asks for something that it already did', async () => {
        store.executor = (call) => ({ observation: `${call}: error` });
        await store.requestStreamingChat({ tools });
        reply('a');
        reply('b');
        reply('a');
        expect(asked()).toHaveLength(3);
        expect(done).toHaveBeenCalledOnce();
        expect(shown().at(-1)).toEqual(['info', expect.stringContaining('same')]);
    });

    it.each([[10, 10], [2, 2], [0, 0]])('with a limit of %i asks again %i times', async (limit, again) => {
        store.maxToolRounds = limit;
        store.executor = (call) => ({ observation: `${call}: ok` });
        await store.requestStreamingChat({ tools });
        for(let i = 0; i <= again; i++){
            reply(`call ${i}`);
        }
        expect(asked()).toHaveLength(again + 1);
        expect(done).toHaveBeenCalledOnce();
        expect(shown().filter(([role]) => role === 'info')).toEqual(limit ? [['info', `Stopped after ${limit} tool steps.`]] : []);

        // the next message starts counting again
        await store.requestStreamingChat({ tools });
        reply('call 0');
        expect(asked()).toHaveLength(again + (limit ? 3 : 2));
    });

    it('leaves it to the person when something has to be confirmed', async () => {
        store.executor = () => ({ observation: 'waiting', commandsToConfirm: [{ title: 'delete?' }] });
        await store.requestStreamingChat({ tools });
        reply('delete');
        expect(asked()).toHaveLength(1);
        expect(done).toHaveBeenCalledOnce();
    });

    it.each([
        ['cleared', () => store.clearMessages()],
        ['answered with an error', () => worker.reply({ jobType: 'error', error: 'bad' })],
    ])('asks no more once the chat is %s', async (_what, happen) => {
        const work = gate();
        store.executor = () => work.promise;
        await store.requestStreamingChat({ tools });
        reply('first');
        await happen();
        work.open({ observation: 'ok' });
        await flush();
        expect(asked()).toHaveLength(1);
    });

    it('does not take an observation from what is told later', async () => {
        store.executor = () => ({ done: Promise.resolve({ observation: 'late' }) });
        await store.requestStreamingChat({ tools });
        reply('long');
        await flush();
        expect(asked()).toHaveLength(1);
    });
});

describe('the steps of the tools, and stopping them', () => {
    let store, worker, done;

    beforeEach(async () => {
        localStorage.clear();
        const m = await freshStores();
        store = m.useChatBotStore();
        worker = new FakeWorker();
        store.registerWorker(() => worker);
        store.wm.ensureWorker('chatbot');
        done = vi.fn();
        store.channel.on('ChatBotWidget#done', done);
        store.isLocal = false;
        store.executor = vi.fn((call) => (call.startsWith('call') ? { observation: `${call}: ok` } : { textForUser: [call] }));
        await store.addMessage('user', 'go');
        await store.requestStreamingChat({});
    });

    const reply = (text) => {
        worker.reply({ jobType: 'response', response: text });
        worker.reply({ jobType: 'done' });
    };
    const asked = () => worker.posted.filter((job) => job.jobType === 'rStreaming');
    const shown = () => store.chatHistory.map((m) => [m.role, m.content]);

    it('says which round it is, and none when the turn is over', () => {
        expect(store.toolStep).toBe(0);
        reply('call 1');
        expect(store.toolStep).toBe(1);
        reply('call 2');
        expect(store.toolStep).toBe(2);
        reply('there');
        expect(store.toolStep).toBe(0);
    });

    it('stopped while the model answers: no tool of that answer is run, and nothing more is asked', () => {
        reply('call 1');
        store.stopTools();
        expect(worker.posted.at(-1)).toEqual({ jobType: 'abort' });
        expect(store.toolStep).toBe(0);
        expect(done).not.toHaveBeenCalled();
        reply('call 2');
        expect(store.executor).toHaveBeenCalledOnce();
        expect(asked()).toHaveLength(2);
        expect(done).toHaveBeenCalledOnce();
        expect(shown()).toEqual([['user', 'go'], ['info', 'Stopped.']]);
    });

    it('stopped while a tool runs: what it did is told, and nothing more is asked', async () => {
        reply('call 1');
        const work = gate();
        store.executor = () => work.promise;
        reply('call 2');
        store.stopTools();
        work.open({ infoForUser: ['bred'], observation: 'ok' });
        await flush();
        expect(asked()).toHaveLength(2);
        expect(done).toHaveBeenCalledOnce();
        expect(shown()).toEqual([['user', 'go'], ['info', 'Stopped.'], ['info', 'bred']]);
    });

    it('stopped before the worker is done with a round: the next is not sent', () => {
        worker.reply({ jobType: 'response', response: 'call 1' });
        store.stopTools();
        worker.reply({ jobType: 'done' });
        expect(asked()).toHaveLength(1);
        expect(done).toHaveBeenCalledOnce();
    });

    it('the next message is answered as usual', async () => {
        reply('call 1');
        store.stopTools();
        reply('call 2');
        await store.requestStreamingChat({});
        reply('hello');
        expect(shown().at(-1)).toEqual(['assistant', 'hello']);
    });

    it.each([
        ['there is no turn of tools', () => {}],
        ['the turn is over', () => { reply('call 1'); reply('there'); }],
    ])('stopping does nothing when %s', (_when, happen) => {
        happen();
        const before = shown();
        store.stopTools();
        expect(shown()).toEqual(before);
    });

    it.each([
        ['cleared', () => store.clearMessages()],
        ['answered with an error', () => worker.reply({ jobType: 'error', error: 'bad' })],
    ])('shows no step once the chat is %s', async (_what, happen) => {
        reply('call 1');
        await happen();
        expect(store.toolStep).toBe(0);
    });
});

describe('a tool loop that waits for a confirmation', () => {
    let store, worker, done, resumed, confirms, came;

    beforeEach(async () => {
        localStorage.clear();
        const m = await freshStores();
        store = m.useChatBotStore();
        worker = new FakeWorker();
        store.registerWorker(() => worker);
        store.wm.ensureWorker('chatbot');
        done = vi.fn();
        resumed = vi.fn();
        confirms = [];
        came = { observation: 'deleted' };
        store.channel.on('ChatBotWidget#done', done);
        store.channel.on('ChatBotWidget#resume', resumed);
        store.channel.on('ChatBotWidget#ConfirmModal', (c) => confirms.push(c));
        store.isLocal = false;
        store.executor = (call) => (call.startsWith('delete') ? { commandsToConfirm: [{ title: call, onConfirm: () => came }] } : { textForUser: [call] });
        await store.addMessage('user', 'clean up');
        await store.requestStreamingChat({});
    });

    const reply = (text) => {
        worker.reply({ jobType: 'response', response: text });
        worker.reply({ jobType: 'done' });
    };
    const asked = () => worker.posted.filter((job) => job.jobType === 'rStreaming');
    const last = () => asked().at(-1).messages.slice(-2).map((m) => m.content);

    it('goes on after a yes, with what came of it', () => {
        reply('delete 1');
        expect(done).toHaveBeenCalledOnce();
        confirms[0].onConfirm();
        expect(resumed).toHaveBeenCalledOnce();
        expect(store.toolStep).toBe(1);
        expect(last()).toEqual(['delete 1', '<tool_response>\ndeleted\n</tool_response>']);
        reply('all clean');
        expect(done).toHaveBeenCalledTimes(2);
        expect(store.chatHistory.at(-1).content).toBe('all clean');
        expect(store.toolStep).toBe(0);
    });

    it('waits for the promise of the command', async () => {
        const work = gate();
        came = work.promise;
        reply('delete 1');
        confirms[0].onConfirm();
        expect(asked()).toHaveLength(1);
        work.open({ observation: 'ok' });
        await flush();
        expect(asked()).toHaveLength(2);
        expect(resumed).toHaveBeenCalledOnce();
    });

    it('a yes before the worker is done with the round is sent when it is', () => {
        worker.reply({ jobType: 'response', response: 'delete 1' });
        confirms[0].onConfirm();
        expect(asked()).toHaveLength(1);
        worker.reply({ jobType: 'done' });
        expect(asked()).toHaveLength(2);
        expect(done).not.toHaveBeenCalled();
    });

    it('keeps counting the steps and the calls across confirmations', () => {
        reply('delete 1');
        confirms[0].onConfirm();
        reply('delete 2');
        confirms[1].onConfirm();
        expect(store.toolStep).toBe(2);
        reply('delete 1');
        confirms[2].onConfirm();
        expect(asked()).toHaveLength(3);
        expect(store.chatHistory.at(-1).content).toContain('same thing');
        expect(resumed).toHaveBeenCalledTimes(2);
    });

    it('does not go on when the command has nothing to say to the model', () => {
        came = { infoForUser: ['deleted'] };
        reply('delete 1');
        confirms[0].onConfirm();
        expect(asked()).toHaveLength(1);
        expect(resumed).not.toHaveBeenCalled();
    });

    it('does not go on with more than one thing to confirm', () => {
        store.executor = () => ({ commandsToConfirm: [{ onConfirm: () => came }, { onConfirm: () => came }] });
        reply('delete both');
        confirms[0].onConfirm();
        confirms[1].onConfirm();
        expect(asked()).toHaveLength(1);
    });

    it('goes on once, however many times yes is said', () => {
        reply('delete 1');
        confirms[0].onConfirm();
        confirms[0].onConfirm();
        expect(asked()).toHaveLength(2);
        expect(store.chatHistory.map((m) => m.role)).toEqual(['user']);
    });

    it.each([
        ['another message was written', () => store.addMessage('user', 'never mind')],
        ['the chat was cleared', () => store.clearMessages()],
        ['the model failed', () => worker.reply({ jobType: 'error', error: 'bad' })],
    ])('does not go on once %s', async (_what, happen) => {
        reply('delete 1');
        await happen();
        confirms[0].onConfirm();
        expect(asked()).toHaveLength(1);
        expect(resumed).not.toHaveBeenCalled();
    });
});
