"use client";

import { useId } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/contexts/LanguageContext";
import { BASIC_THINKING_LEVELS, normalizeThinkingLevel } from "@/lib/ai/thinking-level";
import type { ThinkingLevel, ThinkingLevelSetting } from "@/lib/ai/thinking-level";

/** Radix Select 不接受空字符串值，用哨兵表示「默认（未设置）」 */
const FOLLOW_DEFAULT = '__default__';

interface ThinkingLevelSelectorProps {
    value?: ThinkingLevelSetting;
    onChange: (level: ThinkingLevelSetting) => void;
    supported: boolean;
    /** 明确返回的档位优先，空数组表示未提供任何可调档位。 */
    reportedLevels?: readonly ThinkingLevel[];
}

/** 按模型列表反馈的能力选择思考等级；留空沿用服务商默认行为 */
export function ThinkingLevelSelector({ value, onChange, supported, reportedLevels }: ThinkingLevelSelectorProps) {
    const id = useId();
    const { t } = useLanguage();
    const texts = t.settings?.ai;
    const levels = reportedLevels ?? (supported ? BASIC_THINKING_LEVELS : []);
    const savedLevel = normalizeThinkingLevel(value);
    const savedLevelMissing = savedLevel !== undefined && !levels.includes(savedLevel);

    return (
        <div className="space-y-2">
            <Label htmlFor={id}>{texts?.thinkingLevel || "Thinking level"}</Label>
            <Select
                value={savedLevel ?? FOLLOW_DEFAULT}
                onValueChange={(next) => {
                    if (next === FOLLOW_DEFAULT) onChange('default');
                    else {
                        const level = levels.find(level => level === next);
                        if (level) onChange(level);
                    }
                }}
            >
                <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                <SelectContent>
                    <SelectItem value={FOLLOW_DEFAULT}>{texts?.thinkingLevelDefault || "Default (unset)"}</SelectItem>
                    {levels.map((level) => (
                        <SelectItem key={level} value={level}>
                            {texts?.thinkingLevels?.[level] || level}
                        </SelectItem>
                    ))}
                    {savedLevelMissing && (
                        <SelectItem value={savedLevel} disabled>{texts.thinkingLevelSaved.replace("{level}", texts.thinkingLevels[savedLevel])}</SelectItem>
                    )}
                </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
                {levels.length > 0
                    ? (texts?.thinkingLevelHint || "Chosen from the capability reported in the provider's model list. Leave unset to use the provider default.")
                    : (texts?.thinkingLevelUnsupported || "The current model does not report thinking support. Options follow the model list after a refresh.")}
            </p>
        </div>
    );
}
