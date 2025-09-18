# from fastapi import FastAPI, UploadFile, File
# from fastapi.responses import JSONResponse
# import uuid

# app = FastAPI()

# @app.post("/parse")
# def parse_file(file: UploadFile = File(...)):
#     # Dummy implementation: just returns file name and a random uuid
#     print(f"Received file: {file.filename}")
#     return JSONResponse({
#         "filename": file.filename,
#         "uuid": str(uuid.uuid4())
#     })




"""
API: /parse
- Accepts a single uploaded file
- Supports: .pdf, .docx, .md, .csv, .xlsx, .txt
- Extracts:
  - text content (best-effort per format)
  - basic metadata (e.g., PDF metadata, DOCX core properties, CSV/XLSX shape)
  - embedded images where feasible (PDF, DOCX, XLSX, referenced local images in MD)
- Returns JSON with: doc_id, filename, size, content, metadata, images[]
- Note: For images, this saves files to a per-request temp directory. You can:
    - Keep the directory (to let another service read them)
    - Or clean it up after returning (trade-off: ephemeral access)
"""

from fastapi import FastAPI, UploadFile, File
from fastapi.responses import JSONResponse
from typing import List, Dict, Any, Optional
import os
import io
import uuid
import shutil
import tempfile
import mimetypes

# Parsing/processing libraries
# - PyMuPDF (fitz): robust PDF parsing & image extraction
# - PyPDF2: optional PDF metadata fallback
# - docx2txt & python-docx: DOCX text + embedded images extraction
# - markdown-it-py: parse markdown for image references
# - pandas: CSV handling
# - openpyxl: XLSX handling (+ attempt at images via drawings)
# - Pillow: image format detection & saving
import fitz  # PyMuPDF
from PyPDF2 import PdfReader
import docx2txt
from docx import Document
from markdown_it import MarkdownIt
import pandas as pd
from openpyxl import load_workbook
from PIL import Image

app = FastAPI()


@app.post("/parse")
async def parse_file(file: UploadFile = File(...)):
    """
    Main endpoint to parse an uploaded file.

    Flow:
    1) Create unique doc_id and temp working directory.
    2) Persist uploaded file to disk (some libraries require file paths).
    3) Dispatch to format-specific parser based on file extension.
    4) Return normalized JSON: {doc_id, filename, size, content, metadata, images[]}
    5) Optionally keep or clean up temp artifacts (images, etc.).
    """
    # Unique identifier per request (useful for tracking)
    doc_id = str(uuid.uuid4())

    # Per-request temp directory to store the uploaded file and extracted images
    work_dir = tempfile.mkdtemp(prefix=f"parser_{doc_id}_")

    # Where we will save the uploaded file
    saved_path = os.path.join(work_dir, file.filename)

    try:
        # Write stream to disk; UploadFile.read() reads entire content here
        # For very large files, consider chunked streaming instead.
        with open(saved_path, "wb") as f:
            f.write(await file.read())

        # Normalize and identify file extension
        ext = os.path.splitext(file.filename)[1].lower()

        # Basic file size for response metadata
        size_bytes = os.path.getsize(saved_path)

        # Base response structure; each parser adds/overwrites fields
        result: Dict[str, Any] = {
            "doc_id": doc_id,
            "filename": file.filename,
            "size": size_bytes,
            "content": "",     # textual content or preview
            "metadata": {},    # format-specific metadata
            "images": []       # list of saved image file paths
        }

        # Dispatch by extension
        if ext == ".pdf":
            result.update(parse_pdf(saved_path, work_dir))
        elif ext == ".docx":
            result.update(parse_docx(saved_path, work_dir))
        elif ext == ".md":
            result.update(parse_markdown(saved_path, work_dir))
        elif ext == ".csv":
            result.update(parse_csv(saved_path))
        elif ext == ".xlsx":
            result.update(parse_xlsx(saved_path, work_dir))
        elif ext == ".txt":
            result.update(parse_txt(saved_path))
        else:
            # Unsupported media type: keep consistent with your Next.js uploader’s allow-list
            return JSONResponse(
                {"error": f"Unsupported file type: {ext}", "doc_id": doc_id},
                status_code=415
            )

        # Return combined result: content + metadata + images[] + common keys
        return JSONResponse(result, status_code=200)

    except Exception as e:
        # Defensive catch-all to prevent unhandled exceptions from crashing the server
        return JSONResponse(
            {"error": str(e), "doc_id": doc_id},
            status_code=500
        )
    finally:
        # Cleanup strategy:
        # - If you want Next.js to access images saved here, comment out rmtree to persist them.
        # - If you want ephemeral parsing (no persistence), leave cleanup enabled.
        try:
            # shutil.rmtree(work_dir)  # uncomment to clean up automatically
            pass
        except Exception:
            pass


# ----------------------------
# Helpers for each file format
# ----------------------------

def parse_pdf(path: str, work_dir: str) -> Dict[str, Any]:
    """
    PDF parsing:
    - Text extraction with PyMuPDF (good layout handling)
    - Metadata via PyMuPDF + optional PyPDF2 fallback
    - Embedded images: extract page images to PNG files

    Returns:
    {
      "content": "text ...",
      "metadata": { ... },
      "images": [".../pdf_page1_img1.png", ...]
    }
    """
    content_parts: List[str] = []
    images_saved: List[str] = []
    metadata: Dict[str, Any] = {}

    # Open PDF with PyMuPDF
    with fitz.open(path) as doc:
        # Store basic PDF metadata and page count
        metadata = {
            "page_count": doc.page_count,
            "metadata": dict(doc.metadata or {})
        }

        # Iterate pages for text and images
        for page_idx in range(len(doc)):
            page = doc.load_page(page_idx)

            # Extract text as plain text (other modes: "blocks", "json", etc.)
            text = page.get_text("text") or ""
            if text.strip():
                content_parts.append(f"[Page {page_idx+1}]\n{text}")

            # Extract images present on the page
            for img_index, img_info in enumerate(page.get_images(full=True)):
                xref = img_info[0]
                try:
                    # Create a Pixmap (raster) from image xref
                    pix = fitz.Pixmap(doc, xref)

                    # Convert CMYK/alpha to RGB as needed to avoid saving issues
                    if pix.n >= 4:
                        pix = fitz.Pixmap(fitz.csRGB, pix)

                    img_name = f"pdf_page{page_idx+1}_img{img_index+1}.png"
                    out_path = os.path.join(work_dir, img_name)
                    pix.save(out_path)
                    images_saved.append(out_path)
                except Exception:
                    # Skip problematic images but continue processing
                    continue

    # Optional metadata fallback via PyPDF2 (sometimes holds extra fields)
    try:
        reader = PdfReader(path)
        info = reader.metadata or {}
        # Convert metadata values to str to ensure JSON-serializable
        metadata["pypdf2_metadata"] = {k: str(v) for k, v in dict(info).items()}
    except Exception:
        pass

    return {
        "content": "\n\n".join(content_parts).strip(),
        "metadata": metadata,
        "images": images_saved
    }


def parse_docx(path: str, work_dir: str) -> Dict[str, Any]:
    """
    DOCX parsing:
    - Text via docx2txt (handles paragraphs, tables reasonably well)
    - Fallback to python-docx if docx2txt fails
    - Images via python-docx related media parts
    - Core document properties as metadata
    """
    # Extract text content
    text_content = ""
    try:
        text_content = docx2txt.process(path) or ""
    except Exception:
        # Fallback minimal text extraction with python-docx
        try:
            doc = Document(path)
            text_content = "\n".join([p.text for p in doc.paragraphs])
        except Exception:
            text_content = ""

    images_saved: List[str] = []
    metadata: Dict[str, Any] = {}

    # Extract images and metadata from the DOCX package
    try:
        doc = Document(path)

        # Core properties (author, title, timestamps, etc.)
        core = doc.core_properties
        metadata = {
            "author": core.author,
            "title": core.title,
            "subject": core.subject,
            "category": core.category,
            "comments": core.comments,
            "created": str(core.created) if core.created else None,
            "last_printed": str(core.last_printed) if core.last_printed else None,
            "last_modified_by": core.last_modified_by,
            "modified": str(core.modified) if core.modified else None,
            "version": core.version
        }

        # Iterate relationships to find image parts (media/*)
        rels = doc.part._rels
        for rel in rels.values():
            if "image" in rel.target_ref.lower():
                try:
                    img_part = rel.target_part
                    img_bytes = img_part.blob

                    # Guess extension using image headers
                    ext = guess_image_extension(img_bytes) or ".png"
                    img_name = f"docx_img_{uuid.uuid4().hex}{ext}"
                    out_path = os.path.join(work_dir, img_name)

                    with open(out_path, "wb") as f:
                        f.write(img_bytes)

                    images_saved.append(out_path)
                except Exception:
                    continue
    except Exception:
        # Swallow and continue; we still return text if available
        pass

    return {
        "content": text_content.strip(),
        "metadata": metadata,
        "images": images_saved
    }


def parse_markdown(path: str, work_dir: str) -> Dict[str, Any]:
    """
    Markdown parsing:
    - Returns the raw markdown text in 'content'
    - Scans markdown tokens to collect image references ![alt](src)
    - If a referenced image is a local relative file, copy it into work_dir
    - Remote images (http/https) are kept as references only (not downloaded)
    """
    # Read raw markdown content
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        md_text = f.read()

    # Tokenize markdown to find images
    md = MarkdownIt()
    tokens = md.parse(md_text)
    image_refs: List[Dict[str, str]] = []
    images_saved: List[str] = []

    # Base directory to resolve relative image paths
    base_dir = os.path.dirname(path)

    for tok in tokens:
        # Image tokens carry src in tok.attrs; alt text is tok.content
        if tok.type == "image":
            src = tok.attrs.get("src") if tok.attrs else None
            alt = tok.content if hasattr(tok, "content") else ""
            if src:
                image_refs.append({"src": src, "alt": alt})

    # Attempt to copy only local images (do not download remote)
    for ref in image_refs:
        src = ref["src"]
        if src.startswith("http://") or src.startswith("https://"):
            # Keep remote URLs as references in metadata
            continue

        # Resolve the path relative to the markdown file directory
        local_path = os.path.normpath(os.path.join(base_dir, src))
        if os.path.isfile(local_path):
            try:
                ext = os.path.splitext(local_path)[1] or ".png"
                img_name = f"md_img_{uuid.uuid4().hex}{ext}"
                out_path = os.path.join(work_dir, img_name)
                shutil.copyfile(local_path, out_path)
                images_saved.append(out_path)
            except Exception:
                continue

    metadata = {
        "image_references": image_refs  # includes remote URLs as-is
    }

    return {
        "content": md_text.strip(),
        "metadata": metadata,
        "images": images_saved
    }


def parse_csv(path: str) -> Dict[str, Any]:
    """
    CSV parsing:
    - Loads as strings to avoid dtype surprises
    - Returns a preview (first 50 rows) as CSV in 'content'
    - Returns simple metadata: total rows/cols and column names
    """
    # Limiting nrows avoids reading exceptionally large files into memory at once
    df = pd.read_csv(path, dtype=str, keep_default_na=False, nrows=2000000)
    preview = df.head(50).to_csv(index=False)

    metadata = {
        "rows": int(df.shape[0]),
        "cols": int(df.shape[1]),
        "columns": list(df.columns)
    }

    return {
        "content": preview.strip(),
        "metadata": metadata,
        "images": []  # CSV does not embed images
    }


def parse_xlsx(path: str, work_dir: str) -> Dict[str, Any]:
    """
    XLSX parsing:
    - Loads workbook with data_only to get computed values where possible
    - Previews up to 50x50 cells from the first sheet in 'content' (CSV-like)
    - Attempts to extract images from drawings if available (best-effort)
    - Returns sheet names as metadata
    """
    wb = load_workbook(path, data_only=True)
    sheet_names = wb.sheetnames

    metadata = {"sheets": sheet_names}
    images_saved: List[str] = []

    # Build a simple CSV-like preview from the first sheet (limited rows/cols)
    first_sheet = wb[sheet_names[0]]
    rows_preview: List[List[str]] = []
    max_rows, max_cols = 50, 50

    for r_idx, row in enumerate(first_sheet.iter_rows(values_only=True)):
        if r_idx >= max_rows:
            break
        row_vals = []
        for c_idx, v in enumerate(row or []):
            if c_idx >= max_cols:
                break
            row_vals.append("" if v is None else str(v))
        rows_preview.append(row_vals)

    preview = "\n".join([",".join(row) for row in rows_preview])

    # Best-effort image extraction (varies by openpyxl version)
    try:
        for sheet_name in sheet_names:
            ws = wb[sheet_name]

            # Older openpyxl versions keep images in a private _images list
            if hasattr(ws, "_images"):
                for img in ws._images:
                    try:
                        pil_img: Optional[Image.Image] = None

                        # Some versions expose raw bytes via _data(); others have PIL Image directly
                        if hasattr(img, "ref") and hasattr(img, "_data"):
                            pil_img = Image.open(io.BytesIO(img._data()))
                        elif hasattr(img, "image") and isinstance(img.image, Image.Image):
                            pil_img = img.image

                        if pil_img:
                            out_path = os.path.join(work_dir, f"xlsx_{sheet_name}_{uuid.uuid4().hex}.png")
                            pil_img.save(out_path, format="PNG")
                            images_saved.append(out_path)
                    except Exception:
                        continue
    except Exception:
        # Skip image extraction gracefully if structure differs
        pass

    return {
        "content": preview.strip(),
        "metadata": metadata,
        "images": images_saved
    }


def parse_txt(path: str) -> Dict[str, Any]:
    """
    TXT parsing:
    - Reads entire file as UTF-8 with ignore-errors fallback
    """
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        text = f.read()
    return {
        "content": text.strip(),
        "metadata": {},
        "images": []
    }


def guess_image_extension(img_bytes: bytes) -> Optional[str]:
    """
    Try to determine image format from bytes using Pillow to produce a suitable extension.
    Falls back to a generic guess if detection fails.
    """
    try:
        with Image.open(io.BytesIO(img_bytes)) as im:
            fmt = (im.format or "").lower()
            if fmt:
                return f".{fmt}"
    except Exception:
        pass

    # Fallback to mimetypes (weak for raw bytes; included for completeness)
    mime = mimetypes.guess_type("file")[0]
    if mime and "/" in mime:
        return f".{mime.split('/')[-1]}"

    return None
