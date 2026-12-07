/** The one Gemini client, and the embedder for the help search. Server only. */
import 'server-only';
import { GoogleGenAI } from '@google/genai';
import { env } from '@/env';
import { EMBEDDING_MODEL, type Embedder } from './help-index';

let client: GoogleGenAI | null = null;
export const gemini = () =>
  (client ??= new GoogleGenAI({ apiKey: env.GEMINI_API_KEY, httpOptions: { timeout: 20_000 } }));

const DIMENSIONS = 768;

/** Gemini embeddings with the prefixes its docs give for question answering. */
export const geminiEmbedder: Embedder = {
  async documents(passages) {
    const response = await gemini().models.embedContent({
      model: EMBEDDING_MODEL,
      // One Content per passage: separate vectors, not one aggregated one.
      contents: passages.map((p) => ({ parts: [{ text: `title: ${p.title} | text: ${p.text}` }] })),
      config: { outputDimensionality: DIMENSIONS },
    });
    return (response.embeddings ?? []).map((e) => e.values ?? []);
  },
  async query(text) {
    const response = await gemini().models.embedContent({
      model: EMBEDDING_MODEL,
      contents: `task: question answering | query: ${text}`,
      config: { outputDimensionality: DIMENSIONS },
    });
    const values = response.embeddings?.[0]?.values;
    if (!values?.length) throw new Error('no embedding');
    return values;
  },
};
