from fastapi import FastAPI, UploadFile, File
from fastapi.responses import JSONResponse
import uuid
import tempfile
import os
import shutil
from dataclasses import asdict, is_dataclass
from enum import Enum

# Docling imports
from docling.document_converter import DocumentConverter
from docling.chunking import HybridChunker

app = FastAPI()

# ------------------------------------------------------
# Helper: Convert TXT → Markdown
# ------------------------------------------------------
def txt_to_md(txt_path: str) -> str:
    """Convert .txt file to .md for Docling processing."""
    md_path = txt_path[:-4] + ".md"
    print(f"[TXT→MD] Converting {txt_path} to {md_path}")
    with open(txt_path, "r", encoding="utf-8") as f_in:
        content = f_in.read()
    with open(md_path, "w", encoding="utf-8") as f_out:
        f_out.write(content)
    return md_path


# ------------------------------------------------------
# Helper: Serialize Docling data
# ------------------------------------------------------
def serialize_docling(obj):
    """Recursively serialize Docling structures into JSON-safe types."""
    if is_dataclass(obj):
        return {k: serialize_docling(v) for k, v in asdict(obj).items()}
    if isinstance(obj, Enum):
        return obj.value
    if isinstance(obj, dict):
        return {k: serialize_docling(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [serialize_docling(v) for v in obj]
    try:
        import json
        json.dumps(obj)
        return obj
    except TypeError:
        return str(obj)


# ------------------------------------------------------
# API endpoint: /parse
# ------------------------------------------------------
@app.post("/parse")
async def parse_file(file: UploadFile = File(...)):
    """
    Upload and process a document using Docling, with:
    - Markdown export
    - Minimal top-level metadata
    - Images
    - HybridChunker chunks (text + provenance-rich meta)
    """
    doc_id = str(uuid.uuid4())
    work_dir = tempfile.mkdtemp(prefix=f"docling_{doc_id}_")
    saved_path = os.path.join(work_dir, file.filename)

    print(f"[START] Processing request for file '{file.filename}' (doc_id={doc_id})")
    print(f"[TEMP DIR] Using work directory: {work_dir}")

    try:
        # 1️⃣ Save the uploaded file
        with open(saved_path, "wb") as f:
            file_bytes = await file.read()
            f.write(file_bytes)
        print(f"[SAVED] File written to: {saved_path} ({len(file_bytes)} bytes)")

        # 2️⃣ Convert TXT to Markdown if needed
        if saved_path.lower().endswith(".txt"):
            saved_path = txt_to_md(saved_path)

        # 3️⃣ Convert with Docling
        print("[DOCLING] Starting document conversion...")
        converter = DocumentConverter()
        result = converter.convert(saved_path)
        # print(f"[DOCLING] Conversion result: {result}")
        doc = result.document
        # print(f"[DOCLING] Document metadata: {doc}")
        print("[DOCLING] Conversion completed successfully.")

        # 4️⃣ Export to Markdown
        markdown_content = ""
        if doc and hasattr(doc, "export_to_markdown"):
            markdown_content = doc.export_to_markdown() or ""
            print(f"[MARKDOWN] Export successful ({len(markdown_content)} characters)")

        # 5️⃣ Extract images
        images = []
        if getattr(result, "images", None):
            print(f"[IMAGES] Found {len(result.images)} image(s). Extracting...")
            for img in result.images:
                img_name = getattr(img, "name", "image.bin")
                img_data = getattr(img, "data", b"")
                img_path = os.path.join(work_dir, img_name)
                with open(img_path, "wb") as out_f:
                    out_f.write(img_data)
                images.append(img_path)
            print(f"[IMAGES] Extraction complete: {images}")
        else:
            print("[IMAGES] No images found.")

        # 6️⃣ Build minimal doc metadata
        metadata = None
        if doc:
            metadata = {
                "name": getattr(doc, "name", None),
                "filesize": getattr(doc, "filesize", None),
                "page_count": getattr(doc, "page_count", None),
            }
            print(f"[METADATA] Document name: {metadata['name']}, "
                  f"Pages: {metadata['page_count']}, Size: {metadata['filesize']} bytes")

        # 7️⃣ Chunking with HybridChunker
        chunks_payload = []
        if doc:
            print("[CHUNKING] Initializing HybridChunker...")
            chunker = HybridChunker(tokenizer="BAAI/bge-small-en-v1.5")
            for idx, ch in enumerate(chunker.chunk(doc), start=1):
                chunks_payload.append({
                    "text": ch.text,
                    "meta": serialize_docling(ch.meta)
                })
            print(f"[CHUNKING] Chunking complete — {len(chunks_payload)} chunks generated.")
            
        # print(f"[CHUNKING] Total chunks: {chunks_payload}")

        # 8️⃣ Build response
        resp = {
            "doc_id": doc_id,
            "filename": file.filename,
            "size": os.path.getsize(saved_path),
            "content": markdown_content,
            "metadata": metadata,
            "images": images,
            "chunks": chunks_payload,
        }

        print(f"[DONE] Returning processed data for doc_id={doc_id}")
        return JSONResponse(resp, status_code=200)

    except Exception as e:
        print(f"[ERROR] Failed to process file '{file.filename}': {e}")
        return JSONResponse({"error": str(e), "doc_id": doc_id}, status_code=500)

    finally:
        # Optionally remove temp directory
        # shutil.rmtree(work_dir)
        pass
