import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// jsdom has no layout, so what decides where the rows of the options start is read from the styles.
const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const rule = (source, selector) => {
    const start = source.indexOf(`${selector}{`) >= 0 ? source.indexOf(`${selector}{`) : source.indexOf(`${selector} {`);
    if(start < 0){
        return null;
    }
    return source.slice(start, source.indexOf('}', start));
};

describe('the options dialog', () => {
    // ModalDialog centres its content (a question, a progress bar). A row of the options that has a control as wide as its own text
    // (a select) is then centred as a whole, so the tooltip, the label and the control of each row start somewhere else
    // and the rows do not line up; the rows with a control that fills the row do not notice.
    it('is left aligned: the centring of the dialog does not reach the rows of the options', () => {
        expect(read('../src/components/ui/ModalDialog.vue')).toMatch(/text-align:\s*center/);
        const widget = read('../src/components/ChatBotWidget.vue');
        expect(rule(widget, '.widget-options')).toMatch(/text-align:\s*start/);
    });
});
