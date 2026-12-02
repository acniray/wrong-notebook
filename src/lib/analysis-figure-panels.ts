import { decodeXmlText } from './svg-animation';

/** 一个 SVG 可包含多个独立画布区域；旧版 SVG 仍直接显示。 */
export interface AnalysisFigurePanel {
    svg: string;
    anchor: string;
}

type ViewBox = [number, number, number, number];
const ROOT_OPEN = /^<svg(?=[\s>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/;
const ATTRIBUTE = /\s+([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g;

function viewBox(value: unknown): ViewBox | null {
    if (!Array.isArray(value) || value.length !== 4 ||
        !value.every(v => typeof v === 'number' && Number.isFinite(v))) return null;
    const [x, y, width, height] = value as ViewBox;
    return width > 0 && height > 0 && Number.isFinite(x + width) && Number.isFinite(y + height)
        ? [x, y, width, height] : null;
}

/**
 * 读取根节点的 data-analysis-panels（XML 转义的 JSON）。各区域使用原 SVG 的坐标，
 * 裁剪时只调整外层 viewBox，原有图元与标注不变；保存、导出及旧客户端仍可显示整张图。
 * 任何元数据错误均回退到整图，不丢失已有配图。
 */
export function splitAnalysisFigure(svg: string | null | undefined): AnalysisFigurePanel[] {
    if (!svg) return [];
    const original = [{ svg, anchor: '' }];
    try {
        const source = svg.trim();
        const root = ROOT_OPEN.exec(source)?.[0];
        if (!root) return original;
        const attrs = [...root.slice(4, -1).matchAll(ATTRIBUTE)];
        const attr = (name: string) => {
            const raw = attrs.find(match => match[1] === name)?.[2];
            return raw ? decodeXmlText(raw.slice(1, -1)) : '';
        };
        const metadata = attr('data-analysis-panels');
        if (!metadata || metadata.length > 8192) return original;
        const outer = viewBox(attr('viewBox').trim().split(/[\s,]+/).map(Number));
        if (!outer) return original;
        const parsed: unknown = JSON.parse(metadata);
        if (!Array.isArray(parsed) || !parsed.length || parsed.length > 6) return original;
        const retained = attrs
            .filter(match => !['data-analysis-panels', 'viewBox', 'width', 'height', 'overflow', 'style'].includes(match[1]))
            .map(match => ' ' + match[1] + '=' + match[2]).join('');
        const boxes: ViewBox[] = [];
        const panels: AnalysisFigurePanel[] = [];
        for (const entry of parsed) {
            if (!entry || typeof entry !== 'object' || typeof entry.anchor !== 'string' || entry.anchor.length > 160) return original;
            const box = viewBox(entry.viewBox);
            if (!box) return original;
            const [x, y, w, h] = box;
            if (x < outer[0] || y < outer[1] || x + w > outer[0] + outer[2] || y + h > outer[1] + outer[3]) return original;
            if (boxes.some(([a, b, c, d]) => x < a + c && a < x + w && y < b + d && b < y + h)) return original;
            boxes.push(box);
            const open = '<svg' + retained + ' viewBox="' + box.join(' ') + '" width="' + w + '" height="' + h + '" overflow="hidden">';
            panels.push({ svg: open + source.slice(root.length), anchor: entry.anchor.trim() });
        }
        return panels;
    } catch {
        return original;
    }
}
