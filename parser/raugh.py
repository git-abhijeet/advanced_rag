from langchain_docling import DoclingLoader, ExportType
from docling.chunking import HybridChunker
from langchain_huggingface.embeddings import HuggingFaceEmbeddings
from langchain_milvus import Milvus
from langchain.chains import create_retrieval_chain
from langchain.chains.combine_documents import create_stuff_documents_chain
from langchain_huggingface import HuggingFaceEndpoint
from langchain_core.prompts import PromptTemplate
import os
from pathlib import Path
from tempfile import mkdtemp
from dotenv import load_dotenv

# Load environment variables (e.g., HuggingFace tokens)
load_dotenv()

HF_TOKEN = os.getenv("HF_TOKEN")
FILE_PATH = ["https://arxiv.org/pdf/2408.09869"]  # Sample PDF

# Define embedding model and generation model
EMBED_MODEL_ID = "sentence-transformers/all-MiniLM-L6-v2"
GEN_MODEL_ID = "mistralai/Mixtral-8x7B-Instruct-v0.1"

# Create the DoclingLoader with advanced chunking
loader = DoclingLoader(
    file_path=FILE_PATH,
    export_type=ExportType.DOC_CHUNKS,
    chunker=HybridChunker(tokenizer=EMBED_MODEL_ID),
)

# Load and chunk documents
docs = loader.load()

# Optional: further split markdown chunks if using ExportType.MARKDOWN mode
# from langchain_text_splitters import MarkdownHeaderTextSplitter
# splitter = MarkdownHeaderTextSplitter(headers_to_split_on=[("#", "Header_1")])
# splits = [split for doc in docs for split in splitter.split_text(doc.page_content)]

# Create embeddings
embedding = HuggingFaceEmbeddings(model_name=EMBED_MODEL_ID)

# Setup Milvus vector store (use local or cloud Milvus)
milvus_uri = str(Path(mkdtemp()) / "docling.db")
vectorstore = Milvus.from_documents(
    documents=docs,
    embedding=embedding,
    collection_name="docling_demo",
    connection_args={"uri": milvus_uri},
    index_params={"index_type": "FLAT"},
    drop_old=True,
)

# Create retriever and LLM for RAG
retriever = vectorstore.as_retriever(search_kwargs={"k": 3})
llm = HuggingFaceEndpoint(
    repo_id=GEN_MODEL_ID,
    huggingfacehub_api_token=HF_TOKEN,
    task="text-generation",
    temperature=0,
)

# Define prompt template
PROMPT = PromptTemplate.from_template(
    "Context information is below.\n---------------------\n{context}\n---------------------\nGiven the context information and not prior knowledge, answer the query.\nQuery: {input}\nAnswer:\n"
)

# Build retrieval QA chain
question_answer_chain = create_stuff_documents_chain(llm, PROMPT)
rag_chain = create_retrieval_chain(retriever, question_answer_chain)

# Query example
query = "Which are the main AI models in Docling?"
response = rag_chain.invoke({"input": query})

print("Query:", query)
print("Answer:", response["answer"])

# Inspect retrieved context
for i, doc in enumerate(response["context"]):
    print(f"\nSource {i+1}:")
    print(doc.page_content[:500])  # Print first 500 chars of source doc
