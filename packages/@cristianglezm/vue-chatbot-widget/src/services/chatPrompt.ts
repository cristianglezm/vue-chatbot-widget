import { Template } from '@huggingface/jinja';

/** A message as the template and the models take it. */
export interface PromptMessage { role: string; content: string }

/**
 * The template is used when there is one and something to put in it: tools, documents or both.
 * What is missing is given to the template as an empty list (`?? []` where it is rendered): templates loop over `tools` and
 * `documents`, null breaks them.
 */
export const usesTemplate = (chatTemplate: string | null | undefined, tools: unknown, documents: unknown): boolean =>
    Boolean(chatTemplate && (tools || documents));

/**
 * A rendered chat template (ChatML) as messages.
 * With the special tokens each turn starts with `<|im_start|>role`, without them the role is alone on its line.
 * The lines of a message are kept, a line that only starts with a role name is part of the message,
 * what comes before any role is a user message and the empty turns (the generation prompt) are dropped.
 */
export const formatToChatML = (rawInput: string): PromptMessage[] => {
    const isServerFormat = rawInput.includes('<|im_start|>');
    const roleOf = (line: string): string | null => {
        if(isServerFormat){
            return line.startsWith('<|im_start|>') ? line.replace('<|im_start|>', '').trim() : null;
        }
        const role = line.trim();
        return (role === 'system' || role === 'user' || role === 'assistant') ? role : null;
    };
    const formattedOutput: PromptMessage[] = [];
    let currentRole: string | null = null;
    let lines: string[] = [];
    const flush = () => {
        const content = lines.join('\n').replace('<|im_end|>', '').trim();
        if(content){
            formattedOutput.push({ role: currentRole || 'user', content });
        }
        lines = [];
    };
    rawInput.split('\n').forEach((line) => {
        const role = roleOf(line);
        if(role !== null){
            flush();
            currentRole = role;
        }else{
            lines.push(line.trimEnd());
        }
    });
    flush();
    return formattedOutput;
};

/**
 * The messages that go to a server: with a template and something to put in it, the template rendered here (a server does not
 * know the tools and documents of the widget) and read back as messages; otherwise the messages as they are.
 */
export const renderForServer = (
    messages: PromptMessage[], chatTemplate: string | null | undefined, tools: unknown, documents: unknown,
): PromptMessage[] => {
    if(!usesTemplate(chatTemplate, tools, documents)){
        return messages;
    }
    return formatToChatML(new Template(chatTemplate as string).render({
        messages,
        tools: tools ?? [],
        documents: documents ?? [],
        add_generation_prompt: true,
    }));
};
