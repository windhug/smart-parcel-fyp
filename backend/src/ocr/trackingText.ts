type ScoredText = { text: string; confidence: number };
type TextWord = ScoredText & { bbox?: { x0: number; y0: number; x1: number; y1: number } };
type TextLine = ScoredText & { words?: TextWord[] };
type RecognizedPage = ScoredText & { blocks?: { paragraphs: { lines: TextLine[] }[] }[] | null };

export const trackingCharacters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_ :#().,/";

function possibleNumbers(text: string) {
  const plain = text.trim();
  if (/^\d{1,3}(?:[ \t]+\d{1,3})+$/.test(plain)) {
    return [plain.replace(/[ \t]/g, "")];
  }
  return plain.split(/[\s:#]+/)
    .map(word => word.replace(/^[.(]+|[.),]+$/g, "").replace(/^(?:AWB|No)\.(?=\d)/i, ""))
    .filter(word => /^[A-Za-z0-9_-]{4,128}$/.test(word) && /\d/.test(word));
}

export function trackingNumbers(page: RecognizedPage, frame?: { width: number; height: number }) {
  const lines = page.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? [];
  const candidates = new Map<string, number>();
  function add(text: string, confidence: number) {
    for (const number of possibleNumbers(text)) {
      if (number.length < 4 || number.length > 128) continue;
      candidates.set(number, Math.max(candidates.get(number) ?? 0, confidence));
    }
  }
  if (!lines.length) {
    for (const line of page.text.split(/\r?\n/)) add(line, page.confidence);
  }
  for (const line of lines) {
    if (line.words?.length) {
      const words = line.words.filter(({ bbox }) => !frame || !bbox ||
        (bbox.x0 > 0 && bbox.y0 > 0 && bbox.x1 < frame.width && bbox.y1 < frame.height));
      for (const word of words) add(word.text, word.confidence);
      if (words.length === line.words.length && /^\d{1,3}(?:[ \t]+\d{1,3})+$/.test(line.text.trim())) {
        add(line.text, line.confidence);
      }
    } else {
      add(line.text, line.confidence);
    }
  }
  return candidates;
}
