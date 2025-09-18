"use client";

import { useRef } from "react";

export default function UploadCard({
    dragActive,
    selectedFile,
    fileSelected,
    loading,
    err,
    json,
    onDragOver,
    onDragLeave,
    onDrop,
    onFileChange,
    onSubmit,
}) {
    const fileInputRef = useRef();

    return (
        <div className="bg-white/95 rounded-2xl shadow-2xl p-9 w-[450px] max-w-[90vw] flex flex-col items-center">
            <h1 className="font-bold text-3xl mb-2 bg-gradient-to-r from-[#007cf0] to-[#00dfd8] bg-clip-text text-transparent">
                Upload a Document
            </h1>
            <p className="text-gray-700 mb-6 text-base">
                PDF, DOCX, MD, CSV, XLSX, TXT supported. Max 30MB.
            </p>
            <form onSubmit={onSubmit} className="w-full">
                <div
                    onDragOver={onDragOver}
                    onDragLeave={onDragLeave}
                    onDrop={(e) => onDrop(e, fileInputRef)}
                    className={`border-2 ${dragActive
                            ? "border-[#00dfd8] bg-[#00dfd814]"
                            : "border-dashed border-gray-300 bg-gray-50"
                        } rounded-xl p-8 text-center mb-4 transition-all cursor-pointer select-none`}
                    onClick={() => fileInputRef.current && fileInputRef.current.click()}
                >
                    <input
                        name="file"
                        type="file"
                        required
                        ref={fileInputRef}
                        className="hidden"
                        onChange={onFileChange}
                    />
                    <div
                        className={`text-lg mb-1 ${dragActive ? "text-[#00bfae]" : "text-gray-500"
                            }`}
                    >
                        {dragActive
                            ? "Drop your file here!"
                            : "Drag & drop or click to select a file"}
                    </div>
                    <div className="text-xs text-gray-400">Only one file at a time</div>
                </div>
                {selectedFile && (
                    <div className="flex items-center gap-3 bg-gray-100 border border-gray-200 rounded-lg px-4 py-2 mb-3 animate-fade-in">
                        <span className="inline-block text-blue-500">
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className="h-6 w-6"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M7 16V4a1 1 0 011-1h8a1 1 0 011 1v12m-2 4H9a1 1 0 01-1-1v-1a1 1 0 011-1h6a1 1 0 011 1v1a1 1 0 01-1 1z"
                                />
                            </svg>
                        </span>
                        <div className="flex-1 min-w-0">
                            <div className="font-medium text-gray-800 truncate">{selectedFile.name}</div>
                            <div className="text-xs text-gray-500">
                                {(selectedFile.size / 1024).toFixed(1)} KB
                            </div>
                        </div>
                    </div>
                )}
                <button
                    type="submit"
                    disabled={loading || !fileSelected}
                    className={`w-full py-3 rounded-lg font-semibold text-lg mb-2 transition-all shadow ${loading || !fileSelected
                            ? "bg-gradient-to-r from-[#b2fefa] to-[#0ed2f7] cursor-not-allowed opacity-60"
                            : "bg-gradient-to-r from-[#007cf0] to-[#00dfd8] hover:from-[#005fa3] hover:to-[#00bfae] cursor-pointer"
                        } text-white`}
                >
                    {loading ? "Uploading..." : "Upload"}
                </button>
            </form>
            {err && (
                <div className="text-white bg-red-500 rounded-lg px-4 py-2 mt-3 w-full text-center font-medium tracking-wide">
                    {err}
                </div>
            )}
            {json && (
                <div className="bg-[#232526] text-white rounded-lg px-4 py-3 mt-5 w-full text-sm max-h-80 overflow-auto shadow">
                    <div className="font-semibold mb-1 text-[#00dfd8]">Response</div>
                    <pre className="m-0 font-mono text-xs">{JSON.stringify(json, null, 2)}</pre>
                </div>
            )}
        </div>
    );
}
