/**
 * Which player has an audio element. The players of the messages share the one element of the widget, so two of them could show
 * themselves as playing the same sound: the one that wants to play takes the element and the one that had it stops, before the
 * new audio is started. An element of another widget is another place, so its players are not touched.
 */
const holders = new WeakMap<HTMLAudioElement, () => void>();

/** Takes the element: the player that had it is stopped. A player that takes what it already has stops nobody. */
export const takeAudio = (element: HTMLAudioElement, stop: () => void): void => {
    const holder = holders.get(element);
    if(holder && holder !== stop){
        holder();
    }
    holders.set(element, stop);
};

/** Gives the element up, if it is still the one that has it (a player that is taken away does not leave a stop behind). */
export const leaveAudio = (element: HTMLAudioElement | null | undefined, stop: () => void): void => {
    if(element && holders.get(element) === stop){
        holders.delete(element);
    }
};
