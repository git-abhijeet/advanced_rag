'use client';

import { useState, useRef, useEffect } from 'react';
import UploadCard from '@/components/upload/UploadCard';
import ChatBox from '@/components/chat/ChatBox';

export default function UploadPage() {
    const [json, setJson] = useState(null);
    const [err, setErr] = useState(null);
    const [loading, setLoading] = useState(false);
    const [dragActive, setDragActive] = useState(false);
    const [fileSelected, setFileSelected] = useState(false);
    const [selectedFile, setSelectedFile] = useState(null);
    const [messages, setMessages] = useState([]);
    const [chatInput, setChatInput] = useState('');

    async function onSubmit(e) {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        if (selectedFile) {
            console.log("🚀 ~ onSubmit ~ selectedFile:", selectedFile);
        }
        setLoading(true);
        setErr(null);
        try {
            const res = await fetch('/api/upload', { method: 'POST', body: form });
            console.log("🚀 ~ onSubmit ~ res:", res);
            const data = await res.json();
            console.log("🚀 ~ onSubmit ~ data:", data);
            if (!res.ok) throw new Error(data?.message || 'Upload failed');
            setJson(data);
            if (selectedFile) {
                console.log('[Upload] Upload successful:', selectedFile.name);
            }
        } catch (e) {
            setErr(e.message);
            setJson(null);
            if (selectedFile) {
                console.error('[Upload] Upload failed:', selectedFile.name, e.message);
            }
        } finally {
            setLoading(false);
            if (selectedFile) {
                console.log('[Upload] Upload finished:', selectedFile.name);
            }
        }
    }

    function onDragOver(e) {
        e.preventDefault();
        setDragActive(true);
    }
    function onDragLeave(e) {
        e.preventDefault();
        setDragActive(false);
    }
    function onDrop(e, fileInputRef) {
        e.preventDefault();
        setDragActive(false);
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            if (fileInputRef?.current) fileInputRef.current.files = e.dataTransfer.files;
            setFileSelected(true);
            setSelectedFile(e.dataTransfer.files[0]);
        }
    }

    function onFileChange(e) {
        setErr(null);
        const file = e.target.files && e.target.files[0];
        setFileSelected(!!file);
        setSelectedFile(file || null);
    }

    // Chat UI moved to separate component

    return (
        <div className="h-screen flex flex-col md:flex-row relative overflow-hidden bg-gradient-to-br from-[#232526] via-[#2b5876] to-[#414345]">
            {/* Upload Section */}
            <div className="md:w-2/5 w-full flex items-center justify-center p-6 border-b md:border-b-0 md:border-r border-gray-600 bg-white/95 h-full min-h-0">
                <UploadCard
                    dragActive={dragActive}
                    selectedFile={selectedFile}
                    fileSelected={fileSelected}
                    loading={loading}
                    err={err}
                    json={json}
                    onDragOver={onDragOver}
                    onDragLeave={onDragLeave}
                    onDrop={onDrop}
                    onFileChange={onFileChange}
                    onSubmit={onSubmit}
                />
            </div>

            {/* Chat Section */}
            <div className="md:w-3/5 w-full flex flex-col p-6 h-full min-h-0">
                <ChatBox
                    messages={messages}
                    chatInput={chatInput}
                    setChatInput={setChatInput}
                    setMessages={setMessages}
                />
            </div>
        </div>
    );
}
