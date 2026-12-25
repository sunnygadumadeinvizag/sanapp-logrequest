"use client";

import { Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DAY_TYPE_KEYS,
  DAY_TYPE_LABELS,
  LOCATION_KEYS,
  LOCATION_LABELS,
  TIMING_KEYS,
  TIMING_LABELS,
  breakdownFromSegments,
  type EffortBreakdown,
  type EffortSegment,
} from "@/lib/effort-breakdown";

function fmtMin(m: number): string {
  if (!m) return "0m";
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h && r) return `${h}h ${r}m`;
  if (h) return `${h}h`;
  return `${r}m`;
}

function PillGroup<K extends string>({
  label,
  keys,
  labels,
  value,
  onSelect,
}: {
  label: string;
  keys: readonly K[];
  labels: Record<K, string>;
  value: K;
  onSelect: (k: K) => void;
}) {
  return (
    <div className="space-y-1">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {keys.map((k) => {
          const active = value === k;
          return (
            <button
              key={k}
              type="button"
              onClick={() => onSelect(k)}
              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-xs"
                  : "border-border bg-background text-foreground/80 hover:bg-muted"
              }`}
            >
              {labels[k]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function EffortBreakdownEditor({
  value,
  totalMinutes,
  onChange,
}: {
  value: EffortBreakdown;
  totalMinutes: number;
  onChange: (next: EffortBreakdown) => void;
}) {
  const safeTotal = Math.max(0, Math.round(totalMinutes || 0));
  const segments: EffortSegment[] =
    value.segments && value.segments.length > 0
      ? value.segments
      : [{ dayType: "workingDay", location: "office", timing: "officeHours", minutes: safeTotal }];
  const multi = segments.length > 1;
  const sum = segments.reduce((acc, s) => acc + Math.max(0, Math.round(Number(s.minutes) || 0)), 0);
  const valid = sum === safeTotal;

  const updateSegment = (idx: number, patch: Partial<EffortSegment>) => {
    const next = segments.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    onChange(breakdownFromSegments(next));
  };

  const addSplit = () => {
    const last = segments[segments.length - 1];
    const currentSum = segments.reduce((acc, s) => acc + Math.max(0, Number(s.minutes) || 0), 0);
    const remaining = safeTotal - currentSum;

    let nextSegs: EffortSegment[];
    if (remaining > 0) {
      nextSegs = [
        ...segments,
        {
          dayType: last.dayType,
          location: last.location === "office" ? "home" : "office",
          timing: last.timing,
          minutes: remaining,
        },
      ];
    } else {
      // Split the largest segment in half so total remains valid immediately
      let maxIdx = 0;
      for (let i = 1; i < segments.length; i++) {
        if (segments[i].minutes > segments[maxIdx].minutes) maxIdx = i;
      }
      const target = segments[maxIdx];
      const firstHalf = Math.max(1, Math.ceil(target.minutes / 2));
      const secondHalf = Math.max(0, target.minutes - firstHalf);
      nextSegs = segments.map((s, i) => (i === maxIdx ? { ...s, minutes: firstHalf } : s));
      nextSegs.push({
        dayType: target.dayType,
        location: target.location === "office" ? "home" : "office",
        timing: target.timing,
        minutes: secondHalf,
      });
    }
    onChange(breakdownFromSegments(nextSegs));
  };

  const removeSplit = (idx: number) => {
    if (segments.length <= 1) return;
    const removed = segments[idx];
    const remaining = segments.filter((_, i) => i !== idx);
    // Give the removed minutes to the first remaining segment so the total stays balanced
    remaining[0] = {
      ...remaining[0],
      minutes: Math.max(0, (Number(remaining[0].minutes) || 0) + (Number(removed.minutes) || 0)),
    };
    onChange(breakdownFromSegments(remaining));
  };

  return (
    <div className="space-y-2.5 rounded-lg border bg-muted/10 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Work Classification
          </p>
          {multi && (
            <Badge
              variant={valid ? "secondary" : "destructive"}
              className="px-1.5 py-0 text-[10px] font-medium"
            >
              Total: {fmtMin(sum)} / {fmtMin(safeTotal)}
            </Badge>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 px-2 text-[11px]"
          onClick={addSplit}
          disabled={safeTotal < 2}
        >
          <Plus className="mr-1 h-3 w-3" /> Add Split
        </Button>
      </div>

      <div className="space-y-2">
        {segments.map((seg, idx) => (
          <div
            key={idx}
            className="space-y-2 rounded-md border bg-background p-2.5"
          >
            {multi && (
              <div className="flex items-center justify-between gap-2 border-b pb-1.5">
                <span className="text-[11px] font-semibold">Effort Split #{idx + 1}</span>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={1}
                    max={safeTotal}
                    value={seg.minutes}
                    onChange={(e) =>
                      updateSegment(idx, {
                        minutes: Math.max(0, Math.min(safeTotal, Number(e.target.value) || 0)),
                      })
                    }
                    className="h-7 w-16 px-2 text-xs"
                  />
                  <span className="text-[11px] text-muted-foreground">min</span>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6 text-destructive hover:text-destructive"
                    onClick={() => removeSplit(idx)}
                    title="Remove split"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}

            <PillGroup
              label="1. Day Type"
              keys={DAY_TYPE_KEYS}
              labels={DAY_TYPE_LABELS}
              value={seg.dayType}
              onSelect={(dayType) => updateSegment(idx, { dayType })}
            />
            <PillGroup
              label="2. Location"
              keys={LOCATION_KEYS}
              labels={LOCATION_LABELS}
              value={seg.location}
              onSelect={(location) => updateSegment(idx, { location })}
            />
            <PillGroup
              label="3. Timing"
              keys={TIMING_KEYS}
              labels={TIMING_LABELS}
              value={seg.timing}
              onSelect={(timing) => updateSegment(idx, { timing })}
            />
          </div>
        ))}
      </div>

      {!valid && multi && (
        <p className="text-[11px] font-medium text-destructive">
          Split minutes ({fmtMin(sum)}) must equal actual effort ({fmtMin(safeTotal)}).
        </p>
      )}
    </div>
  );
}
