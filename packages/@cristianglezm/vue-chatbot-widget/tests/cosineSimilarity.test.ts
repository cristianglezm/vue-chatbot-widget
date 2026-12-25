import { describe, it, expect } from 'vitest';
import { cosineSimilarity } from '../src/services/similarity';

describe('cosineSimilarity', () => {
    it.each([
        ['parallel vectors', [1, 2, 3], [2, 4, 6], 1],
        ['the same vector', [0.5, -1, 2], [0.5, -1, 2], 1],
        ['opposite vectors', [1, 2, 3], [-1, -2, -3], -1],
        ['orthogonal vectors', [1, 0], [0, 1], 0],
        ['vectors at 45 degrees', [1, 0], [1, 1], Math.SQRT1_2],
    ])('%s', (_name, a, b, expected) => {
        expect(cosineSimilarity(a, b)).toBeCloseTo(expected, 10);
    });

    it('does not depend on the length of the vectors, only on the angle', () => {
        expect(cosineSimilarity([3, 4], [30, 40])).toBeCloseTo(1, 10);
        expect(cosineSimilarity([3, 4], [0.003, 0.004])).toBeCloseTo(1, 10);
    });

    it('is the same whichever vector is first', () => {
        const a = [0.2, 0.9, -0.4];
        const b = [-0.7, 0.1, 0.8];
        expect(cosineSimilarity(a, b)).toBe(cosineSimilarity(b, a));
    });

    it('is 0 when either vector is zero, or both, or there are no numbers: nothing is similar to nothing', () => {
        expect(cosineSimilarity([0, 0, 0], [1, 2, 3])).toBe(0);
        expect(cosineSimilarity([1, 2, 3], [0, 0, 0])).toBe(0);
        expect(cosineSimilarity([0, 0], [0, 0])).toBe(0);
        expect(cosineSimilarity([], [])).toBe(0);
    });

    it('takes what the embeddings are: typed arrays as well as arrays, mixed', () => {
        expect(cosineSimilarity(new Float32Array([1, 2, 3]), new Float32Array([2, 4, 6]))).toBeCloseTo(1, 6);
        expect(cosineSimilarity(new Float32Array([1, 0]), [0, 1])).toBe(0);
    });

    it('throws when the sizes differ (vectors of another embedding model are not comparable)', () => {
        expect(() => cosineSimilarity([1, 2, 3], [1, 2])).toThrow('vecA and vecB size should be equal.');
        expect(() => cosineSimilarity([], [1])).toThrow('size should be equal');
    });

    it('is not a number only if the numbers are not: it does not hide them', () => {
        expect(cosineSimilarity([Number.NaN, 1], [1, 1])).toBeNaN();
    });
});
