import { MongoClient } from 'mongodb';
import { Pinecone } from '@pinecone-database/pinecone';

// MongoDB Configuration
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/advanced_rag';
const DB_NAME = process.env.DB_NAME || 'advanced_rag';

// Pinecone Configuration
const PINECONE_API_KEY = process.env.PINECONE_API_KEY;
const PINECONE_INDEX_NAME = process.env.PINECONE_INDEX_NAME || 'advanced-rag';
const PINECONE_ENVIRONMENT = process.env.PINECONE_ENVIRONMENT || 'us-east-1';

// Global variables for connections
let mongoClient = null;
let pineconeClient = null;

// MongoDB Connection
export async function connectMongoDB() {
    try {
        if (!mongoClient) {
            mongoClient = new MongoClient(MONGODB_URI);
            await mongoClient.connect();
            console.log('✅ Connected to MongoDB');
        }
        return mongoClient.db(DB_NAME);
    } catch (error) {
        console.error('❌ MongoDB connection error:', error);
        throw error;
    }
}

export async function getMongoDB() {
    if (!mongoClient) {
        await connectMongoDB();
    }
    return mongoClient.db(DB_NAME);
}

// Pinecone Connection
export async function connectPinecone() {
    try {
        if (!pineconeClient) {
            pineconeClient = new Pinecone({
                apiKey: PINECONE_API_KEY,
            });
            console.log('✅ Connected to Pinecone');
        }
        return pineconeClient;
    } catch (error) {
        console.error('❌ Pinecone connection error:', error);
        throw error;
    }
}

export async function getPinecone() {
    if (!pineconeClient) {
        await connectPinecone();
    }
    return pineconeClient;
}

// Pinecone Index Operations
export async function getPineconeIndex() {
    const pinecone = await getPinecone();
    return pinecone.index(PINECONE_INDEX_NAME);
}

export async function ensurePineconeIndex() {
    try {
        const pinecone = await getPinecone();
        const indexName = PINECONE_INDEX_NAME;
        const expectedDimension = 3072; // Your desired dimension

        // Check if index exists
        const existingIndexes = await pinecone.listIndexes();
        const indexExists = existingIndexes.indexes?.some(index => index.name === indexName);

        if (indexExists) {
            // Check the dimension of the existing index
            const indexStats = await pinecone.describeIndex(indexName);
            const currentDimension = indexStats.dimension;

            if (currentDimension !== expectedDimension) {
                console.log(`🔄 Index '${indexName}' has dimension ${currentDimension}, but expected ${expectedDimension}. Deleting and recreating...`);
                await pinecone.deleteIndex(indexName);

                // Wait for deletion
                await new Promise(resolve => setTimeout(resolve, 5000));

                // Recreate with correct dimension
                console.log(`📝 Recreating Pinecone index: ${indexName}`);
                await pinecone.createIndex({
                    name: indexName,
                    dimension: expectedDimension,
                    metric: 'cosine',
                    spec: {
                        serverless: {
                            cloud: 'aws',
                            region: PINECONE_ENVIRONMENT
                        }
                    }
                });

                // Wait for creation
                console.log('⏳ Waiting for index to be ready...');
                await new Promise(resolve => setTimeout(resolve, 10000));
            } else {
                console.log(`✅ Pinecone index '${indexName}' exists with correct dimension ${expectedDimension}`);
            }
        } else {
            // Create new index
            console.log(`📝 Creating Pinecone index: ${indexName}`);
            await pinecone.createIndex({
                name: indexName,
                dimension: expectedDimension,
                metric: 'cosine',
                spec: {
                    serverless: {
                        cloud: 'aws',
                        region: PINECONE_ENVIRONMENT
                    }
                }
            });

            // Wait for index to be ready
            console.log('⏳ Waiting for index to be ready...');
            await new Promise(resolve => setTimeout(resolve, 10000));
        }

        return pinecone.index(indexName);
    } catch (error) {
        console.error('❌ Error ensuring Pinecone index:', error);
        throw error;
    }
}

// User Data Operations (MongoDB)
export async function saveUser(userData) {
    const db = await getMongoDB();
    const users = db.collection('users');

    const result = await users.insertOne({
        ...userData,
        createdAt: new Date(),
        updatedAt: new Date()
    });

    return result.insertedId;
}

export async function getUser(userId) {
    const db = await getMongoDB();
    const users = db.collection('users');

    return await users.findOne({ _id: userId });
}

export async function updateUser(userId, updateData) {
    const db = await getMongoDB();
    const users = db.collection('users');

    const result = await users.updateOne(
        { _id: userId },
        {
            $set: {
                ...updateData,
                updatedAt: new Date()
            }
        }
    );

    return result.modifiedCount > 0;
}

// Document Metadata Operations (MongoDB)
export async function saveDocumentMetadata(docData) {
    const db = await getMongoDB();
    const documents = db.collection('documents');

    const result = await documents.insertOne({
        ...docData,
        createdAt: new Date(),
        updatedAt: new Date()
    });

    return result.insertedId;
}

export async function getDocumentMetadata(docId) {
    const db = await getMongoDB();
    const documents = db.collection('documents');

    return await documents.findOne({ doc_id: docId });
}

export async function updateDocumentMetadata(docId, updateData) {
    const db = await getMongoDB();
    const documents = db.collection('documents');

    const result = await documents.updateOne(
        { doc_id: docId },
        {
            $set: {
                ...updateData,
                updatedAt: new Date()
            }
        }
    );

    return result.modifiedCount > 0;
}

// Embedding Operations (Pinecone)
export async function storeEmbeddings(chunks, namespace = '__default__', docId = null) {
    try {
        const index = await ensurePineconeIndex();
        const scoped = namespace ? index.namespace(namespace) : index;

        const vectors = chunks
            .filter(c => c.embedding?.length)
            .map(c => ({
                id: c.id || crypto.randomUUID(),
                values: c.embedding,
                metadata: {
                    doc_id: docId || c.doc_id || 'unknown',
                    text: c.text || '',
                    content_type: c.content_type || 'text',
                    token_count: c.token_count || (c.text ? c.text.split(' ').length : 0),
                    embedding_version: c.embedding_version || 'gemini-embed-v1',
                    meta: c.meta || '',
                    created_at: new Date().toISOString(),
                    ...(c.page != null ? { page: c.page } : {}),
                    ...(c.section ? { section: c.section } : {}),
                },
            }));

        if (!vectors.length) {
            console.log('⚠️ No valid embeddings to store');
            return { upsertedCount: 0 };
        }

        const batchSize = 100;
        for (let i = 0; i < vectors.length; i += batchSize) {
            const batch = vectors.slice(i, i + batchSize);
            // Use the namespaced index and pass an array (not an object)
            await scoped.upsert(batch);
            console.log(`📤 Upserted batch ${Math.floor(i / batchSize) + 1}: ${batch.length} vectors to namespace '${namespace || ''}'`);
        }

        return { upsertedCount: vectors.length };
    } catch (e) {
        console.error('❌ Error storing embeddings:', e);
        throw e;
    }
}

export async function searchEmbeddings(queryVector, topK = 8, namespace = '__default__', filter = {}) {
    try {
        const index = await getPineconeIndex();
        const scoped = namespace ? index.namespace(namespace) : index;

        const queryParams = {
            vector: queryVector,
            topK,
            includeMetadata: true,
            includeValues: false,
            ...(filter && Object.keys(filter).length ? { filter } : {}),
        };

        const queryResponse = await scoped.query(queryParams); // namespace scoped above
        return (queryResponse.matches || []).map(m => ({
            id: m.id,
            score: m.score,
            metadata: m.metadata,
        }));
    } catch (e) {
        console.error('❌ Error searching embeddings:', e);
        throw e;
    }
}

export async function deleteEmbeddings(docId, namespace = 'default') {
    try {
        const index = await getPineconeIndex();

        await index.deleteMany({
            doc_id: docId
        }, { namespace });

        console.log(`🗑️ Deleted embeddings for doc_id: ${docId}`);
        return true;

    } catch (error) {
        console.error('❌ Error deleting embeddings:', error);
        throw error;
    }
}

// Health Checks
export async function checkMongoDBHealth() {
    try {
        const db = await getMongoDB();
        await db.admin().ping();
        return { status: 'healthy', database: DB_NAME };
    } catch (error) {
        return { status: 'unhealthy', error: error.message };
    }
}

export async function checkPineconeHealth() {
    try {
        const pinecone = await getPinecone();
        const stats = await pinecone.describeIndex(PINECONE_INDEX_NAME);
        return { status: 'healthy', index: PINECONE_INDEX_NAME, stats };
    } catch (error) {
        return { status: 'unhealthy', error: error.message };
    }
}

// Cleanup function for graceful shutdown
export async function closeConnections() {
    try {
        if (mongoClient) {
            await mongoClient.close();
            console.log('🔌 MongoDB connection closed');
        }
        // Pinecone doesn't require explicit closing
        console.log('🔌 Database connections closed');
    } catch (error) {
        console.error('❌ Error closing connections:', error);
    }
}

// Graceful shutdown handling
process.on('SIGINT', async () => {
    console.log('🛑 Received SIGINT, closing connections...');
    await closeConnections();
    process.exit(0);
});

process.on('SIGTERM', async () => {
    console.log('🛑 Received SIGTERM, closing connections...');
    await closeConnections();
    process.exit(0);
});