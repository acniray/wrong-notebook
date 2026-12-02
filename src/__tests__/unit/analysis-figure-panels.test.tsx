import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarkdownRenderer } from '@/components/markdown-renderer';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { splitAnalysisFigure } from '@/lib/analysis-figure-panels';

const first = '过点 A 作 BC 的垂线';
const second = '连接顶点 D 和 E';
const metadata = JSON.stringify([
    { anchor: first, viewBox: [0, 0, 200, 100] },
    { anchor: second, viewBox: [0, 110, 200, 100] },
]).replace(/"/g, '&quot;');
const plain = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 210"><line x1="1" y1="1" x2="100" y2="80"/><circle cx="70" cy="150" r="20"/></svg>';
const multi = plain.replace('<svg ', '<svg data-analysis-panels="' + metadata + '" ');
const render = (content: string, svg: string) => renderToStaticMarkup(
    <LanguageProvider><MarkdownRenderer content={content} analysisFigureSvg={svg} /></LanguageProvider>,
);

describe('上游 SVG 的分步解析图解', () => {
    it('从同一 SVG 裁剪独立区域，旧配图保持原样', () => {
        const panels = splitAnalysisFigure(multi);
        expect(panels.map(p => p.anchor)).toEqual([first, second]);
        expect(panels[0].svg).toContain('viewBox="0 0 200 100"');
        expect(panels[1].svg).toContain('viewBox="0 110 200 100"');
        expect(panels[0].svg).not.toContain('data-analysis-panels');
        expect(splitAnalysisFigure(plain)).toEqual([{ svg: plain, anchor: '' }]);
        expect(splitAnalysisFigure(null)).toEqual([]);
        const overlapping = multi.replace('0,110,200,100', '0,50,200,100');
        expect(splitAnalysisFigure(overlapping)).toEqual([{ svg: overlapping, anchor: '' }]);
    });

    it('图随唯一对应段落显示，不破坏原有 Markdown', () => {
        const html = render(first + '。\n\n' + second + '。\n\n结论成立。', multi);
        const images = [...html.matchAll(/<img\b/g)].map(m => m.index!);
        expect(images).toHaveLength(2);
        expect(images[0]).toBeGreaterThan(html.indexOf(first));
        expect(images[0]).toBeLessThan(html.indexOf(second));
        expect(images[1]).toBeGreaterThan(html.indexOf(second));
        expect(images[1]).toBeLessThan(html.indexOf('结论成立'));
    });

    it('没有锚点、锚点失效或不唯一时保留配图于正文之后', () => {
        const html = render(first + '\n\n' + first + '\n\n结束。', multi);
        expect([...html.matchAll(/<img\b/g)]).toHaveLength(2);
        expect(html.indexOf('<img')).toBeGreaterThan(html.indexOf('结束。'));
        const legacy = render('旧解析', plain);
        expect(legacy.indexOf('<img')).toBeGreaterThan(legacy.indexOf('旧解析'));
    });
});
