import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '../src');
const walk = (dir) => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
});
const palette = readFileSync(join(SRC, 'styles/palette.css'), 'utf8');
const components = walk(SRC).filter((f) => f.endsWith('.vue'));
const stylesOf = (file) => [...readFileSync(file, 'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

describe('the palette of the widget', () => {
    it('defines each colour once, with a value', () => {
        const names = [...palette.matchAll(/^\s*(--cw-[\w-]+):\s*([^;]+);/gm)].map((m) => m[1]);
        expect(names.length).toBeGreaterThan(5);
        expect(new Set(names).size).toBe(names.length);
    });

    it('has every colour that a component asks for', () => {
        const defined = new Set([...palette.matchAll(/(--cw-[\w-]+):/g)].map((m) => m[1]));
        const used = new Set(components.flatMap((f) => [...stylesOf(f).matchAll(/var\((--cw-[\w-]+)\)/g)].map((m) => m[1])));
        expect(used.size).toBeGreaterThan(5);
        expect([...used].filter((name) => !defined.has(name))).toEqual([]);
    });

    it('is the only place where these colours are written out', () => {
        const literal = /(?<![\w.#-])(lightgreen|green|black|white|whitesmoke|red)(?![\w-])|rgb\(37, 39, 41\)|rgb\(47, 38, 37\)|rgb\(47, ?50, ?52\)/;
        const offenders = components.filter((f) => literal.test(stylesOf(f).replace(/var\(--cw-[\w-]+(?:,[^)]*)?\)/g, '')));
        expect(offenders.map((f) => f.replace(SRC, ''))).toEqual([]);
    });

    it('is loaded by the entry of the library', () => {
        expect(readFileSync(join(SRC, 'main.ts'), 'utf8')).toContain("./styles/palette.css");
    });
});
