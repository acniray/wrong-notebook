/**
 * 思考等级：按渠道发送的推理强度档位，空值表示沿用服务端默认行为。
 * 本文件不依赖 Node 模块，设置界面也会引用。
 */
import type { AiProviderId } from '../config/types';

export const THINKING_LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const;
export type ThinkingLevel = typeof THINKING_LEVELS[number];
export const THINKING_LEVEL_SETTINGS = ['default', ...THINKING_LEVELS] as const;
export type ThinkingLevelSetting = typeof THINKING_LEVEL_SETTINGS[number];
export const BASIC_THINKING_LEVELS = ['low', 'medium', 'high'] as const;
type BasicThinkingLevel = typeof BASIC_THINKING_LEVELS[number];

/** 配置中的默认档与无效值均省略思考参数。 */
export function normalizeThinkingLevel(value: unknown): ThinkingLevel | undefined {
    return THINKING_LEVELS.find(level => level === value);
}

/** 模型列表按服务商顺序给出档位，兼容网关也可用 { effort: "low" } 表示。 */
function parseThinkingLevels(value: unknown): ThinkingLevel[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const levels = value.map((entry: unknown) => {
        const raw = entry && typeof entry === 'object' && 'effort' in entry ? entry.effort : entry;
        return normalizeThinkingLevel(typeof raw === 'string' ? raw.trim().toLowerCase() : undefined);
    });
    const unique = [...new Set(levels.filter(level => level !== undefined))];
    // 非空数组但没有任何已知档位（例如无法识别的嵌套结构）时继续尝试其他字段
    if (value.length > 0 && unique.length === 0) return undefined;
    return unique;
}

interface EffortMetadata {
    supported_levels?: unknown;
    supportedLevels?: unknown;
    levels?: unknown;
    efforts?: unknown;
}

interface ThinkingLevelMetadata {
    effort?: EffortMetadata;
    supported_reasoning_efforts?: unknown;
    supported_reasoning_levels?: unknown;
    reasoning_efforts?: unknown;
    reasoning_levels?: unknown;
    supported_thinking_levels?: unknown;
    thinking_levels?: unknown;
    supportedThinkingLevels?: unknown;
    thinkingLevels?: unknown;
}

/** DeepSeek 的 effort.supported_levels 以及兼容网关提供的明确档位。 */
export function reportedThinkingLevels(entry: RawModelEntry): ThinkingLevel[] | undefined {
    const nested = [entry.reasoning, entry.thinking, entry.capabilities?.reasoning, entry.capabilities?.thinking];
    const candidates = [
        entry.effort?.supported_levels, entry.effort?.supportedLevels,
        entry.supported_reasoning_efforts, entry.supported_reasoning_levels, entry.reasoning_efforts, entry.reasoning_levels,
        entry.supported_thinking_levels, entry.thinking_levels, entry.supportedThinkingLevels, entry.thinkingLevels,
        ...nested.flatMap((value) => {
            if (!value || typeof value !== 'object') return [];
            const metadata = value as EffortMetadata;
            return [metadata.supported_levels, metadata.supportedLevels, metadata.levels, metadata.efforts];
        }),
    ];
    for (const candidate of candidates) {
        const levels = parseThinkingLevels(candidate);
        if (levels !== undefined) return levels;
    }
    return candidates.some(Array.isArray) ? [] : undefined;
}

/** 只提供当前请求协议可以编码的档位。 */
export function supportedThinkingLevels(provider: AiProviderId, model: string, levels: readonly ThinkingLevel[]): readonly ThinkingLevel[] {
    if (provider === 'gemini') {
        const usesLevels = isGeminiThinkingLevelModel(model);
        return levels.filter(level => level === 'low' || level === 'medium' || level === 'high'
            || (usesLevels ? level === 'minimal' : level === 'none'));
    }
    // Anthropic 的 effort 不含 minimal/ultra
    if (provider === 'anthropic') return levels.filter(level => level !== 'minimal' && level !== 'ultra');
    return levels;
}

/** 服务商模型列表中能反馈的思考能力；缺省时按模型名推断 */
export interface ModelThinkingCapability {
    supported: boolean;
    /** provider：模型列表明确给出；model：按模型名推断 */
    source: 'provider' | 'model';
}

interface RawModelCapabilities {
    reasoning?: unknown;
    thinking?: unknown;
}

export interface RawModelEntry extends ThinkingLevelMetadata, RawModelCapabilities {
    id: string;
    supported_parameters?: unknown;
    capabilities?: RawModelCapabilities;
}

function capabilityFlag(value: unknown): boolean | undefined {
    if (typeof value === 'boolean') return value;
    if (value && typeof value === 'object' && 'supported' in value) {
        const supported = value.supported;
        if (typeof supported === 'boolean') return supported;
    }
    return undefined;
}

/** OpenAI 兼容模型的模型列表可能用 supported_parameters 或 capabilities 描述推理能力 */
function openAICompatibleCapability(entry: RawModelEntry): boolean | undefined {
    if (Array.isArray(entry.supported_parameters)) {
        const parameters = entry.supported_parameters.filter((item): item is string => typeof item === 'string');
        return parameters.some((item) => ['reasoning', 'reasoning_effort', 'include_reasoning', 'thinking'].includes(item));
    }
    return capabilityFlag(entry.capabilities?.reasoning)
        ?? capabilityFlag(entry.capabilities?.thinking)
        ?? capabilityFlag(entry.thinking);
}

/**
 * 从模型列表条目读出思考能力：Gemini 用 thinking 字段，Anthropic 用 capabilities.thinking，
 * OpenAI 及兼容渠道用 supported_parameters / capabilities。没有反馈时返回 undefined。
 */
export function providerThinkingCapability(provider: AiProviderId, entry: RawModelEntry): boolean | undefined {
    if (provider === 'gemini') return capabilityFlag(entry.thinking);
    if (provider === 'anthropic') return capabilityFlag(entry.capabilities?.thinking);
    return openAICompatibleCapability(entry);
}

/** 常见推理模型名：模型列表没有能力反馈时用来推断 */
const ANTHROPIC_THINKING = /^claude-(opus|sonnet|fable|mythos|haiku)-(3-7|[4-9])/i;
const GEMINI_THINKING = /gemini-(2\.5|3|4|5)/i;
const GEMINI_THINKING_LEVEL = /gemini-(3|4|5)/i;
const isGeminiThinkingLevelModel = (model: string) => GEMINI_THINKING_LEVEL.test(model);
const OPENAI_THINKING = /^(o[1-9]|gpt-(5|6|7))/i;
/** OpenAI 兼容渠道的推理模型族；只列明确以思考为卖点的名称，避免把普通模型误判为支持 */
const COMPATIBLE_THINKING = /(^|\/)(deepseek-(reasoner|r1)|qwq|qwen3|glm-(4\.5|4\.6|5|6)|kimi-k2|kimi-k3|minimax-m[2-9]|doubao-seed|step-[3-9])(-|$|\/)/i;

function inferThinkingSupport(provider: AiProviderId, model: string): boolean {
    if (provider === 'anthropic') return ANTHROPIC_THINKING.test(model);
    if (provider === 'gemini') return GEMINI_THINKING.test(model);
    if (provider === 'azure' || provider === 'openai' || provider === 'openai-responses') return OPENAI_THINKING.test(model);
    if (provider === 'minimax-code' || provider === 'minimax-code-global') return /^minimax-m[2-9]/i.test(model);
    return COMPATIBLE_THINKING.test(model);
}

/** 思考能力：优先采用模型列表反馈，没有反馈时按模型名推断 */
export function resolveThinkingCapability(
    provider: AiProviderId,
    model: string,
    entry?: RawModelEntry | null,
): ModelThinkingCapability {
    const fromProvider = entry ? providerThinkingCapability(provider, entry) : undefined;
    if (fromProvider !== undefined) return { supported: fromProvider, source: 'provider' };
    return { supported: inferThinkingSupport(provider, model), source: 'model' };
}

/** Gemini 2.5 按 token 预算发送思考等级；Gemini 3 起改用 thinkingLevel 字符串。 */
export function geminiThinkingConfig(model: string, level: ThinkingLevel): { thinkingLevel: BasicThinkingLevel | 'minimal' } | { thinkingBudget: number } | undefined {
    if (level === 'max' || level === 'xhigh' || level === 'ultra') return undefined;
    if (isGeminiThinkingLevelModel(model)) return level === 'none' ? undefined : { thinkingLevel: level };
    if (level === 'none') return { thinkingBudget: 0 };
    if (level === 'minimal') return undefined;
    const budgets: Record<BasicThinkingLevel, number> = { low: 1024, medium: 8192, high: 24576 };
    return { thinkingBudget: budgets[level] };
}
