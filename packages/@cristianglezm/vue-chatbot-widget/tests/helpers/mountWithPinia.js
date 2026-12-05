import { getActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';

/**
 * `mount` for a component that uses a store in its setup: the pinia that the test made active is installed on the app, as it is
 * in a page. Without it Vue cannot find it with `inject` and warns for every instance, although the store itself works.
 */
export const mountWithPinia = (component, options = {}) => mount(component, {
    ...options,
    global: { ...options.global, plugins: [getActivePinia(), ...(options.global?.plugins ?? [])] },
});
