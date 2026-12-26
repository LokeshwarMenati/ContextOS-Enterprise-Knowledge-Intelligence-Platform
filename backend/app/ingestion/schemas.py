"""Data models for document ingestion."""

from dataclasses import dataclass, field
from typing import Any, Dict, List


@dataclass
class ExtractedPage:
    page_number: int
    raw_text: str
    char_count: int = 0
    has_table_hint: bool = False

    def __post_init__(self) -> None:
        self.char_count = len(self.raw_text)


@dataclass
class ExtractedDocument:
    filename: str
    file_type: str
    file_size_bytes: int
    content_hash: str
    storage_path: str
    title: str = ""
    doc_code: str = ""
    effective_date: str = ""
    issuing_authority: str = ""
    pages: List[ExtractedPage] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)

    @property
    def page_count(self) -> int:
        return len(self.pages)

    @property
    def total_chars(self) -> int:
        return sum(p.char_count for p in self.pages)
