import React from 'react';

interface RichAnswerProps {
  text: string;
  onCitationClick?: (num: number) => void;
  highlightedCitation?: number | null;
}

function renderInline(
  line: string,
  onCitationClick?: (num: number) => void,
  highlightedCitation?: number | null,
): React.ReactNode[] {
  // Split on **bold** and [1] style citation markers
  const parts = line.split(/(\*\*[^*]+\*\*|\[\d+\])/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    const citeMatch = part.match(/^\[(\d+)\]$/);
    if (citeMatch) {
      const num = parseInt(citeMatch[1], 10);
      return (
        <button
          key={i}
          type="button"
          className={`cite-pill ${highlightedCitation === num ? 'highlighted' : ''}`}
          onClick={() => onCitationClick?.(num)}
          title={`Jump to source [${num}]`}
        >
          {num}
        </button>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export const RichAnswer: React.FC<RichAnswerProps> = ({
  text,
  onCitationClick,
  highlightedCitation,
}) => {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="msg-ai-body">
      {blocks.map((block, bi) => {
        const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
        const bulletLines = lines.filter((l) => l.startsWith('- ') || l.startsWith('• ') || l.startsWith('* '));
        if (bulletLines.length > 0 && bulletLines.length === lines.length) {
          return (
            <ul key={bi}>
              {lines.map((l, li) => (
                <li key={li}>{renderInline(l.replace(/^[-•*]\s*/, ''), onCitationClick, highlightedCitation)}</li>
              ))}
            </ul>
          );
        }
        // Mixed heading line + bullets inside same block
        if (bulletLines.length > 0) {
          return (
            <div key={bi}>
              {lines.map((l, li) =>
                l.startsWith('- ') || l.startsWith('• ') || l.startsWith('* ') ? (
                  <ul key={li}>
                    <li>{renderInline(l.replace(/^[-•*]\s*/, ''), onCitationClick, highlightedCitation)}</li>
                  </ul>
                ) : (
                  <p key={li}>{renderInline(l, onCitationClick, highlightedCitation)}</p>
                ),
              )}
            </div>
          );
        }
        return (
          <p key={bi}>
            {lines.map((l, li) => (
              <React.Fragment key={li}>
                {renderInline(l, onCitationClick, highlightedCitation)}
                {li < lines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
};
