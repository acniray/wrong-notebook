/**
 * /api/error-items/:id/analysis-figure 集成测试：按题目与解析生成 SVG 解析配图
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    user: { findUnique: vi.fn() },
    errorItem: { findUnique: vi.fn(), updateMany: vi.fn() },
    generateAnalysisFigure: vi.fn(),
    consumeAiQuota: vi.fn(),
    session: { user: { email: 'user@example.com' }, expires: '2099-01-01' } as { user: { email: string }; expires: string } | null,
}));

vi.mock('@/lib/prisma', () => ({ prisma: { user: mocks.user, errorItem: mocks.errorItem } }));
vi.mock('@/lib/ai', () => ({ getAIService: vi.fn(() => ({ generateAnalysisFigure: mocks.generateAnalysisFigure })) }));
vi.mock('@/lib/ai-quota', () => ({ consumeAiQuota: mocks.consumeAiQuota }));
vi.mock('@/lib/db-write-queue', () => ({ serializeWrite: (fn: () => Promise<unknown>) => fn() }));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import { POST } from '@/app/api/error-items/[id]/analysis-figure/route';
import { getAIService } from '@/lib/ai';
import { resetBackgroundTasksForTest } from '@/lib/background-tasks';

const call = () => POST(new Request('http://localhost', { method: 'POST' }), { params: Promise.resolve({ id: 'e1' }) });
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';

describe('POST /api/error-items/:id/analysis-figure', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.session = { user: { email: 'user@example.com' }, expires: '2099-01-01' };
        mocks.user.findUnique.mockResolvedValue({ id: 'user-1' });
        mocks.errorItem.findUnique.mockResolvedValue({
            userId: 'user-1',
            shortId: 'AbC234',
            questionText: '如图，求三角形面积',
            analysis: '作高 AD，面积为底乘高的一半',
            figureSvg: null,
            analysisFigureSvg: svg,
        });
        mocks.errorItem.updateMany.mockResolvedValue({ count: 1 });
        mocks.consumeAiQuota.mockResolvedValue(null);
        resetBackgroundTasksForTest();
    });

    it('把题目、解析与已有题目配图交给 AI，保存解析配图', async () => {
        mocks.generateAnalysisFigure.mockResolvedValue({ hasFigure: true, figureSvg: svg });

        const response = await call();

        expect(response.status).toBe(200);
        expect(mocks.generateAnalysisFigure).toHaveBeenCalledWith('如图，求三角形面积', '作高 AD，面积为底乘高的一半', null);
        // 用量记在发起操作的用户名下
        expect(getAIService).toHaveBeenCalledWith({ userId: 'user-1', kind: 'figure' });
        expect(mocks.errorItem.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { analysisFigureSvg: svg } }));
        expect(await response.json()).toEqual({ analysisFigureSvg: svg });
    });

    it('已有题目配图时作为绘制基础传入', async () => {
        mocks.errorItem.findUnique.mockResolvedValue({
            userId: 'user-1', shortId: 'AbC234', questionText: '题目', analysis: '解析', figureSvg: svg, analysisFigureSvg: null,
        });
        mocks.generateAnalysisFigure.mockResolvedValue({ hasFigure: true, figureSvg: svg });

        await call();

        expect(mocks.generateAnalysisFigure).toHaveBeenCalledWith('题目', '解析', svg);
    });

    it('解析不需要配图时清空已有解析配图', async () => {
        mocks.generateAnalysisFigure.mockResolvedValue({ hasFigure: false, figureSvg: null });

        const response = await call();

        expect(response.status).toBe(200);
        expect(mocks.errorItem.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { analysisFigureSvg: null } }));
        expect(await response.json()).toEqual({ analysisFigureSvg: null });
    });

    it('未登录 401，他人题目 404，解析为空 400，均不调用 AI', async () => {
        mocks.session = null;
        expect((await call()).status).toBe(401);

        mocks.session = { user: { email: 'user@example.com' }, expires: '2099-01-01' };
        mocks.errorItem.findUnique.mockResolvedValueOnce({ userId: 'other', analysis: '解析' });
        expect((await call()).status).toBe(404);

        mocks.errorItem.findUnique.mockResolvedValueOnce({ userId: 'user-1', analysis: '  ' });
        const noAnalysis = await call();
        expect(noAnalysis.status).toBe(400);
        expect((await noAnalysis.json()).message).toBe('NO_ANALYSIS');

        expect(mocks.generateAnalysisFigure).not.toHaveBeenCalled();
        expect(mocks.errorItem.updateMany).not.toHaveBeenCalled();
        expect(mocks.consumeAiQuota).not.toHaveBeenCalled();
    });

    it.each(['questionText', 'analysis', 'figureSvg', 'analysisFigureSvg'] as const)('生成期间 %s 变化时拒绝保存旧图解', async (field) => {
        const snapshot = { id: 'e1', userId: 'user-1', shortId: 'AbC234', questionText: '如图，求三角形面积', analysis: '作高 AD，面积为底乘高的一半', figureSvg: null, analysisFigureSvg: svg };
        let current = { ...snapshot };
        mocks.errorItem.findUnique.mockResolvedValue({ ...snapshot });
        const { promise, resolve } = Promise.withResolvers<{ hasFigure: boolean; figureSvg: string | null }>();
        mocks.generateAnalysisFigure.mockReturnValue(promise);
        mocks.errorItem.updateMany.mockImplementationOnce(async ({ where, data }) => {
            const matches = Object.entries(where).every(([key, value]) => current[key as keyof typeof current] === value);
            if (matches) current = { ...current, ...data };
            return { count: matches ? 1 : 0 };
        });
        const pending = call();
        await vi.waitFor(() => expect(mocks.generateAnalysisFigure).toHaveBeenCalledTimes(1));
        // 模拟生成期间另一写入；配图变化也必须参与 CAS。
        current = { ...current, [field]: 'changed' };
        resolve({ hasFigure: false, figureSvg: null });
        const response = await pending;
        expect(response.status).toBe(409);
        expect((await response.json()).message).toBe('ANALYSIS_CHANGED');
        const where = { id: snapshot.id, userId: snapshot.userId, questionText: snapshot.questionText, analysis: snapshot.analysis, figureSvg: snapshot.figureSvg, analysisFigureSvg: snapshot.analysisFigureSvg };
        expect(mocks.errorItem.updateMany).toHaveBeenCalledWith({ where, data: { analysisFigureSvg: null } });
        expect(current[field]).toBe('changed');
        expect(current.analysisFigureSvg).toBe(field === 'analysisFigureSvg' ? 'changed' : svg);
    });

    it.each([
        { hasFigure: true, figureSvg: null },
        { hasFigure: true, figureSvg: '   ' },
        { hasFigure: false, figureSvg: svg },
        { hasFigure: undefined, figureSvg: null },
    ])('拒绝不一致的 AI 结果 %j，不写库', async (result) => {
        mocks.generateAnalysisFigure.mockResolvedValue(result);
        const response = await call();
        expect(response.status).toBe(500);
        expect((await response.json()).message).toBe('AI_RESPONSE_ERROR');
        expect(mocks.errorItem.updateMany).not.toHaveBeenCalled();
    });

    it('AI 响应或 SVG 修复失败时不写库', async () => {
        mocks.generateAnalysisFigure.mockRejectedValue(new Error('AI_RESPONSE_ERROR'));
        const response = await call();
        expect(response.status).toBe(500);
        expect((await response.json()).message).toBe('AI_RESPONSE_ERROR');
        expect(mocks.errorItem.updateMany).not.toHaveBeenCalled();
    });

    it('AI 错误码透传给前端', async () => {
        mocks.generateAnalysisFigure.mockRejectedValue(new Error('AI_TIMEOUT_ERROR'));

        const response = await call();

        expect(response.status).toBe(500);
        expect((await response.json()).message).toBe('AI_TIMEOUT_ERROR');
    });

    it('同一错题并发两次，第二个返回 409 且只扣一次额度、只调用一次 AI', async () => {
        const { promise, resolve: finish } = Promise.withResolvers<{ hasFigure: boolean; figureSvg: string | null }>();
        mocks.generateAnalysisFigure.mockReturnValue(promise);

        const first = call();
        await vi.waitFor(() => expect(mocks.generateAnalysisFigure).toHaveBeenCalledTimes(1));

        const second = await call();
        expect(second.status).toBe(409);
        expect((await second.json()).code).toBe('TASK_ALREADY_RUNNING');
        expect(mocks.consumeAiQuota).toHaveBeenCalledTimes(1);
        expect(mocks.generateAnalysisFigure).toHaveBeenCalledTimes(1);

        finish({ hasFigure: true, figureSvg: svg });
        expect((await first).status).toBe(200);
    });
});
