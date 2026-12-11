import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import CheckboxField from '../src/components/ui/CheckboxField.vue';
import RadioField from '../src/components/ui/RadioField.vue';
import DetailsPanel from '../src/components/ui/DetailsPanel.vue';

const stubs = { ToolTip: { props: ['info'], template: '<span class="tip">{{ info }}</span>' } };

describe('CheckboxField', () => {
    let wrapper;
    const make = (props = {}) => mount(CheckboxField, {
        props: { label: 'Speech: ', inputId: 'speech', tooltip: 'talks', modelValue: false, 'onUpdate:modelValue': (v) => wrapper.setProps({ modelValue: v }), ...props },
        global: { stubs },
    });

    it('has the tooltip, the label for the box, and the box showing the model', () => {
        wrapper = make({ modelValue: true, testid: 't' });
        expect(wrapper.find('.tip').text()).toBe('talks');
        expect(wrapper.find('label').attributes('for')).toBe('speech');
        const box = wrapper.find('input');
        expect(box.attributes()).toMatchObject({ id: 'speech', type: 'checkbox', 'data-testid': 't' });
        expect(box.element.checked).toBe(true);
    });
    it('sets the model first and then says `change` with the new value', async () => {
        const order = [];
        wrapper = make({ 'onUpdate:modelValue': (v) => order.push(['model', v]), onChange: (v) => order.push(['change', v]) });
        await wrapper.find('input').setValue(true);
        expect(order).toEqual([['model', true], ['change', true]]);
    });
    it('goes back to what its owner has when the owner does not take the value', async () => {
        wrapper = make({ 'onUpdate:modelValue': () => {} });
        const box = wrapper.find('input');
        await box.setValue(true);
        expect(box.element.checked).toBe(false);
    });
    it('can be disabled', () => {
        expect(make({ disabled: true }).find('input').element.disabled).toBe(true);
    });
});

describe('RadioField', () => {
    let wrapper;
    const group = (model = 'CPU') => mount({
        components: { RadioField },
        data: () => ({ device: model, said: [] }),
        template: `<div>
          <RadioField v-model="device" input-id="cpu" name="d" value="CPU" label="CPU" @change="said.push($event)" />
          <RadioField v-model="device" input-id="gpu" name="d" value="GPU" label="GPU" :disabled="off" @change="said.push($event)" />
        </div>`,
        props: { off: Boolean },
    });

    it('checks the one whose value is the model, with its text after the box', () => {
        wrapper = group('GPU');
        expect(wrapper.find('#cpu').element.checked).toBe(false);
        expect(wrapper.find('#gpu').element.checked).toBe(true);
        expect(wrapper.find('label[for="gpu"]').text()).toBe('GPU');
        expect(wrapper.findAll('input').every((i) => i.attributes('name') === 'd' && i.attributes('type') === 'radio')).toBe(true);
    });
    it('gives the model and `change` the value of the one that was chosen', async () => {
        wrapper = group('CPU');
        await wrapper.find('#gpu').setValue();
        expect(wrapper.vm.device).toBe('GPU');
        expect(wrapper.vm.said).toEqual(['GPU']);
    });
    it('cannot be chosen when it is disabled', async () => {
        wrapper = group('CPU');
        expect(wrapper.find('#gpu').element.disabled).toBe(false);
        await wrapper.setProps({ off: true });
        expect(wrapper.find('#gpu').element.disabled).toBe(true);
    });
});

describe('DetailsPanel', () => {
    it('is a details with the text of its bubble, and what it holds', () => {
        const wrapper = mount(DetailsPanel, { props: { summary: 'Advanced Options' }, slots: { default: '<p class="in">x</p>' } });
        expect(wrapper.element.tagName).toBe('DETAILS');
        expect(wrapper.find('summary.bubble-btn').text()).toBe('Advanced Options');
        expect(wrapper.find('.in').exists()).toBe(true);
        expect(wrapper.element.open).toBe(false);
    });
    it('can start open, and its attributes are the element\'s', () => {
        const wrapper = mount(DetailsPanel, { props: { summary: 's', open: true }, attrs: { id: 'adv' } });
        expect(wrapper.element.open).toBe(true);
        expect(wrapper.attributes('id')).toBe('adv');
    });
});

describe('the panels that use them', () => {
    const read = (name) => readFileSync(join(import.meta.dirname, '../src/components', name), 'utf8');
    it.each(['ChatBotWidget.vue', 'LLMRemoteOptions.vue', 'TTSRemoteOptions.vue'])('%s has no details or bubble button of its own', (name) => {
        expect(read(name)).not.toContain('<details');
        expect(read(name)).not.toContain('.bubble-btn');
    });
    it.each(['ChatBotModelOptions.vue', 'KokoroModelOptions.vue'])('%s has no radio of its own', (name) => {
        expect(read(name)).not.toContain('type="radio"');
        expect(read(name)).not.toContain('input[type=radio]');
    });
    it('the widget has no checkbox of its own', () => {
        expect(read('ChatBotWidget.vue')).not.toContain('type="checkbox"');
    });
});
