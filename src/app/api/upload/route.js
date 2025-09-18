import { NextResponse } from 'next/server';
import path from 'path';
import { promises as fs } from 'fs';
import crypto from 'crypto';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { info, error } from '@/lib/utils/logger.js';
import { createError } from '@/lib/utils/createError.js';

export const runtime = 'nodejs';

const MAX_UPLOAD_BYTES = 30 * 1024 * 1024; // 30 MB
const DATA_ROOT = process.env.DATA_ROOT || path.join(process.cwd(), 'data');
const ALLOWED_EXT = new Set(['.pdf', '.docx', '.md', '.csv', '.xlsx', '.txt']);
const PARSER_URL = process.env.PARSER_URL || 'http://parser:8000/parse';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'AIzaSyANHcyjIduhw1eqBChyNykrx3ChBHW0RSI';

// Gemini API client
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

function normalizeFilename(name) {
    const base = name.split(/[/\\]/).pop() || 'upload';
    return base.replace(/[^\w.\-]+/g, '_').slice(0, 200);
}

function jsonError(type, message, correlation_id, status, meta = {}) {
    return NextResponse.json(
        createError(type, message, { correlation_id, ...meta }),
        { status }
    );
}

async function embedChunksWithGemini(chunks) {
    console.log("🚀 ~ embedChunksWithGemini ~ embedChunksWithGemini:")
    const embedModel = genAI.getGenerativeModel({ model: 'gemini-embedding-001' });
    const embeddings = [];

    for (const chunk of chunks) {
        if (!chunk.text?.trim()) {
            embeddings.push({ ...chunk, embedding: null });
            continue;
        }
        const result = await embedModel.embedContent({
            content: { parts: [{ text: chunk.text }] }
        });
        embeddings.push({
            ...chunk,
            embedding: result.embedding.values
        });
    }
    return embeddings;
}

export async function POST(req) {
    const startTime = Date.now();
    const correlation_id = crypto.randomUUID();

    try {
        // 1️⃣ Get uploaded file
        const form = await req.formData();
        const file = form.get('file');
        console.log("🚀 ~ POST ~ file:", file)

        if (!(file instanceof File)) {
            return jsonError('BadRequest', 'file is required', correlation_id, 400);
        }

        if (file.size > MAX_UPLOAD_BYTES) {
            return jsonError('PayloadTooLarge', 'File exceeds 30MB', correlation_id, 413);
        }

        // 2️⃣ Validate ext
        const originalName = normalizeFilename(file.name || 'upload');
        console.log("🚀 ~ POST ~ originalName:", originalName)
        const ext = path.extname(originalName).toLowerCase();
        if (!ALLOWED_EXT.has(ext)) {
            return jsonError('UnsupportedType', `Extension ${ext} not allowed`, correlation_id, 415);
        }

        // 3️⃣ Prepare dirs & save
        const doc_id = crypto.randomUUID();
        const rawDir = path.join(DATA_ROOT, 'raw', doc_id);
        const tempDir = path.join(DATA_ROOT, 'tmp', doc_id);
        const rawPath = path.join(rawDir, originalName);
        const buffer = Buffer.from(await file.arrayBuffer());

        await fs.mkdir(rawDir, { recursive: true });
        await fs.mkdir(tempDir, { recursive: true });
        await fs.writeFile(rawPath, buffer);
        await fs.copyFile(rawPath, path.join(tempDir, originalName));

        // 4️⃣ Call parser service
        const parserForm = new FormData();
        parserForm.append('file', new Blob([buffer]), originalName);
        parserForm.append('doc_id', doc_id);
        parserForm.append('correlation_id', correlation_id);

        let parserRes, parserJson;
        try {
            parserRes = await fetch(PARSER_URL, { method: 'POST', body: parserForm });
            parserJson = await parserRes.json();
        } catch (err) {
            return jsonError('ParserHTTPError', err?.message || 'Failed to contact parser', correlation_id, 500);
        }

        if (!parserRes.ok) {
            return jsonError('ParserError', parserJson?.message || 'Parser failed', correlation_id, 500, { meta: parserJson });
        }

        console.log("🚀 ~ POST ~ parserJson:", parserJson)
        // 5️⃣ Embed chunks
        const chunks = parserJson.chunks || [];
        console.log("🚀 ~ POST ~ chunks:", chunks)
        const embeddedChunks = await embedChunksWithGemini(chunks);
        console.log("🚀 ~ POST ~ embeddedChunks:", embeddedChunks)

        // 6️⃣ Store embeddings in Pinecone
        const { storeEmbeddings, saveDocumentMetadata } = await import('@/lib/utils/db.js');

        // Store embeddings in vector database
        const storeResult = await storeEmbeddings(embeddedChunks, 'default', doc_id); // Pass doc_id
        console.log("📤 ~ Store result:", storeResult)

        // Store document metadata in MongoDB
        // const docMetadata = {
        //     doc_id,
        //     filename: originalName,
        //     size: file.size,
        //     content_type: ext,
        //     chunks_count: embeddedChunks.length,
        //     embedding_version: 'gemini-embed-v1',
        //     correlation_id,
        //     status: 'processed'
        // };

        // await saveDocumentMetadata(docMetadata);
        // console.log("💾 ~ Document metadata saved:", docMetadata)

        // 6️⃣ Return success
        const took_ms = Date.now() - startTime;
        const payload = {
            doc_id,
            correlation_id,
            took_ms,
            embeddedChunksCount: embeddedChunks.length,
            chunks: embeddedChunks
        };

        const res = NextResponse.json(payload, { status: 200 });
        res.headers.set('X-Correlation-Id', correlation_id);
        return res;

    } catch (err) {
        const res = jsonError('UploadError', err?.message || 'Unexpected error', correlation_id, 500);
        res.headers.set('X-Correlation-Id', correlation_id);
        return res;
    }
}
