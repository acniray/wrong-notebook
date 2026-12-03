import { extractMathSegments } from '../markdown-math';
import { stripThinkingTags } from './schema';

const MAX_PREVIEW_CHARS = 3500;
const MAX_RESPONSE_PREFIX = 24_000;
const ANALYSIS_OPEN = '<analysis>';
const ANALYSIS_CLOSE = '</analysis>';

/** 在段落边界取解析前缀，保留完整的公式和代码块。 */
function completedAnalysis(text: string): string {
    const visible = stripThinkingTags(text, false).split(/<(?:think|thinking)\b/i, 1)[0];
    const start = visible.indexOf(ANALYSIS_OPEN);
    if (start === -1) return '';
    const rest = visible.slice(start + ANALYSIS_OPEN.length).trimStart();
    // 遇到后续输出字段时截止，兼容模型漏写 analysis 的闭合标签。
    const nextTag = rest.search(/<\/?[a-z]+(?:_[a-z]+)*>/i);
    const closed = nextTag >= 0 && rest.startsWith(ANALYSIS_CLOSE, nextTag);
    const analysis = rest.slice(0, Math.min(MAX_PREVIEW_CHARS, nextTag < 0 ? rest.length : nextTag));
    const ends = Array.from(analysis.matchAll(/\r?\n[ \t]*\r?\n/g), match => match.index);
    if (closed && nextTag <= MAX_PREVIEW_CHARS) ends.push(analysis.length);
    for (const end of ends.reverse()) {
        const paragraph = analysis.slice(0, end).trim();
        const { masked } = extractMathSegments(paragraph);
        const fences = masked.match(/^[ \t]{0,3}(?:`{3,}|~{3,})/gm)?.length ?? 0;
        if (fences % 2 === 0 && !/(?<!\\)\$|\\[\[(]/.test(masked)) return paragraph;
    }
    return '';
}

/** 只接收模型正文，预览取出分析字段中已经结束的段落。 */
export function createAnalysisPreview(publish: (preview: string) => void): (delta: string) => void {
    let text = '';
    let publishedLength = 0;
    return (delta) => {
        if (text.length >= MAX_RESPONSE_PREFIX) return;
        text += delta.slice(0, MAX_RESPONSE_PREFIX - text.length);
        if (!delta.includes('\n') && !delta.includes('>')) return;
        const preview = completedAnalysis(text);
        if (preview.length <= publishedLength) return;
        publishedLength = preview.length;
        publish(preview);
    };
}
