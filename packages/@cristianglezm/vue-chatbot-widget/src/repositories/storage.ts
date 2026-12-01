/**
 * Reads what the widget saved in the storage of the browser. What is saved can be anything: it was written by an older version that
 * had fewer fields, it can be corrupt, and in some browsers (a private window, a blocked storage) it cannot be read at all. None of
 * those may stop the widget from starting, so what cannot be used is the default.
 */

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

// `undefined` when there is nothing, it cannot be read, or it is not JSON
const read = (key: string): unknown => {
    try {
        const text = localStorage.getItem(key);
        return text === null ? undefined : JSON.parse(text);
    } catch {
        return undefined;
    }
};

/**
 * The options saved under `key` over the defaults: what was saved wins (also a 0, a false and an empty text), and a field that the
 * save does not have is the default. Fields that the defaults do not know are kept. Saved options that are not an object are the defaults.
 * The result is a new object, so the caller can edit it.
 */
export const loadOptions = <T extends object>(key: string, defaults: T): T => {
    const saved = read(key);
    return isPlainObject(saved) ? { ...defaults, ...saved } : defaults;
};

/** A flag saved under `key`; anything that is not a boolean is `fallback`. */
export const loadFlag = (key: string, fallback: boolean): boolean => {
    const saved = read(key);
    return typeof saved === 'boolean' ? saved : fallback;
};
