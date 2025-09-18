import { NextResponse } from 'next/server';
import { checkMongoDBHealth, checkPineconeHealth } from '@/lib/utils/db.js';

export async function GET() {
    try {
        const [mongoHealth, pineconeHealth] = await Promise.all([
            checkMongoDBHealth(),
            checkPineconeHealth()
        ]);

        const overallStatus = (mongoHealth.status === 'healthy' && pineconeHealth.status === 'healthy')
            ? 'healthy'
            : 'degraded';

        return NextResponse.json({
            status: overallStatus,
            timestamp: new Date().toISOString(),
            services: {
                mongodb: mongoHealth,
                pinecone: pineconeHealth
            }
        });

    } catch (error) {
        console.error('Health check error:', error);
        return NextResponse.json({
            status: 'unhealthy',
            timestamp: new Date().toISOString(),
            error: error.message
        }, { status: 500 });
    }
}