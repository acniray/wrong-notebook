import { describe, expect, it } from 'vitest';
import { geminiThinkingConfig, normalizeThinkingLevel, reportedThinkingLevels, resolveThinkingCapability, supportedThinkingLevels } from '@/lib/ai/thinking-level';

describe('思考等级配置', () => {
    it('接受详细档位，默认和未知值按未设置处理', () => {
        expect(normalizeThinkingLevel('low')).toBe('low');
        expect(normalizeThinkingLevel('medium')).toBe('medium');
        expect(normalizeThinkingLevel('high')).toBe('high');
        expect(normalizeThinkingLevel('xhigh')).toBe('xhigh');
        expect(normalizeThinkingLevel('max')).toBe('max');
        expect(normalizeThinkingLevel('ultra')).toBe('ultra');
        expect(normalizeThinkingLevel('default')).toBeUndefined();
        expect(normalizeThinkingLevel('unlimited')).toBeUndefined();
        expect(normalizeThinkingLevel('')).toBeUndefined();
        expect(normalizeThinkingLevel(undefined)).toBeUndefined();
    });
});

describe('模型思考能力', () => {
    it('按 DeepSeek 格式保留 low、high、max，不补入没有返回的 medium', () => {
        expect(reportedThinkingLevels({ id: 'deepseek-flash', effort: { supported_levels: ['low', 'high', 'max', 'max', 'unknown'] } }))
            .toEqual(['low', 'high', 'max']);
    });

    it('兼容网关的 supported_reasoning_levels 对象数组保留 ultra', () => {
        expect(reportedThinkingLevels({
            id: 'group/test-models',
            reasoning: true,
            reasoning_levels: ['low', 'high', 'max', 'ultra'],
            supported_parameters: ['tools', 'tool_choice', 'reasoning'],
            supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }, { effort: 'max' }, { effort: 'ultra' }],
        })).toEqual(['low', 'high', 'max', 'ultra']);
    });

    it('对象数组无法识别时回退到同档位的字符串数组', () => {
        expect(reportedThinkingLevels({
            id: 'group/test-models',
            reasoning_levels: ['low', 'ultra'],
            supported_reasoning_levels: [{ mode: 'adaptive' }],
        })).toEqual(['low', 'ultra']);
    });

    it('区分没有反馈等级与明确不提供等级', () => {
        expect(reportedThinkingLevels({ id: 'deepseek-v4-pro' })).toBeUndefined();
        expect(reportedThinkingLevels({ id: 'deepseek-v4-pro', effort: { supported_levels: [] } })).toEqual([]);
        expect(reportedThinkingLevels({ id: 'custom-pro', reasoning_levels: ['unknown'] })).toEqual([]);
    });

    it('按协议过滤无法发送的档位', () => {
        expect(supportedThinkingLevels('gemini', 'gemini-3-pro', ['minimal', 'low', 'max', 'ultra'])).toEqual(['minimal', 'low']);
        expect(supportedThinkingLevels('anthropic', 'claude-opus', ['minimal', 'high', 'max', 'ultra'])).toEqual(['high', 'max']);
        expect(supportedThinkingLevels('deepseek', 'deepseek-flash', ['high', 'max', 'ultra'])).toEqual(['high', 'max', 'ultra']);
    });
    it('Gemini 模型列表的 thinking 字段优先于模型名推断', () => {
        expect(resolveThinkingCapability('gemini', 'gemini-2.0-flash', { id: 'gemini-2.0-flash', thinking: true })).toEqual({ supported: true, source: 'provider' });
        expect(resolveThinkingCapability('gemini', 'gemini-2.5-flash', { id: 'gemini-2.5-flash', thinking: false })).toEqual({ supported: false, source: 'provider' });
    });

    it('Anthropic 模型列表用 capabilities.thinking.supported 反馈', () => {
        expect(resolveThinkingCapability('anthropic', 'claude-sonnet-5-5', {
            id: 'claude-sonnet-5-5',
            capabilities: { thinking: { supported: true } },
        })).toEqual({ supported: true, source: 'provider' });
        expect(resolveThinkingCapability('anthropic', 'claude-haiku-3', {
            id: 'claude-haiku-3',
            capabilities: { thinking: { supported: false } },
        })).toEqual({ supported: false, source: 'provider' });
    });

    it('OpenAI 兼容渠道从 supported_parameters 或 capabilities 读推理能力', () => {
        expect(resolveThinkingCapability('deepseek', 'custom-model', {
            id: 'custom-model',
            supported_parameters: ['temperature', 'reasoning_effort'],
        })).toEqual({ supported: true, source: 'provider' });
        expect(resolveThinkingCapability('deepseek', 'custom-model', {
            id: 'custom-model',
            capabilities: { reasoning: { supported: true } },
        })).toEqual({ supported: true, source: 'provider' });
        expect(resolveThinkingCapability('deepseek', 'custom-model', {
            id: 'custom-model',
            supported_parameters: ['temperature'],
        })).toEqual({ supported: false, source: 'provider' });
    });

    it('没有模型列表反馈时按常见模型名推断', () => {
        expect(resolveThinkingCapability('openai', 'gpt-6.1-sol')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('openai', 'gpt-4o')).toEqual({ supported: false, source: 'model' });
        expect(resolveThinkingCapability('azure', 'o3-mini')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('anthropic', 'claude-sonnet-5-5')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('gemini', 'gemini-2.5-flash')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('gemini', 'gemini-2.0-flash')).toEqual({ supported: false, source: 'model' });
        expect(resolveThinkingCapability('deepseek', 'deepseek-reasoner')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('deepseek', 'deepseek-v4-flash')).toEqual({ supported: false, source: 'model' });
    });
});

describe('Gemini 思考参数', () => {
    it('Gemini 2.5 按 token 预算发送', () => {
        expect(geminiThinkingConfig('gemini-2.5-flash', 'low')).toEqual({ thinkingBudget: 1024 });
        expect(geminiThinkingConfig('gemini-2.5-flash', 'medium')).toEqual({ thinkingBudget: 8192 });
        expect(geminiThinkingConfig('gemini-2.5-flash', 'high')).toEqual({ thinkingBudget: 24576 });
    });

    it('Gemini 3 起改用 thinkingLevel', () => {
        expect(geminiThinkingConfig('gemini-3-pro', 'low')).toEqual({ thinkingLevel: 'low' });
        expect(geminiThinkingConfig('gemini-3.5-flash', 'high')).toEqual({ thinkingLevel: 'high' });
    });

    it('Gemini 不提供 xhigh、max、ultra', () => {
        expect(geminiThinkingConfig('gemini-3-pro', 'xhigh')).toBeUndefined();
        expect(geminiThinkingConfig('gemini-3-pro', 'max')).toBeUndefined();
        expect(geminiThinkingConfig('gemini-3-pro', 'ultra')).toBeUndefined();
        expect(geminiThinkingConfig('gemini-2.5-flash', 'ultra')).toBeUndefined();
    });
});
