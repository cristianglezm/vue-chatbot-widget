import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import FieldRow from '../src/components/ui/FieldRow.vue';
import NumberField from '../src/components/ui/NumberField.vue';
import TextField from '../src/components/ui/TextField.vue';
import SelectField from '../src/components/ui/SelectField.vue';

const stubs = { ToolTip: { props: ['info'], template: '<span class="tip">{{ info }}</span>' } };

describe('FieldRow', () => {
    it('has the tooltip, the label for the control, and the control', () => {
        const wrapper = mount(FieldRow, { props: { label: 'Limit: ', tooltip: 'how many', inputId: 'x' }, slots: { default: '<input id="x">' }, global: { stubs } });
        expect(wrapper.find('.tip').text()).toBe('how many');
        expect(wrapper.find('label').attributes('for')).toBe('x');
        expect(wrapper.find('label').text()).toBe('Limit:');
        expect(wrapper.find('input#x').exists()).toBe(true);
    });
    it('has no tooltip when it has none to say', () => {
        const wrapper = mount(FieldRow, { props: { label: 'a' }, global: { stubs } });
        expect(wrapper.find('.tip').exists()).toBe(false);
    });
});

describe('NumberField', () => {
    const make = (props = {}, model = 5) => mount(NumberField, {
        props: { label: 'n: ', inputId: 'n', modelValue: model, 'onUpdate:modelValue': (v) => wrapper.setProps({ modelValue: v }), ...props },
        global: { stubs },
    });
    let wrapper;

    it('shows the value in a number input with the id, the test id, the title and the spinner bounds', () => {
        wrapper = make({ testid: 't', title: 'because', min: 1, max: 9, step: 2 });
        const input = wrapper.find('input');
        expect(input.attributes()).toMatchObject({ id: 'n', type: 'number', 'data-testid': 't', title: 'because', min: '1', max: '9', step: '2' });
        expect(input.element.value).toBe('5');
    });
    it('gives the value as a number while it is typed, and an empty string when it is emptied', async () => {
        wrapper = make();
        await wrapper.find('input').setValue('12');
        expect(wrapper.emitted('update:modelValue').at(-1)).toEqual([12]);
        await wrapper.find('input').setValue('');
        expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['']);
    });
    it('says `change` with the value that validate kept, when the field is left', async () => {
        wrapper = make({ validate: (v) => (v === '' ? 3 : Math.min(v, 10)) });
        await wrapper.find('input').setValue('50');
        expect(wrapper.emitted('change')).toEqual([[10]]);
        expect(wrapper.find('input').element.value).toBe('10');
        await wrapper.find('input').setValue('');
        expect(wrapper.emitted('change').at(-1)).toEqual([3]);
    });
    it('keeps the value as it is typed with no validate, and does not say change while typing', async () => {
        wrapper = make();
        const input = wrapper.find('input');
        input.element.value = '7';
        await input.trigger('input');
        expect(wrapper.emitted('change')).toBeUndefined();
        await input.trigger('change');
        expect(wrapper.emitted('change')).toEqual([[7]]);
    });
    it('can be disabled', () => {
        expect(make({ disabled: true }).find('input').element.disabled).toBe(true);
    });
});

describe('TextField', () => {
    let wrapper;
    const make = (props = {}) => mount(TextField, {
        props: { label: 't: ', inputId: 't', modelValue: 'a', 'onUpdate:modelValue': (v) => wrapper.setProps({ modelValue: v }), ...props },
        global: { stubs },
    });
    it('shows the text with the id, the placeholder, the title and the test id', () => {
        wrapper = make({ placeholder: 'none', title: 'why', testid: 'x' });
        expect(wrapper.find('input').attributes()).toMatchObject({ id: 't', type: 'text', placeholder: 'none', title: 'why', 'data-testid': 'x' });
        expect(wrapper.find('input').element.value).toBe('a');
    });
    it('updates the model as it is typed and says `change` only when it is left', async () => {
        wrapper = make();
        const input = wrapper.find('input');
        input.element.value = 'abc';
        await input.trigger('input');
        expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['abc']);
        expect(wrapper.emitted('change')).toBeUndefined();
        await input.trigger('change');
        expect(wrapper.emitted('change')).toEqual([['abc']]);
    });
    it('says the text that is in the field even when the parent has not rendered it yet', async () => {
        wrapper = make();
        const input = wrapper.find('input');
        input.element.value = 'fast';
        input.trigger('input');
        await input.trigger('change');
        expect(wrapper.emitted('change')).toEqual([['fast']]);
    });
    it('can be disabled', () => {
        expect(make({ disabled: true }).find('input').element.disabled).toBe(true);
    });
});

describe('SelectField', () => {
    let wrapper;
    const options = [{ value: 'a', label: 'The A' }, { value: 'b' }];
    const make = (props = {}) => mount(SelectField, {
        props: { label: 's: ', inputId: 's', options, modelValue: 'a', 'onUpdate:modelValue': (v) => wrapper.setProps({ modelValue: v }), ...props },
        global: { stubs },
    });
    it('has an option for each one, with its label, or its value when it has none, and the chosen one selected', () => {
        wrapper = make({ name: 'n', testid: 't', title: 'why' });
        const select = wrapper.find('select');
        expect(select.attributes()).toMatchObject({ id: 's', name: 'n', 'data-testid': 't', title: 'why' });
        expect(wrapper.findAll('option').map((o) => [o.element.value, o.text()])).toEqual([['a', 'The A'], ['b', 'b']]);
        expect(select.element.value).toBe('a');
    });
    it('updates the model and says `change` with the value that was chosen', async () => {
        wrapper = make();
        await wrapper.find('select').setValue('b');
        expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['b']);
        expect(wrapper.emitted('change')).toEqual([['b']]);
    });
    it('can be disabled, and the attributes of the host reach its row', () => {
        wrapper = make({ disabled: true, class: 'option-box', id: 'row' });
        expect(wrapper.find('select').element.disabled).toBe(true);
        expect(wrapper.find('#row.option-box.field-row').exists()).toBe(true);
    });
});

describe('the panels with selects', () => {
    const read = (name) => readFileSync(join(import.meta.dirname, '../src/components', name), 'utf8');
    it.each(['ChatBotModelOptions.vue', 'KokoroModelOptions.vue', 'TTSRemoteOptions.vue', 'LLMRemoteOptions.vue'])('%s has no select of its own', (name) => {
        expect(read(name)).not.toContain('<select');
        expect(read(name)).not.toContain('.styled-select');
    });
});

describe('the options of a remote LLM', () => {
    it('no longer write the rules of their own inputs', () => {
        const source = readFileSync(join(import.meta.dirname, '../src/components/LLMRemoteOptions.vue'), 'utf8');
        expect(source).not.toMatch(/input\[type=(text|number)\]/);
        expect(source).toContain('--cw-field-label-width: 8.3rem');
    });
});
