import { describe, expect, it, vi } from 'vitest';
import { createAnalysisPreview } from '@/lib/ai/analysis-preview';

describe('流式解析预览', () => {
    it('跨片段提取已经结束的段落，只发布解析字段', () => {
        const publish = vi.fn();
        const append = createAnalysisPreview(publish);
        append('<answer_text>答案是 6</answer_text><anal');
        append('ysis>先利用等量关系。\n');
        expect(publish).not.toHaveBeenCalled();
        append('\n');
        expect(publish).toHaveBeenLastCalledWith('先利用等量关系。');
        append('然后代入数据。<');
        append('/analysis><mistake_analysis>错因分析</mistake_analysis>');
        expect(publish.mock.calls).toEqual([['先利用等量关系。'], ['先利用等量关系。\n\n然后代入数据。']]);
    });

    it('等块级公式闭合后再展示，过滤思考标签里的内容', () => {
        const publish = vi.fn();
        const append = createAnalysisPreview(publish);
        append('<thinking><analysis>草稿内容\n\n');
        expect(publish).not.toHaveBeenCalled();
        append('</analysis></thinking><analysis>先列式。\n\n$$\nx+1=2\n\n');
        expect(publish).toHaveBeenLastCalledWith('先列式。');
        append('x=1\n$$\n\n');
        expect(publish).toHaveBeenLastCalledWith('先列式。\n\n$$\nx+1=2\n\nx=1\n$$');
    });

    it('analysis 闭合缺失时，后续标签不会串入预览', () => {
        const publish = vi.fn();
        const append = createAnalysisPreview(publish);
        append('<analysis>第一段。\n\n第二段。<knowledge_points>知识点\n\n');
        expect(publish.mock.calls).toEqual([['第一段。']]);
    });
});
