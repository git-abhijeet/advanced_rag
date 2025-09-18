/**
 * @typedef {Object} EmbeddingProvider
 * @property {(texts: string[]) => Promise<number[][]>} embedTexts - Embed an array of texts, returns array of vectors.
 * @property {() => string} model - Returns the model name.
 */
