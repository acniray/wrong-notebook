import type { Root, RootContent } from 'mdast';
import type { AnalysisFigurePanel } from './analysis-figure-panels';

interface Placement {
    content: string;
    panels: AnalysisFigurePanel[];
}

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

/** 插入独立的图解节点，不拆分 Markdown 源码，不改变列表、表格或公式的解析。 */
export function remarkAnalysisFigures({ content, panels }: Placement) {
    return (tree: Root) => {
        if (!panels.length) return;
        const after = new Map<number, RootContent[]>();
        const trailing: RootContent[] = [];
        panels.forEach((panel, index) => {
            const anchor = normalize(panel.anchor);
            const matches = anchor.length >= 4 ? tree.children.flatMap((node, i) => {
                const start = node.position?.start.offset;
                const end = node.position?.end.offset;
                if (!['paragraph', 'list', 'blockquote', 'table'].includes(node.type) ||
                    start === undefined || end === undefined) return [];
                return normalize(content.slice(start, end)).includes(anchor) ? [i] : [];
            }) : [];
            const figure: RootContent = {
                type: 'paragraph',
                children: [],
                data: { hName: 'figure', hProperties: { dataAnalysisPanel: index } },
            };
            // 只在唯一匹配的完整块之后插图；锚点缺失或重复时放在正文末尾。
            if (matches.length !== 1) trailing.push(figure);
            else {
                const i = matches[0];
                after.set(i, [...(after.get(i) ?? []), figure]);
            }
        });
        tree.children = [...tree.children.flatMap((node, i) => [node, ...(after.get(i) ?? [])]), ...trailing];
    };
}
