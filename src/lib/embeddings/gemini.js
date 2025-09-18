import { GoogleGenerativeAI } from '@google/generative-ai';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY) {
    console.warn('GEMINI_API_KEY not set; Gemini embeddings will fail at runtime');
}

const client = new GoogleGenerativeAI(GEMINI_API_KEY || '');

/**
 * embed(input)
 * - if input is a string, returns embedding array or null
 * - if input is an array of strings, returns array of embeddings (or null entries)
 */
export async function embed(input) {
    const model = client.getGenerativeModel({ model: 'gemini-embedding-001' });

    if (Array.isArray(input)) {
        const out = [];
        for (const t of input) {
            if (!t || !String(t).trim()) {
                out.push(null);
                continue;
            }
            const r = await model.embedContent({ content: { parts: [{ text: t }] } });
            out.push(r.embedding?.values || null);
        }
        return out;
    }

    const text = input && String(input).trim();
    if (!text) return null;
    const res = await model.embedContent({ content: { parts: [{ text }] } });
    return res.embedding?.values || null;
}
