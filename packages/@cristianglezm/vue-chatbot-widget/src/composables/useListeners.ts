// a handler gets whatever its event carries, which the channel does not know
type Handler = (payload: any) => void;

/** What a channel has to be: the `emitter` of the app is a mitt, the stores have one too. */
export interface Channel {
    on(event: string, handler: Handler): void;
    off(event: string, handler: Handler): void;
}

/**
 * What a component registers on channels and with timers, kept so that taking it away takes away only that.
 *
 * `off(event)` without the handler removes every listener of the event, the ones of the app and of other widgets too, and the
 * emitter is the app's. A timer that fires after the widget is gone would work on what is not there.
 */
export function useListeners() {
    const registered: Array<[Channel, string, Handler]> = [];
    const timers = new Set<ReturnType<typeof setTimeout>>();

    /** listens, and remembers the handler so that `dispose` takes away that one and nothing else */
    const listen = <E>(channel: Channel, event: string, handler: (payload: E) => void) => {
        const h: Handler = handler;
        channel.on(event, h);
        registered.push([channel, event, h]);
    };

    /** runs `fn` after `ms`, unless `dispose` comes first */
    const later = (fn: () => void, ms: number) => {
        const id = setTimeout(() => {
            timers.delete(id);
            fn();
        }, ms);
        timers.add(id);
    };

    /** takes away what was registered and cancels the timers that did not fire yet */
    const dispose = () => {
        registered.splice(0).forEach(([channel, event, handler]) => channel.off(event, handler));
        timers.forEach((id) => clearTimeout(id));
        timers.clear();
    };

    return { listen, later, dispose };
}
