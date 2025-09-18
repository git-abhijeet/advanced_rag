import { embed } from '@/lib/embeddings/gemini';
import { searchEmbeddings } from '@/lib/utils/db';

export async function POST(req) {
    try {
        const body = await req.json();
        const { message } = body || {};
        console.log("🚀 ~ POST ~ message:", message)
        if (!message) {
            return new Response(JSON.stringify({ error: 'No message provided' }), { status: 400 });
        }

        const embedding = await embed(message);
        console.log("🚀 ~ POST ~ embedding:", embedding)

        // Search Pinecone for similar vectors
        let matches = [];
        if (embedding && Array.isArray(embedding)) {
            try {
                matches = await searchEmbeddings(embedding, 8, 'default');
                console.log("🚀 ~ POST ~ matches:", matches)
            } catch (err) {
                console.error('Pinecone search error:', err);
            }
        }

        // Placeholder reply for now
        const reply = `Received: ${message}`;

        return new Response(JSON.stringify({ reply, embedding, matches }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        return new Response(JSON.stringify({ error: err.message || 'Server error' }), { status: 500 });
    }
}
