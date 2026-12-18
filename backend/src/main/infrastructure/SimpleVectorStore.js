export function cosineSimilarity(a, b) {
  if (!a.length || a.length !== b.length) throw new Error('Embedding dimensions must match');
  const dot = a.reduce((sum, value, i) => sum + value * b[i], 0);
  const norm = Math.hypot(...a) * Math.hypot(...b);
  if (!norm) throw new Error('Embedding vectors must have non-zero norm');
  return dot / norm;
}

export class SimpleVectorStore {
  constructor(embeddingModel) {
    this.embeddingModel = embeddingModel;
    this.documents = [];
  }

  async add(documents) {
    if (!documents.length) throw new Error('No policy documents to embed');
    // Include document source metadata in the embedded input so file topic anchors similarity search.
    const inputs = documents.map(({ text, metadata }) =>
      metadata?.source ? `source: ${metadata.source}\n\n${text}` : text);
    const vectors = await this.embeddingModel.embed(inputs);
    this.documents = documents.map((document, i) => ({ ...document, embedding: vectors[i] }));
  }

  async similaritySearch(query, topK = 1) {
    const [embedding] = await this.embeddingModel.embed([query]);
    return this.documents
      .map(document => ({ document, score: cosineSimilarity(embedding, document.embedding) }))
      .filter(item => item.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map(item => item.document);
  }
}
