"use client";

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { MarkdownRenderer } from '@/components/markdown-renderer';
import type { ReanswerAttempt } from '@/components/regenerate-answer-button';
import { useLanguage } from '@/contexts/LanguageContext';
import { backgroundTaskStore } from '@/lib/background-task-store';
import { useRunningTask } from '@/lib/hooks/use-running-task';

type ReanswerProgressProps = {
    errorItemId: string;
    attempt: ReanswerAttempt | null;
};

export function ReanswerProgress({ errorItemId, attempt }: ReanswerProgressProps) {
    const { t } = useLanguage();
    const { running, lastFinished } = useRunningTask(`error-item:${errorItemId}:reanswer`);
    const local = attempt?.errorItemId === errorItemId ? attempt : null;
    const recentFinish = lastFinished && (!local || (local.status !== 'submitting'
        && Date.parse(lastFinished.finishedAt ?? lastFinished.startedAt) >= local.startedAt)) ? lastFinished : null;
    const task = running ?? recentFinish;
    const phase = task?.status === 'running' ? task.phase ?? 'preparing' : task?.status ?? local?.status;
    const startedAt = task ? Date.parse(task.startedAt) : local?.startedAt;
    const finishedAt = task ? (task.finishedAt ? Date.parse(task.finishedAt) : undefined) : local?.finishedAt;
    const inProgress = Boolean(running || local?.status === 'submitting');
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!inProgress) return;
        const stop = backgroundTaskStore.watchProgress();
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => {
            stop();
            clearInterval(timer);
        };
    }, [inProgress]);

    if (!phase || startedAt === undefined) return null;
    const elapsed = Math.max(0, Math.floor(((finishedAt ?? now) - startedAt) / 1000));
    const time = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
    const Icon = phase === 'succeeded' ? CheckCircle2 : phase === 'failed' ? XCircle : Loader2;
    const tone = phase === 'failed' ? 'text-destructive' : 'text-primary';

    return (
        <div className="min-w-0 rounded-lg border border-border bg-muted/35">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
                <div role="status" className="flex min-w-0 items-center gap-2 font-medium">
                    <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${tone}${inProgress ? ' motion-safe:animate-spin' : ''}`} />
                    {t.reanswerItem.phases[phase]}
                </div>
                {Number.isFinite(elapsed) && <span className="text-xs tabular-nums text-muted-foreground">{t.backgroundTasks.elapsed.replace('{time}', time)}</span>}
            </div>
            {running?.analysisPreview && (
                <section aria-label={t.reanswerItem.preview} className="space-y-2 border-t border-border px-3 py-3">
                    <h3 className="text-xs font-medium text-muted-foreground">{t.reanswerItem.preview}</h3>
                    <MarkdownRenderer content={running.analysisPreview} className="text-sm" />
                </section>
            )}
        </div>
    );
}
