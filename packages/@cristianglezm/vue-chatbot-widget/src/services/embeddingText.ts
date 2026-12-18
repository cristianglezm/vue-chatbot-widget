import type { WireTool } from '../protocol';

/** `selectSpecies`, `delete_all-flowers` and `goto` as the words that they are: what a model reads of a name is its pieces. */
export const words = (name: string): string => name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-\s]+/g, ' ')
    .trim()
    .toLowerCase();

/** What a tool is called in the collection: its name, which does not change when its description is improved. */
export const toolId = (tool: WireTool): string => tool.name ?? tool.description;

/**
 * What is embedded of a tool: its name, as words, and its description. The name says what it is for in a few words that the
 * description may not use (`selectSpecies` and "It goes to the Species tab and selects one"), and the description says when.
 * A tool with no name is its description.
 */
export const toolText = (tool: WireTool): string => {
    const name = tool.name ? words(tool.name) : '';
    return name ? `${name}: ${tool.description}` : tool.description;
};

/** What is embedded of a document that the application gave: its title, a question that it answers (the model asks for the page by it). */
export const documentText = (document: { title: string }): string => document.title;
