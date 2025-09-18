"use client";

import { useEffect, useRef } from "react";

export default function ChatBox({ messages, chatInput, setChatInput, setMessages }) {
    const scrollRef = useRef(null);

    const sendMessage = async () => {
        const text = chatInput.trim();
        if (!text) return;
        // optimistic UI: show user message immediately
        setMessages((prev) => [...prev, { text, sender: "user" }]);
        setChatInput("");

        try {
            const res = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: text }),
            });
            const data = await res.json();
            const reply = data?.reply || data?.error || 'No reply';
            const embedding = data?.embedding || null;
            if (embedding) console.debug('Received embedding (len):', embedding.length);
            // attach a short note to bot message when embedding exists
            const botText = embedding ? `${reply} \n\n[embedding:${Math.round((embedding.length || 0))}d]` : reply;
            setMessages((prev) => [...prev, { text: botText, sender: 'bot' }]);
        } catch (err) {
            setMessages((prev) => [...prev, { text: 'Error: could not reach chat API', sender: 'bot' }]);
            console.error('Chat API error', err);
        }
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        sendMessage();
    };

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages]);

    return (
        <div className="bg-white/95 rounded-2xl shadow-2xl p-8 flex flex-col h-full min-h-0">
            <h2 className="font-bold text-3xl mb-6 bg-gradient-to-r from-[#007cf0] to-[#00dfd8] bg-clip-text text-transparent text-center">
                Chat Assistant
            </h2>
            <div className="flex-1 min-h-0 overflow-y-auto mb-6 space-y-4 px-2">
                {messages.length === 0 ? (
                    <div className="flex items-center justify-center h-full text-gray-500">
                        <div className="text-center">
                            <div className="text-4xl mb-4">💬</div>
                            <p className="text-lg">Start a conversation!</p>
                            <p className="text-sm">Upload a document and ask me questions about it.</p>
                        </div>
                    </div>
                ) : (
                    messages.map((msg, idx) => (
                        <div key={idx} className={`flex ${msg.sender === "user" ? "justify-end" : "justify-start"}`}>
                            <div
                                className={`p-4 rounded-2xl max-w-lg shadow-md ${msg.sender === "user"
                                    ? "bg-gradient-to-r from-[#007cf0] to-[#00dfd8] text-white"
                                    : "bg-gray-100 text-gray-800 border border-gray-200"
                                    }`}
                            >
                                <p className="text-base leading-relaxed">{msg.text}</p>
                            </div>
                        </div>
                    ))
                )}
                <div ref={scrollRef} />
            </div>
            <form onSubmit={handleSubmit} className="flex gap-3 sticky bottom-0">
                <input
                    type="text"
                    name="message"
                    aria-label="Message"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask me anything about your document..."
                    autoComplete="off"
                    autoFocus
                    className="flex-1 p-4 rounded-xl border-2 border-gray-300 bg-white text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00dfd8] focus:border-transparent shadow-sm"
                />
                <button
                    type="submit"
                    className="bg-gradient-to-r from-[#007cf0] to-[#00dfd8] text-white px-6 py-4 rounded-xl hover:from-[#005fa3] hover:to-[#00bfae] transition-all shadow-lg font-semibold"
                >
                    Send
                </button>
            </form>
        </div>
    );
}
