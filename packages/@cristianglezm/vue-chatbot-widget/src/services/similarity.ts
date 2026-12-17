/** Anything with numbers in it and a length: an array, a typed array. */
export type VectorEmbedding = ArrayLike<number>;

/**
 * How alike two vectors point, from -1 (opposite) to 1 (the same way), whatever their length: 1 for the same text embedded twice,
 * about 0 for texts that have nothing to do with each other. A vector of zeros is like nothing, so 0.
 *
 * Vectors of another size are not in the same space and are not compared: it throws, because a wrong number would be believed.
 */
export const cosineSimilarity = (vecA: VectorEmbedding, vecB: VectorEmbedding): number => {
    if (vecA.length !== vecB.length) {
        throw new Error("vecA and vecB size should be equal.");
    }
    let dotProduct = 0;
    let magnitudeA = 0;
    let magnitudeB = 0;
    for(let i = 0; i < vecA.length; ++i){
        dotProduct += vecA[i] * vecB[i];
        magnitudeA += vecA[i] * vecA[i];
        magnitudeB += vecB[i] * vecB[i];
    }
    magnitudeA = Math.sqrt(magnitudeA);
    magnitudeB = Math.sqrt(magnitudeB);
    if(magnitudeA === 0 || magnitudeB === 0){
        return 0;
    }
    return dotProduct / (magnitudeA * magnitudeB);
};
