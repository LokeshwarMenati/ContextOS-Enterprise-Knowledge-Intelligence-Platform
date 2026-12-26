export type PageId =
  | 'dashboard'
  | 'assistant'
  | 'knowledge'
  | 'compare'
  | 'conflicts'
  | 'analytics'
  | 'workflows'
  | 'evaluation'
  | 'audit'
  | 'users'
  | 'settings'
  | 'auth';

export interface UserInfo {
  id: string;
  email: string;
  full_name: string;
  role: string;
  workspace_id: string;
  workspace_name: string;
  workspace_slug: string;
}

export interface DocumentItem {
  id: string;
  filename: string;
  title: string;
  doc_code: string;
  effective_date: string;
  file_type: string;
  file_size_bytes: number;
  version: number;
  page_count: number;
  chunk_count: number;
  unique_chunk_count: number;
  duplicate_chunk_count: number;
  status: string;
  embedding_model: string;
}

export interface SourceCitation {
  document_id: string;
  filename: string;
  doc_code: string;
  title: string;
  section: string;
  page: number;
  chunk_id: string;
  chunk_type: string;
  score: number;
  dense_score: number;
  bm25_score: number;
  rerank_score: number | null;
  retrieval_sources: string[];
  snippet: string;
}

export interface EvidenceWarning {
  type: string;
  severity: string;
  source: string;
  message: string;
}

export interface RAGResponse {
  conversation_id: string;
  message_id?: string;
  query: string;
  rewritten_query: string;
  answer: string;
  insufficient_evidence: boolean;
  confidence: {
    score: number;
    level: 'high' | 'medium' | 'low';
    signals: Record<string, number>;
    explanation: string;
  };
  sources: SourceCitation[];
  warnings: EvidenceWarning[];
  retrieval_mode: string;
  telemetry: Record<string, number | string | boolean>;
}

export interface EvalMetrics {
  config_name: string;
  retrieval_mode: string;
  top_k: number;
  recall_at_k: number;
  precision_at_k: number;
  mrr: number;
  answer_correctness: number;
  groundedness_rate: number;
  citation_precision: number;
  abstention_accuracy: number;
  unsupported_answer_rate: number;
  avg_latency_ms: number;
  answerable_count: number;
  unanswerable_count: number;
}
